//! Offline end-to-end check: scripted typing -> KeyTracker -> VoicePicker ->
//! render -> mix -> WAV, with a report on peaks and clipping.
//!
//! cargo run -p boardbeat-core --example render -- sounds/mx-blue out/typing.wav

use std::path::PathBuf;

use boardbeat_core::PhysicalKey::{self, *};
use boardbeat_core::{InputEvent, KeyTracker, Soundpack, VoicePicker, VoiceSettings, render};

/// Pack-alignment level, before the audio thread's output gain.
const MASTER_GAIN: f32 = 0.6;

struct Script {
    events: Vec<(f32, InputEvent)>,
    now: f32,
    seed: u64,
}

impl Script {
    fn jitter(&mut self, lo: f32, hi: f32) -> f32 {
        self.seed = self.seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        lo + (hi - lo) * ((self.seed >> 40) as f32 / (1_u64 << 24) as f32)
    }

    fn at(&mut self, offset: f32, event: InputEvent) {
        self.events.push((self.now + offset, event));
    }

    fn tap(&mut self, key: PhysicalKey) {
        let hold = self.jitter(0.055, 0.11);
        self.at(0.0, InputEvent::Down { key, repeat: false });
        self.at(hold, InputEvent::Up { key });
        self.now += self.jitter(0.09, 0.19);
    }

    fn chord(&mut self, modifier: PhysicalKey, key: PhysicalKey) {
        self.at(0.0, InputEvent::Down { key: modifier, repeat: false });
        self.at(0.07, InputEvent::Down { key, repeat: false });
        self.at(0.15, InputEvent::Up { key });
        self.at(0.21, InputEvent::Up { key: modifier });
        self.now += 0.35;
    }

    fn hold_with_repeats(&mut self, key: PhysicalKey, seconds: f32) {
        self.at(0.0, InputEvent::Down { key, repeat: false });
        let mut t = 0.5;
        while t < seconds {
            self.at(t, InputEvent::Down { key, repeat: true });
            t += 0.033;
        }
        self.at(seconds, InputEvent::Up { key });
        self.now += seconds + 0.3;
    }

    fn text(&mut self, text: &str) {
        for c in text.chars() {
            match char_key(c) {
                Some((key, false)) => self.tap(key),
                Some((key, true)) => self.chord(ShiftLeft, key),
                None => {}
            }
        }
    }
}

fn char_key(c: char) -> Option<(PhysicalKey, bool)> {
    let lower = c.to_ascii_lowercase();
    let key = match lower {
        'a'..='z' => PhysicalKey::from_code(&format!("Key{}", lower.to_ascii_uppercase()))?,
        '0'..='9' => PhysicalKey::from_code(&format!("Digit{lower}"))?,
        ' ' => Space,
        ',' => Comma,
        '.' => Period,
        '\n' => Enter,
        _ => return None,
    };
    Some((key, c.is_ascii_uppercase()))
}

fn main() {
    let mut args = std::env::args().skip(1);
    let pack_dir = PathBuf::from(args.next().unwrap_or_else(|| "sounds/mx-blue".into()));
    let out_path = PathBuf::from(args.next().unwrap_or_else(|| "out/typing.wav".into()));
    let pack = Soundpack::load_dir(&pack_dir).unwrap_or_else(|e| panic!("{}: {e}", pack_dir.display()));

    let mut s = Script { events: Vec::new(), now: 0.3, seed: 42 };
    s.text("Hello mechanical keyboard, ");
    s.text("this is a quick typing test.\n");
    s.hold_with_repeats(KeyJ, 1.5);
    s.chord(MetaLeft, KeyS);
    s.chord(ShiftRight, KeyA);
    for _ in 0..6 {
        s.tap(Backspace);
    }
    s.tap(Numpad1);
    s.tap(NumpadEnter);
    for _ in 0..12 {
        s.events.push((s.now, InputEvent::Down { key: KeyF, repeat: false }));
        s.events.push((s.now + 0.03, InputEvent::Up { key: KeyF }));
        s.now += 0.045;
    }
    s.now += 0.2;
    s.text("Done.\n");
    s.events.sort_by(|a, b| a.0.total_cmp(&b.0));

    let rate = pack.sample(0).sample_rate;
    let total = ((s.now + 0.5) * rate as f32) as usize;
    let mut mix = vec![0.0_f32; total * 2];
    let mut tracker = KeyTracker::default();
    let mut picker = VoicePicker::new(1);
    let settings = VoiceSettings::default();
    let mut voices = 0;
    for &(t, event) in &s.events {
        let Some(strike) = tracker.apply(event) else { continue };
        let Some(voice) = picker.pick(strike, &pack, &settings) else { continue };
        let (voice_rate, data) = render(&voice, &pack);
        assert_eq!(voice_rate, rate, "pack mixes sample rates");
        let start = (t * rate as f32) as usize * 2;
        for (i, v) in data.iter().enumerate() {
            if let Some(slot) = mix.get_mut(start + i) {
                *slot += v * MASTER_GAIN;
            }
        }
        voices += 1;
    }

    let peak = mix.iter().fold(0.0_f32, |m, v| m.max(v.abs()));
    let clipped = mix.iter().filter(|v| v.abs() >= 1.0).count();
    std::fs::create_dir_all(out_path.parent().unwrap_or(&PathBuf::from("."))).unwrap();
    let spec = hound::WavSpec { channels: 2, sample_rate: rate, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut w = hound::WavWriter::create(&out_path, spec).unwrap();
    for v in &mix {
        w.write_sample((v.clamp(-1.0, 1.0) * i16::MAX as f32) as i16).unwrap();
    }
    w.finalize().unwrap();

    let stats = tracker.stats();
    println!("pack            {} ({} samples)", pack.info.name, pack.sample_count());
    println!("input events    {}", s.events.len());
    println!("voices played   {voices}");
    println!("tracker         {stats:?}");
    println!("peak            {peak:.3} ({:.1} dBFS)", 20.0 * peak.log10());
    println!("clipped samples {clipped}");
    println!("wrote           {} ({:.1}s)", out_path.display(), total as f32 / rate as f32);
}
