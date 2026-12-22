#[cfg(not(any(target_os = "macos", windows)))]
pub fn active() -> Option<bool> {
    None
}

#[cfg(target_os = "macos")]
pub use macos::active;

#[cfg(target_os = "macos")]
mod macos {
    use crate::system_audio::{SYSTEM, has_process_list, value, values};
    use objc2_core_audio::{
        kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioDevicePropertyStreams, kAudioHardwarePropertyDevices,
        kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal as GLOBAL,
        kAudioObjectPropertyScopeInput as INPUT, kAudioObjectPropertyScopeOutput as OUTPUT,
        kAudioProcessPropertyIsRunningInput,
    };

    pub fn active() -> Option<bool> {
        let processes = has_process_list();
        let (list, running) = if processes {
            (kAudioHardwarePropertyProcessObjectList, kAudioProcessPropertyIsRunningInput)
        } else {
            (kAudioHardwarePropertyDevices, kAudioDevicePropertyDeviceIsRunningSomewhere)
        };
        let mut unknown = false;
        for id in values(SYSTEM, list, GLOBAL)? {
            // Older Core Audio reports output activity too on duplex devices.
            if !processes
                && (values(id, kAudioDevicePropertyStreams, INPUT)?.is_empty()
                    || !values(id, kAudioDevicePropertyStreams, OUTPUT)?.is_empty())
            {
                continue;
            }
            match value(id, running) {
                Some(0) => {}
                Some(_) => return Some(true),
                None => unknown = true,
            }
        }
        (!unknown).then_some(false)
    }
}

#[cfg(windows)]
pub fn active() -> Option<bool> {
    use windows::Win32::Media::Audio::{AudioSessionStateActive, eCapture};

    crate::system_audio::any_session(eCapture, |session| Ok(unsafe { session.GetState()? } == AudioSessionStateActive))
}
