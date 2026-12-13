//! The audio thread: owns key state, sample choice and the output device, so
//! the input callback only ever pushes onto a channel.

use std::num::NonZero;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use keysound_core::{
    InputEvent, KeyTracker, PhysicalKey, SoundGroup, Soundpack, Strike, TrackerStats, Voice, VoicePicker,
    VoiceSettings, render,
};
use rodio::buffer::SamplesBuffer;
use rodio::cpal::BufferSize;
use rodio::{DeviceSinkBuilder, MixerDeviceSink, Source};
use serde::Serialize;

/// Small enough that a press is heard with the keystroke; the device may refuse it.
const LOW_LATENCY_FRAMES: u32 = 256;
const REOPEN_AFTER: Duration = Duration::from_secs(3);
const PREVIEW_RELEASE_DELAY: Duration = Duration::from_millis(95);

pub enum Command {
    Input(InputEvent),
    SetVolume(f32),
    SetPaused(bool),
    Preview(SoundGroup),
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum AudioStatus {
    Starting,
    #[serde(rename_all = "camelCase")]
    Ready { sample_rate: u32, buffer_frames: Option<u32> },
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

pub fn spawn(pack: Arc<Soundpack>, volume: f32, paused: bool) -> EngineHandle {
    let (tx, rx) = mpsc::channel();
    let status = Arc::new(Mutex::new(EngineStatus {
        audio: AudioStatus::Starting,
        stats: TrackerStats::default(),
        voices_played: 0,
    }));
    let thread_status = Arc::clone(&status);
    std::thread::Builder::new()
        .name("keysound-audio".into())
        .spawn(move || Engine::new(pack, volume, paused, thread_status).run(rx))
        .expect("spawn audio thread");
    EngineHandle { tx, status }
}

struct Output {
    sink: MixerDeviceSink,
    failed: Arc<AtomicBool>,
}

struct Engine {
    pack: Arc<Soundpack>,
    tracker: KeyTracker,
    picker: VoicePicker,
    voice_settings: VoiceSettings,
    volume: f32,
    paused: bool,
    output: Option<Output>,
    last_open_attempt: Option<Instant>,
    voices_played: u64,
    status: Arc<Mutex<EngineStatus>>,
}

impl Engine {
    fn new(pack: Arc<Soundpack>, volume: f32, paused: bool, status: Arc<Mutex<EngineStatus>>) -> Engine {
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
            output: None,
            last_open_attempt: None,
            voices_played: 0,
            status,
        }
    }

    fn run(mut self, rx: Receiver<Command>) {
        self.ensure_output();
        self.publish();
        while let Ok(command) = rx.recv() {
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
                Command::Preview(group) => {
                    let key = preview_key(group);
                    self.play(Strike::Down(key), Duration::ZERO);
                    self.play(Strike::Up(key), PREVIEW_RELEASE_DELAY);
                }
            }
            self.publish();
        }
    }

    fn play(&mut self, strike: Strike, delay: Duration) {
        let Some(voice) = self.picker.pick(strike, &self.pack, &self.voice_settings) else { return };
        let voice = Voice { gain: voice.gain * self.volume, ..voice };
        if voice.gain <= 0.0 || !self.ensure_output() {
            return;
        }
        let (rate, data) = render(&voice, &self.pack);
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
        let failed = Arc::new(AtomicBool::new(false));
        match open_output(Arc::clone(&failed)) {
            Ok((mut sink, buffer_frames)) => {
                sink.log_on_drop(false);
                let sample_rate = sink.config().sample_rate().get();
                self.set_audio(AudioStatus::Ready { sample_rate, buffer_frames });
                self.output = Some(Output { sink, failed });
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

fn open_output(failed: Arc<AtomicBool>) -> Result<(MixerDeviceSink, Option<u32>), String> {
    let on_error = move |_| failed.store(true, Ordering::Release);
    let builder = || {
        DeviceSinkBuilder::from_default_device()
            .map(|b| b.with_error_callback(on_error.clone()))
            .map_err(|e| e.to_string())
    };
    if let Ok(sink) = builder()?.with_buffer_size(BufferSize::Fixed(LOW_LATENCY_FRAMES)).open_stream() {
        return Ok((sink, Some(LOW_LATENCY_FRAMES)));
    }
    builder()?.open_sink_or_fallback().map(|sink| (sink, None)).map_err(|e| e.to_string())
}

fn preview_key(group: SoundGroup) -> PhysicalKey {
    match group {
        SoundGroup::Default => PhysicalKey::KeyG,
        SoundGroup::Space => PhysicalKey::Space,
        SoundGroup::Enter => PhysicalKey::Enter,
        SoundGroup::Backspace => PhysicalKey::Backspace,
        SoundGroup::Modifier => PhysicalKey::ShiftLeft,
    }
}
