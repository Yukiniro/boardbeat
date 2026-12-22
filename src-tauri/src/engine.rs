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
const AUTO_PAUSE_POLL: Duration = Duration::from_secs(1);

/// Something the engine watches for and pauses during, apart from the user's own pause.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AutoPause {
    /// Any app records from an input device.
    Mic,
    /// Another app plays to an output device.
    Media,
}

impl AutoPause {
    const ALL: [AutoPause; 2] = [AutoPause::Mic, AutoPause::Media];

    fn detect(self) -> Option<bool> {
        match self {
            AutoPause::Mic => crate::microphone::active(),
            AutoPause::Media => crate::media::active(),
        }
    }
}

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
    Preview(PhysicalKey, PreviewEdge, Option<Arc<Soundpack>>),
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
    /// Each auto-pause reads `Some(false)` while it is off. `None` means unknown, which pauses.
    pub mic_active: Option<bool>,
    pub media_active: Option<bool>,
    pub stats: TrackerStats,
    pub voices_played: u64,
}

impl EngineStatus {
    fn active(&self, source: AutoPause) -> Option<bool> {
        match source {
            AutoPause::Mic => self.mic_active,
            AutoPause::Media => self.media_active,
        }
    }

    fn set_active(&mut self, source: AutoPause, active: Option<bool>) {
        match source {
            AutoPause::Mic => self.mic_active = active,
            AutoPause::Media => self.media_active = active,
        }
    }
}

#[derive(Clone)]
pub struct EngineHandle {
    tx: Sender<Command>,
    status: Arc<Mutex<EngineStatus>>,
    monitor: Sender<(AutoPause, bool)>,
}

impl EngineHandle {
    pub fn send(&self, command: Command) {
        let _ = self.tx.send(command);
    }

    pub fn auto_pause(&self, source: AutoPause, enabled: bool) {
        let mut status = self.status.lock().unwrap();
        status.set_active(source, (!enabled).then_some(false));
        let _ = self.monitor.send((source, enabled));
    }

    pub fn sender(&self) -> Sender<Command> {
        self.tx.clone()
    }

    pub fn status(&self) -> EngineStatus {
        self.status.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// Polls every enabled source. A reading taken before the user turns a source
/// off is dropped, so it cannot overwrite the idle state the handle just set.
fn monitor_auto_pause(
    rx: Receiver<(AutoPause, bool)>,
    mut enabled: Vec<AutoPause>,
    status: Arc<Mutex<EngineStatus>>,
    detect: impl Fn(AutoPause) -> Option<bool>,
) {
    fn toggle(enabled: &mut Vec<AutoPause>, (source, on): (AutoPause, bool)) {
        enabled.retain(|&s| s != source);
        if on {
            enabled.push(source);
        }
    }
    loop {
        if enabled.is_empty() {
            let Ok(change) = rx.recv() else { return };
            toggle(&mut enabled, change);
            continue;
        }
        let readings: Vec<_> = enabled.iter().map(|&source| (source, detect(source))).collect();
        {
            let mut status = status.lock().unwrap();
            if let Ok(change) = rx.try_recv() {
                toggle(&mut enabled, change);
                continue;
            }
            for (source, active) in readings {
                status.set_active(source, active);
            }
        }
        match rx.recv_timeout(AUTO_PAUSE_POLL) {
            Ok(change) => toggle(&mut enabled, change),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

pub fn spawn(
    pack: Arc<Soundpack>,
    volume: f32,
    paused: bool,
    auto_pause: Vec<AutoPause>,
    output_device: Option<String>,
) -> EngineHandle {
    let (tx, rx) = mpsc::channel();
    let mut initial = EngineStatus {
        audio: AudioStatus::Starting,
        mic_active: None,
        media_active: None,
        stats: TrackerStats::default(),
        voices_played: 0,
    };
    for source in AutoPause::ALL {
        initial.set_active(source, (!auto_pause.contains(&source)).then_some(false));
    }
    let status = Arc::new(Mutex::new(initial));
    let (monitor, changes) = mpsc::channel();
    let monitor_status = Arc::clone(&status);
    std::thread::spawn(move || monitor_auto_pause(changes, auto_pause, monitor_status, AutoPause::detect));
    let thread_status = Arc::clone(&status);
    std::thread::Builder::new()
        .name("boardbeat-audio".into())
        .spawn(move || Engine::new(pack, volume, paused, output_device, thread_status).run(rx))
        .expect("spawn audio thread");
    EngineHandle { tx, status, monitor }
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

    /// The user's pause holds typing only. Every auto-pause holds previews too.
    fn can_play(&self, preview: bool) -> bool {
        let status = self.status.lock().unwrap();
        (preview || !self.paused) && AutoPause::ALL.into_iter().all(|source| status.active(source) == Some(false))
    }

    fn handle(&mut self, command: Command) {
        match command {
            Command::Input(event) => {
                if let Some(strike) = self.tracker.apply(event)
                    && self.can_play(false)
                {
                    self.play(strike, Duration::ZERO, None);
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
            Command::Preview(..) if !self.can_play(true) => {}
            Command::Preview(key, edge, pack) => match edge {
                PreviewEdge::Down => self.play(Strike::Down(key), Duration::ZERO, pack.as_deref()),
                PreviewEdge::Up => self.play(Strike::Up(key), Duration::ZERO, pack.as_deref()),
                PreviewEdge::Tap => {
                    self.play(Strike::Down(key), Duration::ZERO, pack.as_deref());
                    self.play(Strike::Up(key), PREVIEW_RELEASE_DELAY, pack.as_deref());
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

    fn render_strike(&mut self, strike: Strike, preview: Option<&Soundpack>) -> Option<(u32, Vec<f32>)> {
        let pack = preview.unwrap_or(&self.pack);
        let voice = self.picker.pick(strike, pack, &self.voice_settings)?;
        let voice = Voice { gain: voice.gain * self.volume, ..voice };
        let (rate, mut data) = render(&voice, pack);
        apply_output_gain(&mut data);
        Some((rate, data))
    }

    fn play(&mut self, strike: Strike, delay: Duration, preview: Option<&Soundpack>) {
        if self.volume <= 0.0 || !self.ensure_output() {
            return;
        }
        let Some((rate, data)) = self.render_strike(strike, preview) else { return };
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
        test_engine("mx-blue", pinned)
    }

    fn test_engine(id: &str, pinned: Option<&str>) -> Engine {
        let pack = Soundpack::load_dir(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds").join(id)).unwrap();
        let mut engine = Engine::new(Arc::new(pack), 0.6, false, pinned.map(str::to_owned), idle_status());
        engine.picker = VoicePicker::new(1);
        engine
    }

    fn idle_status() -> Arc<Mutex<EngineStatus>> {
        Arc::new(Mutex::new(EngineStatus {
            audio: AudioStatus::Starting,
            mic_active: Some(false),
            media_active: Some(false),
            stats: TrackerStats::default(),
            voices_played: 0,
        }))
    }

    fn wait_for(what: &str, ready: impl Fn() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !ready() {
            assert!(Instant::now() < deadline, "timed out waiting for {what}");
            std::thread::sleep(Duration::from_millis(5));
        }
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
    fn audition_uses_the_requested_samples_and_keeps_the_active_pack() {
        let mut blue = engine(None);
        let mut red = test_engine("mx-red", None);
        for strike in [Strike::Down(PhysicalKey::KeyA), Strike::Up(PhysicalKey::KeyA)] {
            let preview = blue.render_strike(strike, Some(&red.pack)).unwrap();
            let expected = red.render_strike(strike, None).unwrap();
            assert!(preview == expected);
            assert!(preview.1.iter().any(|x| x.abs() > 0.001));
            assert_eq!(blue.pack.info.id, "mx-blue");
        }
    }

    #[test]
    fn microphone_blocks_preview_and_typing_without_overwriting_manual_pause() {
        let mut engine = engine(None);
        let status = Arc::clone(&engine.status);
        assert!(engine.can_play(false));
        for active in [Some(true), None] {
            status.lock().unwrap().mic_active = active;
            assert!(!engine.can_play(false));
            assert!(!engine.can_play(true));
        }
        engine.handle(Command::SetPaused(true));
        status.lock().unwrap().mic_active = Some(false);
        assert!(!engine.can_play(false));
        assert!(engine.can_play(true));
        engine.handle(Command::SetPaused(false));
        assert!(engine.can_play(false));
    }

    #[test]
    fn any_auto_pause_that_is_not_idle_holds_preview_and_typing() {
        let mut engine = engine(None);
        let status = Arc::clone(&engine.status);
        for (mic, media) in [(Some(false), Some(true)), (Some(false), None), (Some(true), Some(false)), (None, None)] {
            {
                let mut status = status.lock().unwrap();
                (status.mic_active, status.media_active) = (mic, media);
            }
            assert!(!engine.can_play(false), "{mic:?} {media:?}");
            assert!(!engine.can_play(true), "{mic:?} {media:?}");
        }
        engine.handle(Command::SetPaused(true));
        {
            let mut status = status.lock().unwrap();
            (status.mic_active, status.media_active) = (Some(false), Some(false));
        }
        assert!(!engine.can_play(false));
        assert!(engine.can_play(true));
        engine.handle(Command::SetPaused(false));
        assert!(engine.can_play(false));
    }

    #[test]
    fn the_monitor_polls_enabled_sources_and_a_source_turned_off_is_idle_at_once() {
        let status = idle_status();
        let (monitor, changes) = mpsc::channel();
        let handle = EngineHandle { tx: mpsc::channel().0, status: Arc::clone(&status), monitor };
        let polled = Arc::new(Mutex::new(Vec::new()));
        let (log, thread_status) = (Arc::clone(&polled), Arc::clone(&status));
        std::thread::spawn(move || {
            monitor_auto_pause(changes, Vec::new(), thread_status, move |source| {
                log.lock().unwrap().push(source);
                Some(source == AutoPause::Media)
            })
        });
        let reading = |source| status.lock().unwrap().active(source);

        handle.auto_pause(AutoPause::Media, true);
        assert_ne!(reading(AutoPause::Media), Some(false), "unknown until the first reading");
        wait_for("media playing", || reading(AutoPause::Media) == Some(true));
        assert_eq!(reading(AutoPause::Mic), Some(false));
        assert!(polled.lock().unwrap().iter().all(|&source| source == AutoPause::Media));

        handle.auto_pause(AutoPause::Mic, true);
        wait_for("a mic reading", || polled.lock().unwrap().contains(&AutoPause::Mic));
        handle.auto_pause(AutoPause::Media, false);
        assert_eq!(reading(AutoPause::Media), Some(false));
        polled.lock().unwrap().clear();
        wait_for("two more polls", || polled.lock().unwrap().iter().filter(|&&s| s == AutoPause::Mic).count() >= 2);
        assert_eq!(reading(AutoPause::Media), Some(false));
        assert_eq!(reading(AutoPause::Mic), Some(false));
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
