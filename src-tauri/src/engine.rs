//! The audio thread: owns key state, sample choice and the output device, so
//! the input callback only ever pushes onto a channel.

use std::num::NonZero;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use boardbeat_core::{
    InputEvent, KeyTracker, PhysicalKey, Soundpack, Strike, TrackerStats, Voice, VoicePicker,
    VoiceSettings, apply_output_gain, render,
};
use rodio::buffer::SamplesBuffer;
use rodio::cpal::traits::{DeviceTrait, HostTrait};
use rodio::cpal::{self, BufferSize, Device, DeviceId};
use rodio::{DeviceSinkBuilder, MixerDeviceSink, Source};
use serde::{Deserialize, Serialize};

use crate::settings::OutputDevice;

/// Small enough that a press is heard with the keystroke; the device may refuse it.
const LOW_LATENCY_FRAMES: u32 = 256;
const REOPEN_AFTER: Duration = Duration::from_secs(3);
/// WASAPI streams stop when the system default output changes, so the engine
/// checks for a new default itself.
const DEVICE_CHECK_EVERY: Duration = Duration::from_secs(1);
const NOT_CONNECTED: &str = "output device not connected";
const PREVIEW_RELEASE_DELAY: Duration = Duration::from_millis(95);

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PreviewEdge {
    Down,
    Up,
    Tap,
}

pub enum Command {
    Input(InputEvent),
    SetVolume(f32),
    SetPaused(bool),
    Preview(PhysicalKey, PreviewEdge),
    SetPack(Arc<Soundpack>),
    /// A device id from [`output_devices`], or `None` to follow the system default.
    SetOutputDevice(Option<String>),
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum AudioStatus {
    Starting,
    #[serde(rename_all = "camelCase")]
    Ready { device: Option<String>, sample_rate: u32, buffer_frames: Option<u32> },
    Unavailable { message: String },
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub audio: AudioStatus,
    pub stats: TrackerStats,
    pub voices_played: u64,
}

#[derive(Clone)]
pub struct EngineHandle {
    tx: Sender<Command>,
    status: Arc<Mutex<EngineStatus>>,
}

impl EngineHandle {
    pub fn send(&self, command: Command) {
        let _ = self.tx.send(command);
    }

    pub fn sender(&self) -> Sender<Command> {
        self.tx.clone()
    }

    pub fn status(&self) -> EngineStatus {
        self.status.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

pub fn spawn(pack: Arc<Soundpack>, volume: f32, paused: bool, output_device: Option<String>) -> EngineHandle {
    let (tx, rx) = mpsc::channel();
    let status = Arc::new(Mutex::new(EngineStatus {
        audio: AudioStatus::Starting,
        stats: TrackerStats::default(),
        voices_played: 0,
    }));
    let thread_status = Arc::clone(&status);
    std::thread::Builder::new()
        .name("boardbeat-audio".into())
        .spawn(move || Engine::new(pack, volume, paused, output_device, thread_status).run(rx))
        .expect("spawn audio thread");
    EngineHandle { tx, status }
}

/// The outputs the system offers right now, in its order. Enumerating can
/// take a while; call this off the audio thread.
pub fn output_devices() -> Vec<OutputDevice> {
    let devices = match cpal::default_host().output_devices() {
        Ok(devices) => devices,
        Err(error) => {
            eprintln!("Could not list output devices: {error}");
            return Vec::new();
        }
    };
    devices
        .filter_map(|device| {
            let id = device.id().ok()?.to_string();
            let name = device.description().ok()?.name().to_owned();
            Some(OutputDevice { id, name })
        })
        .collect()
}

struct Output {
    sink: MixerDeviceSink,
    failed: Arc<AtomicBool>,
    device: Option<DeviceId>,
}

struct Engine {
    pack: Arc<Soundpack>,
    tracker: KeyTracker,
    picker: VoicePicker,
    voice_settings: VoiceSettings,
    volume: f32,
    paused: bool,
    /// The device the user picked. While it is set, the engine stays on that
    /// device and waits for it to come back rather than falling back.
    pinned: Option<String>,
    output: Option<Output>,
    last_open_attempt: Option<Instant>,
    next_device_check: Instant,
    voices_played: u64,
    status: Arc<Mutex<EngineStatus>>,
}

impl Engine {
    fn new(
        pack: Arc<Soundpack>,
        volume: f32,
        paused: bool,
        pinned: Option<String>,
        status: Arc<Mutex<EngineStatus>>,
    ) -> Engine {
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(1);
        Engine {
            pack,
            tracker: KeyTracker::default(),
            picker: VoicePicker::new(seed),
            voice_settings: VoiceSettings::default(),
            volume,
            paused,
            pinned,
            output: None,
            last_open_attempt: None,
            next_device_check: Instant::now() + DEVICE_CHECK_EVERY,
            voices_played: 0,
            status,
        }
    }

    fn run(mut self, rx: Receiver<Command>) {
        self.ensure_output();
        self.publish();
        loop {
            match rx.recv_timeout(DEVICE_CHECK_EVERY) {
                Ok(command) => self.handle(command),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            if Instant::now() >= self.next_device_check {
                self.next_device_check = Instant::now() + DEVICE_CHECK_EVERY;
                self.check_output();
            }
            self.publish();
        }
    }

    fn handle(&mut self, command: Command) {
        match command {
            Command::Input(event) => {
                if let Some(strike) = self.tracker.apply(event)
                    && !self.paused
                {
                    self.play(strike, Duration::ZERO);
                }
            }
            Command::SetVolume(volume) => self.volume = volume,
            Command::SetPaused(paused) => self.paused = paused,
            Command::SetPack(pack) => self.pack = pack,
            Command::SetOutputDevice(pinned) => {
                if pinned != self.pinned {
                    self.pinned = pinned;
                    self.reopen();
                }
            }
            Command::Preview(key, edge) => match edge {
                PreviewEdge::Down => self.play(Strike::Down(key), Duration::ZERO),
                PreviewEdge::Up => self.play(Strike::Up(key), Duration::ZERO),
                PreviewEdge::Tap => {
                    self.play(Strike::Down(key), Duration::ZERO);
                    self.play(Strike::Up(key), PREVIEW_RELEASE_DELAY);
                }
            },
        }
    }

    /// Moves to the new default output when the user switches it, unless a
    /// device is pinned, and reopens a failed or missing output without
    /// waiting for a keystroke.
    fn check_output(&mut self) {
        let current = self.output.as_ref().and_then(|o| o.device.as_ref());
        if self.pinned.is_none()
            && let Some(current) = current
            && let Some(default) = default_device().and_then(|d| d.id().ok())
            && *current != default
        {
            self.output = None;
            self.last_open_attempt = None;
        }
        self.ensure_output();
    }

    fn reopen(&mut self) {
        self.output = None;
        self.last_open_attempt = None;
        self.ensure_output();
    }

    fn play(&mut self, strike: Strike, delay: Duration) {
        let Some(voice) = self.picker.pick(strike, &self.pack, &self.voice_settings) else { return };
        let voice = Voice { gain: voice.gain * self.volume, ..voice };
        if voice.gain <= 0.0 || !self.ensure_output() {
            return;
        }
        let (rate, mut data) = render(&voice, &self.pack);
        apply_output_gain(&mut data);
        let Some(output) = &self.output else { return };
        let source = SamplesBuffer::new(NonZero::new(2).unwrap(), NonZero::new(rate).unwrap(), data);
        if delay.is_zero() {
            output.sink.mixer().add(source);
        } else {
            output.sink.mixer().add(source.delay(delay));
        }
        self.voices_played += 1;
    }

    /// Opens the device on first use, and again after it fails, at most every
    /// few seconds so a missing device does not stall typing.
    fn ensure_output(&mut self) -> bool {
        if self.output.as_ref().is_some_and(|o| o.failed.load(Ordering::Acquire)) {
            self.output = None;
        }
        if self.output.is_some() {
            return true;
        }
        if self.last_open_attempt.is_some_and(|t| t.elapsed() < REOPEN_AFTER) {
            return false;
        }
        self.last_open_attempt = Some(Instant::now());
        let device = match &self.pinned {
            Some(id) => pinned_device(id),
            None => default_device(),
        };
        let Some(device) = device else {
            let message = if self.pinned.is_some() { NOT_CONNECTED } else { "no output device" };
            self.set_audio(AudioStatus::Unavailable { message: message.into() });
            return false;
        };
        let id = device.id().ok();
        let name = device.description().ok().map(|d| d.name().to_owned());
        let failed = Arc::new(AtomicBool::new(false));
        match open_output(device, Arc::clone(&failed)) {
            Ok((mut sink, buffer_frames)) => {
                sink.log_on_drop(false);
                let sample_rate = sink.config().sample_rate().get();
                self.set_audio(AudioStatus::Ready { device: name, sample_rate, buffer_frames });
                self.output = Some(Output { sink, failed, device: id });
                true
            }
            Err(message) => {
                self.set_audio(AudioStatus::Unavailable { message });
                false
            }
        }
    }

    fn set_audio(&self, audio: AudioStatus) {
        self.status.lock().unwrap_or_else(|e| e.into_inner()).audio = audio;
    }

    fn publish(&self) {
        let mut status = self.status.lock().unwrap_or_else(|e| e.into_inner());
        status.stats = self.tracker.stats();
        status.voices_played = self.voices_played;
    }
}

fn default_device() -> Option<Device> {
    cpal::default_host().default_output_device()
}

/// The device itself, never the default-output handle: on macOS a stream
/// opened through that handle keeps following the system default.
fn pinned_device(id: &str) -> Option<Device> {
    cpal::default_host().device_by_id(&id.parse::<DeviceId>().ok()?)
}

fn open_output(device: Device, failed: Arc<AtomicBool>) -> Result<(MixerDeviceSink, Option<u32>), String> {
    let on_error = move |_| failed.store(true, Ordering::Release);
    let builder = || {
        DeviceSinkBuilder::from_device(device.clone())
            .map(|b| b.with_error_callback(on_error.clone()))
            .map_err(|e| e.to_string())
    };
    if let Ok(sink) = builder()?.with_buffer_size(BufferSize::Fixed(LOW_LATENCY_FRAMES)).open_stream() {
        return Ok((sink, Some(LOW_LATENCY_FRAMES)));
    }
    builder()?.open_sink_or_fallback().map(|sink| (sink, None)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use serde_json::from_str;

    fn engine(pinned: Option<&str>) -> Engine {
        let pack = Soundpack::load_dir(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds/mx-blue")).unwrap();
        let status = Arc::new(Mutex::new(EngineStatus {
            audio: AudioStatus::Starting,
            stats: TrackerStats::default(),
            voices_played: 0,
        }));
        Engine::new(Arc::new(pack), 0.6, false, pinned.map(str::to_owned), status)
    }

    fn unavailable(engine: &Engine) -> Option<String> {
        match &engine.status.lock().unwrap().audio {
            AudioStatus::Unavailable { message } => Some(message.clone()),
            _ => None,
        }
    }

    fn missing_ids() -> [String; 2] {
        let missing = DeviceId::new(cpal::default_host().id(), "boardbeat-test-missing-device");
        [missing.to_string(), "not a device id".to_owned()]
    }

    #[test]
    fn a_missing_pinned_device_stays_unavailable_instead_of_falling_back() {
        for id in missing_ids() {
            let mut engine = engine(Some(&id));
            assert!(!engine.ensure_output(), "{id}");
            assert_eq!(unavailable(&engine).as_deref(), Some(NOT_CONNECTED), "{id}");
            engine.last_open_attempt = None;
            engine.check_output();
            assert!(engine.output.is_none(), "{id}");
            assert_eq!(unavailable(&engine).as_deref(), Some(NOT_CONNECTED), "{id}");
            assert_eq!(engine.pinned.as_deref(), Some(id.as_str()));
        }
    }

    #[test]
    fn changing_the_pick_reopens_without_waiting_for_the_retry_delay() {
        let [missing, garbage] = missing_ids();
        let mut engine = engine(Some(&missing));
        engine.ensure_output();
        let first_attempt = engine.last_open_attempt;
        engine.handle(Command::SetOutputDevice(Some(missing.clone())));
        assert_eq!(engine.last_open_attempt, first_attempt, "picking the same device again does not reopen");
        engine.handle(Command::SetOutputDevice(Some(garbage.clone())));
        assert_ne!(engine.last_open_attempt, first_attempt);
        assert_eq!(engine.pinned.as_deref(), Some(garbage.as_str()));
        assert_eq!(unavailable(&engine).as_deref(), Some(NOT_CONNECTED));
        engine.handle(Command::SetOutputDevice(None));
        assert_eq!(engine.pinned, None);
        assert_ne!(unavailable(&engine).as_deref(), Some(NOT_CONNECTED), "following the system opens the default");
    }

    #[test]
    fn preview_accepts_physical_key_codes_and_lowercase_edges() {
        assert_eq!(from_str::<PhysicalKey>(r#""ShiftRight""#).unwrap(), PhysicalKey::ShiftRight);
        assert!(matches!(from_str(r#""down""#), Ok(PreviewEdge::Down)));
        assert!(matches!(from_str(r#""up""#), Ok(PreviewEdge::Up)));
        assert!(matches!(from_str(r#""tap""#), Ok(PreviewEdge::Tap)));
        assert!(from_str::<PhysicalKey>(r#""modifier""#).is_err());
        assert!(from_str::<PreviewEdge>(r#""Tap""#).is_err());
    }
}
