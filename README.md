# BoardBeat

Open-source mechanical keyboard sounds for macOS and Windows.

BoardBeat sits in the macOS menu bar or the Windows system tray. Type in any app, and each real key press plays a mechanical-keyboard recording: one sound on the way down, and one on the way up. Holding a key does not keep repeating the sound. BoardBeat supports multiple tones.

Visit the homepage at [https://boardbeat.zhanghao.zone](https://boardbeat.zhanghao.zone).

Inspired by [KuroCat](https://github.com/qianyiai/kurocat).

## Download

Download BoardBeat from the public [GitHub release v0.5.0](https://github.com/Yukiniro/boardbeat/releases/tag/v0.5.0).

- **macOS 10.15 or later:** Apple silicon [`BoardBeat_0.5.0_aarch64.dmg`](https://github.com/Yukiniro/boardbeat/releases/download/v0.5.0/BoardBeat_0.5.0_aarch64.dmg) or Intel [`BoardBeat_0.5.0_x64.dmg`](https://github.com/Yukiniro/boardbeat/releases/download/v0.5.0/BoardBeat_0.5.0_x64.dmg)
- **Windows 10 or 11:** x64 installer [`BoardBeat_0.5.0_x64-setup.exe`](https://github.com/Yukiniro/boardbeat/releases/download/v0.5.0/BoardBeat_0.5.0_x64-setup.exe)

On a Mac, open the DMG and drag BoardBeat to Applications. The first time you open it, Control-click the app in Finder and choose Open. These builds use an ad-hoc signature and are not notarized.

On Windows, run the installer. The package is unsigned, so SmartScreen or an organization policy may ask you to confirm the source.

Windows needs no extra permission. BoardBeat starts listening after launch.

### Grant Input Monitoring on macOS

The first time BoardBeat runs, grant Input Monitoring so it can follow the keyboard:

1. Click **Details** on the Input Monitoring prompt.
2. Click **Request permission**.
3. Open **System Settings**, then **Privacy & Security**, then **Input Monitoring**.
4. Turn on BoardBeat.

BoardBeat checks permission again on its own. If macOS asks you to quit and reopen the app, do that.

<details>
<summary>The switch is on, but BoardBeat still says it is not allowed</summary>

Restart BoardBeat first. If the prompt is still there:

1. Click **the app that is running** in the prompt to find that copy in Finder.
2. Remove the old BoardBeat entry from Input Monitoring.
3. Add this copy back and turn it on.
4. Quit BoardBeat, then open it again.

Copies with the same name can still have different code identities when they use ad-hoc signatures.

</details>

## Using BoardBeat

Click the menu bar icon on macOS, or right-click the tray icon on Windows. Drag the volume slider, open **Sound** to preview a tone, and turn typing sounds on or off. You can also pause sounds while the microphone is in use, pause sounds while other apps play, show the desktop widget, launch at login, open Settings, or quit. A left click on the Windows tray icon still opens Settings.

In Settings, switch tones from the sound list or the tray. The change takes effect at once. Click the large keycap to hear the current tone again. Use the arrows or color dots to switch tones and preview them.

**Try the keyboard** lets you pick a layout and a Classic or Slim look. The default is Standard: 80 keys on macOS, 79 keys on Windows. You can also choose Compact (68 keys), Tenkeyless (87 keys), or Full size (104 keys). Click a keycap to preview it. Play next to the keyboard preview runs a short typing sample of about 4.5 seconds. Previewing does not type into other apps.

Turn on **Pause when the mic is in use** or **Pause when other apps play** from the tray or **Settings → Sound**. Both are off by default and work independently. BoardBeat checks whether the microphone or speakers are in use. It does not open the microphone or read audio.

Turn on **Desktop widget** from **Settings → General** or the tray. While you type, the keys you press appear at the top of the screen under the pointer, then fade. The widget does not take focus, and clicks pass through to the window below. You can change its size and choose Classic or Frosted glass.

Appearance can follow the system, or stay Light or Dark. Language can follow the system, or stay 简体中文, 繁體中文, or English. Output device follows the system by default, or you can pin one device in **Settings → Sound**. These choices stay on this computer.

Letters, numbers, symbols, function keys, arrows, modifiers, and the keypad all play sounds. Space, Enter, keypad Enter, Backspace, and modifiers use their own samples. Other keys share the regular key samples.

The [tray menu](docs/tray.png) also has per-tone preview buttons. Previewing another tone stops the previous preview. Click the keycap or name to switch tones. A check mark shows the current choice. The menu stays open after a switch. Closing Settings leaves BoardBeat running in the background. The next launch restores volume, pause state, and tone.

## Updates

BoardBeat checks [GitHub Releases](https://github.com/Yukiniro/boardbeat/releases) at launch and every 12 hours while it runs. Open the update item from the menu bar or tray, or check from **Settings → About**. **Later** skips the download. **Update and restart** downloads and verifies the package; you can keep typing until install and restart, when sounds pause briefly.

**Upgrading from 0.3.1 or earlier:** quit every BoardBeat copy first. On a Mac, download the DMG for your chip, replace the app in its current location, and open it from there. On Windows, run the x64 installer and keep the existing install folder. The first release with the updater needs one manual install.

If the network drops, retry from About. A failed signature check does not install the update. If a new version will not start, download the previous working release, quit BoardBeat, and install over it. Keep the settings folder.

## When the sound is missing

- Global key listening works on macOS and Windows. On other systems, the app can still open and preview sounds.
- Microphone pause follows the system's input activity. A mute button inside a meeting app may leave the device in use. There is a short polling delay. Older macOS versions that cannot query input by process only see input-only devices, so a headset with a microphone may be missed.
- Playback pause follows the system's output activity, including an app that holds the output device without making sound. Older macOS versions that cannot query audio by process cannot tell BoardBeat's own key sounds apart, so this switch stays off.
- macOS does not send keys from password fields and other secure input to event taps, so those keystrokes stay silent.
- Caps Lock on macOS does not report a physical release. BoardBeat plays the release sound 100 milliseconds after the press.
- Windows does not let a normal app listen to windows running as administrator, such as Task Manager or an elevated terminal. Run BoardBeat as administrator if you need sounds there.
- The Windows lock screen, UAC prompt, and Ctrl+Alt+Del screen stay silent.
- Windows ignores keys sent by software such as AutoHotkey. Only real key presses play sounds.
- After sleep, lock, or a permission change, BoardBeat reconciles held keys every 250 milliseconds so a missed release still gets its sound.

## For developers

macOS and Windows both need Rust stable ([rustup](https://rustup.rs)), Node.js 20 or later, and [pnpm](https://pnpm.io/installation). `package.json` pins pnpm to `pnpm@12.29.0`. CI installs Node.js with `node@lts`.

- macOS 10.15 or later, plus Xcode Command Line Tools (`xcode-select --install`).
- Windows 10 or 11, plus the Desktop development with C++ workload in Visual Studio Build Tools. Use the default MSVC Rust toolchain. WebView2 is usually already present; the installer downloads it if needed.

```bash
pnpm install
pnpm run dev:app
```

If this Mac has an Apple Development certificate, keep the same signature and the same path while testing, so each build does not pick up a new ad-hoc identity.

```bash
pnpm run build:mac:local
open target/debug/bundle/macos/BoardBeat.app
```

Launching the binary from a terminal, including `pnpm run dev:app`, may use the terminal app's own Input Monitoring permission. To check a packaged copy, use `open` above or open it from Finder.

Build installers on the target system:

```bash
pnpm run build:app
```

- macOS output is `target/release/bundle/macos/BoardBeat.app` and `target/release/bundle/dmg/`. The default is an ad-hoc signature without notarization.
- Windows output is the installer under `target/release/bundle/nsis/`. The installer UI offers Simplified Chinese, Traditional Chinese, and English.

Pushes to `main` run the GitHub Actions `build` workflow and upload macOS (Apple silicon and Intel) and Windows x64 installers as Artifacts. Protected release tags also produce signed update packages and a manifest, then a draft release for a maintainer to publish. See the [release guide](docs/release.md).

CI macOS packages use an ad-hoc signature. After an update, you may need to grant Input Monitoring again. See [Grant Input Monitoring on macOS](#grant-input-monitoring-on-macos).

The homepage source lives in [`website/`](website/). Open `website/index.html` in a browser, or start any static server in that directory. The live site is [https://boardbeat.zhanghao.zone](https://boardbeat.zhanghao.zone).

BoardBeat supports multiple tones. Built-in recordings come from Freesound keyboard recordings released under CC0 1.0. Authors and sources are in each tone pack's `pack.json`.

A full typing recording can be sliced into a tone pack with `scripts/slice-recording.py`. Tone pack import is not supported yet. Slice and pack format notes are in the [development notes](docs/developing.md).

Tests, CI, release, keyboard assets, and the sound path are in the [development notes](docs/developing.md).

## Open source

BoardBeat is open source. Recordings stay under CC0 1.0; authors and sources are listed above.

Inspired by [KuroCat](https://github.com/qianyiai/kurocat).
