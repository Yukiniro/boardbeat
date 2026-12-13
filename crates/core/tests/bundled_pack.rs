use std::path::Path;

use keysound_core::{PhysicalKey, SoundGroup, Soundpack, Strike, VoicePicker, VoiceSettings, render};

fn bundled() -> Soundpack {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sounds/mx-blue");
    Soundpack::load_dir(&dir).expect("bundled pack loads")
}

#[test]
fn every_group_has_press_and_release_takes() {
    let pack = bundled();
    for group in SoundGroup::ALL {
        let g = pack.group(group);
        assert!(!g.down.is_empty(), "{group:?} has no press takes");
        assert!(!g.up.is_empty(), "{group:?} has no release takes");
    }
}

#[test]
fn every_key_renders_a_short_audible_press_and_release() {
    let pack = bundled();
    let mut picker = VoicePicker::new(9);
    let settings = VoiceSettings::default();
    for &key in PhysicalKey::ALL {
        for strike in [Strike::Down(key), Strike::Up(key)] {
            let voice = picker.pick(strike, &pack, &settings).expect("voice");
            let (rate, data) = render(&voice, &pack);
            let seconds = data.len() as f32 / 2.0 / rate as f32;
            let peak = data.iter().fold(0.0_f32, |m, v| m.max(v.abs()));
            assert!(seconds > 0.02 && seconds < 0.6, "{strike:?} lasts {seconds}s");
            assert!(peak > 0.01 && peak < 1.0, "{strike:?} peak {peak}");
        }
    }
}

#[test]
fn takes_start_within_a_millisecond_of_the_strike() {
    let pack = bundled();
    for i in 0..pack.sample_count() {
        let s = pack.sample(i);
        let onset = s.frames.iter().position(|f| f[0].abs().max(f[1].abs()) > 0.004).unwrap();
        assert!(onset as f32 / s.sample_rate as f32 <= 0.001, "sample {i} onset {onset}");
    }
}
