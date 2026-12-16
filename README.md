# BoardBeat

BoardBeat 是一个常驻 macOS 菜单栏和 Windows 系统托盘的机械键盘音效应用。你在任何应用里打字，它都会按每个物理键播放机械键盘录音（内置八种音色，涵盖 Cherry MX 四种轴体、静电容、屈曲弹簧、橘轴和打字机）：按下时出一声，松开时出一声回弹，长按时系统的自动重复不会追加声音。

它只旁听键盘事件，不拦截也不修改，原应用照常收到你的输入。它只读取"哪个物理键按下或松开"，不记录、不保存、不上传你输入的内容。

## 功能

- 键盘上所有物理键都会出声，包括字母、数字、符号、功能键、方向键、左右修饰键、小键盘，以及 Windows 键盘上的 Print Screen、Scroll Lock 和 Pause。
- 空格、回车（含小键盘 Enter）、退格、修饰键各用自己的样本组，其余键共用普通键样本组。
- 每次敲击随机选一条录音，并对响度和音高做轻微变化，同一条录音不会连续出现两次。每个键还有固定的微小音高差，听起来像同一把键盘上的不同键。
- 按键在键盘上的左右位置决定立体声声像，左手区偏左，右手区偏右。
- 八种内置音色的中文名是青轴、茶轴、红轴、黑轴、静电容、屈曲弹簧、橘轴和打字机，英文名是 MX Blue、MX Brown、MX Red、MX Black、HHKB Topre、Buckling Spring、Alps Orange 和 Typewriter。响度已对齐到同一水平，可以在设置窗口或托盘的「音色」子菜单里随时切换，切换立即生效。
- 菜单栏或托盘可以暂停、恢复、切换音色、打开设置和退出。在 Windows 上，左键单击托盘图标打开设置，右键弹出菜单。在设置窗口点击大键帽可以重复试听，使用左右箭头或色点可以切换音色并试听。音效开关旁的通用设置可调整开机自启动、外观和语言。关闭窗口后应用继续在后台运行。
- 设置窗口默认采用 1024 × 448 的左右分栏，左侧调整音色和音量，右侧展示键盘。窗口宽度小于 768 时切换为上下布局。退出后再打开，会恢复上次调整的普通窗口尺寸。
- 在「键盘试听」右侧分别选择配列和外观。默认保留标准配列（macOS 80 键、Windows 79 键），也可选择 68 键紧凑、87 键无数字区或 104 键全尺寸。每种配列都能搭配「经典」或「轻薄」外观。两项选择分别保存在本机，不改变音色、音量或实体键盘的输入。未显示的按键仍可触发打字音效。敲击键盘时，对应的键帽会下沉并高亮，松手时回弹。点击屏幕上的键帽也能试听当前音色，按住多久就隔多久播放回弹声。关闭音效后仍可点击试听。窗口失焦时会清除高亮。
- 运行中切换系统默认输出设备（例如连上蓝牙耳机或拔掉耳机）时，1 秒内自动改用新设备。
- 可以设置开机自动启动：登录后静默运行在菜单栏或托盘，不弹出窗口（macOS 用 LaunchAgent，Windows 用注册表启动项）。
- 音量、暂停状态和所选音色会保存，下次启动时恢复。
- 设置窗口可以在跟随系统、浅色和深色之间切换外观。选择会保存在本机，下次打开窗口时恢复。默认跟随系统。
- 设置窗口的语言可以跟随系统，也可以固定为简体中文、繁體中文或 English。选择会保存在本机，设置窗口和菜单使用同一种语言。在 macOS 上，「跟随系统」读取系统的首选语言，不受终端语言环境影响。默认跟随系统。系统语言是繁体中文（台湾、香港、澳门）时显示繁體中文，其他中文显示简体中文，其余语言显示英文。

## 运行要求

两个平台都需要 Rust stable（[rustup](https://rustup.rs)）、Node.js 20 或更高版本，以及 [pnpm](https://pnpm.io/installation)。pnpm 的版本在 `package.json` 的 `packageManager` 字段。

- **macOS**：10.15 或更高版本，以及 Xcode Command Line Tools（`xcode-select --install`）。
- **Windows**：Windows 10 或 11，Visual Studio Build Tools 里的"使用 C++ 的桌面开发"，Rust 使用默认的 MSVC 工具链。Windows 10 和 11 通常已经自带 WebView2；如果没有，打包出的安装程序会自动下载。

## 本地运行

```bash
pnpm install
pnpm run dev:app
```

### macOS 的输入监控权限

首次运行时，点击输入监控提示右侧的「查看详情」，再点击「请求权限」，在「系统设置 → 隐私与安全性 → 输入监控」中打开 BoardBeat。应用会定期重新检查权限。若系统提示退出并重新打开，请按提示操作。

**开关已打开但仍提示未授权**时，先重新启动 BoardBeat。如果仍然无效，点击提示中的「当前运行的应用」在 Finder 中定位正在使用的副本。在「输入监控」中移除旧的 BoardBeat 条目，重新添加这个副本并开启，再退出重开。多个同名的临时签名版本可能有不同的代码身份。

本机有 Apple Development 证书时，建议使用同一签名和路径反复测试，避免每次构建都生成新的临时签名。运行以下命令后，从 Finder 打开生成的应用：

```bash
pnpm run build:mac:local
open target/debug/bundle/macos/BoardBeat.app
```

直接从终端启动可执行文件（包括 `pnpm run dev:app`）可能使用终端应用的权限。验证打包版本的授权时，请使用上面的 `open` 命令或从 Finder 打开。

### Windows

Windows 不需要任何权限，启动后立即开始监听。

## 编译打包

```bash
pnpm run build:app
```

- **macOS**：产物在 `target/release/bundle/macos/BoardBeat.app` 和 `target/release/bundle/dmg/`。默认使用临时签名，未公证，第一次打开时请在 Finder 中右键点击应用，再选"打开"。
- **Windows**：产物是 `target/release/bundle/nsis/` 下的安装程序，界面有简体中文和英文。当前没有代码签名，SmartScreen 可能提示"已保护你的电脑"，点"更多信息 → 仍要运行"即可。

每个平台只能打包自己的产物，要在对应系统上执行构建。也可以直接用 GitHub Actions 打包，见下一节。

## 持续集成与发布

仓库里有三个 GitHub Actions 工作流。

- `ci`：只在 Ubuntu 上跑一次。前端做 `pnpm exec tsc`、`pnpm run lint`、`pnpm run format:check`、`pnpm run version:check` 和 `pnpm run test:release`。`boardbeat-core` 和 `boardbeat-input` 跑 `cargo test` 和 `cargo clippy -D warnings`。macOS 与 Windows 的键盘监听在同一台机器上交叉 clippy（`aarch64-apple-darwin`、`x86_64-pc-windows-msvc`），不编译 `src-tauri`。安装包仍由 `build` 打。
- `build`：推送到 `main` 时构建 macOS（Apple 芯片和 Intel）的 `.dmg` 和 Windows 的 NSIS 安装程序，在该次运行的 Artifacts 里下载。也可以在 Actions 页面手动运行。推送 `v` 开头的标签时，`build` 创建一个草稿 Release 并附上这三个安装包。
- `release`：只在 Actions 页面手动运行。它在 `main` 上执行 `pnpm release`。推送到 `main` 不会发布。

用户能感知的改动先记一笔 changeset，和代码一起合并到 `main`。几笔说明可以留在 `.changeset/` 里，版本号不变，也不会打标签。

```bash
pnpm changeset
```

选择 `patch`、`minor` 或 `major`，写一句说明。重构、CI 和测试不写 changeset。

要发布时，在干净的、已与 `origin/main` 对齐的 `main` 上运行：

```bash
pnpm release
```

这条命令消费当时全部待发布说明，按其中最高的一级升一个版本，写入 `CHANGELOG.md`，把同一个号同步到 `Cargo.toml`、`Cargo.lock` 和 `src-tauri/tauri.conf.json`，提交并推送 `chore(release): vX.Y.Z`，再推送标签 `vX.Y.Z`。`build` 用该版本的 changelog 条目和安装说明填写草稿 Release。在 GitHub 上检查安装包，再手动发布草稿。

没有待发布说明时，`pnpm release` 不会升版本，也不会给当前的 `0.1.0` 打标签。不要手改那几处版本号。`pnpm run version:check` 在它们不一致时失败。

`package.json` 是 `"private": true`。这个流程不把包发到 npm。

CI 的 macOS 包使用临时签名，更新后可能需要[重新授权输入监控](#macos-的输入监控权限)。

## 测试

```bash
cargo test --workspace                                      # 状态机、键位、音色包、选样、macOS 和 Windows 的按键解码
cargo run -p boardbeat-core --example render                 # 离线模拟一段打字，混音到 out/typing.wav 并报告峰值和削波
cargo run -p boardbeat-input --example listen                # 在真机上逐行打印收到的按键事件，排查某个键不出声时用
```

前端用 [oxlint](https://oxc.rs/docs/guide/usage/linter) 做代码检查，用 [oxfmt](https://oxc.rs/docs/guide/usage/formatter) 做格式化，配置在 `.oxlintrc.json` 和 `.oxfmtrc.json`。shadcn 生成的 `src/components/ui/` 不参与检查和格式化。

```bash
pnpm run lint            # 有警告也算失败
pnpm run format          # 就地格式化
pnpm run format:check    # 只检查，CI 用这个
```

在其他系统上对某个平台的代码做类型检查：

```bash
rustup target add aarch64-apple-darwin x86_64-pc-windows-msvc
cargo clippy --workspace --target aarch64-apple-darwin
cargo clippy --workspace --target x86_64-pc-windows-msvc    # 非 Windows 机器上需要 llvm-rc 来编译应用图标资源
```

CI 只对 `boardbeat-input` 做这两次交叉检查，不编译 `src-tauri`，所以不需要 llvm-rc。

`render` 示例会把一段脚本化的打字（普通文本、长按自动重复、⌘ 和 Shift 组合键、连续退格、小键盘、快速连击）送进与应用相同的状态机和选样逻辑，写出一段可以直接试听的 WAV。

### 键盘预渲染素材

应用直接使用 `src/assets/keyboard/` 中的 WebP，日常开发和打包无需安装 Blender。修改键帽轮廓、材质或灯光后，可在仓库根目录用 Blender 5.3 重新渲染。

```bash
blender -b --factory-startup --python-exit-code 1 -P scripts/render-keyboard.py
```

`keyboard.tsx` 按物理键码和键宽排列按钮，单独绘制字符。`keyboard.css` 对 120 × 126 像素的无字键帽做九宫格缩放，长键只拉伸中间区域。更改素材尺寸或倒角后，需一起检查 `border-image` 的切片位置。深色经典款复用浅色款的 Esc 和按下贴图。

### 键盘试听回归

先运行 `pnpm run dev`。在安装了 Chrome 的电脑上，另开终端运行以下命令。脚本在浏览器中模拟 Tauri 接口，检查两种平台布局和七种窗口尺寸下的音色切换、通用设置、组合键、连击、失焦、鼠标试听与减少动态效果。实际音频和系统级输入仍需在原生应用里验证。下面的命令只为这次检查下载 Playwright，不改 `package.json` 和锁文件。

```bash
pnpm dlx --package playwright node scripts/check-keyboard.cjs
```

## 实机验收清单

下面这些要在 Mac 或 Windows 上用真实键盘验证：

- 在其他应用中打字时有声音，且原应用的输入不受影响
- 长按一个键只有一声按下和一声回弹
- 快速连击和多键滚动不丢声
- 组合键正常，左右修饰键分别出声（macOS 是 ⌘ ⌥ ⌃ Shift，Windows 是 Ctrl Alt Win Shift）
- 主键区回车和小键盘 Enter 都出声
- 菜单栏或托盘的暂停和恢复立即生效
- 首次按键和连续打字时的延迟是否可以接受（应用尝试 256 帧输出缓冲）
- 连续重叠播放时声音没有断裂、重复或破音
- Windows 上：AltGr（右 Alt）只出一声，不会多出一声左 Ctrl；NumLock 打开时按方向键和导航键只出一声

## 项目结构

```
crates/core     平台无关的核心：物理键、键位与声像、音色分组、按键状态机、音色包解码、选样与渲染
crates/input    全局键盘监听：macOS 只监听的 Core Graphics 事件 tap，Windows 低级键盘钩子，按键解码和按住状态对账
src-tauri       Tauri 应用：音频线程（rodio）、菜单栏和托盘、设置持久化、权限流程、前端命令
src             设置窗口（React、Tailwind、shadcn/ui）
sounds          内置音色包，每个子目录一个，启动时全部加载
scripts         音色包导入与切片、键盘预渲染、回归检查和发布脚本
```

整条链路是：系统按键事件 → `boardbeat-input` 归一成物理键的按下、松开、对账释放和重置 → 音频线程里的 `KeyTracker` 决定哪些事件出声 → `VoicePicker` 选录音并计算增益、音高和声像 → `render` 生成这次的声音 → 乘上滑块音量后再加 3 dB，单次击键的峰值被软限制在 −1.5 dBFS 以下 → rodio 混音输出（macOS 用 CoreAudio，Windows 用 WASAPI）。输入回调只往通道里推一个事件，不碰音频设备。音色包之间的 −32 LUFS 对齐是在这 3 dB 之前量的，滑块和这级增益不改变音色之间的相对响度。

平台相关的部分只有 `crates/input`。每个平台分成两层：纯解码（`mac_keys.rs`、`win_keys.rs`），在任何系统上都能跑单元测试；系统调用（`macos.rs`、`windows.rs`），只在对应平台编译。

## 已知限制

- 支持 macOS 和 Windows。在其他系统上应用能打开，可以试听，但不会监听全局按键。
- macOS 在密码框等"安全输入"场景下不向任何事件 tap 发送按键，这时不会出声。
- Caps Lock 在 macOS 上不报告物理松开，应用会在按下 100 毫秒后补一声回弹。
- Windows 不允许普通程序监听以管理员身份运行的窗口（例如任务管理器、管理员终端），焦点在这些窗口时不会出声。需要的话，可以以管理员身份运行 BoardBeat。
- Windows 的锁屏、UAC 确认框和 Ctrl+Alt+Del 界面上不会出声。
- Windows 上由软件模拟的按键（例如按键精灵、AutoHotkey 发出的按键）会被忽略，只有真实敲击才出声。
- 睡眠唤醒、锁屏或权限变化期间丢失的松开事件，会由每 250 毫秒一次的按住状态对账静默修复。

## 音源

八个内置音色都来自以 CC0 1.0 发布的 Freesound 录音：

| 音色 | 录音 | 作者 |
| --- | --- | --- |
| 青轴（MX Blue） | [Mechanical Keyboard 'Cherry Blue Switches'](https://freesound.org/s/382057/) | EricsSoundschmiede |
| 茶轴（MX Brown） | [Mechanical Keyboard Cherry MX Brown](https://freesound.org/s/400167/) | majod |
| 红轴（MX Red） | [Keyboard clicking typing Cherry Red Mechanical](https://freesound.org/s/499773/) | handygaber |
| 黑轴（MX Black） | [leopold fc980m pd cherry mx black.flac](https://freesound.org/s/628325/) | ujonathan |
| 静电容（HHKB Topre） | [Keyboard Typing 7 (HHKB, Topre)](https://freesound.org/s/546164/) | grcekh |
| 屈曲弹簧（Buckling Spring） | [buckling spring keyboard typing](https://freesound.org/s/551404/) | nakkivene66 |
| 橘轴（Alps Orange） | [Typing on Apple Standard Keyboard (ALPS SKCM Orange)](https://freesound.org/s/680714/) | robni7 |
| 打字机（Typewriter） | [Typewriter Typing 04](https://freesound.org/s/801121/) | nvmbky |

MX Blue 用的是 [Keyslam 示例包](https://github.com/gumruyanzh/keyslam-packs/tree/main/examples/mx-blue)里已经切好的样本，`scripts/import-keyslam-pack.py` 可以把其他 Keyslam 格式的音色包转换成本项目的格式。

其余七个是用 `scripts/slice-recording.py` 从整段打字录音里切出来的：找出每次按下的起音和随后较轻的回弹，去掉混进第二次敲击的片段，按低频能量挑出空格和回车、退格用的大键样本，再把响度对齐。需要 ffmpeg 和 numpy：

```bash
python3 scripts/slice-recording.py recording.ogg sounds/mx-brown \
  --id mx-brown --name "MX Brown" --description "轻触 · 声音圆润，段落很轻" \
  --author majod --title "Mechanical Keyboard Cherry MX Brown" --freesound-id 400167 --gain-db 1.7
```

`--gain-db` 用来微调整体响度。调整方法：用 `render` 示例给每个音色渲染同一段打字，用 `ffmpeg -i out/typing.wav -af ebur128 -f null -` 测出积分响度，补到和 MX Blue 一样的 -32 LUFS。

音色包格式见 `sounds/*/pack.json`。内置音色的名字和介绍在 `src/messages.json`，介绍写成「家族 · 听感」。托盘显示「名字 — 介绍」，音色列表右侧只用 ` · ` 前面的家族。`description` 是没有翻译时的简体中文介绍。每个分组（`default`、`space`、`enter`、`backspace`、`modifier`）列出按下（`down`）和回弹（`up`）录音，缺失的分组回退到 `default`。在 `sounds/` 下新建一个目录放入 `pack.json` 和 WAV 文件，下次启动就会出现在音色列表里，`cargo test` 也会自动校验它。
