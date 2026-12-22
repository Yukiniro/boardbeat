#[cfg(not(any(target_os = "macos", windows)))]
pub fn active() -> Option<bool> {
    None
}

#[cfg(target_os = "macos")]
pub use macos::active;

#[cfg(target_os = "macos")]
mod macos {
    use objc2_core_audio::{
        AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize, AudioObjectHasProperty, AudioObjectPropertyAddress,
        kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioDevicePropertyStreams, kAudioHardwarePropertyDevices,
        kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal as GLOBAL,
        kAudioObjectPropertyScopeInput as INPUT, kAudioObjectPropertyScopeOutput as OUTPUT, kAudioObjectSystemObject,
        kAudioProcessPropertyIsRunningInput,
    };
    use std::ptr::{NonNull, null};

    const SYSTEM: u32 = kAudioObjectSystemObject as u32;

    fn address(selector: u32, scope: u32) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress { mSelector: selector, mScope: scope, mElement: 0 }
    }

    // All selectors used here return UInt32 values or arrays of AudioObjectID.
    fn values(object: u32, selector: u32, scope: u32) -> Option<Vec<u32>> {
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

    pub fn active() -> Option<bool> {
        let mut prop = address(kAudioHardwarePropertyProcessObjectList, GLOBAL);
        let processes = unsafe { AudioObjectHasProperty(SYSTEM, NonNull::from(&mut prop)) };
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
            match values(id, running, GLOBAL).and_then(|v| v.first().copied()) {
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
    use windows::Win32::Media::Audio::{
        AudioSessionStateActive, DEVICE_STATE_ACTIVE, IAudioSessionManager2, IMMDeviceEnumerator, MMDeviceEnumerator,
        eCapture,
    };
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize,
    };

    fn capture_active() -> windows::core::Result<bool> {
        unsafe {
            let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let devices = enumerator.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
            for index in 0..devices.GetCount()? {
                let manager: IAudioSessionManager2 = devices.Item(index)?.Activate(CLSCTX_ALL, None)?;
                let sessions = manager.GetSessionEnumerator()?;
                for i in 0..sessions.GetCount()? {
                    if sessions.GetSession(i)?.GetState()? == AudioSessionStateActive {
                        return Ok(true);
                    }
                }
            }
        }
        Ok(false)
    }

    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().ok()?;
    let result = capture_active();
    unsafe { CoUninitialize() };
    result.ok()
}
