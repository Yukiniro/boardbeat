# BoardBeat 发布指南

维护者在 GitHub Actions 手动启动 `release`，最后在 GitHub Releases 人工发布已核验的草稿。普通分支不需要生产密钥。首个带更新器的正式安装包由旧版用户手动覆盖安装一次，下一版才可验证公开分发的完整升级。

## 首次配置

1. 选定密钥保管人。在可信设备上执行下面的命令，按提示设置强密码。已有正式密钥时沿用原密钥，禁止覆盖或在 CI 里生成。将私钥和密码分开加密备份，测试环境使用独立密钥和独立应用标识。
2. 为 `v*` 标签建立启用的 ruleset，禁止篡改或删除，限制创建来源并确认授权发布流程能创建新标签。保护 `main` 和工作流文件。创建 `boardbeat-release` 环境，只允许受信任的正式版本标签部署，按需要配置审核人。不要将生产密钥放入 `boardbeat-preview` 环境或普通仓库 Secrets。
3. 按表配置两个环境 Secrets 和一个仓库变量。公钥必须能被汇总作业读取。文件内容使用 Tauri CLI 生成的完整文本，不要再次编码。只在签名步骤映射官方变量。
4. 检查 Actions 对 `main`、标签和 `workflow_dispatch` 的权限。构建用只读令牌，草稿作业需要 `contents: write`，发布作业还需要 `actions: write`。提前验证规则允许预期操作。

```bash
mkdir -p ~/.tauri
pnpm tauri signer generate -w ~/.tauri/boardbeat.key
```

| 输入 | GitHub 配置 | 用途 |
| --- | --- | --- |
| `~/.tauri/boardbeat.key` 内容 | 环境 Secret `BOARDBEAT_UPDATER_PRIVATE_KEY` | `TAURI_SIGNING_PRIVATE_KEY` |
| 私钥密码 | 环境 Secret `BOARDBEAT_UPDATER_PRIVATE_KEY_PASSWORD` | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` |
| `~/.tauri/boardbeat.key.pub` 内容 | 仓库变量 `BOARDBEAT_UPDATER_PUBLIC_KEY` | 注入客户端并独立验签 |

[Tauri Updater](https://v2.tauri.app/plugin/updater/) 验证包和签名中的版本。Mac 仍用临时签名，未公证。Windows 暂无 Authenticode 签名。将来引入正式系统签名时，先完成平台签名、公证及装订，再生成更新包签名。丢失私钥会使已安装的客户端无法信任新包。若需换钥，先用旧钥签发内置新公钥的过渡版，并为跳过过渡版的用户保留手动路径。疑似泄露时立即暂停发布并走可信的手动换装流程。

## 构建与发布

- 合并前运行 `pnpm run version:check`、`pnpm test:release` 和[常规回归](developing.md)。检查待发布的 Changesets、更新文案、版本级别和最近的 Actions 结果。确认生产公钥与上次发布一致。
- 在 `main` 手动运行一次 `release`。Changesets 更新四处版本和 CHANGELOG，发布脚本提交版本并推送标签。只有新推送的标签才会输出 `tag`。由于 [GitHub 对工作流令牌触发事件的限制](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)，发布作业检查该标签的运行记录后显式派发 `build.yml`。授权维护者本地推送的新版本标签仍走 push 触发。
- `build` 核对仓库、[标签保护状态](https://docs.github.com/en/actions/reference/workflows-and-actions/variables)及版本，使用临时配置启用 `createUpdaterArtifacts`。三组作业各自上传 Actions 制品，只有汇总作业写草稿。聚合前验证三个签名、受签名保护的版本、文件集合、地址与平台，解包检查两个 Mach-O 和 NSIS 内的 PE 架构。上传后下载整个草稿，逐字节比对。若失败，停止发布。
- 人工核对版本、提交、安装说明、下表的五个文件、三份相邻的 `.sig` 和一份 `latest.json`，共九个附件。签名字段保存签名内容。检查更新说明在 `<!-- boardbeat-install -->` 前，后段只在发布页显示。需要多语言发布说明时在 CHANGELOG 中提供翻译，应用按原文显示。
- 在干净环境实装三目标，验证下方清单后再手动公开稳定版。草稿不能用于匿名下载。发布后从未登录环境检查公开地址、重新验签，从前一版执行检查、确认、下载、安装、重启与版本复核。

| 平台键 | 更新包 | 手动安装 |
| --- | --- | --- |
| `darwin-aarch64` | `BoardBeat_X.Y.Z_aarch64.app.tar.gz` | `BoardBeat_X.Y.Z_aarch64.dmg` |
| `darwin-x86_64` | `BoardBeat_X.Y.Z_x64.app.tar.gz` | `BoardBeat_X.Y.Z_x64.dmg` |
| `windows-x86_64` | `BoardBeat_X.Y.Z_x64-setup.exe` | 同一 EXE |

客户端启动后每 12 小时复查一次 GitHub 最新正式版。Rust 持有状态，只接受主窗口确认当前版本。确认后才读取 `https://github.com/Yukiniro/boardbeat/releases/download/vX.Y.Z/latest.json`。下载完成后由插件验签并验证版本，安装前持久化偏好与目标版本。Windows 交给 NSIS 并退出，macOS 替换成功后重启。重启版本低于目标时提示中断。失败后重试先重新检查，下载仍需确认。

## 中断与恢复

- 标签已推送而构建没启动时，先核实标签提交，手动对该标签运行 `build.yml`。不要再次升版。只有标签推送失败、远端确无该标签且版本提交已核实时才重跑发布命令。
- 构建失败且无草稿时修复环境，按原标签重跑。已有草稿或正式版时流程拒绝覆盖。若上传中断，先保存草稿和日志，对比三份 Actions 制品及草稿附件。完整且一致时人工核验即可。若确需重建，由维护者确认后仅移除未公开的残缺草稿，保留标签，再按原标签重跑。源代码有误时发新版本，不移动已有标签。
- 下载中断或签名错误时保留当前应用。检查网络、剩余空间、安装目录和系统策略。Mac 从只读 DMG 运行时先退出并复制到可写应用目录。若旧应用未恢复，退出前先取回已知可用的安装包，安装错误日志中可能有备份路径。不要删除配置、重置系统授权或绕过验签。
- 发布后出现严重问题时暂停分发问题版本，保留可用历史包并发布版本号更高的修复版。无法启动时手动覆盖恢复。客户端不自动降级。

## 验收清单

- [ ] 对照 Actions 记录核对标签和提交，每个新标签一次构建，无变更时零次。与前三次成功构建的各平台中位数比较，耗时增加超过 10 分钟需排查。
- [ ] 从旧版退出后原路径覆盖，再从签名 A 升级到 B。重启后核对窗口、音色、音量、暂停、主题、语言、配列、桌面组件、登录启动及唯一托盘。保持[旧应用标识怎么过渡](developing.md#旧应用标识怎么过渡)。
- [ ] 两种 Mac 实机测试[输入监控恢复](../README.md#打开-macos-输入监控)，Windows 检查默认目录、自选目录、快捷方式、唯一卸载项、取消安装和安全策略拦截。
- [ ] 复测断网、超时、坏清单、篡改包、验签失败、磁盘不足、只读路径及手动恢复。检查重复点击和重启中断。
- [ ] 同机各测十次到监听就绪，中位增量不超过 100 毫秒。空闲和下载时分别打 200 个物理按键，无新增漏键。各测五次冷启动到实际发声，中位增量不超过 1 秒。
