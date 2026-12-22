//! Read-only queries of what the system's audio devices are doing, shared by
//! the microphone and media checks. Nothing here opens a device or reads samples.

#[cfg(target_os = "macos")]
pub use macos::{SYSTEM, has_process_list, value, values};

#[cfg(target_os = "macos")]
mod macos {
    use objc2_core_audio::{
        AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize, AudioObjectHasProperty, AudioObjectPropertyAddress,
        kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal as GLOBAL, kAudioObjectSystemObject,
    };
    use std::ptr::{NonNull, null};

    pub const SYSTEM: u32 = kAudioObjectSystemObject as u32;

    fn address(selector: u32, scope: u32) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress { mSelector: selector, mScope: scope, mElement: 0 }
    }

    // All selectors used here return UInt32 values or arrays of AudioObjectID.
    pub fn values(object: u32, selector: u32, scope: u32) -> Option<Vec<u32>> {
        let mut prop = address(selector, scope);
        let mut size = 0;
        let addr = NonNull::from(&mut prop);
        let error = unsafe { AudioObjectGetPropertyDataSize(object, addr, 0, null(), NonNull::from(&mut size)) };
        if error != 0 || !size.is_multiple_of(4) {
            return None;
        }
        let mut data = vec![0u32; size as usize / 4];
        if !data.is_empty() {
            let error = unsafe {
                AudioObjectGetPropertyData(
                    object,
                    addr,
                    0,
                    null(),
                    NonNull::from(&mut size),
                    NonNull::new(data.as_mut_ptr())?.cast(),
                )
            };
            if error != 0 {
                return None;
            }
            data.truncate(size as usize / 4);
        }
        Some(data)
    }

    pub fn value(object: u32, selector: u32) -> Option<u32> {
        values(object, selector, GLOBAL)?.first().copied()
    }

    /// Whether Core Audio lists the processes that use audio. Older systems
    /// only report activity per device, so they cannot tell who is using it.
    pub fn has_process_list() -> bool {
        let mut prop = address(kAudioHardwarePropertyProcessObjectList, GLOBAL);
        unsafe { AudioObjectHasProperty(SYSTEM, NonNull::from(&mut prop)) }
    }
}

/// Whether `matches` holds for any session on any active endpoint of `flow`,
/// or `None` when the sessions cannot be listed.
#[cfg(windows)]
pub fn any_session(
    flow: windows::Win32::Media::Audio::EDataFlow,
    matches: impl Fn(&windows::Win32::Media::Audio::IAudioSessionControl) -> windows::core::Result<bool>,
) -> Option<bool> {
    use windows::Win32::Media::Audio::{DEVICE_STATE_ACTIVE, IAudioSessionManager2, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize,
    };

    let find = || -> windows::core::Result<bool> {
        unsafe {
            let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let devices = enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)?;
            for index in 0..devices.GetCount()? {
                let manager: IAudioSessionManager2 = devices.Item(index)?.Activate(CLSCTX_ALL, None)?;
                let sessions = manager.GetSessionEnumerator()?;
                for i in 0..sessions.GetCount()? {
                    if matches(&sessions.GetSession(i)?)? {
                        return Ok(true);
                    }
                }
            }
        }
        Ok(false)
    };

    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().ok()?;
    let result = find();
    unsafe { CoUninitialize() };
    result.ok()
}
