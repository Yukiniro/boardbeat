use crate::PhysicalKey;
use crate::PhysicalKey::*;

/// Width of the main alphanumeric block in key units. Keys left of 0 or right
/// of this width pan fully to that side.
const MAIN_BLOCK_UNITS: f32 = 15.0;

/// Horizontal center of a key cap, in key units from the left edge of a
/// MacBook-style ANSI main block. Arrows sit in the bottom-right corner as on
/// a laptop. The navigation cluster (with Print Screen, Scroll Lock and Pause
/// above it) and the numpad lie past the right edge.
pub fn key_center_x(key: PhysicalKey) -> f32 {
    match key {
        Escape => 0.5,
        F1 => 1.5, F2 => 2.5, F3 => 3.5, F4 => 4.5, F5 => 5.5, F6 => 6.5,
        F7 => 7.5, F8 => 8.5, F9 => 9.5, F10 => 10.5, F11 => 11.5, F12 => 12.5,
        F13 => 15.5, F14 => 16.5, F15 => 17.5, F16 => 19.5, F17 => 20.5, F18 => 21.5,
        F19 => 22.5, F20 => 23.5,

        Backquote => 0.5,
        Digit1 => 1.5, Digit2 => 2.5, Digit3 => 3.5, Digit4 => 4.5, Digit5 => 5.5,
        Digit6 => 6.5, Digit7 => 7.5, Digit8 => 8.5, Digit9 => 9.5, Digit0 => 10.5,
        Minus => 11.5, Equal => 12.5, IntlYen => 13.5, Backspace => 14.0,

        Tab => 0.75,
        KeyQ => 2.0, KeyW => 3.0, KeyE => 4.0, KeyR => 5.0, KeyT => 6.0,
        KeyY => 7.0, KeyU => 8.0, KeyI => 9.0, KeyO => 10.0, KeyP => 11.0,
        BracketLeft => 12.0, BracketRight => 13.0, Backslash => 14.25,

        CapsLock => 0.875,
        KeyA => 2.25, KeyS => 3.25, KeyD => 4.25, KeyF => 5.25, KeyG => 6.25,
        KeyH => 7.25, KeyJ => 8.25, KeyK => 9.25, KeyL => 10.25,
        Semicolon => 11.25, Quote => 12.25, Enter => 13.875,

        ShiftLeft => 1.125, IntlBackslash => 1.75,
        KeyZ => 2.75, KeyX => 3.75, KeyC => 4.75, KeyV => 5.75, KeyB => 6.75,
        KeyN => 7.75, KeyM => 8.75,
        Comma => 9.75, Period => 10.75, Slash => 11.75, IntlRo => 12.75,
        ShiftRight => 13.625,

        Fn => 0.5, ControlLeft => 1.5, AltLeft => 2.5, MetaLeft => 3.625,
        Lang2 => 4.75, Space => 7.0, Lang1 => 9.25,
        MetaRight => 10.375, AltRight => 11.5, ContextMenu => 12.0, ControlRight => 12.5,
        ArrowLeft => 12.5, ArrowDown => 13.5, ArrowUp => 13.5, ArrowRight => 14.5,

        PrintScreen => 15.5, ScrollLock => 16.5, Pause => 17.5,
        Insert => 15.5, Delete => 15.5, Home => 16.5, End => 16.5,
        PageUp => 17.5, PageDown => 17.5,
        AudioVolumeMute => 15.5, AudioVolumeDown => 16.5, AudioVolumeUp => 17.5,

        NumLock => 19.0, NumpadEqual => 20.0, NumpadDivide => 21.0, NumpadMultiply => 22.0,
        NumpadSubtract => 22.0, NumpadAdd => 22.0, NumpadEnter => 22.0, NumpadComma => 22.0,
        Numpad7 => 19.0, Numpad8 => 20.0, Numpad9 => 21.0,
        Numpad4 => 19.0, Numpad5 => 20.0, Numpad6 => 21.0,
        Numpad1 => 19.0, Numpad2 => 20.0, Numpad3 => 21.0,
        Numpad0 => 19.5, NumpadDecimal => 21.0,
    }
}

/// Stereo position in `[-1, 1]` from the key's place on the keyboard,
/// before any user-facing width scaling.
pub fn key_pan(key: PhysicalKey) -> f32 {
    (key_center_x(key) / MAIN_BLOCK_UNITS * 2.0 - 1.0).clamp(-1.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn left_keys_pan_left_and_right_keys_pan_right() {
        assert!(key_pan(KeyA) < -0.5);
        assert!(key_pan(KeyL) > 0.2);
        assert!(key_pan(Space).abs() < 0.1);
        assert_eq!(key_pan(Numpad5), 1.0);
        assert_eq!(key_pan(Escape), key_pan(Backquote));
    }

    #[test]
    fn every_key_has_a_finite_pan() {
        for &key in PhysicalKey::ALL {
            let pan = key_pan(key);
            assert!(pan.is_finite() && (-1.0..=1.0).contains(&pan), "{key}: {pan}");
        }
    }
}
