//! Observes the keyboard system-wide without intercepting it, and reports
//! physical key presses and releases as [`InputEvent`]s.

use std::fmt;

pub use keysound_core::InputEvent;

#[cfg(any(target_os = "macos", test))]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod mac_keys;
#[cfg(target_os = "macos")]
mod macos;

/// Receives events on the input thread. Keep it cheap: forward and return.
pub type Sink = Box<dyn FnMut(InputEvent) + Send>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Permission {
    Granted,
    Denied,
    /// This platform has no global keyboard observation yet.
    Unsupported,
}

#[derive(Debug)]
pub enum InputError {
    Unsupported,
    PermissionDenied,
    TapCreateFailed,
    Startup(String),
}

impl fmt::Display for InputError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            InputError::Unsupported => f.write_str("global keyboard input is only supported on macOS"),
            InputError::PermissionDenied => f.write_str("Input Monitoring permission has not been granted"),
            InputError::TapCreateFailed => f.write_str("the system refused to create a keyboard event tap"),
            InputError::Startup(why) => write!(f, "keyboard input failed to start: {why}"),
        }
    }
}

impl std::error::Error for InputError {}

/// A running observer. Dropping it stops observation.
pub struct InputService {
    #[cfg(target_os = "macos")]
    _inner: macos::Service,
}

impl InputService {
    pub fn start(sink: Sink) -> Result<InputService, InputError> {
        #[cfg(target_os = "macos")]
        {
            Ok(InputService { _inner: macos::Service::start(sink)? })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = sink;
            Err(InputError::Unsupported)
        }
    }
}

pub fn permission() -> Permission {
    #[cfg(target_os = "macos")]
    return macos::permission();
    #[cfg(not(target_os = "macos"))]
    Permission::Unsupported
}

/// Shows the system prompt the first time; afterwards the user must change
/// the setting in System Settings and relaunch.
pub fn request_permission() -> Permission {
    #[cfg(target_os = "macos")]
    return macos::request_permission();
    #[cfg(not(target_os = "macos"))]
    Permission::Unsupported
}
