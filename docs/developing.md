# 本机开发与键盘声音

开源的 BoardBeat 怎么在本机验证、发布，以及怎么准备键盘声音、节奏和键盘贴图。安装和日常使用写在[仓库首页](../README.md)。

## 仓库里有什么

仓库分成这些目录。

| 目录 | 内容 |
| --- | --- |
| `crates/core` | 平台无关的核心。物理键、键位与声像、音色分组、按键状态机、音色包解码、选样与渲染。 |
| `crates/input` | 全局键盘监听。macOS 上是只监听的 Core Graphics 事件 tap。Windows 上是低级键盘钩子。另外还有按键解码和按住状态对账。 |
| `src-tauri` | Tauri 应用。音频线程用 rodio。还有菜单栏、托盘、设置持久化、权限流程和前端命令。 |
| `src` | 设置窗口。用 React、Tailwind 和 shadcn/ui。 |
| `website` | 官网首页。静态 HTML、CSS 和语言切换脚本，不进入 Tauri 打包。 |
| `sounds` | 内置音色包。BoardBeat 支持多种音色。每个子目录一套键盘录音。启动时全部加载。 |
| `scripts` | 音色包切片、键盘预渲染、回归检查和发布脚本。音色包导入暂时不支持，待实现。 |

键盘监听的平台代码在 `crates/input`。每个平台分成两层。纯解码在 `mac_keys.rs` 和 `win_keys.rs`。这两份在任何系统上都能跑单元测试。系统调用在 `macos.rs` 和 `windows.rs`。它们只在对应平台编译。应用包 `boardbeat` 里还有按平台编译的菜单、界面语言和托盘。

## 怎么验证

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo run -p boardbeat-core --example render
cargo run -p boardbeat-input --example listen
```

`cargo test --workspace` 包含应用包 `boardbeat`。在 Linux 上编译它需要 Tauri 2 的系统包，还需要 `libasound2-dev`，因为 `rodio` 通过 ALSA 出声。包名列在 `.github/workflows/ci.yml` 里。CI 的 Ubuntu 24.04 作业先装好这些包，再跑前两条命令。macOS 和 Windows 的监听只在各自的目标上编译，CI 用下面的交叉检查覆盖它们。应用包里只在 macOS 或 Windows 编译的代码，以及 `i18n.rs` 里那条 macOS 语言测试，由 CI 的 `check-macos` 和 `check-windows` 在对应系统上跑 `cargo test -p boardbeat` 和 `cargo clippy -p boardbeat --all-targets -- -D warnings`。这两项作业会先执行 `pnpm run build`，因为 `tauri-build` 要读取 `dist`。

`render` 把一段脚本化的打字送进与应用相同的状态机和选样逻辑，写出 `out/typing.wav`，并报告峰值和削波。脚本覆盖普通文本、长按自动重复、⌘ 和 Shift 组合键、连续退格、小键盘和快速连击。`listen` 在真机上逐行打印收到的按键事件，用来排查某个键不出声。

前端用 [oxlint](https://oxc.rs/docs/guide/usage/linter) 做检查，用 [oxfmt](https://oxc.rs/docs/guide/usage/formatter) 做格式化。配置在 `.oxlintrc.json` 和 `.oxfmtrc.json`。shadcn 生成的 `src/components/ui/` 不参与检查和格式化。

```bash
pnpm run lint
pnpm run format
pnpm run format:check
```

`pnpm run lint` 把警告也当成失败。`pnpm run format` 就地格式化。CI 跑 `pnpm run format:check`，只检查，不改文件。

在其他系统上对某个平台做类型检查：

```bash
rustup target add aarch64-apple-darwin x86_64-pc-windows-msvc
cargo clippy --workspace --target aarch64-apple-darwin -- -D warnings
cargo clippy --workspace --target x86_64-pc-windows-msvc -- -D warnings
```

在非 Windows 机器上，第二条需要 llvm-rc 来编译应用图标资源。CI 在 Linux 上原生编译 `src-tauri`。它的两次交叉检查只针对 `boardbeat-input`，所以不需要 llvm-rc。

```bash
cargo clippy -p boardbeat-input --target aarch64-apple-darwin -- -D warnings
cargo clippy -p boardbeat-input --target x86_64-pc-windows-msvc -- -D warnings
```

### 提交怎么写

提交信息的第一行写成 `type: subject` 或 `type(scope): subject`。不兼容的改动在冒号前加 `!`。

```text
feat(settings): add a keyboard preview
fix: keep the tray icon after sleep
feat(sound-packs)!: drop the legacy pack format
```

| 部分 | 规则 |
| --- | --- |
| `type` | 只能是 `feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert` 之一。 |
| `scope` | 可以不写。写的话只用小写字母和数字，词之间用一个 `-` 连接，例如 `sound-packs`。没有固定名单。`()` 不能留空。 |
| `subject` | 必须写。以小写英文字母或数字开头，结尾不加句号。GitHub 压缩合并加在末尾的 ` (#123)` 可以保留。 |
| 第一行 | 连同 ` (#123)` 在内，不超过 100 个字符。 |
| 正文 | 可以不写。写的话，和第一行之间空一行。正文不限行宽。`Co-authored-by` 和 GitHub 压缩合并写入的 `---------` 都可以保留。 |

规则只有一份，在 `scripts/commit-message.mjs`。本地钩子和 CI 都用它。

`pnpm install` 会运行 `scripts/install-hooks.mjs`，把这个仓库的 `core.hooksPath` 设成 `.githooks`。之后 `git commit` 会运行 `.githooks/commit-msg`，拒绝不合规则的提交信息。`core.hooksPath` 已经指向别处时，脚本不改它，只提示一句。

CI 的 `commits` 工作流运行下面这条命令。`<base>..<head>` 是这次 pull request 或这次推送新增的提交。更早的历史不检查。`base` 不在这个克隆里时，只检查 `head` 那一笔。第一次推送时 GitHub 把 `before` 写成 40 个 0，也是这种情形。本地钩子可以用 `git commit --no-verify` 跳过，不合规则的提交到了这里仍然失败。

```bash
node scripts/lint-commits.mjs <base>..<head>
```

推送之前，可以在本地跑同一条命令。

```bash
node scripts/lint-commits.mjs origin/main..HEAD
```

合并提交不检查，`git merge` 生成的 `Merge branch ...` 可以直接用。`git revert` 默认生成的 `Revert "..."` 不合规则，要改成 `revert: ...`。压缩合并产生的提交推送到 `main` 之后才被检查。它的第一行来自 pull request 的标题，或者其中唯一一次提交的第一行。所以标题也按这个格式写。`pnpm release` 生成的 `chore(release): vX.Y.Z` 符合规则。

`pnpm run test:commits` 测试这套检查。

### 键盘贴图怎么重渲

应用直接使用 `src/assets/keyboard/` 里的 WebP。日常开发和打包不需要安装 Blender。改了键帽轮廓、材质或灯光之后，在仓库根目录用 Blender 5.3 重新渲染。

```bash
blender -b --factory-startup --python-exit-code 1 -P scripts/render-keyboard.py
```

`src/components/keyboard.tsx` 按物理键码和键宽排列按钮，字符单独绘制。`src/components/keyboard.css` 对 120 × 126 像素的无字键帽做九宫格缩放，长键只拉伸中间区域。改了素材尺寸或倒角之后，一起检查 `border-image` 的切片位置。深色经典款复用浅色款的 Esc 和按下贴图。

### 在浏览器里看键盘界面

原生 Tauri 窗口只在 macOS 和 Windows 上跑。Linux 上用 Vite 开发服务器加浏览器检查设置窗口和桌面组件页面。先运行 `pnpm run dev`。

`pnpm dlx --package playwright node scripts/check-keyboard.cjs` 会把 Playwright 装进 pnpm 的临时目录，但随后启动的 `node` 仍从仓库的 `node_modules` 解析模块，所以 `require("playwright")` 会失败。用仓库里的启动脚本。它在本机还没有 Playwright 时，把包装进 `~/.cache/boardbeat-playwright`，再带着正确的模块路径运行后面的脚本。不改 `package.json` 的依赖，也不改锁文件。

```bash
pnpm run check:keyboard
pnpm run check:update
pnpm run check:frost
pnpm run check:island
```

同一条启动脚本也可以跑自己的 Playwright 脚本：

```bash
pnpm run playwright -- scripts/check-keyboard.cjs
```

检查脚本用系统里的 Google Chrome（`channel: "chrome"`）。运行检查的机器需要能启动 `google-chrome`。

页面脚本执行前注入 `scripts/tauri-mock.js`。它补上前端用到的 `window.__TAURI_INTERNALS__`：`invoke`、`transformCallback`、`unregisterCallback`、`convertFileSrc`，以及 `metadata.currentWindow` / `metadata.currentWebview`。`invoke` 覆盖 `src/lib/boardbeat.ts` 里的全部命令，以及 `listen` 走的 `plugin:event|*`、主题和桌面组件窗口走的 `plugin:window|*`。Node 一侧用 `scripts/tauri-mock.cjs` 的 `injectTauriMock(page, options)`，会先写入 `window.__BOARDBEAT_TAURI_MOCK__`，再注入这份脚本。`options` 可以改 `platform`、`packs`、`locale`、`island`、`islandSize`、`islandStyle`、`windowLabel`、`outputDevices`、`outputDevice` 等。`frost: true` 让 `set_window_surface` 回答系统材质已就位，页面改用半透明霜面；默认回答没有材质，页面用不透明底。`mediaAvailable: false` 模拟分不出谁在播放的旧版 macOS，播放时暂停的开关不能开启。注入后，页面上可以用 `window.__boardbeatMock.emit("key-strike", "KeyA")` 模拟桌面组件收到的按键，用 `window.selectFromTray`、`window.setAudioState`、`window.setInputState` 改模拟状态。`window.setMicActive` 和 `window.setMediaActive` 模拟麦克风占用和其他应用播放，传 `true`、`false` 或表示无法判断的 `null`。`window.setOutputDevices(devices)` 模拟插拔输出设备：传入系统此刻提供的设备列表。选定的设备不在列表里时，模拟的音频状态变为不可用。

```js
const { chromium } = require("playwright");
const { injectTauriMock } = require("./tauri-mock.cjs");

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1024, height: 448 } });
await injectTauriMock(page, { platform: "windows" });
await page.goto("http://127.0.0.1:5391");
```

桌面组件页面是 `http://127.0.0.1:5391/island.html`。注入时把 `windowLabel` 设成 `"island"`。在这个页面上调用 `set_island_size` 或 `set_island_style`，模拟会像后端一样发出 `boardbeat://island-changed`，组件不等下一次按键就换尺寸和样式。

`scripts/check-keyboard.cjs` 在浏览器里模拟 Tauri 接口，检查两种平台布局和七种窗口尺寸下的音色切换、设置面板、输出设备的选择与插拔、麦克风和播放时自动暂停、组合键、连击、失焦、鼠标试听和减少动态效果。`check:update` 还覆盖发现更新、稍后、进度、验签、安装、失败、重试、托盘入口、三种语言与深浅主题。`check:frost` 检查设置窗口、设置抽屉、下拉菜单、详情对话框和托盘在有无系统材质、深浅外观、减少透明度和增强对比度下的底色，托盘交给原生侧的卡片位置和圆角，以及托盘跟着设置窗口切换外观。截图放在 `out/frost-ui`，可用 `BOARDBEAT_FROST_SHOTS` 改目录。`check:island` 检查设置里桌面组件尺寸和样式两行的顺序、0 到 100 的滑杆不显示像素尺寸、键盘和拖动、关闭组件后的禁用态及繁中和英文的窄窗口；桌面组件页面在三种尺寸下的窗口大小、重新居中和键帽缩放，经典样式从不请求系统材质，毛玻璃底板交给原生侧的卡片位置和圆角、深浅外观和不透明回退。截图放在 `out/island-ui`，可用 `BOARDBEAT_ISLAND_SHOTS` 改目录。浏览器里看不到系统材质本身。可通过 `BOARDBEAT_TEST_URL` 和 `BOARDBEAT_UPDATE_SHOTS` 指定地址和截图目录。实际音频、系统级输入和替换安装仍要在原生应用里验证。

## 真机上听键盘和声音

下面这些要在 Mac 或 Windows 上用真实键盘验证。声音和节奏要对上每一次敲击。

- 在其他应用中打字时有声音，而且原来的应用照常收到输入
- 长按一个键只有一声按下和一声回弹
- 快速连击和多键滚动不丢声
- 组合键正常，左右修饰键分别出声。macOS 是 ⌘ ⌥ ⌃ Shift，Windows 是 Ctrl Alt Win Shift
- 主键区回车和小键盘 Enter 都出声
- 菜单栏或托盘的暂停和恢复立即生效
- 确认首次按键和连续打字的延迟可以接受。应用请求 256 帧输出缓冲。设备可能拒绝这个大小
- 连续重叠播放时，声音没有断裂、重复或破音
- Windows 上，AltGr（也就是右 Alt）只出一声，不会多出一声左 Ctrl。NumLock 打开时，方向键和导航键只出一声
- 「输出设备」列出的名字和系统声音设置里的一致。选一台非默认设备后，试听和打字都从这台设备出声。改系统默认输出时，声音不跟着换
- 拔掉选定的设备，几秒内出现「找不到可用的音频输出」，设置里显示「未连接」，声音不会改从其他设备出来。接回后 3 秒左右恢复，不用重启
- 选定的设备重启应用后仍然生效。改回「跟随系统」后，又会跟随系统默认输出
- 选定设备后，首次按键和连续打字的延迟和跟随系统时一样
- 打开「其他应用播放时暂停音效」，在浏览器或音乐应用里播放，两秒内打字和试听停声，主界面和托盘显示「其他应用正在播放」。停止播放后恢复。没有其他应用出声时，连续打字不会把自己暂停。Windows 的系统提示音不触发暂停。打开时 macOS 不弹出新的权限请求
- 在没有按进程音频列表的旧版 macOS 上，「其他应用播放时暂停音效」是灰的，并写明原因
- 设置窗口透出模糊后的桌面，标题栏和内容区是一整块。Windows 11 是 Mica，Windows 10 是不透明浅色底。窗口第一次出现时没有白闪或空白
- 托盘的主卡片和展开的音色列表各自模糊桌面，两张卡片之间和四周仍是清晰的桌面。打开、收起、展开和关闭时，模糊区域跟着卡片，不残留
- 打开 macOS「降低透明度」或「增加对比度」、Windows「透明效果」关闭或高对比度后，切回应用，设置窗口和托盘都是不透明底
- 在设置里切换深浅外观，已打开的托盘跟着变
- 桌面组件尺寸在 0、50、100 时都清晰，经典样式在默认的 50 时和改动前一样。打字时拖动尺寸滑杆，组件在原屏幕顶部重新居中，键帽跟着缩放，不闪烁、不跳到别的屏幕
- 毛玻璃样式的底板透出模糊桌面，底板四周仍是清晰的桌面，键帽进出时模糊区域跟着底板，组件隐藏后不残留。切回经典后不再有模糊
- 毛玻璃样式下，点击组件和底板都穿过去落到下面的窗口。Windows 11 上底板下的模糊层也不挡点击
- 打开降低透明度、增加对比度或在 Windows 10 上，毛玻璃底板是不透明底。深浅外观切换时，组件跟着变

## 集成检查与发版

仓库里有四个 GitHub Actions 工作流。

- `ci` 在 pull request 和推送到 `main` 时运行。Ubuntu 24.04 上的 `check` 做前端的 `pnpm run build`、`pnpm run lint`、`pnpm run format:check`、`pnpm run version:check`、`pnpm run test:release`、`pnpm run test:commits` 和 `pnpm run test:island`。`pnpm run build` 先跑 `tsc`，再用 Vite 打包设置窗口 `index.html` 和桌面组件 `island.html` 两个入口。Rust 侧先装 Tauri 2 的 Linux 系统包和 `libasound2-dev`，再跑 `cargo test --workspace` 和 `cargo clippy --workspace --all-targets -- -D warnings`，应用包 `boardbeat` 也在内。macOS 与 Windows 的键盘监听在同一台机器上对 `boardbeat-input` 交叉 clippy，目标是 `aarch64-apple-darwin` 和 `x86_64-pc-windows-msvc`。`check-macos` 和 `check-windows` 分别在 `macos-latest` 和 `windows-latest` 上先 `pnpm run build`，再跑 `cargo test -p boardbeat` 和 `cargo clippy -p boardbeat --all-targets -- -D warnings`。Intel Mac 的安装包仍由 `build` 打。
- `commits` 在 pull request 和推送到 `main` 时，用 `node scripts/lint-commits.mjs <base>..<head>` 检查新增提交的提交信息。规则见[提交怎么写](#提交怎么写)。
- `build` 在推送到 `main` 时构建安装包，放在该次运行的 Artifacts 里。也可以在 Actions 页面手动运行。受保护的正式版本标签还会触发签名、清单校验和草稿创建。新标签由 `release` 作业推送时，该作业显式派发 `build.yml`。配置和重跑步骤见[发布指南](release.md)。
- `release` 只在 Actions 页面手动运行。它在 `main` 上执行 `pnpm release`。推送到 `main` 不会发布。

用户能感知的改动先记一笔 changeset，和代码一起合并到 `main`。几笔说明可以留在 `.changeset/` 里。在有人运行 `pnpm release` 之前，版本号不变，也不会打标签。

```bash
pnpm changeset
```

选择 `patch`、`minor` 或 `major`。再写一句说明。重构、CI 和测试不写 changeset。

要发布时，在干净的、已与 `origin/main` 对齐的 `main` 上运行：

```bash
pnpm release
```

有待发布说明时，这条命令消费当时全部说明。它按其中最高的一级升一个版本，并写入 `CHANGELOG.md`。同一个号会写进 `package.json`、`Cargo.toml`、`Cargo.lock` 和 `src-tauri/tauri.conf.json`。然后它提交并推送 `chore(release): vX.Y.Z`。接着推送标签 `vX.Y.Z`。`build` 用该版本的 changelog 条目和安装说明填写草稿 Release。在 GitHub 上检查安装包，再手动发布草稿。

没有待发布说明时，这条命令不升版本。`CHANGELOG.md` 里没有当前版本的条目时，它退出，也不打标签。已经有当前版本的条目时，它推送标签 `vX.Y.Z`。远程已经有这个标签，而且标签指向同一次发布时，它只报告标签已存在。当前版本是 `package.json` 里的号。不要手改那几处版本号。`pnpm run version:check` 在它们不一致时失败。

`package.json` 是 `"private": true`。这个流程不把包发到 npm。

### 更新签名和升级

应用名和安装包前缀用 `BoardBeat`，可执行文件、脚本路径与工作流附件前缀用 `boardbeat`。Windows 的 `bundle.publisher` 显式设为 `BoardBeat`，避免 Tauri 从历史标识推导发布者。这项元数据不提供 Authenticode 签名。

应用内更新使用 `Yukiniro/boardbeat` 的 Release。确认目标版本后读取 `https://github.com/Yukiniro/boardbeat/releases/download/vX.Y.Z/latest.json`。保留 Tauri 规定的清单名与 `.sig` 后缀。正式构建用仓库变量 `BOARDBEAT_UPDATER_PUBLIC_KEY` 生成临时配置，本地和主分支没有公钥时只提供手动下载。密钥来自受限环境 `boardbeat-release`。

| 本地文件或值 | GitHub Actions Secret | Tauri 构建变量 |
| --- | --- | --- |
| `~/.tauri/boardbeat.key` 的内容 | `BOARDBEAT_UPDATER_PRIVATE_KEY` | `TAURI_SIGNING_PRIVATE_KEY` |
| 密钥密码 | `BOARDBEAT_UPDATER_PRIVATE_KEY_PASSWORD` | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` |

仅受信任的 `v*` 标签构建应取得生产密钥。启用前保护标签和密钥，备份私钥与密码。公钥文件为 `~/.tauri/boardbeat.key.pub`，将其内容内置到更新器。续发版本沿用同一密钥对。不要把私钥、密码或带密钥的环境文件放进仓库或附件。

#### 旧应用标识怎么过渡

先保留已发布的 `app.keysound.desktop`。修改标识会改变 Tauri 的配置目录，也可能让 WebView 看不到原有偏好。启动时优先读取 `boardbeat.theme`，仅在新值缺失或无效时复制有效的 `keysound.theme`。旧值留给回退版本，后续选择只写新键。

将来切换到 `app.boardbeat.desktop` 前，先验证以下路径。

- **配置。** 过渡版把主题、键盘样式和布局导出为已校验的偏好。新版仅在目标文件不存在时从旧目录导入 `settings.json` 和偏好，原子写入并读回校验。保留源文件，不搬整个 WebView 数据库。覆盖跳过过渡版和回退场景。
- **macOS。** 保持应用安装位置稳定。临时签名或换标识都可能触发重新授权。用打包应用验证输入监控、实际打字音效和权限恢复。不要复制系统授权记录。
- **登录启动。** 插件按产品名登记 Mac LaunchAgent 和 Windows Run 值。检查旧路径和启用状态。仅为原先已开启的用户修复指向旧副本的路径，不增加第二个启动项。
- **Windows。** 保持 NSIS 产品名、主程序名和安装范围。当前 Tauri CLI 2.13.1 的 NSIS 模板从 `Uninstall\BoardBeat` 的 `UninstallString` 恢复安装位置。发布者变化会切换厂商注册表子键，可能重置安装器语言。保留旧子键供回退使用。验证默认目录和自选目录的覆盖安装、快捷方式、唯一卸载项及卸载后保留数据。
- **跨版本。** 0.3.1 用户需手动覆盖安装首个带更新器的版本。再验证应用内升级。不要同时改变更新公钥和应用标识。覆盖重复启动、旧副本仍在运行和升级重启，确认只有一个托盘、一个键盘监听和一份音效。新版在注册监听前启用单实例插件。旧版不参与此协议，首次覆盖时需退出全部旧副本。

## 多种音色怎么准备

BoardBeat 支持多种音色。音色包导入暂时不支持，待实现。

`scripts/import-keyslam-pack.py` 可以把 Keyslam 格式的音色包转成本项目的格式。

整段打字录音用 `scripts/slice-recording.py` 切出来。脚本找出每次按下的起音和随后较轻的回弹，并丢掉混进第二次敲击的片段，好让切开的声音仍跟着键盘的节奏。更低沉的击键分给空格，其次是回车和退格。最后一步是对齐响度。运行脚本需要 ffmpeg 和 numpy。

```bash
python3 scripts/slice-recording.py recording.ogg sounds/example-pack \
  --id example-pack --name "Example" --description "家族 · 听感" \
  --author AUTHOR --title "Recording title" --freesound-id 123456 --gain-db 1.7
```

`--gain-db` 微调整体响度。用 `render` 示例给每个音色渲染同一段打字。再用下面的命令测出积分响度，补到同一水平，例如 -32 LUFS。

```bash
ffmpeg -i out/typing.wav -af ebur128 -f null -
```

音色包格式见 `sounds/*/pack.json`。BoardBeat 支持多种音色。内置音色的名字和介绍在 `src/messages.json`。介绍写成「家族 · 听感」。托盘菜单用 `—` 把名字和介绍连在一起。音色列表右侧只用 ` · ` 前面的家族。`description` 是没有翻译时的简体中文介绍。每个分组列出按下录音 `down` 和回弹录音 `up`。分组名是 `default`、`space`、`enter`、`backspace` 和 `modifier`。缺失的分组回退到 `default`。在 `sounds/` 下新建一个目录，放入 `pack.json` 和 WAV 文件。下次启动时，它会出现在音色列表里，`cargo test` 也会校验它。

## 声音怎样跟着按键走

系统按键事件进入 `boardbeat-input`，归一成物理键的按下、松开、对账释放和重置。音频线程里的 `KeyTracker` 决定哪些事件出声。`VoicePicker` 选录音，并计算增益、音高和声像。`render` 生成这次的声音。输出再乘上滑块音量，然后加上 3 dB。单次击键的峰值被软限制在 −1.5 dBFS 以下。rodio 把声音混到输出设备。macOS 用 CoreAudio。Windows 用 WASAPI。

输入回调只往通道里推一个事件，不碰音频设备。音色包之间的 −32 LUFS 对齐是在这 3 dB 之前量的。滑块和这级增益不改变音色之间的相对响度。
