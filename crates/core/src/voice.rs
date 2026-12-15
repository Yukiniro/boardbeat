use std::collections::HashMap;

use crate::{PhysicalKey, SoundGroup, Soundpack, Strike, key_pan};

/// How much each strike may differ from the recording.
#[derive(Clone, Copy, Debug)]
pub struct VoiceSettings {
    /// Scales the layout pan; 0 is mono, 1 puts the outermost keys hard left/right.
    pub pan_width: f32,
    /// Random loudness spread per strike, in decibels either side.
    pub gain_spread_db: f32,
    /// Random playback-rate spread per strike, as a fraction either side.
    pub rate_spread: f32,
    /// Fixed per-key detune, as a fraction either side, so each key keeps its own character.
    pub key_detune: f32,
    /// Release sounds play a little softer than presses.
    pub release_gain: f32,
}

impl Default for VoiceSettings {
    fn default() -> Self {
        VoiceSettings {
            pan_width: 0.5,
            gain_spread_db: 1.5,
            rate_spread: 0.02,
            key_detune: 0.012,
            release_gain: 0.85,
        }
    }
}

/// One sound to play: which sample, and how to shape it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Voice {
    pub sample: usize,
    pub gain: f32,
    pub rate: f32,
    pub pan: f32,
}

/// Chooses samples for strikes. Never repeats the previous take of the same
/// group and direction when the pack has more than one.
#[derive(Debug)]
pub struct VoicePicker {
    rng: Rng,
    last: HashMap<(SoundGroup, bool), usize>,
}

impl VoicePicker {
    pub fn new(seed: u64) -> VoicePicker {
        VoicePicker { rng: Rng(seed), last: HashMap::new() }
    }

    pub fn pick(&mut self, strike: Strike, pack: &Soundpack, settings: &VoiceSettings) -> Option<Voice> {
        let (key, is_down) = match strike {
            Strike::Down(key) => (key, true),
            Strike::Up(key) => (key, false),
        };
        let group = SoundGroup::of(key);
        let takes = pack.group(group);
        let takes = if is_down { &takes.down } else { &takes.up };
        if takes.is_empty() {
            return None;
        }
        let last = self.last.get(&(group, is_down)).copied();
        let mut slot = self.rng.below(takes.len());
        if takes.len() > 1 && Some(slot) == last {
            slot = (slot + 1 + self.rng.below(takes.len() - 1)) % takes.len();
        }
        self.last.insert((group, is_down), slot);

        let gain_db = self.rng.spread(settings.gain_spread_db);
        let direction_gain = if is_down { 1.0 } else { settings.release_gain };
        Some(Voice {
            sample: takes[slot],
            gain: 10_f32.powf(gain_db / 20.0) * direction_gain,
            rate: (1.0 + key_detune(key) * settings.key_detune) * (1.0 + self.rng.spread(settings.rate_spread)),
            pan: key_pan(key) * settings.pan_width,
        })
    }
}

/// A stable value in `[-1, 1]` per key.
fn key_detune(key: PhysicalKey) -> f32 {
    let index = PhysicalKey::ALL.iter().position(|&k| k == key).unwrap_or(0) as u64;
    let hash = index.wrapping_add(1).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 40;
    (hash % 2001) as f32 / 1000.0 - 1.0
}

/// Renders a voice into interleaved stereo frames at the sample's own rate.
/// Rate changes resample by linear interpolation; pan is a balance control
/// that only ever attenuates, so a centered voice is untouched.
pub fn render(voice: &Voice, pack: &Soundpack) -> (u32, Vec<f32>) {
    let sample = pack.sample(voice.sample);
    let src = &sample.frames;
    let left = voice.gain * if voice.pan > 0.0 { 1.0 - voice.pan } else { 1.0 };
    let right = voice.gain * if voice.pan < 0.0 { 1.0 + voice.pan } else { 1.0 };
    let len = ((src.len() as f32) / voice.rate).floor() as usize;
    let mut out = Vec::with_capacity(len * 2);
    for i in 0..len {
        let pos = i as f32 * voice.rate;
        let base = pos as usize;
        let frac = pos - base as f32;
        let a = src[base.min(src.len() - 1)];
        let b = src[(base + 1).min(src.len() - 1)];
        out.push((a[0] + (b[0] - a[0]) * frac) * left);
        out.push((a[1] + (b[1] - a[1]) * frac) * right);
    }
    (sample.sample_rate, out)
}

/// Gain applied after the linear volume control. The leveled samples sit near
/// −32 LUFS so packs match; this makes playback louder without moving that target.
pub const OUTPUT_GAIN_DB: f32 = 3.0;

/// Per-voice sample-peak ceiling after `OUTPUT_GAIN_DB` (−1.5 dBFS).
const PEAK_CEILING: f32 = 0.84139514;

/// Multiplies a rendered voice by [`OUTPUT_GAIN_DB`], then bends anything above
/// half the ceiling toward the ceiling so a transient cannot reach full scale.
/// The bend is linear through the knee, so the body of a click is a plain gain change.
pub fn apply_output_gain(frames: &mut [f32]) {
    let makeup = 10_f32.powf(OUTPUT_GAIN_DB / 20.0);
    let knee = PEAK_CEILING * 0.5;
    let span = PEAK_CEILING - knee;
    for sample in frames {
        let scaled = *sample * makeup;
        let magnitude = scaled.abs();
        if magnitude <= knee {
            *sample = scaled;
            continue;
        }
        let over = magnitude - knee;
        let shaped = knee + span * (1.0 - (-over / span).exp());
        *sample = shaped.copysign(scaled);
    }
}

/// SplitMix64: tiny, seedable, good enough for picking takes.
#[derive(Debug)]
struct Rng(u64);

impl Rng {
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn unit(&mut self) -> f32 {
        (self.next_u64() >> 40) as f32 / (1_u64 << 24) as f32
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next_u64() % n as u64) as usize
    }

    fn spread(&mut self, width: f32) -> f32 {
        (self.unit() * 2.0 - 1.0) * width
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PhysicalKey::*;

    fn test_pack() -> Soundpack {
        let manifest = r#"{"formatVersion":1,"id":"t","name":"T","author":"a","license":"CC0",
            "groups":{"default":{"down":["d1.wav","d2.wav","d3.wav"],"up":["u1.wav"]},
                      "space":{"down":["s1.wav"]}}}"#;
        Soundpack::from_manifest(manifest, |_| {
            let mut out = std::io::Cursor::new(Vec::new());
            let spec = hound::WavSpec {
                channels: 2,
                sample_rate: 48_000,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            };
            let mut w = hound::WavWriter::new(&mut out, spec).unwrap();
            for i in 0..100 {
                w.write_sample(((i % 10) * 1000) as i16 + 100).unwrap();
                w.write_sample(((i % 10) * 1000) as i16 + 100).unwrap();
            }
            w.finalize().unwrap();
            Ok(out.into_inner())
        })
        .unwrap()
    }

    #[test]
    fn never_repeats_the_previous_take_back_to_back() {
        let pack = test_pack();
        let mut picker = VoicePicker::new(7);
        let settings = VoiceSettings::default();
        let mut prev = None;
        for _ in 0..200 {
            let v = picker.pick(Strike::Down(KeyA), &pack, &settings).unwrap();
            assert_ne!(Some(v.sample), prev);
            prev = Some(v.sample);
        }
    }

    #[test]
    fn variation_stays_within_configured_bounds() {
        let pack = test_pack();
        let mut picker = VoicePicker::new(1);
        let s = VoiceSettings::default();
        let max_gain = 10_f32.powf(s.gain_spread_db / 20.0) + 1e-4;
        let max_rate = (1.0 + s.key_detune) * (1.0 + s.rate_spread) + 1e-4;
        for &key in PhysicalKey::ALL {
            let v = picker.pick(Strike::Down(key), &pack, &s).unwrap();
            assert!(v.gain > 0.0 && v.gain <= max_gain, "{key} gain {}", v.gain);
            assert!(v.rate >= 1.0 / max_rate && v.rate <= max_rate, "{key} rate {}", v.rate);
            assert!(v.pan.abs() <= s.pan_width);
        }
    }

    #[test]
    fn group_without_release_takes_is_silent_on_release() {
        let pack = test_pack();
        let mut picker = VoicePicker::new(3);
        let s = VoiceSettings::default();
        assert!(picker.pick(Strike::Up(Space), &pack, &s).is_none());
        assert!(picker.pick(Strike::Up(KeyA), &pack, &s).is_some());
    }

    #[test]
    fn pan_attenuates_the_far_channel_only() {
        let pack = test_pack();
        let voice = Voice { sample: 0, gain: 1.0, rate: 1.0, pan: 0.5 };
        let (rate, data) = render(&voice, &pack);
        assert_eq!(rate, 48_000);
        let (l, r) = (data[2], data[3]);
        assert!((l - r * 0.5).abs() < 1e-6, "l={l} r={r}");
    }

    #[test]
    fn faster_rate_shortens_the_voice() {
        let pack = test_pack();
        let normal = render(&Voice { sample: 0, gain: 1.0, rate: 1.0, pan: 0.0 }, &pack).1;
        let fast = render(&Voice { sample: 0, gain: 1.0, rate: 1.25, pan: 0.0 }, &pack).1;
        assert_eq!(fast.len(), normal.len() * 4 / 5);
    }

    #[test]
    fn output_gain_raises_the_body_and_holds_the_ceiling() {
        let makeup = 10_f32.powf(OUTPUT_GAIN_DB / 20.0);
        let mut quiet = [0.05, -0.05];
        apply_output_gain(&mut quiet);
        assert!((quiet[0] - 0.05 * makeup).abs() < 1e-5, "{}", quiet[0]);
        assert!((quiet[1] + 0.05 * makeup).abs() < 1e-5, "{}", quiet[1]);

        let mut hot = [0.9, -0.9];
        apply_output_gain(&mut hot);
        assert!(hot[0] > PEAK_CEILING * 0.5 && hot[0] <= PEAK_CEILING, "{}", hot[0]);
        assert!(hot[1] < -PEAK_CEILING * 0.5 && hot[1] >= -PEAK_CEILING, "{}", hot[1]);
    }
}
