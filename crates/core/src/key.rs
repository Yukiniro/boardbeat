use serde::{Deserialize, Serialize};

macro_rules! physical_keys {
    ($($variant:ident => $code:literal),+ $(,)?) => {
        /// A key identified by its physical position, independent of the active
        /// keyboard layout. Names follow the W3C UI Events `code` values.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        pub enum PhysicalKey {
            $($variant),+
        }

        impl PhysicalKey {
            pub const ALL: &'static [PhysicalKey] = &[$(PhysicalKey::$variant),+];

            pub const fn code(self) -> &'static str {
                match self {
                    $(PhysicalKey::$variant => $code),+
                }
            }

            pub fn from_code(code: &str) -> Option<PhysicalKey> {
                match code {
                    $($code => Some(PhysicalKey::$variant),)+
                    _ => None,
                }
            }
        }
    };
}

physical_keys! {
    Escape => "Escape",
    F1 => "F1", F2 => "F2", F3 => "F3", F4 => "F4", F5 => "F5", F6 => "F6",
    F7 => "F7", F8 => "F8", F9 => "F9", F10 => "F10", F11 => "F11", F12 => "F12",
    F13 => "F13", F14 => "F14", F15 => "F15", F16 => "F16", F17 => "F17", F18 => "F18",
    F19 => "F19", F20 => "F20",
    Backquote => "Backquote",
    Digit1 => "Digit1", Digit2 => "Digit2", Digit3 => "Digit3", Digit4 => "Digit4",
    Digit5 => "Digit5", Digit6 => "Digit6", Digit7 => "Digit7", Digit8 => "Digit8",
    Digit9 => "Digit9", Digit0 => "Digit0",
    Minus => "Minus", Equal => "Equal", Backspace => "Backspace",
    Tab => "Tab",
    KeyQ => "KeyQ", KeyW => "KeyW", KeyE => "KeyE", KeyR => "KeyR", KeyT => "KeyT",
    KeyY => "KeyY", KeyU => "KeyU", KeyI => "KeyI", KeyO => "KeyO", KeyP => "KeyP",
    BracketLeft => "BracketLeft", BracketRight => "BracketRight", Backslash => "Backslash",
    CapsLock => "CapsLock",
    KeyA => "KeyA", KeyS => "KeyS", KeyD => "KeyD", KeyF => "KeyF", KeyG => "KeyG",
    KeyH => "KeyH", KeyJ => "KeyJ", KeyK => "KeyK", KeyL => "KeyL",
    Semicolon => "Semicolon", Quote => "Quote", Enter => "Enter",
    ShiftLeft => "ShiftLeft", IntlBackslash => "IntlBackslash",
    KeyZ => "KeyZ", KeyX => "KeyX", KeyC => "KeyC", KeyV => "KeyV", KeyB => "KeyB",
    KeyN => "KeyN", KeyM => "KeyM",
    Comma => "Comma", Period => "Period", Slash => "Slash", IntlRo => "IntlRo",
    ShiftRight => "ShiftRight",
    Fn => "Fn", ControlLeft => "ControlLeft", AltLeft => "AltLeft", MetaLeft => "MetaLeft",
    Lang2 => "Lang2", Space => "Space", Lang1 => "Lang1",
    MetaRight => "MetaRight", AltRight => "AltRight", ContextMenu => "ContextMenu",
    ControlRight => "ControlRight",
    ArrowLeft => "ArrowLeft", ArrowDown => "ArrowDown", ArrowUp => "ArrowUp",
    ArrowRight => "ArrowRight",
    PrintScreen => "PrintScreen", ScrollLock => "ScrollLock", Pause => "Pause",
    Insert => "Insert", Delete => "Delete", Home => "Home", End => "End",
    PageUp => "PageUp", PageDown => "PageDown", IntlYen => "IntlYen",
    NumLock => "NumLock", NumpadEqual => "NumpadEqual", NumpadDivide => "NumpadDivide",
    NumpadMultiply => "NumpadMultiply", NumpadSubtract => "NumpadSubtract",
    NumpadAdd => "NumpadAdd", NumpadEnter => "NumpadEnter", NumpadDecimal => "NumpadDecimal",
    NumpadComma => "NumpadComma",
    Numpad0 => "Numpad0", Numpad1 => "Numpad1", Numpad2 => "Numpad2", Numpad3 => "Numpad3",
    Numpad4 => "Numpad4", Numpad5 => "Numpad5", Numpad6 => "Numpad6", Numpad7 => "Numpad7",
    Numpad8 => "Numpad8", Numpad9 => "Numpad9",
    AudioVolumeUp => "AudioVolumeUp", AudioVolumeDown => "AudioVolumeDown",
    AudioVolumeMute => "AudioVolumeMute",
}

impl std::fmt::Display for PhysicalKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_round_trip_and_are_unique() {
        let mut seen = std::collections::HashSet::new();
        for &key in PhysicalKey::ALL {
            assert!(seen.insert(key.code()), "duplicate code {}", key.code());
            assert_eq!(PhysicalKey::from_code(key.code()), Some(key));
        }
    }
}
