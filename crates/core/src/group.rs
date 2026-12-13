use serde::{Deserialize, Serialize};

use crate::PhysicalKey;
use crate::PhysicalKey::*;

/// Which family of recorded samples a key plays. Packs may omit any group
/// except `Default`; a missing group falls back to `Default`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SoundGroup {
    Default,
    Space,
    Enter,
    Backspace,
    Modifier,
}

impl SoundGroup {
    pub const ALL: [SoundGroup; 5] = [
        SoundGroup::Default,
        SoundGroup::Space,
        SoundGroup::Enter,
        SoundGroup::Backspace,
        SoundGroup::Modifier,
    ];

    pub fn of(key: PhysicalKey) -> SoundGroup {
        match key {
            Space => SoundGroup::Space,
            Enter | NumpadEnter => SoundGroup::Enter,
            Backspace => SoundGroup::Backspace,
            ShiftLeft | ShiftRight | ControlLeft | ControlRight | AltLeft | AltRight
            | MetaLeft | MetaRight | CapsLock | Fn => SoundGroup::Modifier,
            _ => SoundGroup::Default,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn special_keys_get_their_own_groups() {
        assert_eq!(SoundGroup::of(Space), SoundGroup::Space);
        assert_eq!(SoundGroup::of(Enter), SoundGroup::Enter);
        assert_eq!(SoundGroup::of(NumpadEnter), SoundGroup::Enter);
        assert_eq!(SoundGroup::of(Backspace), SoundGroup::Backspace);
        assert_eq!(SoundGroup::of(ShiftRight), SoundGroup::Modifier);
        assert_eq!(SoundGroup::of(KeyJ), SoundGroup::Default);
        assert_eq!(SoundGroup::of(Numpad7), SoundGroup::Default);
    }
}
