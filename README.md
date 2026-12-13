# Keysound

Keysound 是一个常驻 macOS 菜单栏的机械键盘音效应用。你在任何应用里打字，它都会按每个物理键播放对应的 Cherry MX 青轴录音：按下时出一声，松开时出一声回弹，长按时系统的自动重复不会追加声音。

它只旁听键盘事件，不拦截也不修改，原应用照常收到你的输入。它只读取"哪个物理键按下或松开"，不记录、不保存、不上传你输入的内容。

## 功能

- 键盘上所有物理键都会出声，包括字母、数字、符号、功能键、方向键、左右修饰键和小键盘。
- 空格、回车（含小键盘 Enter）、退格、修饰键各用自己的样本组，其余键共用普通键样本组。
- 每次敲击随机选一条录音，并对响度和音高做轻微变化，同一条录音不会连续出现两次。每个键还有固定的微小音高差，听起来像同一把键盘上的不同键。
- 按键在键盘上的左右位置决定立体声声像，左手区偏左，右手区偏右。
- 菜单栏可以暂停、恢复、打开设置和退出。设置窗口提供音效开关、音量和五种声音的试听，关闭窗口后应用继续在菜单栏运行。
- 音量和暂停状态会保存，下次启动时恢复。

## 运行要求

- macOS 10.15 或更高版本
- Xcode Command Line Tools（`xcode-select --install`）
- Rust stable（[rustup](https://rustup.rs)）
- Node.js 20 或更高版本

## 本地运行

```bash
npm install
npm run tauri dev
```

首次运行时，窗口顶部会提示需要"输入监控"权限。点击"请求权限"，或者到"系统设置 → 隐私与安全性 → 输入监控"里手动打开。授权后应用会在 1.5 秒内自动开始监听。如果没有反应，点窗口里的"重新启动 Keysound"。

开发模式有一个注意点：用 `npm run tauri dev` 从终端启动时，macOS 把输入监控权限记在启动它的终端应用上（Terminal、iTerm、VS Code 或 Cursor 等），所以要在输入监控列表里打开这个终端应用。打包后的 `Keysound.app` 则是给 Keysound 本身授权。

## 打包

```bash
npm run tauri build
```

产物在 `target/release/bundle/macos/Keysound.app` 和 `target/release/bundle/dmg/`。当前没有签名和公证，第一次打开时请在 Finder 中右键点击应用，再选"打开"。

## 测试

```bash
cargo test --workspace                                      # 状态机、键位、音色包、选样、修饰键解码
cargo run -p keysound-core --example render                 # 离线模拟一段打字，混音到 out/typing.wav 并报告峰值和削波
rustup target add aarch64-apple-darwin
cargo clippy --workspace --target aarch64-apple-darwin      # 在非 macOS 机器上对 macOS 代码做类型检查
```

`render` 示例会把一段脚本化的打字（普通文本、长按自动重复、⌘ 和 Shift 组合键、连续退格、小键盘、快速连击）送进与应用相同的状态机和选样逻辑，写出一段可以直接试听的 WAV。

## 实机验收清单

下面这些只能在 Mac 上用真实键盘验证：

- 在其他应用中打字时有声音，且原应用的输入不受影响
- 长按一个键只有一声按下和一声回弹
- 快速连击和多键滚动不丢声
- ⌘、⌥、⌃、Shift 组合键，左右修饰键分别出声
- 主键区回车和小键盘 Enter 都出声
- 菜单栏暂停和恢复立即生效
- 首次按键和连续打字时的延迟是否可以接受（应用尝试 256 帧输出缓冲，设置窗口底部会显示实际缓冲）
- 连续重叠播放时声音没有断裂、重复或破音

## 项目结构

```
crates/core     平台无关的核心：物理键、键位与声像、音色分组、按键状态机、音色包解码、选样与渲染
crates/input    全局键盘监听：macOS 只监听的 Core Graphics 事件 tap、修饰键方向解码、按住状态对账
src-tauri       Tauri 应用：音频线程（rodio）、菜单栏、设置持久化、权限流程、前端命令
src             设置窗口（React、Tailwind、shadcn/ui）
sounds/mx-blue  内置音色包
scripts         音色包导入脚本
```

整条链路是：系统按键事件 → `keysound-input` 归一成物理键的按下、松开、对账释放和重置 → 音频线程里的 `KeyTracker` 决定哪些事件出声 → `VoicePicker` 选录音并计算增益、音高和声像 → `render` 生成这次的声音 → rodio 混音输出。输入回调只往通道里推一个事件，不碰音频设备。

## 已知限制

- 首版只支持 macOS。在其他系统上应用能打开，可以试听，但不会监听全局按键。
- macOS 在密码框等"安全输入"场景下不向任何事件 tap 发送按键，这时不会出声。
- Caps Lock 在 macOS 上不报告物理松开，应用会在按下 100 毫秒后补一声回弹。
- 运行中切换默认输出设备（例如连上 AirPods）时，声音会留在原设备上，直到原设备报错后才自动切换。重新打开应用即可使用新设备。
- 睡眠唤醒或权限变化期间丢失的松开事件，会由每 250 毫秒一次的按住状态对账静默修复。

## 音源

内置的 MX Blue 音色包来自 [Keyslam 示例包](https://github.com/gumruyanzh/keyslam-packs/tree/main/examples/mx-blue)，由 EricsSoundschmiede 在 Freesound 发布的录音 [Mechanical Keyboard 'Cherry Blue Switches'](https://freesound.org/s/382057/) 切分而成，以 CC0 1.0 发布。`scripts/import-keyslam-pack.py` 可以把其他 Keyslam 格式的音色包转换成本项目的格式。

音色包格式见 `sounds/mx-blue/pack.json`：每个分组（`default`、`space`、`enter`、`backspace`、`modifier`）列出按下（`down`）和回弹（`up`）录音，缺失的分组回退到 `default`。
