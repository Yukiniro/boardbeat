//! Everything between "a physical key moved" and "these samples should play",
//! with no platform or audio-device dependency.

mod group;
mod key;
mod layout;
mod pack;
mod tracker;
mod voice;

pub use group::SoundGroup;
pub use key::PhysicalKey;
pub use layout::{key_center_x, key_pan};
pub use pack::{GroupSamples, PackError, PackInfo, Sample, Soundpack};
pub use tracker::{InputEvent, KeyTracker, Strike, TrackerStats};
pub use voice::{Voice, VoicePicker, VoiceSettings, apply_output_gain, render};
