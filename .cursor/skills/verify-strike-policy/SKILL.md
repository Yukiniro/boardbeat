---
name: verify-strike-policy
description: >-
  检查 BoardBeat 的击声策略：真实按下出一声，自动重复、对账、重置、注入按键、AltGr 伪造的左 Ctrl 和 NumLock 伪造的 Shift 不出声，真实松开出一声回弹。
  改 KeyTracker::apply、KeyState::on_record、KeyState::reconcile、physical_key 或 RECONCILE_GRACE 时使用，包括 crates/core/src/tracker.rs 和 crates/input/src/win_keys.rs。
---

# 验证击声策略

用户按下一个物理键时出一声，按住期间系统的自动重复不再出声，真实松开时出一声回弹。对账释放、重置、软件注入的按键、AltGr 伪造的左 Ctrl、NumLock 打开时伪造的左 Shift，都不出声，也不改掉别的键。

这条性质被打破时，长按会连响，丢失的松开会补一声或把下一次按下吃掉，AltGr 会多一声左 Ctrl，方向键会多一声 Shift。

## 何时使用

改动碰到下面任一函数时跑。读 diff 时按函数认，不按文件名猜。

- `crates/core/src/tracker.rs` 的 `KeyTracker::apply`，以及它匹配的 `InputEvent`、`Strike`
- `crates/input/src/win_keys.rs` 的 `KeyState::on_record`、`KeyState::reconcile`、`physical_key`、`RECONCILE_GRACE`、`LLKHF_INJECTED`、`LLKHF_EXTENDED`

只改 `TrackerStats` 的计数、注释，或 `win_keys.rs` 末尾仅在测试里编译的 `mod strike_policy`，不用跑。那些不改变按住集合和出声。

## 为什么是这个检查

要回答的是这两个函数对每一次钩子记录、每一种按住集合是否照承诺出声。检查直接调用仓库里的 `KeyTracker::apply`、`KeyState::on_record` 和 `KeyState::reconcile`。

TLA+ 会把 `match` 再写一份，模型通过时 Rust 仍可能是错的。Kani 和 Creusot 没有装在这个仓库要求的 Rust stable 工具链里，`BTreeSet` 和 `Instant` 也不适合交给它们。扫描码、被点名的标志位、按住集合都是有限的，所以对真实函数做穷尽枚举。

`crates/input/src/strike_policy.rs` 里的 `policy_tracker`、`policy_on_record`、`policy_reconcile` 是承诺的一步转移。同文件里名字像句子的测试把同一些承诺写成写死的步骤。循环负责「每一种输入」。一步就是代码里的一步：一次 `on_record`、一次 `reconcile`，或一次 `apply`。

## 覆盖与同步提交

| 检查 | 文件 | 函数 |
| --- | --- | --- |
| `strike_policy` | `crates/core/src/tracker.rs` | `KeyTracker::apply` |
| `strike_policy` | `crates/input/src/win_keys.rs` | `KeyState::on_record`、`KeyState::reconcile`、`physical_key` |

同步提交：`c7f6322aa09c0e85ea1835978fe67838ef3aae7c`

这个提交上的函数体就是检查描述的代码。其后的 `win_keys.rs` 只在文件末尾多了测试模块 `mod strike_policy`，那三行不改变 `KeyState`。比较函数体时忽略它们。

只有在你重新读过表里的函数、确认检查描述的就是新提交里的那些函数、重新跑过下面的命令、并且用「它必须能失败」里的某一种破坏确认检查仍然会失败之后，才把同步提交改成你刚确认的那个提交。只改了技能的措辞，或还没重新确认，不要改它。

## 怎么跑

在仓库根目录：

```bash
cargo test -p boardbeat-input --lib strike_policy
```

使用仓库要求的 Rust stable（这条检查在 rustc 1.100.1 上跑过）。没有别的工具。调试构建下大约 1 秒。16 个测试都通过才算通过。

## 界限

通过只说明下面这些情况里，真实函数和承诺一致。

`KeyTracker::apply`，对 `PhysicalKey::ALL` 里的每一个键：

- 这个键按住或没按住，并且没有别的键、除它以外全部按住、或全部按住
- 每一对键的四种按住组合
- `KeyT` `KeyH` `KeyE` `ShiftLeft` `ShiftRight` `Space` 的全部 64 种组合
- `ControlLeft` `ControlRight` `AltLeft` `AltRight` `ShiftLeft` `MetaLeft` 的全部 64 种组合

每一种组合都试过下一步：非重复按下、重复按下、松开、对账释放、重置。两个键的任意长短序列因此都被覆盖，因为按住集合只有这四种，下一步又全部试过。三个以上的键同时按住，只在上面两组情景键里穷尽；别的键没有穷尽「恰好按住某三个」这种组合。

`KeyState::on_record` 再送进 `KeyTracker`：

- 扫描码 `0x00` 到 `0xFF`，再加上 `0x100`、`0x11D`、`0x21D`、`0xFFFF`、`u32::MAX`
- 标志：`0`、`LLKHF_EXTENDED`、`LLKHF_INJECTED`、这两者的组合、`LLKHF_ALTDOWN`（`0x20`）、扩展加 Alt、最高位 `0x8000_0000`、扩展加最高位。另有一条扫描码 `0x1E`、标志 `0x80`、`up == false` 的记录，用来确认标志里的 up 位不是第二条松开通道
- 事先没有键按住、所有能映射的键都按住、以及除这条记录对应的键以外都按住

没有枚举全部 `2^32` 个标志值。没点名的位（例如单独的 `0x02`）不在范围内。

`KeyState::reconcile` 再送进 `KeyTracker`：

- 每个键自己处于刚按下、已按 499ms、已按 500ms，系统说它按下或没按下，旁边一个键已经按满 500ms 且系统仍说它按下
- 上面那组打字情景键的每一种「不在 / 未满 500ms / 已满 500ms」和每一种系统按下组合
- 全部键都已满 500ms 且系统都说松开、都说按下，以及全部都未满 500ms
- 左右 Shift 存的是同一个 `vk` `0x10`：系统说这个 vk 仍按下则两个都留；说松开则只放走已满 500ms 的那个。两个都不出声

写死的故事覆盖这些序列：丢失松开后的再次按下、只看到重复随后松开、对账和重置、长按三次重复、左右 Shift 共用同一个 vk、AltGr（扫描码 `0x21D` 和 `0x11D`）加右 Alt、NumLock 下扩展扫描码 `0x2A` 包着左方向键、注入的按下和注入的松开、499ms 与正好 500ms 的对账、修好之后迟到的钩子松开、主键回车和小键盘 Enter。

点名锁定的扫描码：`0x2A` 扩展必须不是键；`0x36` 两种都是右 Shift；左右 Ctrl、左右 Alt、两个 Enter、方向键和数字键不并成同一个键。其余扫描码表行不是这条性质要冻结的：表把某个扫描码指到哪个 `PhysicalKey`，出声规则就按那个键检查。`dangerous_scans_stay_distinct_physical_keys` 另外要求，除了 `0x36`，同一个扫描码的扩展与非扩展不能映射到同一个键。

## 前提

- Windows 这条链上，音频线程按顺序、一次一个地 `apply` `KeyState` 吐出的 `InputEvent`。暂停时 `src-tauri/src/engine.rs` 仍会 `apply`，只是不播放。本检查看的是返回的 `Strike`，不是扬声器响没响。
- `reconcile` 的 `now` 不早于该键记录的 `since`。代码用 `duration_since`，时钟倒退会 panic。这一点没有检查。
- 按微软对 `KBDLLHOOKSTRUCT` 的说明，bit 1（`LLKHF_LOWER_IL_INJECTED`，`0x02`）被置位时 bit 4（`LLKHF_INJECTED`，`0x10`）也一定被置位。所以只判断 `0x10` 就覆盖了软件模拟的按键。单独的 `0x02` 不要求静音。
- 重复按下认的是物理键，不是 vk。对账认的是按下时存下来的 vk。两个键若以同一个 vk 进入 `KeyState`，对账会一起看系统那一个位。低级钩子通常分别送 `VK_LSHIFT` 和 `VK_RSHIFT`。本检查不调用 `GetAsyncKeyState`。
- macOS 的 `Reset`、以及系统标成自动重复的第一次 `Down`，由 `KeyTracker` 的循环覆盖，不经过 `KeyState`。
- 只删掉 `on_record` 里的 `scan > 0xFF`，只要 `physical_key` 对大于 `0xFF` 的扫描码仍返回 `None`，出声不变，检查仍然通过。这行和扫描码表一起挡住 AltGr。把扫描码截成低 8 位再查表，会让 `0x21D` 变成左 Ctrl，`altgr_fake_ctrl_does_not_play` 失败。这一点实际跑过。

## 失败时怎么读

panic 里的英文句子就是被打破的那一步，用的是 `KeyA`、`on_record`、`Strike::Down` 这些代码里的名字。`left` 是代码实际做的，`right` 是承诺。

按失败落在哪一类测试来判断：

- **故事测试和循环一起失败。** 把 panic 里的步骤放到当前的 `apply` 或 `on_record` 上走一遍。每一步都是这个函数做得到的，这就是实现的 bug。不要改承诺，也不要改产品代码，除非用户要求修。把反例用按键顺序讲出来：先发生什么，实际出了哪一声，承诺是不出声或出另一声。
- **只有循环失败，故事通过。** `policy_tracker`、`policy_on_record` 或 `policy_reconcile` 把代码的分支抄错了，或循环构造了代码到不了的状态。这是检查写错了。改检查，让它重新描述代码里那一步，同时保持故事里的句子不变。
- **只有故事失败，循环通过。** 有人把 `policy_*` 改成了和有 bug 的实现一致。这是把检查改弱了，不是实现没问题。把 `policy_*` 改回故事所写的承诺；若产品也错了，按上面的 bug 报告。

承诺是有意改掉的，只在能引用证据时成立：`KeyTracker` 或 `KeyState` 的文档注释、`tracker.rs` / `win_keys.rs` 里原有的单元测试、或 `docs/developing.md` 的实机验收清单。把旧句子、新句子和证据写进你的说明。然后同时改对应的故事和 `policy_*`。不要只改 `policy_*` 让循环变绿。

## 它必须能失败

这些破坏都在当前代码上实际跑过，检查抓住了。复现时只改产品代码里的那一处，跑上面的命令，确认失败，然后把那一处改回去，再跑一次，确认回到通过。不要把破坏留在树上。

| 破坏 | 检查怎么失败 |
| --- | --- |
| `Down { repeat: true }` 也返回 `Strike::Down` | `long_press_plays_one_press_and_one_rebound`：holding KeyA must not play again，实际 `Some(Down(KeyA))` |
| `Release` 在键确实按住时返回 `Strike::Up` | `repair_and_reset_are_silent`：a reconcile release must not play，实际 `Some(Up(KeyA))` |
| 已经按住时，非重复按下改成不出声 | `fresh_press_after_a_lost_release_still_plays`：实际 `None`，承诺 `Some(Down(KeyQ))` |
| 按住时 `Up` 改成不出声 | 回弹消失。`altgr_fake_ctrl_does_not_play` 会少掉 `Up(AltRight)` |
| 重复按下不再 `insert` | `repeat_without_a_press_is_silent_but_the_release_plays`：a repeat still counts as held，实际是空的 |
| `Reset` 不再 `clear` | `repair_and_reset_are_silent`：a reset lets go of every key，实际还按着 1 个键 |
| `let repeat = false` | `long_press_plays_one_press_and_one_rebound`：第二次按下的 `repeat` 仍是 `false` |
| 删掉 `LLKHF_INJECTED` 判断 | `injected_down_does_not_arm_the_key`：注入的 `KeyA` 返回了 `Down { repeat: false }` |
| `(0x2A, true)` 映射成 `ShiftLeft` | `dangerous_scans_stay_distinct_physical_keys`：extended scan 0x2A is the NumLock fake left Shift，实际 `Some(ShiftLeft)` |
| 宽限从 `>= 500ms` 改成 `>` | `reconcile_waits_500ms_and_a_later_hook_up_does_not_play`：正好 500ms 时期望 `Release { key: KeyA }`，实际是空的 |
| 删掉 `scan > 0xFF`，并把扫描码截成低 8 位再查表 | `altgr_fake_ctrl_does_not_play` 多出 `ControlLeft` 的按下和松开 |

只删掉 `scan > 0xFF`、查表仍拒绝大于 `0xFF` 的扫描码时，检查**不会**失败。那一行单独拿掉并不改变出声。

## 不覆盖

- `crates/input/src/mac_keys.rs` 的 `ModifierDecoder::decode`。macOS 上左右修饰键的按下和松开由设备位、家族位和交替决定，现有测试只有几条脚本。这是下一条值得用同样方式检查的性质。
- `macos.rs` 和 `windows.rs` 里真正的系统调用。`windows.rs` 把 `WM_KEYUP` / `WM_SYSKEYUP` 收成 `HookRecord.up`；这一层把按下和松开填反，本检查看不出来。
- `src-tauri/src/engine.rs` 的暂停、音量、设备和预览。暂停时 strike 被算出来然后丢掉。
- `VoicePicker`、`render`、`apply_output_gain`。
- `src/components/keyboard.tsx` 里试听键盘自己的按下高亮。
- `TrackerStats` 的计数。
