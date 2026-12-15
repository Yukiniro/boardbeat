//! Exhaustive check of the strike policy on the real `KeyTracker` and Windows
//! `KeyState`. The promised transitions live in `policy_tracker`,
//! `policy_on_record`, and `policy_reconcile`. The story tests below state the
//! same promises as literal step sequences, so editing a policy function to
//! match a broken implementation still fails a story.
//!
//! See `.cursor/skills/verify-strike-policy/SKILL.md`.

use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, Instant};

use boardbeat_core::PhysicalKey::{
    AltLeft, AltRight, ArrowLeft, ArrowUp, ControlLeft, ControlRight, Enter, KeyA, KeyB, KeyE,
    KeyH, KeyQ, KeyT, KeyZ, MetaLeft, Numpad4, Numpad8, NumpadEnter, ShiftLeft, ShiftRight, Space,
};
use boardbeat_core::{InputEvent, KeyTracker, PhysicalKey, Strike};

use super::{
    Held, HookRecord, KeyState, LLKHF_EXTENDED, LLKHF_INJECTED, RECONCILE_GRACE, physical_key,
};

/// The grace the product promises, not a read of the private constant.
/// `grace_constant_is_500ms` ties the two together.
const PROMISED_GRACE: Duration = Duration::from_millis(500);

/// Flag bits the hook struct can carry that must not, by themselves, change
/// whether a real key sounds. `LLKHF_ALTDOWN` is 0x20. The top bit stands in
/// for every bit the matcher does not name.
const LLKHF_ALTDOWN: u32 = 0x20;
const UNNAMED_FLAG_BIT: u32 = 0x8000_0000;

#[derive(Clone)]
struct ExpectHeld {
    vk: u32,
    since: Instant,
}

fn vk_for(key: PhysicalKey) -> u32 {
    PhysicalKey::ALL
        .iter()
        .position(|&candidate| candidate == key)
        .expect("key is in ALL") as u32
        + 1
}

fn clock() -> Instant {
    // Far enough from the `Instant` epoch that subtracting the grace cannot underflow.
    Instant::now() + Duration::from_secs(5)
}

fn record(scan: u32, flags: u32, up: bool) -> HookRecord {
    HookRecord {
        vk: 0xBEEF,
        scan,
        flags,
        up,
    }
}

/// One press sound for a non-repeat down, even if we still thought the key was
/// held. No sound for auto-repeat, but the key is held afterwards so a later
/// real release can play. A real up sounds only when the key was held. A
/// repair and a reset are silent; a reset lets go of every key.
fn policy_tracker(held: &mut BTreeSet<PhysicalKey>, event: InputEvent) -> Option<Strike> {
    match event {
        InputEvent::Down { key, repeat: true } => {
            held.insert(key);
            None
        }
        InputEvent::Down { key, repeat: false } => {
            held.insert(key);
            Some(Strike::Down(key))
        }
        InputEvent::Up { key } => held.remove(&key).then_some(Strike::Up(key)),
        InputEvent::Release { key } => {
            held.remove(&key);
            None
        }
        InputEvent::Reset => {
            held.clear();
            None
        }
    }
}

/// Injected records and scan codes above 0xFF (AltGr's fake left Ctrl is
/// 0x21D) change nothing. Any other record follows `physical_key`. A down of
/// a key already held is a repeat and does not refresh `vk` or `since`. An up
/// always reports `Up` and forgets the key, whether or not it was held.
fn policy_on_record(
    held: &mut BTreeMap<PhysicalKey, ExpectHeld>,
    record: HookRecord,
    now: Instant,
) -> Option<InputEvent> {
    if record.flags & LLKHF_INJECTED != 0 || record.scan > 0xFF {
        return None;
    }
    let key = physical_key(record.scan, record.flags & LLKHF_EXTENDED != 0)?;
    if record.up {
        held.remove(&key);
        return Some(InputEvent::Up { key });
    }
    let repeat = held.contains_key(&key);
    if !repeat {
        held.insert(
            key,
            ExpectHeld {
                vk: record.vk,
                since: now,
            },
        );
    }
    Some(InputEvent::Down { key, repeat })
}

/// A held key is forgotten, silently, only once it has been held for at least
/// 500ms and `is_down` of its stored virtual key is false. Younger keys stay,
/// with the same `vk` and `since`.
fn policy_reconcile(
    held: &mut BTreeMap<PhysicalKey, ExpectHeld>,
    now: Instant,
    is_down: impl Fn(u32) -> bool,
) -> BTreeSet<PhysicalKey> {
    let stale: Vec<PhysicalKey> = held
        .iter()
        .filter(|(_, row)| now.duration_since(row.since) >= PROMISED_GRACE && !is_down(row.vk))
        .map(|(&key, _)| key)
        .collect();
    for key in &stale {
        held.remove(key);
    }
    stale.into_iter().collect()
}

fn prime_tracker(keys: &BTreeSet<PhysicalKey>) -> KeyTracker {
    let mut tracker = KeyTracker::default();
    for &key in keys {
        let strike = tracker.apply(InputEvent::Down { key, repeat: false });
        assert_eq!(
            strike,
            Some(Strike::Down(key)),
            "setup down of {key} did not play"
        );
    }
    tracker
}

fn hold(map: &mut BTreeMap<PhysicalKey, ExpectHeld>, key: PhysicalKey, since: Instant) {
    map.insert(
        key,
        ExpectHeld {
            vk: vk_for(key),
            since,
        },
    );
}

fn state_from(map: &BTreeMap<PhysicalKey, ExpectHeld>) -> KeyState {
    let mut state = KeyState::default();
    for (&key, row) in map {
        state.held.insert(
            key,
            Held {
                vk: row.vk,
                since: row.since,
            },
        );
    }
    state
}

#[track_caller]
fn assert_same_keys(tracker: &KeyTracker, keys: &BTreeSet<PhysicalKey>, situation: &str) {
    let got: BTreeSet<PhysicalKey> = tracker.held().collect();
    assert_eq!(got, *keys, "{situation}");
}

#[track_caller]
fn assert_same_map(state: &KeyState, expect: &BTreeMap<PhysicalKey, ExpectHeld>, situation: &str) {
    let actual: Vec<_> = state
        .held
        .iter()
        .map(|(&key, row)| (key, row.vk, row.since))
        .collect();
    let wanted: Vec<_> = expect
        .iter()
        .map(|(&key, row)| (key, row.vk, row.since))
        .collect();
    assert_eq!(actual, wanted, "{situation}");
}

fn describe_keys(keys: &BTreeSet<PhysicalKey>) -> String {
    if keys.len() > 8 {
        format!("{} keys", keys.len())
    } else {
        format!("{keys:?}")
    }
}

#[track_caller]
fn assert_tracker_step(before: &BTreeSet<PhysicalKey>, event: InputEvent, label: &str) {
    let situation = format!(
        "{label}; held before {}; event {event:?}",
        describe_keys(before)
    );
    let mut tracker = prime_tracker(before);
    let got = tracker.apply(event);
    let mut expect_held = before.clone();
    let expect = policy_tracker(&mut expect_held, event);
    assert_eq!(got, expect, "{situation}");
    assert_same_keys(&tracker, &expect_held, &situation);
}

fn events_for(keys: &[PhysicalKey]) -> Vec<InputEvent> {
    let mut events = vec![InputEvent::Reset];
    for &key in keys {
        events.push(InputEvent::Down { key, repeat: false });
        events.push(InputEvent::Down { key, repeat: true });
        events.push(InputEvent::Up { key });
        events.push(InputEvent::Release { key });
    }
    events
}

fn subset(keys: &[PhysicalKey], mask: u32) -> BTreeSet<PhysicalKey> {
    keys.iter()
        .enumerate()
        .filter(|(index, _)| mask & (1 << index) != 0)
        .map(|(_, &key)| key)
        .collect()
}

#[track_caller]
fn assert_record_step(
    before: &BTreeMap<PhysicalKey, ExpectHeld>,
    hook: HookRecord,
    now: Instant,
    label: &str,
) {
    let situation = format!("{label}; {} keys held; hook {hook:?}", before.len());
    let mut state = state_from(before);
    let tracker_keys: BTreeSet<PhysicalKey> = before.keys().copied().collect();
    let mut tracker = prime_tracker(&tracker_keys);

    let mut expect_map = BTreeMap::new();
    for (&key, row) in before {
        expect_map.insert(
            key,
            ExpectHeld {
                vk: row.vk,
                since: row.since,
            },
        );
    }
    let expect_event = policy_on_record(&mut expect_map, hook, now);
    let mut expect_held = tracker_keys;
    let expect_strike = expect_event.and_then(|event| policy_tracker(&mut expect_held, event));

    let got_event = state.on_record(hook, now);
    let got_strike = got_event.and_then(|event| tracker.apply(event));

    assert_eq!(got_event, expect_event, "{situation}");
    assert_eq!(got_strike, expect_strike, "{situation}");
    assert_same_map(&state, &expect_map, &situation);
    assert_same_keys(&tracker, &expect_held, &situation);
}

#[track_caller]
fn assert_reconcile_step(
    before: &BTreeMap<PhysicalKey, ExpectHeld>,
    now: Instant,
    is_down: impl Fn(u32) -> bool,
    label: &str,
) {
    let situation = format!("{label}; {} keys held", before.len());
    let mut state = state_from(before);
    let tracker_keys: BTreeSet<PhysicalKey> = before.keys().copied().collect();
    let mut tracker = prime_tracker(&tracker_keys);

    let mut expect_map = BTreeMap::new();
    for (&key, row) in before {
        expect_map.insert(
            key,
            ExpectHeld {
                vk: row.vk,
                since: row.since,
            },
        );
    }
    let expect_released = policy_reconcile(&mut expect_map, now, &is_down);

    let events = state.reconcile(now, &is_down);
    let mut got_released = BTreeSet::new();
    for event in events {
        let InputEvent::Release { key } = event else {
            panic!("{situation}: reconcile emitted {event:?}, which is not a silent repair");
        };
        assert!(
            got_released.insert(key),
            "{situation}: {key} repaired twice"
        );
        let strike = tracker.apply(event);
        assert_eq!(
            strike, None,
            "{situation}: repair of {key} played {strike:?}"
        );
    }
    assert_eq!(got_released, expect_released, "{situation}");
    assert_same_map(&state, &expect_map, &situation);
    let expect_held: BTreeSet<PhysicalKey> = expect_map.keys().copied().collect();
    assert_same_keys(&tracker, &expect_held, &situation);
}

fn flag_patterns() -> [u32; 8] {
    [
        0,
        LLKHF_EXTENDED,
        LLKHF_INJECTED,
        LLKHF_EXTENDED | LLKHF_INJECTED,
        LLKHF_ALTDOWN,
        LLKHF_EXTENDED | LLKHF_ALTDOWN,
        UNNAMED_FLAG_BIT,
        LLKHF_EXTENDED | UNNAMED_FLAG_BIT,
    ]
}

fn mapped_keys() -> Vec<PhysicalKey> {
    let mut keys = Vec::new();
    for scan in 0..=0xFFu32 {
        for extended in [false, true] {
            if let Some(key) = physical_key(scan, extended)
                && !keys.contains(&key)
            {
                keys.push(key);
            }
        }
    }
    keys
}

#[test]
fn grace_constant_is_500ms() {
    assert_eq!(
        RECONCILE_GRACE, PROMISED_GRACE,
        "KeyState's reconcile grace changed; the strike policy promises 500ms"
    );
}

#[test]
fn fresh_press_after_a_lost_release_still_plays() {
    let mut tracker = KeyTracker::default();
    assert_eq!(
        tracker.apply(InputEvent::Down {
            key: KeyQ,
            repeat: false
        }),
        Some(Strike::Down(KeyQ))
    );
    assert_eq!(
        tracker.apply(InputEvent::Down {
            key: KeyQ,
            repeat: false
        }),
        Some(Strike::Down(KeyQ)),
        "a non-repeat down must play again when the release was lost"
    );
    assert_eq!(
        tracker.apply(InputEvent::Up { key: KeyQ }),
        Some(Strike::Up(KeyQ))
    );
    assert_eq!(tracker.held().count(), 0);
}

#[test]
fn repeat_without_a_press_is_silent_but_the_release_plays() {
    let mut tracker = KeyTracker::default();
    assert_eq!(
        tracker.apply(InputEvent::Down {
            key: KeyZ,
            repeat: true
        }),
        None,
        "auto-repeat must not play"
    );
    assert_eq!(
        tracker.held().collect::<Vec<_>>(),
        vec![KeyZ],
        "a repeat still counts as held"
    );
    assert_eq!(
        tracker.apply(InputEvent::Up { key: KeyZ }),
        Some(Strike::Up(KeyZ)),
        "the real release must play"
    );
}

#[test]
fn repair_and_reset_are_silent() {
    let mut tracker = KeyTracker::default();
    assert_eq!(
        tracker.apply(InputEvent::Down {
            key: KeyA,
            repeat: false
        }),
        Some(Strike::Down(KeyA))
    );
    assert_eq!(
        tracker.apply(InputEvent::Down {
            key: KeyB,
            repeat: false
        }),
        Some(Strike::Down(KeyB))
    );
    assert_eq!(
        tracker.apply(InputEvent::Release { key: KeyA }),
        None,
        "a reconcile release must not play"
    );
    assert_eq!(tracker.held().collect::<Vec<_>>(), vec![KeyB]);
    assert_eq!(
        tracker.apply(InputEvent::Up { key: KeyA }),
        None,
        "the late up after a repair must not play"
    );
    assert_eq!(
        tracker.apply(InputEvent::Reset),
        None,
        "a reset must not play"
    );
    assert_eq!(tracker.held().count(), 0, "a reset lets go of every key");
    assert_eq!(
        tracker.apply(InputEvent::Up { key: KeyB }),
        None,
        "an up after reset must not play"
    );
}

#[test]
fn long_press_plays_one_press_and_one_rebound() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let later = t0 + Duration::from_millis(40);

    let first = state.on_record(record(0x1E, 0, false), t0);
    assert_eq!(
        first,
        Some(InputEvent::Down {
            key: KeyA,
            repeat: false
        })
    );
    assert_eq!(tracker.apply(first.unwrap()), Some(Strike::Down(KeyA)));
    let armed = state.held.get(&KeyA).copied().unwrap();

    for _ in 0..3 {
        let again = state.on_record(record(0x1E, 0, false), later);
        assert_eq!(
            again,
            Some(InputEvent::Down {
                key: KeyA,
                repeat: true
            })
        );
        assert_eq!(
            tracker.apply(again.unwrap()),
            None,
            "holding KeyA must not play again"
        );
        let still = state.held.get(&KeyA).copied().unwrap();
        assert_eq!(
            (still.vk, still.since),
            (armed.vk, armed.since),
            "a repeat must not refresh vk or since"
        );
    }

    let up = state.on_record(record(0x1E, 0, true), later);
    assert_eq!(up, Some(InputEvent::Up { key: KeyA }));
    assert_eq!(tracker.apply(up.unwrap()), Some(Strike::Up(KeyA)));
    assert!(state.held.is_empty());
    assert_eq!(tracker.held().count(), 0);
}

#[test]
fn left_and_right_shift_with_the_same_vk_both_play() {
    // Repeat identity is the physical key. Both records share vk 0xBEEF on purpose.
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let steps = [
        (record(0x2A, 0, false), Some(Strike::Down(ShiftLeft))),
        (record(0x36, 0, false), Some(Strike::Down(ShiftRight))),
        (record(0x2A, 0, true), Some(Strike::Up(ShiftLeft))),
    ];
    for (hook, expect) in steps {
        let event = state.on_record(hook, t0);
        let strike = event.and_then(|event| tracker.apply(event));
        assert_eq!(strike, expect, "hook {hook:?}");
    }
    assert_eq!(tracker.held().collect::<Vec<_>>(), vec![ShiftRight]);
    assert!(state.held.contains_key(&ShiftRight));
    assert!(!state.held.contains_key(&ShiftLeft));
}

#[test]
fn altgr_fake_ctrl_does_not_play() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let mut strikes = Vec::new();
    for hook in [
        record(0x38, LLKHF_EXTENDED, false),
        record(0x21D, 0, false),
        record(0x21D, 0, true),
        record(0x11D, 0, false),
        record(0x38, LLKHF_EXTENDED, true),
    ] {
        if let Some(event) = state.on_record(hook, t0)
            && let Some(strike) = tracker.apply(event)
        {
            strikes.push(strike);
        }
    }
    assert_eq!(
        strikes,
        vec![Strike::Down(AltRight), Strike::Up(AltRight)],
        "AltGr's fake left Ctrl (scan 0x21D, and 0x11D) must not play or arm ControlLeft"
    );
    assert!(!state.held.contains_key(&ControlLeft));
    assert!(tracker.held().next().is_none());
}

#[test]
fn numlock_fake_shift_does_not_play_around_an_arrow() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let mut strikes = Vec::new();
    for hook in [
        record(0x2A, LLKHF_EXTENDED, false),
        record(0x4B, LLKHF_EXTENDED, false),
        record(0x2A, LLKHF_EXTENDED, true),
        record(0x4B, LLKHF_EXTENDED, true),
    ] {
        if let Some(event) = state.on_record(hook, t0)
            && let Some(strike) = tracker.apply(event)
        {
            strikes.push(strike);
        }
    }
    assert_eq!(
        strikes,
        vec![Strike::Down(ArrowLeft), Strike::Up(ArrowLeft)],
        "the Shift Windows fakes around a navigation key while NumLock is on must not play"
    );
    assert!(!state.held.contains_key(&ShiftLeft));
}

#[test]
fn injected_down_does_not_arm_the_key() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    assert_eq!(
        state.on_record(record(0x1E, LLKHF_INJECTED, false), t0),
        None
    );
    assert_eq!(tracker.held().count(), 0);
    assert!(!state.held.contains_key(&KeyA));
    let real = state.on_record(record(0x1E, 0, false), t0);
    assert_eq!(
        real,
        Some(InputEvent::Down {
            key: KeyA,
            repeat: false
        })
    );
    assert_eq!(tracker.apply(real.unwrap()), Some(Strike::Down(KeyA)));
}

#[test]
fn injected_up_does_not_steal_the_rebound() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let down = state.on_record(record(0x1E, 0, false), t0).unwrap();
    assert_eq!(tracker.apply(down), Some(Strike::Down(KeyA)));
    assert_eq!(
        state.on_record(record(0x1E, LLKHF_INJECTED, true), t0),
        None,
        "an injected up must not release KeyA"
    );
    assert!(state.held.contains_key(&KeyA));
    let up = state.on_record(record(0x1E, 0, true), t0).unwrap();
    assert_eq!(
        tracker.apply(up),
        Some(Strike::Up(KeyA)),
        "the real release must still play"
    );
}

#[test]
fn reconcile_waits_500ms_and_a_later_hook_up_does_not_play() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let down = state.on_record(record(0x1E, 0, false), t0).unwrap();
    assert_eq!(tracker.apply(down), Some(Strike::Down(KeyA)));

    let early = t0 + Duration::from_millis(499);
    assert!(
        state.reconcile(early, |_| false).is_empty(),
        "a lost release must not be repaired before 500ms, even if the system already says the key is up"
    );
    assert_eq!(tracker.held().collect::<Vec<_>>(), vec![KeyA]);

    let due = t0 + PROMISED_GRACE;
    let repaired = state.reconcile(due, |_| false);
    assert_eq!(repaired, vec![InputEvent::Release { key: KeyA }]);
    assert_eq!(
        tracker.apply(repaired[0]),
        None,
        "the repair must not play a rebound"
    );
    assert_eq!(tracker.held().count(), 0);

    let late = state.on_record(record(0x1E, 0, true), due).unwrap();
    assert_eq!(late, InputEvent::Up { key: KeyA });
    assert_eq!(
        tracker.apply(late),
        None,
        "the hook up after a repair must not play a second rebound"
    );

    let again = state.on_record(record(0x1E, 0, false), due).unwrap();
    assert_eq!(
        again,
        InputEvent::Down {
            key: KeyA,
            repeat: false
        }
    );
    assert_eq!(
        tracker.apply(again),
        Some(Strike::Down(KeyA)),
        "the next real press must play"
    );
}

#[test]
fn main_enter_and_numpad_enter_both_play() {
    let mut state = KeyState::default();
    let mut tracker = KeyTracker::default();
    let t0 = clock();
    let main = state.on_record(record(0x1C, 0, false), t0).unwrap();
    let numpad = state
        .on_record(record(0x1C, LLKHF_EXTENDED, false), t0)
        .unwrap();
    assert_eq!(tracker.apply(main), Some(Strike::Down(Enter)));
    assert_eq!(
        tracker.apply(numpad),
        Some(Strike::Down(NumpadEnter)),
        "numpad Enter must not be treated as a repeat of the main Enter"
    );
}

#[test]
fn dangerous_scans_stay_distinct_physical_keys() {
    assert_eq!(physical_key(0x2A, false), Some(ShiftLeft));
    assert_eq!(
        physical_key(0x2A, true),
        None,
        "extended scan 0x2A is the NumLock fake left Shift"
    );
    assert_eq!(physical_key(0x36, false), Some(ShiftRight));
    assert_eq!(physical_key(0x36, true), Some(ShiftRight));
    assert_eq!(physical_key(0x1D, false), Some(ControlLeft));
    assert_eq!(physical_key(0x1D, true), Some(ControlRight));
    assert_eq!(physical_key(0x38, false), Some(AltLeft));
    assert_eq!(physical_key(0x38, true), Some(AltRight));
    assert_eq!(physical_key(0x1C, false), Some(Enter));
    assert_eq!(physical_key(0x1C, true), Some(NumpadEnter));
    assert_eq!(physical_key(0x4B, false), Some(Numpad4));
    assert_eq!(physical_key(0x4B, true), Some(ArrowLeft));
    assert_eq!(physical_key(0x48, false), Some(Numpad8));
    assert_eq!(physical_key(0x48, true), Some(ArrowUp));

    for scan in 0..=0xFFu32 {
        match (physical_key(scan, false), physical_key(scan, true)) {
            (Some(ShiftRight), Some(ShiftRight)) if scan == 0x36 => {}
            (Some(plain), Some(extended)) => {
                assert_ne!(
                    plain, extended,
                    "scan {scan:#04x} collapses two positions into {plain}"
                );
            }
            _ => {}
        }
    }
}

#[test]
fn tracker_step_matches_policy_for_every_pair_chord_and_background() {
    let typing = [KeyT, KeyH, KeyE, ShiftLeft, ShiftRight, Space];
    let typing_events = events_for(&typing);
    for mask in 0..(1u32 << typing.len()) {
        let before = subset(&typing, mask);
        for &event in &typing_events {
            assert_tracker_step(&before, event, "typing chord");
        }
    }

    let modifiers = [
        ControlLeft,
        ControlRight,
        AltLeft,
        AltRight,
        ShiftLeft,
        MetaLeft,
    ];
    let modifier_events = events_for(&modifiers);
    for mask in 0..(1u32 << modifiers.len()) {
        let before = subset(&modifiers, mask);
        for &event in &modifier_events {
            assert_tracker_step(&before, event, "modifier chord");
        }
    }

    let all: BTreeSet<PhysicalKey> = PhysicalKey::ALL.iter().copied().collect();
    for &key in PhysicalKey::ALL {
        let events = events_for(&[key]);
        let mut others = all.clone();
        others.remove(&key);
        for &event in &events {
            assert_tracker_step(&BTreeSet::new(), event, "no key held");
            assert_tracker_step(&all, event, "every key held");
            assert_tracker_step(&others, event, "every other key held");
        }
    }

    let keys = PhysicalKey::ALL;
    for i in 0..keys.len() {
        for j in (i + 1)..keys.len() {
            let pair = [keys[i], keys[j]];
            let events = events_for(&pair);
            for mask in 0..4u32 {
                let before = subset(&pair, mask);
                for &event in &events {
                    assert_tracker_step(&before, event, "key pair");
                }
            }
        }
    }
}

#[test]
fn hook_record_matches_policy_for_every_scan_and_named_flag() {
    let now = clock();
    let old = now - Duration::from_secs(2);
    let mapped = mapped_keys();
    let mut full = BTreeMap::new();
    for &key in &mapped {
        hold(&mut full, key, old);
    }

    let mut records = Vec::new();
    for scan in 0..=0xFFu32 {
        for flags in flag_patterns() {
            records.push(record(scan, flags, false));
            records.push(record(scan, flags, true));
        }
    }
    // AltGr's fake Ctrl, the same prefix on other scans, and the ends of u32.
    for scan in [0x100u32, 0x11D, 0x21D, 0xFFFF, u32::MAX] {
        for flags in flag_patterns() {
            records.push(record(scan, flags, false));
            records.push(record(scan, flags, true));
        }
    }
    // The up bit in `flags` is not a second release channel. `HookRecord.up`
    // is the one `windows.rs` sets from the message.
    records.push(record(0x1E, 0x80, false));

    for hook in records {
        assert_record_step(&BTreeMap::new(), hook, now, "nothing held");
        assert_record_step(&full, hook, now, "every mapped key held");
        if hook.flags & LLKHF_INJECTED == 0
            && hook.scan <= 0xFF
            && let Some(key) = physical_key(hook.scan, hook.flags & LLKHF_EXTENDED != 0)
        {
            let mut others = full.clone();
            others.remove(&key);
            assert_record_step(
                &others,
                hook,
                now,
                "every mapped key except the record's key",
            );
        }
    }
}

#[test]
fn reconcile_matches_grace_for_every_key_and_scenario_mix() {
    let now = clock();
    let old = now - PROMISED_GRACE;
    let young = now - Duration::from_millis(499);
    let ages = [now, young, old];

    for &key in PhysicalKey::ALL {
        let index = PhysicalKey::ALL
            .iter()
            .position(|&candidate| candidate == key)
            .expect("key");
        let neighbor = PhysicalKey::ALL[(index + 1) % PhysicalKey::ALL.len()];
        for &since in &ages {
            for subject_down in [false, true] {
                let mut prior = BTreeMap::new();
                hold(&mut prior, key, since);
                // The neighbor is old and still down, so a repair of `key` must not take it.
                hold(&mut prior, neighbor, old);
                assert_reconcile_step(
                    &prior,
                    now,
                    |vk| (subject_down && vk == vk_for(key)) || vk == vk_for(neighbor),
                    "one key beside a neighbor that is still down",
                );
            }
        }
    }

    let scenario = [KeyT, KeyH, KeyE, ShiftLeft, ShiftRight, Space];
    let combinations = 3u32.pow(scenario.len() as u32);
    for code in 0..combinations {
        let mut prior = BTreeMap::new();
        let mut rest = code;
        for &key in &scenario {
            let age = rest % 3;
            rest /= 3;
            if age != 0 {
                hold(&mut prior, key, if age == 1 { young } else { old });
            }
        }
        for down_mask in 0..(1u32 << scenario.len()) {
            assert_reconcile_step(
                &prior,
                now,
                |vk| {
                    scenario
                        .iter()
                        .enumerate()
                        .any(|(index, &key)| down_mask & (1 << index) != 0 && vk == vk_for(key))
                },
                "scenario mix",
            );
        }
    }

    let mut everyone = BTreeMap::new();
    for &key in PhysicalKey::ALL {
        hold(&mut everyone, key, old);
    }
    assert_reconcile_step(&everyone, now, |_| false, "every key old and up");
    assert_reconcile_step(&everyone, now, |_| true, "every key old and still down");
    for row in everyone.values_mut() {
        row.since = young;
    }
    assert_reconcile_step(&everyone, now, |_| false, "every key younger than 500ms");

    // Shared virtual key: both shifts were stored under vk 0x10. One system bit
    // answers for both, which is what GetAsyncKeyState does for that vk.
    let mut shared = BTreeMap::new();
    shared.insert(
        ShiftLeft,
        ExpectHeld {
            vk: 0x10,
            since: old,
        },
    );
    shared.insert(
        ShiftRight,
        ExpectHeld {
            vk: 0x10,
            since: old,
        },
    );
    assert_reconcile_step(&shared, now, |vk| vk == 0x10, "shared vk still down");
    assert_reconcile_step(
        &shared,
        now,
        |_| false,
        "shared vk up releases both, silently",
    );
    shared.get_mut(&ShiftRight).unwrap().since = young;
    assert_reconcile_step(
        &shared,
        now,
        |_| false,
        "shared vk up releases only the key that has reached 500ms",
    );
}
