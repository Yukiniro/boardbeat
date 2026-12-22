use serde::Deserialize;
use tauri::WebviewWindow;

/// A card in CSS pixels from the top-left corner of its webview.
#[derive(Clone, Copy, Debug, Deserialize)]
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub struct Card {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    radius: f64,
}

// The settings window, the tray and the frosted desktop widget only tint a
// system material. Whenever no material can be placed, the page paints opaque
// surfaces instead, so every answer except `true` means "paint solid".
#[tauri::command]
pub fn set_window_surface(window: WebviewWindow, dark: bool, reduced: bool, cards: Vec<Card>) -> bool {
    let frost = !reduced && !platform::reduced();
    match window.label() {
        "main" => platform::window(&window, dark, frost),
        "tray" | "island" => platform::cards(&window, dark, if frost { &cards } else { &[] }) && frost,
        _ => false,
    }
}

/// Gives the settings window its material before the page can ask for it, so
/// the transparent title bar never shows the desktop unblurred.
pub fn prepare(window: &WebviewWindow) {
    let dark = matches!(window.theme(), Ok(tauri::Theme::Dark));
    platform::window(window, dark, !platform::reduced());
}

/// Removes a window's card materials before the window hides.
pub fn clear_cards(window: &WebviewWindow) {
    platform::cards(window, false, &[]);
}

#[cfg(target_os = "macos")]
mod platform {
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;
    use std::ptr::NonNull;

    use objc2::MainThreadMarker;
    use objc2::rc::Retained;
    use objc2_app_kit::{NSAutoresizingMaskOptions, NSColor, NSView, NSWindow, NSWindowButton, NSWindowOrderingMode, NSWorkspace};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use raw_window_handle::{AppKitWindowHandle, HandleError, HasWindowHandle, RawWindowHandle, WindowHandle};
    use tauri::WebviewWindow;
    use window_vibrancy::{NSVisualEffectMaterial, NSVisualEffectState, apply_vibrancy, clear_vibrancy};

    use super::Card;

    /// Lets window-vibrancy fill any view instead of only a content view.
    struct View<'a>(&'a NSView);

    impl HasWindowHandle for View<'_> {
        fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
            let handle = AppKitWindowHandle::new(NonNull::from(self.0).cast());
            // The borrowed view outlives the handle.
            Ok(unsafe { WindowHandle::borrow_raw(RawWindowHandle::AppKit(handle)) })
        }
    }

    thread_local! {
        static CARDS: RefCell<HashMap<String, Vec<Retained<NSView>>>> = RefCell::new(HashMap::new());
        static WINDOW: Cell<Option<((bool, bool), bool)>> = const { Cell::new(None) };
    }

    pub fn reduced() -> bool {
        // WKWebView does not report prefers-reduced-transparency to the page.
        let workspace = NSWorkspace::sharedWorkspace();
        workspace.accessibilityDisplayShouldReduceTransparency() || workspace.accessibilityDisplayShouldIncreaseContrast()
    }

    fn ns_window(window: &WebviewWindow) -> Option<&NSWindow> {
        let window = window.ns_window().ok()?;
        // Tauri owns this NSWindow for as long as the WebviewWindow exists.
        unsafe { window.cast::<NSWindow>().as_ref() }
    }

    pub fn window(window: &WebviewWindow, dark: bool, frost: bool) -> bool {
        // The material follows the window's appearance by itself, and rebuilding
        // it on every focus would flash the title bar.
        let request = (frost, dark && !frost);
        if let Some((last, placed)) = WINDOW.get()
            && last == request
        {
            return placed;
        }
        let placed = place_window(window, dark, frost);
        WINDOW.set(Some((request, placed)));
        placed
    }

    fn place_window(window: &WebviewWindow, dark: bool, frost: bool) -> bool {
        let Some(ns_window) = ns_window(window) else { return false };
        // The transparent title bar is a separate view, so it needs its own
        // material, or the opaque page color when there is none.
        let title_bar = ns_window.standardWindowButton(NSWindowButton::CloseButton).and_then(|button| unsafe { button.superview() });
        let views: Vec<_> = [ns_window.contentView(), title_bar].into_iter().flatten().collect();
        for view in &views {
            let _ = clear_vibrancy(View(view));
        }
        let placed = frost
            && views.iter().all(|view| apply_vibrancy(View(view), NSVisualEffectMaterial::WindowBackground, None, None).is_ok());
        if placed {
            ns_window.setBackgroundColor(Some(&NSColor::clearColor()));
            return true;
        }
        for view in &views {
            let _ = clear_vibrancy(View(view));
        }
        let [red, green, blue] = if dark { [0x14, 0x17, 0x1f] } else { [0xfb, 0xfc, 0xff] }.map(|c: u8| f64::from(c) / 255.0);
        ns_window.setBackgroundColor(Some(&NSColor::colorWithSRGBRed_green_blue_alpha(red, green, blue, 1.0)));
        false
    }

    pub fn cards(window: &WebviewWindow, _dark: bool, cards: &[Card]) -> bool {
        let (Some(mtm), Some(content)) = (MainThreadMarker::new(), ns_window(window).and_then(|w| w.contentView())) else {
            return false;
        };
        CARDS.with_borrow_mut(|windows| {
            let views = windows.entry(window.label().to_owned()).or_default();
            for view in views.drain(cards.len().min(views.len())..) {
                view.removeFromSuperview();
            }
            let flipped = content.isFlipped();
            let height = content.bounds().size.height;
            for (index, card) in cards.iter().enumerate() {
                let y = if flipped { card.y } else { height - card.y - card.height };
                let frame = NSRect::new(NSPoint::new(card.x, y), NSSize::new(card.width, card.height));
                if let Some(view) = views.get(index) {
                    view.setFrame(frame);
                    continue;
                }
                let view = NSView::initWithFrame(mtm.alloc(), frame);
                // Cards keep their distance from the top edge while the tray grows downward.
                view.setAutoresizingMask(if flipped {
                    NSAutoresizingMaskOptions::ViewMaxYMargin
                } else {
                    NSAutoresizingMaskOptions::ViewMinYMargin
                });
                content.addSubview_positioned_relativeTo(&view, NSWindowOrderingMode::Below, None);
                let state = Some(NSVisualEffectState::Active);
                if apply_vibrancy(View(&view), NSVisualEffectMaterial::Popover, state, Some(card.radius)).is_err() {
                    view.removeFromSuperview();
                    return false;
                }
                views.push(view);
            }
            true
        })
    }
}

#[cfg(windows)]
mod platform {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::num::NonZeroIsize;
    use std::sync::Once;

    use raw_window_handle::{HandleError, HasWindowHandle, RawWindowHandle, Win32WindowHandle, WindowHandle};
    use tauri::WebviewWindow;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::Graphics::Dwm::{DWMWA_USE_IMMERSIVE_DARK_MODE, DwmExtendFrameIntoClientArea, DwmSetWindowAttribute};
    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
    use windows_sys::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
    use windows_sys::Win32::UI::Controls::MARGINS;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, GWL_EXSTYLE, GetWindowLongW, LWA_ALPHA, RegisterClassW,
        SPI_GETHIGHCONTRAST, SW_HIDE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SetLayeredWindowAttributes, SetWindowPos,
        ShowWindow, SystemParametersInfoW, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
    };
    use windows_sys::w;

    use super::Card;

    struct Hwnd(HWND);

    impl HasWindowHandle for Hwnd {
        fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
            let hwnd = NonZeroIsize::new(self.0 as isize).ok_or(HandleError::Unavailable)?;
            // The backdrop window lives until the app exits.
            Ok(unsafe { WindowHandle::borrow_raw(RawWindowHandle::Win32(Win32WindowHandle::new(hwnd))) })
        }
    }

    thread_local! {
        static BACKDROPS: RefCell<HashMap<String, Vec<HWND>>> = RefCell::new(HashMap::new());
    }

    pub fn reduced() -> bool {
        let mut transparency = 1u32;
        let mut size = size_of::<u32>() as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
                w!("EnableTransparency"),
                RRF_RT_REG_DWORD,
                std::ptr::null_mut(),
                (&raw mut transparency).cast(),
                &mut size,
            )
        };
        let mut contrast = HIGHCONTRASTW { cbSize: size_of::<HIGHCONTRASTW>() as u32, ..Default::default() };
        let read = unsafe { SystemParametersInfoW(SPI_GETHIGHCONTRAST, contrast.cbSize, (&raw mut contrast).cast(), 0) };
        (status == 0 && transparency == 0) || (read != 0 && contrast.dwFlags & HCF_HIGHCONTRASTON != 0)
    }

    pub fn window(window: &WebviewWindow, dark: bool, frost: bool) -> bool {
        static FRAME: Once = Once::new();
        // Windows 10 has no Mica and gets the opaque page instead.
        if !frost || window_vibrancy::apply_mica(window, Some(dark)).is_err() {
            let _ = window_vibrancy::clear_mica(window);
            return false;
        }
        // A decorated transparent window can stay blank until its frame changes once (tao#72).
        FRAME.call_once(|| {
            let _ = window.set_decorations(false);
            let _ = window.set_decorations(true);
        });
        true
    }

    // Acrylic fills a whole window, so each card gets an inactive popup of its
    // own size directly beneath the transparent window that draws the card.
    pub fn cards(window: &WebviewWindow, dark: bool, cards: &[Card]) -> bool {
        let (Ok(above), Ok(origin), Ok(scale)) = (window.hwnd(), window.inner_position(), window.scale_factor()) else {
            return false;
        };
        // The backdrops are separate windows, so they must not outlive a hidden window.
        let cards = if window.is_visible().unwrap_or(false) { cards } else { &[] };
        // A click that passes through the desktop widget must pass through its backdrop too.
        let ex_style = unsafe { GetWindowLongW(above.0, GWL_EXSTYLE) } as u32;
        let passthrough = ex_style & WS_EX_TRANSPARENT != 0;
        BACKDROPS.with_borrow_mut(|windows| {
            let backdrops = windows.entry(window.label().to_owned()).or_default();
            for &backdrop in backdrops.iter().skip(cards.len()) {
                unsafe { ShowWindow(backdrop, SW_HIDE) };
            }
            for (index, card) in cards.iter().enumerate() {
                let backdrop = match backdrops.get(index) {
                    Some(&backdrop) => backdrop,
                    None => {
                        let Some(backdrop) = create(passthrough) else { return false };
                        backdrops.push(backdrop);
                        backdrop
                    }
                };
                let px = |value: f64| (value * scale).round() as i32;
                let (width, height, radius) = (px(card.width), px(card.height), px(card.radius));
                let dark = u32::from(dark);
                unsafe {
                    DwmSetWindowAttribute(
                        backdrop,
                        DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
                        (&raw const dark).cast(),
                        size_of::<u32>() as u32,
                    );
                    // Inset a pixel so the region's hard edge stays under the card's border.
                    let region = CreateRoundRectRgn(1, 1, width, height, 2 * radius, 2 * radius);
                    if SetWindowRgn(backdrop, region, 0) == 0 {
                        DeleteObject(region);
                    }
                    let (x, y) = (origin.x + px(card.x), origin.y + px(card.y));
                    SetWindowPos(backdrop, above.0, x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                }
            }
            true
        })
    }

    fn create(passthrough: bool) -> Option<HWND> {
        static CLASS: Once = Once::new();
        let name = w!("BoardBeatTrayBackdrop");
        unsafe {
            let instance = GetModuleHandleW(std::ptr::null());
            CLASS.call_once(|| {
                let class = WNDCLASSW { lpfnWndProc: Some(DefWindowProcW), hInstance: instance, lpszClassName: name, ..Default::default() };
                RegisterClassW(&class);
            });
            let mut style = WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST;
            // Windows only lets clicks through a window that is both layered and transparent.
            if passthrough {
                style |= WS_EX_LAYERED | WS_EX_TRANSPARENT;
            }
            let hwnd = CreateWindowExW(
                style, name, std::ptr::null(), WS_POPUP, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), instance,
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return None;
            }
            // A layered window stays invisible until it is given an opacity.
            if passthrough && SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA) == 0 {
                DestroyWindow(hwnd);
                return None;
            }
            let margins = MARGINS { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
            DwmExtendFrameIntoClientArea(hwnd, &margins);
            if window_vibrancy::apply_acrylic(Hwnd(hwnd), None).is_err() {
                DestroyWindow(hwnd);
                return None;
            }
            Some(hwnd)
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    use tauri::WebviewWindow;

    use super::Card;

    pub fn reduced() -> bool {
        false
    }

    pub fn window(_: &WebviewWindow, _: bool, _: bool) -> bool {
        false
    }

    pub fn cards(_: &WebviewWindow, _: bool, _: &[Card]) -> bool {
        false
    }
}
