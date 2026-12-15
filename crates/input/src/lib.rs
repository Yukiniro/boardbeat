//! Observes the keyboard system-wide without intercepting it, and reports
//! physical key presses and releases as [`InputEvent`]s.

use std::fmt;

pub use boardbeat_core::InputEvent;

#[cfg(any(target_os = "macos", test))]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod mac_keys;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(any(windows, test))]
#[cfg_attr(not(windows), allow(dead_code))]
mod win_keys;
#[cfg(windows)]
mod windows;

#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(windows)]
use windows as platform;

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
    /// The system refused to install the event tap or keyboard hook.
    SystemRefused,
    Startup(String),
}

impl fmt::Display for InputError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            InputError::Unsupported => f.write_str("global keyboard input is not supported on this platform"),
            InputError::PermissionDenied => f.write_str("Input Monitoring permission has not been granted"),
            InputError::SystemRefused => f.write_str("the system refused to start observing the keyboard"),
            InputError::Startup(why) => write!(f, "keyboard input failed to start: {why}"),
        }
    }
}

impl std::error::Error for InputError {}

/// A running observer. Dropping it stops observation.
pub struct InputService {
    #[cfg(any(target_os = "macos", windows))]
    _inner: platform::Service,
}

impl InputService {
    pub fn start(sink: Sink) -> Result<InputService, InputError> {
        #[cfg(any(target_os = "macos", windows))]
        {
            Ok(InputService { _inner: platform::Service::start(sink)? })
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        {
            let _ = sink;
            Err(InputError::Unsupported)
        }
    }
}

/// macOS gates keyboard observation behind Input Monitoring; Windows needs
/// no permission.
pub fn permission() -> Permission {
    #[cfg(target_os = "macos")]
    return macos::permission();
    #[cfg(windows)]
    return Permission::Granted;
    #[cfg(not(any(target_os = "macos", windows)))]
    Permission::Unsupported
}

/// Shows the system prompt the first time; afterwards the user must change
/// the setting in System Settings and relaunch.
pub fn request_permission() -> Permission {
    #[cfg(target_os = "macos")]
    return macos::request_permission();
    #[cfg(not(target_os = "macos"))]
    permission()
}
