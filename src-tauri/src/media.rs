//! Whether another app is playing sound. Playback goes to output devices, so
//! this is separate from the microphone check. BoardBeat keeps its own output
//! open while it runs, so its own process never counts.

/// Whether the system can tell which process is playing. Without that, the
/// check would count BoardBeat's own key sounds and pause itself.
#[cfg(target_os = "macos")]
pub fn available() -> bool {
    crate::system_audio::has_process_list()
}

#[cfg(windows)]
pub fn available() -> bool {
    true
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn available() -> bool {
    false
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn active() -> Option<bool> {
    None
}

#[cfg(target_os = "macos")]
pub fn active() -> Option<bool> {
    use crate::system_audio::{SYSTEM, value, values};
    use objc2_core_audio::{
        kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal as GLOBAL,
        kAudioProcessPropertyIsRunningOutput, kAudioProcessPropertyPID,
    };

    let me = std::process::id();
    let mut unknown = false;
    for id in values(SYSTEM, kAudioHardwarePropertyProcessObjectList, GLOBAL)? {
        match (value(id, kAudioProcessPropertyPID), value(id, kAudioProcessPropertyIsRunningOutput)) {
            (Some(pid), _) if pid == me => {}
            (_, Some(0)) => {}
            (Some(_), Some(_)) => return Some(true),
            _ => unknown = true,
        }
    }
    (!unknown).then_some(false)
}

#[cfg(windows)]
pub fn active() -> Option<bool> {
    use windows::Win32::Foundation::S_OK;
    use windows::Win32::Media::Audio::{AudioSessionStateActive, IAudioSessionControl2, eRender};
    use windows::core::Interface;

    let me = std::process::id();
    crate::system_audio::any_session(eRender, |session| unsafe {
        if session.GetState()? != AudioSessionStateActive {
            return Ok(false);
        }
        let session: IAudioSessionControl2 = session.cast()?;
        // Alerts and notification sounds play in the one system sounds session.
        Ok(session.IsSystemSoundsSession() != S_OK && session.GetProcessId()? != me)
    })
}
