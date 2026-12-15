//! Pure Windows keyboard decoding: low-level hook records to physical keys
//! and press, repeat and release events. No system calls, so it is tested on
//! every platform.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use boardbeat_core::InputEvent;
use boardbeat_core::PhysicalKey::{self, *};

/// `KBDLLHOOKSTRUCT::flags` bits.
pub const LLKHF_EXTENDED: u32 = 0x01;
pub const LLKHF_INJECTED: u32 = 0x10;

/// The system's async key state can lag the hook by a moment, so a key is
/// only reconciled once it has been held at least this long.
const RECONCILE_GRACE: Duration = Duration::from_millis(500);

/// Set 1 scan codes as the low-level hook reports them, with the `E0` prefix
/// folded into `extended`. Names follow the W3C `code` table.
pub fn physical_key(scan: u32, extended: bool) -> Option<PhysicalKey> {
    Some(match (scan, extended) {
        (0x01, false) => Escape,
        (0x02, false) => Digit1, (0x03, false) => Digit2, (0x04, false) => Digit3,
        (0x05, false) => Digit4, (0x06, false) => Digit5, (0x07, false) => Digit6,
        (0x08, false) => Digit7, (0x09, false) => Digit8, (0x0A, false) => Digit9,
        (0x0B, false) => Digit0, (0x0C, false) => Minus, (0x0D, false) => Equal,
        (0x0E, false) => Backspace, (0x0F, false) => Tab,
        (0x10, false) => KeyQ, (0x11, false) => KeyW, (0x12, false) => KeyE, (0x13, false) => KeyR,
        (0x14, false) => KeyT, (0x15, false) => KeyY, (0x16, false) => KeyU, (0x17, false) => KeyI,
        (0x18, false) => KeyO, (0x19, false) => KeyP, (0x1A, false) => BracketLeft,
        (0x1B, false) => BracketRight, (0x1C, false) => Enter, (0x1D, false) => ControlLeft,
        (0x1E, false) => KeyA, (0x1F, false) => KeyS, (0x20, false) => KeyD, (0x21, false) => KeyF,
        (0x22, false) => KeyG, (0x23, false) => KeyH, (0x24, false) => KeyJ, (0x25, false) => KeyK,
        (0x26, false) => KeyL, (0x27, false) => Semicolon, (0x28, false) => Quote,
        (0x29, false) => Backquote, (0x2A, false) => ShiftLeft, (0x2B, false) => Backslash,
        (0x2C, false) => KeyZ, (0x2D, false) => KeyX, (0x2E, false) => KeyC, (0x2F, false) => KeyV,
        (0x30, false) => KeyB, (0x31, false) => KeyN, (0x32, false) => KeyM, (0x33, false) => Comma,
        (0x34, false) => Period, (0x35, false) => Slash, (0x36, false) => ShiftRight,
        (0x37, false) => NumpadMultiply, (0x38, false) => AltLeft, (0x39, false) => Space,
        (0x3A, false) => CapsLock,
        (0x3B, false) => F1, (0x3C, false) => F2, (0x3D, false) => F3, (0x3E, false) => F4,
        (0x3F, false) => F5, (0x40, false) => F6, (0x41, false) => F7, (0x42, false) => F8,
        (0x43, false) => F9, (0x44, false) => F10,
        (0x45, false) => Pause, (0x46, false) => ScrollLock,
        (0x47, false) => Numpad7, (0x48, false) => Numpad8, (0x49, false) => Numpad9,
        (0x4A, false) => NumpadSubtract, (0x4B, false) => Numpad4, (0x4C, false) => Numpad5,
        (0x4D, false) => Numpad6, (0x4E, false) => NumpadAdd, (0x4F, false) => Numpad1,
        (0x50, false) => Numpad2, (0x51, false) => Numpad3, (0x52, false) => Numpad0,
        (0x53, false) => NumpadDecimal,
        // Alt+Print Screen reports the old SysRq code.
        (0x54, false) => PrintScreen,
        (0x56, false) => IntlBackslash, (0x57, false) => F11, (0x58, false) => F12,
        (0x59, false) => NumpadEqual,
        (0x64, false) => F13, (0x65, false) => F14, (0x66, false) => F15, (0x67, false) => F16,
        (0x68, false) => F17, (0x69, false) => F18, (0x6A, false) => F19, (0x6B, false) => F20,
        (0x71, false) => Lang2, (0x72, false) => Lang1, (0x73, false) => IntlRo,
        (0x7D, false) => IntlYen, (0x7E, false) => NumpadComma,

        (0x1C, true) => NumpadEnter, (0x1D, true) => ControlRight,
        (0x20, true) => AudioVolumeMute, (0x2E, true) => AudioVolumeDown,
        (0x30, true) => AudioVolumeUp, (0x35, true) => NumpadDivide, (0x37, true) => PrintScreen,
        (0x38, true) => AltRight,
        // The hook flags Num Lock as extended and Pause as not; Ctrl+Pause
        // (Break) arrives as extended Scroll Lock.
        (0x45, true) => NumLock, (0x46, true) => Pause,
        (0x47, true) => Home, (0x48, true) => ArrowUp, (0x49, true) => PageUp,
        (0x4B, true) => ArrowLeft, (0x4D, true) => ArrowRight, (0x4F, true) => End,
        (0x50, true) => ArrowDown, (0x51, true) => PageDown, (0x52, true) => Insert,
        (0x53, true) => Delete, (0x5B, true) => MetaLeft, (0x5C, true) => MetaRight,
        (0x5D, true) => ContextMenu,
        // Right Shift is sometimes flagged extended. Extended 0x2A is the
        // left Shift that Windows fakes around navigation keys while Num
        // Lock is on, and is not a real key.
        (0x36, true) => ShiftRight,
        _ => return None,
    })
}

/// One record from the low-level keyboard hook.
#[derive(Clone, Copy, Debug)]
pub struct HookRecord {
    pub vk: u32,
    pub scan: u32,
    pub flags: u32,
    pub up: bool,
}

#[derive(Clone, Copy, Debug)]
struct Held {
    vk: u32,
    since: Instant,
}

/// Turns hook records into events. The hook does not mark auto-repeat, so a
/// press of a key that is already held is a repeat.
#[derive(Debug, Default)]
pub struct KeyState {
    held: BTreeMap<PhysicalKey, Held>,
}

impl KeyState {
    pub fn on_record(&mut self, record: HookRecord, now: Instant) -> Option<InputEvent> {
        // Software-injected input is not a key the user struck, and scan
        // codes above 0xFF (such as the Control that AltGr fakes, 0x21D) are
        // synthesized by the system.
        if record.flags & LLKHF_INJECTED != 0 || record.scan > 0xFF {
            return None;
        }
        let key = physical_key(record.scan, record.flags & LLKHF_EXTENDED != 0)?;
        if record.up {
            self.held.remove(&key);
            return Some(InputEvent::Up { key });
        }
        let repeat = self.held.contains_key(&key);
        if !repeat {
            self.held.insert(key, Held { vk: record.vk, since: now });
        }
        Some(InputEvent::Down { key, repeat })
    }

    /// Releases held keys the system no longer reports as down, for releases
    /// the hook never saw (secure desktop, lock screen, elevated windows).
    pub fn reconcile(&mut self, now: Instant, is_down: impl std::ops::Fn(u32) -> bool) -> Vec<InputEvent> {
        let stale: Vec<PhysicalKey> = self
            .held
            .iter()
            .filter(|(_, held)| now.duration_since(held.since) >= RECONCILE_GRACE && !is_down(held.vk))
            .map(|(&key, _)| key)
            .collect();
        stale
            .into_iter()
            .map(|key| {
                self.held.remove(&key);
                InputEvent::Release { key }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    const VK_A: u32 = 0x41;

    fn record(scan: u32, flags: u32, up: bool) -> HookRecord {
        HookRecord { vk: VK_A, scan, flags, up }
    }

    #[test]
    fn scan_codes_map_to_distinct_physical_keys() {
        let mut seen = BTreeSet::new();
        for scan in 0..=0xFF {
            for extended in [false, true] {
                if let Some(key) = physical_key(scan, extended) {
                    seen.insert(key);
                }
            }
        }
        assert_eq!(physical_key(0x1C, false), Some(Enter));
        assert_eq!(physical_key(0x1C, true), Some(NumpadEnter));
        assert_eq!(physical_key(0x1D, true), Some(ControlRight));
        assert_eq!(physical_key(0x5C, true), Some(MetaRight));
        assert_eq!(physical_key(0x47, false), Some(Numpad7));
        assert_eq!(physical_key(0x47, true), Some(Home));
        assert!(seen.len() > 110, "only {} keys mapped", seen.len());
    }

    #[test]
    fn every_key_a_pc_keyboard_has_is_mapped() {
        let mapped: BTreeSet<PhysicalKey> = (0..=0xFF)
            .flat_map(|scan| [physical_key(scan, false), physical_key(scan, true)])
            .flatten()
            .collect();
        let mac_only = [Fn, F13, F14, F15, F16, F17, F18, F19, F20];
        for &key in PhysicalKey::ALL {
            if !mac_only.contains(&key) {
                assert!(mapped.contains(&key), "{key} has no scan code");
            }
        }
    }

    #[test]
    fn held_key_presses_are_repeats() {
        let mut state = KeyState::default();
        let now = Instant::now();
        assert_eq!(state.on_record(record(0x1E, 0, false), now), Some(InputEvent::Down { key: KeyA, repeat: false }));
        assert_eq!(state.on_record(record(0x1E, 0, false), now), Some(InputEvent::Down { key: KeyA, repeat: true }));
        assert_eq!(state.on_record(record(0x1E, 0, true), now), Some(InputEvent::Up { key: KeyA }));
        assert_eq!(state.on_record(record(0x1E, 0, false), now), Some(InputEvent::Down { key: KeyA, repeat: false }));
    }

    #[test]
    fn injected_and_synthesized_records_are_ignored() {
        let mut state = KeyState::default();
        let now = Instant::now();
        assert_eq!(state.on_record(record(0x1E, LLKHF_INJECTED, false), now), None);
        assert_eq!(state.on_record(record(0x21D, 0, false), now), None);
        assert_eq!(state.on_record(record(0x2A, LLKHF_EXTENDED, false), now), None);
    }

    #[test]
    fn right_shift_maps_with_or_without_the_extended_flag() {
        assert_eq!(physical_key(0x36, false), Some(ShiftRight));
        assert_eq!(physical_key(0x36, true), Some(ShiftRight));
    }

    #[test]
    fn reconcile_releases_only_stale_keys_after_the_grace_period() {
        let mut state = KeyState::default();
        let start = Instant::now();
        state.on_record(record(0x1E, 0, false), start);
        assert!(state.reconcile(start + Duration::from_millis(100), |_| false).is_empty());
        assert!(state.reconcile(start + Duration::from_secs(1), |vk| vk == VK_A).is_empty());
        assert_eq!(state.reconcile(start + Duration::from_secs(1), |_| false), vec![InputEvent::Release { key: KeyA }]);
        assert_eq!(state.on_record(record(0x1E, 0, false), start), Some(InputEvent::Down { key: KeyA, repeat: false }));
    }
}

#[cfg(test)]
#[path = "strike_policy.rs"]
mod strike_policy;
