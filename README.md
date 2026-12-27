# BoardBeat

免费开源的机械键盘音效，按下和松开各一声。灵感来自 [KuroCat](https://github.com/qianyiai/kurocat)。用 Rust 和 Tauri 写成，运行在 Windows 和 macOS。代码以 [MIT License](LICENSE) 发布。

BoardBeat 常驻 macOS 菜单栏和 Windows 系统托盘。你在任何应用里打字，它按每个物理键播放机械键盘录音。按下时一声，松开时一声回弹。长按触发的自动重复不会再出声。

灵感来自 [KuroCat](https://github.com/qianyiai/kurocat)。KuroCat 用桌面上的小猫跟上每一次敲击。BoardBeat 用机械键盘的声音做这件事，并留在菜单栏或托盘里。

它只旁听键盘事件，不拦截，也不修改。原来的应用照常收到输入。它只读取哪个物理键按下或松开，不记录、不保存、不上传你输入的内容。播放的是机械键盘录音。不同音色的响度对齐到同一水平。录音来自 Freesound 上的 CC0 素材，出处在[音源](#音源)。

BoardBeat is free and open source under the [MIT License](LICENSE). It plays a mechanical-keyboard recording on every key press and release, from the macOS menu bar and the Windows system tray. The idea comes from [KuroCat](https://github.com/qianyiai/kurocat). It is built with Rust and Tauri. It reads which physical key moved. It does not record what you type.

官网首页在 [`website/`](website/)。用浏览器打开 `website/index.html`，或在该目录启动任意静态服务器。下载按钮指向 [GitHub Releases v0.5.0](https://github.com/Yukiniro/boardbeat/releases/tag/v0.5.0)。

## 核心特性

| 特性 | 说明 |
| --- | --- |
| 按下和回弹 | 按下时一声，松开时一声回弹。长按触发的自动重复不会再出声。 |
| 只听不记 | 只读取哪个物理键按下或松开。不拦截输入。不记录、不保存、不上传你输入的内容。 |
| 音色 | 播放机械键盘录音。不同音色的响度对齐到同一水平。在设置窗口或托盘的「音色」里切换，立即生效。点击大键帽可以重复试听。左右箭头和色点用来切换音色并试听。每次敲击随机选一条录音，并轻微改变响度和音高。同一条录音不会连续出现两次。每个键有固定的微小音高差。左手区偏左，右手区偏右。 |
| 哪些键出声 | 字母、数字、符号、功能键、方向键、左右修饰键和小键盘都会出声。Windows 上的 Print Screen、Scroll Lock 和 Pause 也会出声。空格、回车、小键盘 Enter、退格和修饰键各用自己的样本。其余键共用普通键样本。 |
| 键盘试听 | 可以选择配列和外观。默认是标准配列，macOS 为 80 键，Windows 为 79 键。也可以选 68 键紧凑、87 键无数字区或 104 键全尺寸。每种配列可以搭配「经典」或「轻薄」。两项分别保存在本机，不改变音色、音量和真实输入。画面上没有的键仍然会出声。敲击时键帽下沉并高亮，松手回弹。点击键帽可以试听。按住多久，回弹声就隔多久播放。关闭音效后仍可点击试听。窗口失焦时，应用清除高亮。 |
| 连续试听 | 在「键盘试听」旁点击播放，按固定节奏试听约 4.5 秒。普通键、空格、退格和回车随声音下沉、回弹。再次点击、切换音色或配列、窗口失焦都会停止。试听不向任何应用输入文字。 |
| 麦克风使用时暂停音效 | 在托盘或「设置 → 声音」里开启，默认关闭。BoardBeat 每秒检查一次系统报告的音频输入占用状态，不打开麦克风或读取音频。占用时暂停打字和试听，无法判断时也会暂停。检测到空闲后沿用手动开关。桌面组件仍由自己的开关控制。 |
| 其他应用播放时暂停音效 | 在托盘或「设置 → 声音」里开启，默认关闭，和麦克风暂停互不影响。BoardBeat 每秒检查一次其他应用是否正在向输出设备播放，不读取音频。BoardBeat 自己的按键声不算，Windows 的系统提示音也不算。有应用在播放时暂停打字和试听，无法判断时也会暂停。播放停止后沿用手动开关。 |
| [托盘](docs/tray.png) | 在 macOS 上点击菜单栏图标，在 Windows 上右击托盘图标。拖动滑杆调整应用音量。悬停或点击「音色」展开列表，点击行末播放按钮可单独试听，再点停止。试听其他音色会停止上一段。点击键帽或名称才会切换音色，对勾标出当前选择。切换后菜单保持打开。还可以切换打字音效、麦克风自动暂停、播放时自动暂停、桌面组件和开机启动，打开设置或退出。Windows 左键仍打开设置。关闭设置窗口后应用在后台运行，下次启动恢复音量、暂停状态和音色。 |
| 桌面组件 | 在「设置 → 通用」或托盘里打开。打字时，鼠标所在屏幕的顶部中间弹出刚按下的键帽，约 1 秒后上浮淡出，最多同时显示 6 个。组件不抢焦点，点击会穿过它落到下面的窗口。「桌面组件尺寸」是 0 到 100 的滑杆，默认 50，即原来的大小。0 缩小到 0.75 倍，100 放大到 1.5 倍，键帽、间距和动画一起缩放。组件显示时改尺寸，它在原屏幕上重新居中。「桌面组件样式」可选「经典」白色键帽，或「毛玻璃」：键帽下垫一块透出模糊桌面的底板，跟随深浅外观。系统开启降低透明度或增强对比度时，以及在 Windows 10 上，底板改用不透明底。关闭桌面组件后，这两项仍显示但不可调。 |
| 开机启动、外观和语言 | 可以开机自动启动。登录后停在菜单栏或托盘，不打开窗口。macOS 用 LaunchAgent，Windows 用注册表启动项。外观可以跟随系统、浅色或深色，默认跟随系统。设置窗口和托盘一起切换。语言可以跟随系统，或固定为简体中文、繁體中文、English，默认跟随系统。设置窗口和菜单使用同一种语言。在 macOS 上，「跟随系统」读取系统的首选语言，不受终端语言环境影响。系统语言是繁体中文时显示繁體中文。其他中文显示简体中文。其余语言显示英文。这些选择保存在本机。 |
| 输出设备 | 默认跟随系统。应用每 1 秒检查一次系统默认输出设备。默认设备变了就改用新设备，例如接上蓝牙耳机，或拔掉耳机。也可以在设置的「声音」里把「输出设备」固定为某一台。固定后，系统默认设备变了也不跟着换。这台设备拔掉后，音效暂停，列表里显示「未连接」。应用每 3 秒重试一次，设备接回后自动恢复，不会改用其他设备。选择保存在本机。切换设备时会试听一声。 |
| 设置窗口 | 默认 1024 × 448。设置窗口和托盘是浅色毛玻璃，透出模糊后的桌面：macOS 用系统窗口材质，Windows 11 用 Mica，托盘只在卡片下方模糊。系统开启降低透明度或增强对比度时改用不透明底。Windows 10 的设置窗口也用不透明底。宽度达到 768 像素时，左侧是音色和音量，右侧是键盘。宽度小于 768 像素时，键盘改到音色和音量下面。最大化、全屏和最小化时的尺寸不会保存。下次打开时，应用恢复上次保存的窗口尺寸。 |

## 应用更新

BoardBeat 启动时和运行期间每 12 小时检查一次 [GitHub Releases](https://github.com/Yukiniro/boardbeat/releases)。从菜单栏或托盘打开更新项，或进入「设置 → 关于」手动检查。选择「稍后」不会下载。选择「更新并重启」后，下载和验签期间可继续打字，安装和重启时音效会短暂停止。

**从 0.3.1 或更早版本升级**时，请先退出所有 BoardBeat 副本。Mac 用户下载对应芯片的 DMG，把应用替换到原来的位置，再从该位置打开。Windows 用户运行 x64 安装程序，沿用原安装目录。首个带更新器的正式版本需要手动安装一次。

网络中断后可在「关于」重试并重新确认版本。验签失败时不会安装。若新版无法启动，请从发布页下载上一个可用版本，退出应用后覆盖安装，保留配置目录。本地开发包和没有内置更新公钥的构建只提供手动下载入口。

## 运行

macOS 和 Windows 都需要 Rust stable（[rustup](https://rustup.rs)）、Node.js 20 或更高，以及 [pnpm](https://pnpm.io/installation)。`package.json` 的 `packageManager` 把 pnpm 固定在 `pnpm@12.29.0`。CI 用 `node@lts` 安装 Node.js。

- macOS 10.15 或更高，以及 Xcode Command Line Tools。安装命令是 `xcode-select --install`。
- Windows 10 或 11。安装 Visual Studio Build Tools 里的「使用 C++ 的桌面开发」。Rust 使用默认的 MSVC 工具链。系统通常已经带有 WebView2。没有的话，安装程序会下载。

```bash
pnpm install
pnpm run dev:app
```

Windows 不需要额外权限。启动后开始监听。

### macOS 输入监控

第一次运行时按这个顺序授权。

1. 点击输入监控提示右侧的「查看详情」。
2. 点击「请求权限」。
3. 打开「系统设置」，进入「隐私与安全性」，再进入「输入监控」。
4. 打开 BoardBeat。

应用会定期重新检查权限。系统如果要求退出再打开，照做。

<details>
<summary>开关已经打开，提示仍说未授权</summary>

先重新启动 BoardBeat。提示还在的话，继续下面的步骤。

1. 点击提示里的「当前运行的应用」，在 Finder 里定位正在用的那一份。
2. 在「输入监控」里移除旧的 BoardBeat。
3. 把这一份加回去并打开。
4. 退出 BoardBeat，再打开。

同名的临时签名副本可能有不同的代码身份。

</details>

本机有 Apple Development 证书时，用同一签名和同一路径反复测，避免每次构建换成新的临时签名。

```bash
pnpm run build:mac:local
open target/debug/bundle/macos/BoardBeat.app
```

从终端直接启动可执行文件时，系统可能使用终端应用自己的权限。`pnpm run dev:app` 也是这样。要验证打包副本的授权，用上面的 `open`，或从 Finder 打开。

## 做不到的事

- 只有 macOS 和 Windows 会监听全局按键。在其他系统上，应用可以打开，也可以试听。
- 麦克风自动暂停按系统上报的输入活动判断，会议软件内的静音按钮可能不会释放设备。切换时有轮询延迟。旧版 macOS 若缺少按进程查询音频输入的接口，只能检测纯输入设备，可能漏掉带麦克风的耳机。
- 播放时自动暂停按系统上报的输出活动判断，不看音量。应用没在出声但仍占着输出设备时，也算在播放。旧版 macOS 若缺少按进程查询音频的接口，就分不出 BoardBeat 自己的按键声，这个开关不能开启。
- macOS 在密码框等安全输入场景下，不向任何事件 tap 发送按键，这时没有声音。
- Caps Lock 在 macOS 上不报告物理松开。应用在按下 100 毫秒后补一声回弹。
- Windows 不允许普通程序监听以管理员身份运行的窗口，例如任务管理器和以管理员身份打开的终端。焦点在这些窗口时没有声音。需要的话，以管理员身份运行 BoardBeat。
- Windows 的锁屏、UAC 确认框和 Ctrl+Alt+Del 界面上没有声音。
- Windows 上由软件模拟的按键会被忽略，例如按键精灵或 AutoHotkey 发出的按键。只有真实敲击才出声。
- 睡眠唤醒、锁屏或权限变化期间丢失的松开事件，由每 250 毫秒一次的按住状态对账补上。

## 打包

在要出安装包的那个系统上执行：

```bash
pnpm run build:app
```

- macOS 产物在 `target/release/bundle/macos/BoardBeat.app` 和 `target/release/bundle/dmg/`。默认使用临时签名，没有公证。第一次打开时，在 Finder 里右键点击应用，再选「打开」。
- Windows 产物是 `target/release/bundle/nsis/` 下的安装程序。安装界面提供简体中文、繁体中文和英文。安装包没有 Authenticode 签名，SmartScreen 或组织策略可能阻止运行。请核实来源并遵循系统安全提示。

推送到 `main` 时，GitHub Actions 的 `build` 工作流会构建 macOS（Apple 芯片和 Intel）和 Windows x64 的安装包，放在该次运行的 Artifacts 里。受保护的正式标签构建还会生成签名更新包和清单，校验后创建草稿，最后由维护者手动发布。详见[发布指南](docs/release.md)。

CI 的 macOS 包使用临时签名。更新后可能需要重新授权，步骤见上面的[输入监控](#macos-输入监控)。

## 音源

内置录音来自以 CC0 1.0 发布的 Freesound 录音。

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

MX Blue 用的是 [Keyslam 示例包](https://github.com/gumruyanzh/keyslam-packs/tree/main/examples/mx-blue)里已经切好的样本。整段打字录音可以用 `scripts/slice-recording.py` 切成音色包。音色包导入暂时不支持，待实现。切片和包格式写在[开发说明](docs/developing.md)。

## 开源协议与致谢

代码以 [MIT License](LICENSE) 发布。录音仍以 CC0 1.0 发布，作者和出处见上面的音源表。

产品灵感来自 [KuroCat](https://github.com/qianyiai/kurocat)。

## 开发

测试、持续集成、发布、键盘素材和声音链路写在[开发说明](docs/developing.md)。
