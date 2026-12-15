use std::path::Path;

use boardbeat_core::{PhysicalKey, SoundGroup, Soundpack, Strike, VoicePicker, VoiceSettings, render};

fn bundled() -> Vec<Soundpack> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sounds");
    let mut packs: Vec<Soundpack> = std::fs::read_dir(&root)
        .expect("sounds directory")
        .map(|entry| entry.expect("entry").path())
        .filter(|dir| dir.join("pack.json").is_file())
        .map(|dir| Soundpack::load_dir(&dir).unwrap_or_else(|e| panic!("{}: {e}", dir.display())))
        .collect();
    packs.sort_by(|a, b| a.info.id.cmp(&b.info.id));
    assert!(packs.len() >= 8, "expected the eight bundled packs");
    packs
}

#[test]
fn every_group_has_press_and_release_takes() {
    for pack in bundled() {
        for group in SoundGroup::ALL {
            let g = pack.group(group);
            assert!(!g.down.is_empty(), "{}: {group:?} has no press takes", pack.info.id);
            assert!(!g.up.is_empty(), "{}: {group:?} has no release takes", pack.info.id);
        }
    }
}

#[test]
fn every_key_renders_a_short_audible_press_and_release() {
    let settings = VoiceSettings::default();
    for pack in bundled() {
        let mut picker = VoicePicker::new(9);
        for &key in PhysicalKey::ALL {
            for strike in [Strike::Down(key), Strike::Up(key)] {
                let voice = picker.pick(strike, &pack, &settings).expect("voice");
                let (rate, data) = render(&voice, &pack);
                let seconds = data.len() as f32 / 2.0 / rate as f32;
                let peak = data.iter().fold(0.0_f32, |m, v| m.max(v.abs()));
                assert!(seconds > 0.02 && seconds < 0.6, "{}: {strike:?} lasts {seconds}s", pack.info.id);
                assert!(peak > 0.01 && peak < 1.0, "{}: {strike:?} peak {peak}", pack.info.id);
            }
        }
    }
}

#[test]
fn takes_start_within_a_millisecond_of_the_strike() {
    for pack in bundled() {
        for i in 0..pack.sample_count() {
            let s = pack.sample(i);
            let onset = s.frames.iter().position(|f| f[0].abs().max(f[1].abs()) > 0.004).unwrap();
            assert!(onset as f32 / s.sample_rate as f32 <= 0.001, "{}: sample {i} onset {onset}", pack.info.id);
        }
    }
}

#[test]
fn packs_have_unique_ids_and_descriptions() {
    let packs = bundled();
    let ids: std::collections::BTreeSet<_> = packs.iter().map(|p| p.info.id.as_str()).collect();
    assert_eq!(ids.len(), packs.len());
    assert!(packs.iter().all(|p| p.info.description.is_some()));
}
