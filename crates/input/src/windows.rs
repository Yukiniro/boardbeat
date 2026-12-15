//! Low-level keyboard hook (`WH_KEYBOARD_LL`) on a dedicated message-loop
//! thread. The hook only observes: every record is passed on unchanged.

use std::cell::RefCell;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::ptr::{null, null_mut};
use std::sync::mpsc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, HC_ACTION, KBDLLHOOKSTRUCT, KillTimer, MSG, PM_NOREMOVE, PeekMessageW,
    PostThreadMessageW, SetTimer, SetWindowsHookExW, UnhookWindowsHookEx, WH_KEYBOARD_LL, WM_KEYUP, WM_QUIT,
    WM_SYSKEYUP, WM_TIMER, WM_USER,
};

use crate::win_keys::{HookRecord, KeyState};
use crate::{InputError, Sink};

const TICK_MS: u32 = 50;
const RECONCILE_EVERY: Duration = Duration::from_millis(250);
const STARTUP_TIMEOUT: Duration = Duration::from_secs(3);

pub struct Service {
    thread_id: u32,
    thread: Option<JoinHandle<()>>,
}

impl Service {
    pub fn start(sink: Sink) -> Result<Service, InputError> {
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let thread = std::thread::Builder::new()
            .name("boardbeat-input".into())
            .spawn(move || run(sink, ready_tx))
            .map_err(|e| InputError::Startup(e.to_string()))?;
        match ready_rx.recv_timeout(STARTUP_TIMEOUT) {
            Ok(Ok(thread_id)) => Ok(Service { thread_id, thread: Some(thread) }),
            Ok(Err(e)) => {
                let _ = thread.join();
                Err(e)
            }
            Err(_) => Err(InputError::Startup("keyboard hook did not start in time".into())),
        }
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        // SAFETY: plain message post; the thread's queue exists before its id
        // is published.
        unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, 0, 0) };
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

struct Hook {
    sink: Sink,
    keys: KeyState,
    next_reconcile: Instant,
}

impl Hook {
    fn on_record(&mut self, record: HookRecord) {
        if let Some(event) = self.keys.on_record(record, Instant::now()) {
            (self.sink)(event);
        }
    }

    fn tick(&mut self, now: Instant) {
        if now < self.next_reconcile {
            return;
        }
        self.next_reconcile = now + RECONCILE_EVERY;
        // SAFETY: reads global key state; any virtual-key value is accepted.
        let released = self.keys.reconcile(now, |vk| unsafe { GetAsyncKeyState(vk as i32) } < 0);
        for event in released {
            (self.sink)(event);
        }
    }
}

thread_local! {
    /// The hook procedure has no user-data pointer. It runs on the thread
    /// that installed it, while that thread waits in `GetMessageW`.
    static HOOK: RefCell<Option<Hook>> = const { RefCell::new(None) };
}

fn with_hook(f: impl FnOnce(&mut Hook)) {
    let _ = catch_unwind(AssertUnwindSafe(|| {
        HOOK.with(|hook| {
            if let Ok(mut hook) = hook.try_borrow_mut()
                && let Some(hook) = hook.as_mut()
            {
                f(hook);
            }
        })
    }));
}

/// Must return quickly: Windows silently removes a low-level hook that keeps
/// exceeding its timeout. Forwarding to the sink is a channel send.
unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, `lparam` points at a valid KBDLLHOOKSTRUCT.
        let info = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
        let record = HookRecord {
            vk: info.vkCode,
            scan: info.scanCode,
            flags: info.flags,
            up: matches!(wparam as u32, WM_KEYUP | WM_SYSKEYUP),
        };
        with_hook(|hook| hook.on_record(record));
    }
    // SAFETY: passes the record on unchanged.
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

fn run(sink: Sink, ready: mpsc::SyncSender<Result<u32, InputError>>) {
    let mut msg: MSG = unsafe { std::mem::zeroed() };
    // SAFETY: plain Win32 calls on this thread. The peek creates the message
    // queue so `Service::drop` can post WM_QUIT to it.
    unsafe { PeekMessageW(&mut msg, null_mut(), WM_USER, WM_USER, PM_NOREMOVE) };
    HOOK.with(|hook| {
        *hook.borrow_mut() = Some(Hook { sink, keys: KeyState::default(), next_reconcile: Instant::now() })
    });
    let handle = unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), GetModuleHandleW(null()), 0) };
    if handle.is_null() {
        HOOK.with(|hook| hook.borrow_mut().take());
        let _ = ready.send(Err(InputError::SystemRefused));
        return;
    }
    let timer = unsafe { SetTimer(null_mut(), 0, TICK_MS, None) };
    let _ = ready.send(Ok(unsafe { GetCurrentThreadId() }));

    loop {
        let got = unsafe { GetMessageW(&mut msg, null_mut(), 0, 0) };
        if got == 0 || got == -1 {
            break;
        }
        if msg.message == WM_TIMER {
            with_hook(|hook| hook.tick(Instant::now()));
        }
    }

    unsafe {
        KillTimer(null_mut(), timer);
        UnhookWindowsHookEx(handle);
    }
    HOOK.with(|hook| hook.borrow_mut().take());
}
