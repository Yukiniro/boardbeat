//! Listen-only Core Graphics event tap at the head of the HID stream, on a
//! dedicated run-loop thread.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ffi::c_void;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::ptr::NonNull;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use boardbeat_core::{InputEvent, PhysicalKey};
use objc2_core_foundation::{CFMachPort, CFRetained, CFRunLoop, kCFRunLoopDefaultMode};
use objc2_core_graphics::{
    CGEvent, CGEventField, CGEventMask, CGEventSource, CGEventSourceStateID, CGEventTapLocation,
    CGEventTapOptions, CGEventTapPlacement, CGEventTapProxy, CGEventType,
    CGPreflightListenEventAccess, CGRequestListenEventAccess,
};

use crate::mac_keys::{CAPS_LOCK, ModifierDecoder, family_state_keycode, physical_key};
use crate::{InputError, Permission, Sink};

const RUN_LOOP_SLICE_SECONDS: f64 = 0.05;
const RECONCILE_EVERY: Duration = Duration::from_millis(250);
/// Caps Lock never reports its physical release, so it is released after a
/// typical tap length.
const CAPS_LOCK_RELEASE_AFTER: Duration = Duration::from_millis(100);
const STARTUP_TIMEOUT: Duration = Duration::from_secs(3);

pub fn permission() -> Permission {
    if CGPreflightListenEventAccess() { Permission::Granted } else { Permission::Denied }
}

pub fn request_permission() -> Permission {
    if CGRequestListenEventAccess() { Permission::Granted } else { Permission::Denied }
}

pub struct Service {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Service {
    pub fn start(sink: Sink) -> Result<Service, InputError> {
        if permission() != Permission::Granted {
            return Err(InputError::PermissionDenied);
        }
        let stop = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let thread_stop = Arc::clone(&stop);
        let thread = std::thread::Builder::new()
            .name("boardbeat-input".into())
            .spawn(move || run(sink, thread_stop, ready_tx))
            .map_err(|e| InputError::Startup(e.to_string()))?;
        match ready_rx.recv_timeout(STARTUP_TIMEOUT) {
            Ok(Ok(())) => Ok(Service { stop, thread: Some(thread) }),
            Ok(Err(e)) => {
                let _ = thread.join();
                Err(e)
            }
            Err(_) => {
                stop.store(true, Ordering::Release);
                Err(InputError::Startup("event tap did not start in time".into()))
            }
        }
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// State owned by the input thread. The tap callback runs on this same
/// thread while the run loop spins, so a `RefCell` is enough.
struct Tap {
    sink: Sink,
    decoder: ModifierDecoder,
    pressed: BTreeMap<u16, PhysicalKey>,
    caps_release_at: Option<Instant>,
    next_reconcile: Instant,
    port: Option<CFRetained<CFMachPort>>,
}

impl Tap {
    fn on_event(&mut self, kind: CGEventType, event: &CGEvent) {
        if kind == CGEventType::TapDisabledByTimeout || kind == CGEventType::TapDisabledByUserInput {
            if let Some(port) = &self.port {
                CGEvent::tap_enable(port, true);
            }
            self.reset();
            return;
        }
        let code = CGEvent::integer_value_field(Some(event), CGEventField::KeyboardEventKeycode) as u16;
        let Some(key) = physical_key(code) else { return };
        if kind == CGEventType::KeyDown {
            let repeat = CGEvent::integer_value_field(Some(event), CGEventField::KeyboardEventAutorepeat) != 0;
            self.pressed.insert(code, key);
            (self.sink)(InputEvent::Down { key, repeat });
        } else if kind == CGEventType::KeyUp {
            self.pressed.remove(&code);
            (self.sink)(InputEvent::Up { key });
        } else if kind == CGEventType::FlagsChanged {
            let flags = CGEvent::flags(Some(event)).0;
            match self.decoder.decode(code, flags) {
                Some(true) if code == CAPS_LOCK => {
                    if self.caps_release_at.take().is_some() {
                        (self.sink)(InputEvent::Up { key });
                    }
                    self.caps_release_at = Some(Instant::now() + CAPS_LOCK_RELEASE_AFTER);
                    (self.sink)(InputEvent::Down { key, repeat: false });
                }
                Some(true) => {
                    self.pressed.insert(code, key);
                    (self.sink)(InputEvent::Down { key, repeat: false });
                }
                Some(false) => {
                    self.pressed.remove(&code);
                    (self.sink)(InputEvent::Up { key });
                }
                None => {}
            }
        }
    }

    fn tick(&mut self, now: Instant) {
        if self.caps_release_at.is_some_and(|at| now >= at) {
            self.caps_release_at = None;
            (self.sink)(InputEvent::Up { key: PhysicalKey::CapsLock });
        }
        if now < self.next_reconcile {
            return;
        }
        self.next_reconcile = now + RECONCILE_EVERY;
        let stale: Vec<u16> = self.pressed.keys().copied().filter(|&code| !system_holds(code)).collect();
        for code in stale {
            if let Some(key) = self.pressed.remove(&code) {
                self.decoder.forget(code);
                (self.sink)(InputEvent::Release { key });
            }
        }
    }

    fn reset(&mut self) {
        self.decoder.clear();
        self.pressed.clear();
        self.caps_release_at = None;
        (self.sink)(InputEvent::Reset);
    }
}

fn system_holds(code: u16) -> bool {
    let state = CGEventSourceStateID::CombinedSessionState;
    CGEventSource::key_state(state, code)
        || family_state_keycode(code).is_some_and(|family| CGEventSource::key_state(state, family))
}

unsafe extern "C-unwind" fn tap_callback(
    _proxy: CGEventTapProxy,
    kind: CGEventType,
    event: NonNull<CGEvent>,
    user_info: *mut c_void,
) -> *mut CGEvent {
    // SAFETY: `user_info` points at the `RefCell<Tap>` that `run` keeps alive
    // until the tap is disabled and removed from this thread's run loop.
    let tap = unsafe { &*(user_info as *const RefCell<Tap>) };
    let _ = catch_unwind(AssertUnwindSafe(|| {
        if let Ok(mut tap) = tap.try_borrow_mut() {
            // SAFETY: the system passes a valid event for the callback's duration.
            tap.on_event(kind, unsafe { event.as_ref() });
        }
    }));
    event.as_ptr()
}

fn run(sink: Sink, stop: Arc<AtomicBool>, ready: mpsc::SyncSender<Result<(), InputError>>) {
    let tap = Box::new(RefCell::new(Tap {
        sink,
        decoder: ModifierDecoder::default(),
        pressed: BTreeMap::new(),
        caps_release_at: None,
        next_reconcile: Instant::now() + RECONCILE_EVERY,
        port: None,
    }));
    let user_info = (&*tap as *const RefCell<Tap>).cast_mut().cast::<c_void>();
    let mask: CGEventMask = [CGEventType::KeyDown, CGEventType::KeyUp, CGEventType::FlagsChanged]
        .into_iter()
        .fold(0, |mask, kind| mask | (1 << kind.0));
    // SAFETY: `tap` outlives the event tap; see `tap_callback`.
    let port = unsafe {
        CGEvent::tap_create(
            CGEventTapLocation::HIDEventTap,
            CGEventTapPlacement::HeadInsertEventTap,
            CGEventTapOptions::ListenOnly,
            mask,
            Some(tap_callback),
            user_info,
        )
    };
    let Some(port) = port else {
        let _ = ready.send(Err(InputError::SystemRefused));
        return;
    };
    let (Some(source), Some(run_loop)) =
        (CFMachPort::new_run_loop_source(None, Some(&port), 0), CFRunLoop::current())
    else {
        let _ = ready.send(Err(InputError::Startup("cannot attach the tap to a run loop".into())));
        return;
    };
    // SAFETY: a process-lifetime CoreFoundation constant.
    let mode = unsafe { kCFRunLoopDefaultMode };
    run_loop.add_source(Some(&source), mode);
    CGEvent::tap_enable(&port, true);
    tap.borrow_mut().port = Some(port.clone());
    let _ = ready.send(Ok(()));

    while !stop.load(Ordering::Acquire) {
        CFRunLoop::run_in_mode(mode, RUN_LOOP_SLICE_SECONDS, false);
        tap.borrow_mut().tick(Instant::now());
    }

    CGEvent::tap_enable(&port, false);
    run_loop.remove_source(Some(&source), mode);
    tap.borrow_mut().port = None;
}
