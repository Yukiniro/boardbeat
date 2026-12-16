use tauri::AppHandle;
use tauri::menu::{AboutMetadata, HELP_SUBMENU_ID, Menu, SubmenuBuilder, WINDOW_SUBMENU_ID};

use crate::i18n::Messages;

// Tauri's default macOS menu has English titles. Keep its native actions and
// shortcuts while using the same language as the tray and settings window.
pub fn install(app: &AppHandle, text: &Messages) -> tauri::Result<()> {
    let label = |key| text.menu_label(key);
    let about = AboutMetadata {
        name: Some(app.package_info().name.clone()),
        version: Some(app.package_info().version.to_string()),
        ..Default::default()
    };
    let application = SubmenuBuilder::new(app, &app.package_info().name)
        .about_with_text(label("menu.about"), Some(about))
        .separator()
        .services_with_text(label("menu.services"))
        .separator()
        .hide_with_text(label("menu.hide"))
        .hide_others_with_text(label("menu.hideOthers"))
        .separator()
        .quit_with_text(&text.quit)
        .build()?;
    let file = SubmenuBuilder::new(app, label("menu.file"))
        .close_window_with_text(label("menu.closeWindow"))
        .build()?;
    let edit = SubmenuBuilder::new(app, label("menu.edit"))
        .undo_with_text(label("menu.undo"))
        .redo_with_text(label("menu.redo"))
        .separator()
        .cut_with_text(label("menu.cut"))
        .copy_with_text(label("menu.copy"))
        .paste_with_text(label("menu.paste"))
        .select_all_with_text(label("menu.selectAll"))
        .build()?;
    let view = SubmenuBuilder::new(app, label("menu.view"))
        .fullscreen_with_text(label("menu.fullscreen"))
        .build()?;
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, label("menu.window"))
        .minimize_with_text(label("menu.minimize"))
        .maximize_with_text(label("menu.zoom"))
        .separator()
        .close_window_with_text(label("menu.closeWindow"))
        .build()?;
    let help = SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, label("menu.help")).build()?;
    app.set_menu(Menu::with_items(app, &[&application, &file, &edit, &view, &window, &help])?)?;
    Ok(())
}
