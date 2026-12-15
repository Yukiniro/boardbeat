//! Pure macOS keyboard decoding: virtual keycodes to physical keys, and the
//! direction of `FlagsChanged` events. No system calls, so it is tested on
//! every platform.

use std::collections::BTreeSet;

use boardbeat_core::PhysicalKey::{self, *};

pub const CAPS_LOCK: u16 = 57;

/// Carbon `kVK_*` virtual keycodes, which name physical positions.
pub fn physical_key(code: u16) -> Option<PhysicalKey> {
    Some(match code {
        0 => KeyA, 1 => KeyS, 2 => KeyD, 3 => KeyF, 4 => KeyH, 5 => KeyG, 6 => KeyZ, 7 => KeyX,
        8 => KeyC, 9 => KeyV, 10 => IntlBackslash, 11 => KeyB, 12 => KeyQ, 13 => KeyW, 14 => KeyE,
        15 => KeyR, 16 => KeyY, 17 => KeyT, 18 => Digit1, 19 => Digit2, 20 => Digit3, 21 => Digit4,
        22 => Digit6, 23 => Digit5, 24 => Equal, 25 => Digit9, 26 => Digit7, 27 => Minus,
        28 => Digit8, 29 => Digit0, 30 => BracketRight, 31 => KeyO, 32 => KeyU, 33 => BracketLeft,
        34 => KeyI, 35 => KeyP, 36 => Enter, 37 => KeyL, 38 => KeyJ, 39 => Quote, 40 => KeyK,
        41 => Semicolon, 42 => Backslash, 43 => Comma, 44 => Slash, 45 => KeyN, 46 => KeyM,
        47 => Period, 48 => Tab, 49 => Space, 50 => Backquote, 51 => Backspace, 53 => Escape,
        54 => MetaRight, 55 => MetaLeft, 56 => ShiftLeft, 57 => CapsLock, 58 => AltLeft,
        59 => ControlLeft, 60 => ShiftRight, 61 => AltRight, 62 => ControlRight, 63 => Fn,
        64 => F17, 65 => NumpadDecimal, 67 => NumpadMultiply, 69 => NumpadAdd, 71 => NumLock,
        72 => AudioVolumeUp, 73 => AudioVolumeDown, 74 => AudioVolumeMute, 75 => NumpadDivide,
        76 => NumpadEnter, 78 => NumpadSubtract, 79 => F18, 80 => F19, 81 => NumpadEqual,
        82 => Numpad0, 83 => Numpad1, 84 => Numpad2, 85 => Numpad3, 86 => Numpad4, 87 => Numpad5,
        88 => Numpad6, 89 => Numpad7, 90 => F20, 91 => Numpad8, 92 => Numpad9, 93 => IntlYen,
        94 => IntlRo, 95 => NumpadComma, 96 => F5, 97 => F6, 98 => F7, 99 => F3, 100 => F8,
        101 => F9, 102 => Lang2, 103 => F11, 104 => Lang1, 105 => F13, 106 => F16, 107 => F14,
        109 => F10, 110 => ContextMenu, 111 => F12, 113 => F15, 114 => Insert, 115 => Home,
        116 => PageUp, 117 => Delete, 118 => F4, 119 => End, 120 => F2, 121 => PageDown,
        122 => F1, 123 => ArrowLeft, 124 => ArrowRight, 125 => ArrowDown, 126 => ArrowUp,
        _ => return None,
    })
}

/// IOKit `NX_DEVICE*KEYMASK` bits, which tell left and right modifiers apart.
fn device_bit(code: u16) -> u64 {
    match code {
        59 => 0x0000_0001, // left control
        56 => 0x0000_0002, // left shift
        60 => 0x0000_0004, // right shift
        55 => 0x0000_0008, // left command
        54 => 0x0000_0010, // right command
        58 => 0x0000_0020, // left option
        61 => 0x0000_0040, // right option
        62 => 0x0000_2000, // right control
        _ => 0,
    }
}

/// `kCGEventFlagMask*` bits shared by both sides of a modifier.
fn family_bit(code: u16) -> u64 {
    match code {
        56 | 60 => 0x0002_0000, // shift
        59 | 62 => 0x0004_0000, // control
        58 | 61 => 0x0008_0000, // option
        54 | 55 => 0x0010_0000, // command
        57 => 0x0001_0000,      // caps lock latch
        63 => 0x0080_0000,      // fn
        _ => 0,
    }
}

/// Right-side modifiers whose own `CGEventSourceKeyState` can read false
/// while held; the left keycode reports the combined state instead.
pub fn family_state_keycode(code: u16) -> Option<u16> {
    match code {
        54 => Some(55),
        60 => Some(56),
        61 => Some(58),
        62 => Some(59),
        _ => None,
    }
}

/// Decides whether a `FlagsChanged` event is a press or a release.
///
/// In priority order: a change in the key's device bit, then a change in its
/// family bit, then alternation from what we last decided. Caps Lock reports
/// a latch toggle on press and nothing on release, so every Caps Lock event
/// is a press; the caller releases it on a short timer.
#[derive(Debug, Default)]
pub struct ModifierDecoder {
    last_flags: u64,
    pressed: BTreeSet<u16>,
}

impl ModifierDecoder {
    /// Returns `Some(true)` for press, `Some(false)` for release, `None` if
    /// the keycode is not a modifier.
    pub fn decode(&mut self, code: u16, flags: u64) -> Option<bool> {
        let device = device_bit(code);
        let family = family_bit(code);
        if device == 0 && family == 0 {
            return None;
        }
        let changed = flags ^ self.last_flags;
        self.last_flags = flags;
        let down = if code == CAPS_LOCK {
            true
        } else if device != 0 && changed & device != 0 {
            flags & device != 0
        } else if family != 0 && changed & family != 0 {
            flags & family != 0
        } else {
            !self.pressed.contains(&code)
        };
        if down && code != CAPS_LOCK {
            self.pressed.insert(code);
        } else {
            self.pressed.remove(&code);
        }
        Some(down)
    }

    pub fn forget(&mut self, code: u16) {
        self.pressed.remove(&code);
    }

    pub fn clear(&mut self) {
        *self = ModifierDecoder::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHIFT: u64 = 0x0002_0000;
    const CMD: u64 = 0x0010_0000;

    #[test]
    fn keycodes_map_to_distinct_physical_keys() {
        let mut seen = BTreeSet::new();
        for code in 0..=127 {
            if let Some(key) = physical_key(code) {
                assert!(seen.insert(key), "{key} mapped twice");
            }
        }
        assert_eq!(physical_key(36), Some(Enter));
        assert_eq!(physical_key(76), Some(NumpadEnter));
        assert_eq!(physical_key(56), Some(ShiftLeft));
        assert_eq!(physical_key(60), Some(ShiftRight));
        assert!(seen.len() > 110);
    }

    #[test]
    fn left_and_right_shift_are_decoded_independently() {
        let mut d = ModifierDecoder::default();
        assert_eq!(d.decode(56, SHIFT | 0x2), Some(true));
        assert_eq!(d.decode(60, SHIFT | 0x2 | 0x4), Some(true));
        assert_eq!(d.decode(56, SHIFT | 0x4), Some(false));
        assert_eq!(d.decode(60, 0), Some(false));
    }

    #[test]
    fn family_bit_decides_when_device_bits_are_absent() {
        let mut d = ModifierDecoder::default();
        assert_eq!(d.decode(55, CMD), Some(true));
        assert_eq!(d.decode(55, 0), Some(false));
    }

    #[test]
    fn identical_flags_fall_back_to_alternation() {
        let mut d = ModifierDecoder::default();
        assert_eq!(d.decode(60, SHIFT | 0x4), Some(true));
        assert_eq!(d.decode(60, SHIFT | 0x4), Some(false));
        assert_eq!(d.decode(60, SHIFT | 0x4), Some(true));
    }

    #[test]
    fn every_caps_lock_event_is_a_press() {
        let mut d = ModifierDecoder::default();
        assert_eq!(d.decode(CAPS_LOCK, 0x0001_0000), Some(true));
        assert_eq!(d.decode(CAPS_LOCK, 0), Some(true));
    }

    #[test]
    fn non_modifiers_are_not_decoded() {
        let mut d = ModifierDecoder::default();
        assert_eq!(d.decode(0, 0), None);
    }
}
