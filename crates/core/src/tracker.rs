use std::collections::BTreeSet;

use serde::Serialize;

use crate::PhysicalKey;

/// A keyboard observation after the platform adapter has normalized it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InputEvent {
    /// A key went down. `repeat` marks the system's auto-repeat while held.
    Down { key: PhysicalKey, repeat: bool },
    /// A real key release reported by the system.
    Up { key: PhysicalKey },
    /// The platform found the key no longer held without seeing its release.
    /// Repairs state only.
    Release { key: PhysicalKey },
    /// Events may have been lost (tap disabled, sleep, permission change).
    /// Clears all held keys without sound.
    Reset,
}

/// What should be heard for one input event.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Strike {
    Down(PhysicalKey),
    Up(PhysicalKey),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerStats {
    pub presses: u64,
    pub releases: u64,
    pub repeats_ignored: u64,
    /// A fresh press arrived for a key we still thought was held.
    pub missed_releases: u64,
    /// A release arrived for a key we never saw go down.
    pub orphan_releases: u64,
    pub repaired_releases: u64,
    pub resets: u64,
}

/// Holds only the keys currently down and decides which events make a sound:
/// one press sound per physical press, none for auto-repeat, one release sound
/// per real release, and silence for state repairs.
#[derive(Debug, Default)]
pub struct KeyTracker {
    held: BTreeSet<PhysicalKey>,
    stats: TrackerStats,
}

impl KeyTracker {
    pub fn apply(&mut self, event: InputEvent) -> Option<Strike> {
        match event {
            InputEvent::Down { key, repeat: true } => {
                self.held.insert(key);
                self.stats.repeats_ignored += 1;
                None
            }
            InputEvent::Down { key, repeat: false } => {
                if !self.held.insert(key) {
                    self.stats.missed_releases += 1;
                }
                self.stats.presses += 1;
                Some(Strike::Down(key))
            }
            InputEvent::Up { key } => {
                if self.held.remove(&key) {
                    self.stats.releases += 1;
                    Some(Strike::Up(key))
                } else {
                    self.stats.orphan_releases += 1;
                    None
                }
            }
            InputEvent::Release { key } => {
                if self.held.remove(&key) {
                    self.stats.repaired_releases += 1;
                }
                None
            }
            InputEvent::Reset => {
                self.held.clear();
                self.stats.resets += 1;
                None
            }
        }
    }

    pub fn held(&self) -> impl Iterator<Item = PhysicalKey> + '_ {
        self.held.iter().copied()
    }

    pub fn stats(&self) -> TrackerStats {
        self.stats
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PhysicalKey::*;

    fn run(events: &[InputEvent]) -> (Vec<Strike>, KeyTracker) {
        let mut tracker = KeyTracker::default();
        let strikes = events.iter().filter_map(|&e| tracker.apply(e)).collect();
        (strikes, tracker)
    }

    fn down(key: PhysicalKey) -> InputEvent {
        InputEvent::Down { key, repeat: false }
    }
    fn repeat(key: PhysicalKey) -> InputEvent {
        InputEvent::Down { key, repeat: true }
    }
    fn up(key: PhysicalKey) -> InputEvent {
        InputEvent::Up { key }
    }

    #[test]
    fn long_press_plays_one_press_and_one_release() {
        let (strikes, tracker) = run(&[down(KeyA), repeat(KeyA), repeat(KeyA), repeat(KeyA), up(KeyA)]);
        assert_eq!(strikes, vec![Strike::Down(KeyA), Strike::Up(KeyA)]);
        assert_eq!(tracker.stats().repeats_ignored, 3);
        assert_eq!(tracker.held().count(), 0);
    }

    #[test]
    fn rolling_fast_typing_keeps_every_press_and_release() {
        let (strikes, _) = run(&[down(KeyT), down(KeyH), up(KeyT), down(KeyE), up(KeyH), up(KeyE)]);
        assert_eq!(
            strikes,
            vec![
                Strike::Down(KeyT),
                Strike::Down(KeyH),
                Strike::Up(KeyT),
                Strike::Down(KeyE),
                Strike::Up(KeyH),
                Strike::Up(KeyE),
            ]
        );
    }

    #[test]
    fn chord_with_left_and_right_modifiers_tracks_each_side() {
        let (strikes, tracker) =
            run(&[down(ShiftLeft), down(ShiftRight), down(KeyK), up(KeyK), up(ShiftLeft)]);
        assert_eq!(strikes.len(), 5);
        assert_eq!(tracker.held().collect::<Vec<_>>(), vec![ShiftRight]);
    }

    #[test]
    fn main_enter_and_numpad_enter_are_distinct_keys() {
        let (strikes, tracker) = run(&[down(Enter), down(NumpadEnter), up(Enter)]);
        assert_eq!(strikes.len(), 3);
        assert_eq!(tracker.held().collect::<Vec<_>>(), vec![NumpadEnter]);
    }

    #[test]
    fn repairs_and_resets_are_silent() {
        let (strikes, tracker) = run(&[
            down(KeyA),
            down(KeyB),
            InputEvent::Release { key: KeyA },
            up(KeyA),
            InputEvent::Reset,
            up(KeyB),
        ]);
        assert_eq!(strikes, vec![Strike::Down(KeyA), Strike::Down(KeyB)]);
        let stats = tracker.stats();
        assert_eq!(stats.repaired_releases, 1);
        assert_eq!(stats.orphan_releases, 2);
        assert_eq!(stats.resets, 1);
    }

    #[test]
    fn a_fresh_press_after_a_lost_release_still_sounds() {
        let (strikes, tracker) = run(&[down(KeyQ), down(KeyQ), up(KeyQ)]);
        assert_eq!(strikes, vec![Strike::Down(KeyQ), Strike::Down(KeyQ), Strike::Up(KeyQ)]);
        assert_eq!(tracker.stats().missed_releases, 1);
    }

    #[test]
    fn repeat_without_seen_press_is_silent_but_release_sounds() {
        let (strikes, _) = run(&[repeat(KeyZ), up(KeyZ)]);
        assert_eq!(strikes, vec![Strike::Up(KeyZ)]);
    }
}
