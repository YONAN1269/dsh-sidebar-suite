# 第二轮评审：性能 / 调优 / Bug（2.0.2 发版前）

- 评审对象：`dsh-sidebar-suite` 2.0.2（兼容 DSH `0.3.0-rc.2`，build `7196f87a`）
- 评审角色：评审工程师（性能与稳定性方向）
- 日期：2026-12-14
- 前置报告：`docs/REVIEW-2.0.2.md`（兼容性评审，8 条发现，2 条 P1 已修）
- 结论：**发现 1 条 P2 性能问题并已修复；其余为可接受的 P3，无阻塞项。** 修复后全量回归 72 套件 / 2,228 通过 / 0 失败 / 6 跳过，可以发版。

---

## 1. 评审范围与方法

本轮不是再读一遍兼容性，而是按"长期挂着跑"的标准查运行时成本与缺陷面。

| 维度 | 做法 | 覆盖对象 |
| --- | --- | --- |
| 定时器 | 逐个列出周期、是否 `unref()`、是否在 dispose 清理、页面隐藏时是否跳过 | 1.5 s 心跳、10 s 强制兜底、2.5 s 配置轮询、3 s 状态轮询、250 ms × 40 配置服务重试、30 s 清理调度、1.5 s 登录抓取轮询 |
| 观察者 | 观察目标、`childList` 范围、回调里的工作量、断连路径 | root 的 `ResizeObserver` / `MutationObserver`、父级 `MutationObserver`、stray 清扫 |
| 热路径 | 每次心跳的逻辑查询数、每次强制 pass 的查询数与 DOM 写入 | `sync()` 快/慢路径、`paint()`、`applyTempRows()`、`expandAllSessions()`、`measureRail()`、`syncChatMode()` |
| 宿主端 | 轮询路由是否扫目录、是否同步 IO、是否有缓存上限 | `temp-session-host.mjs` 的 `status()` / `ensureReady()`、`update-host.mjs`、`web-login-host.mjs`、`window-focus-host.mjs` |
| 样式 | 无限动画、滤镜、`transition: all`、`will-change` | `lib/client.js` 内联样式（仓库无独立 CSS 文件） |
| 缺陷面 | 监听器/定时器泄漏、无界数组、`innerHTML`、跨域防护、teardown 完整性 | 全文件 + 4 个 host 模块 |

约束：本机 DSH 主桌面授权超时，**没有做真实 Chromium 的性能剖析**；下列数字来自仓库自带的 DOM 夹具（`tests/dom-stub.mjs` + `tests/test_094.mjs`）的查询计数与静态推导，不含 GPU/布局耗时。这一点算残余风险，见 §5。

---

## 2. 发现与处置

### R1（P2，已修）空闲心跳每 1.5 s 整文档扫一遍会话行

- 现象：`applyTempRows()` 用 `document.querySelectorAll('[data-row-key^="session:"]')` 找临时会话行。属性**前缀**选择器无法走索引，浏览器要遍历整棵树；聊天记录很长时这棵树会到几千节点。它挂在 1.5 s 快路径上，**即使用户从来不用临时会话也照扫**。
- 为什么不能改成 scoped 查询：宿主的会话行并不只存在于侧栏，主页的最近会话列表也复用 `data-row-key="session:*"`；把查询缩到 `runtime.root` 会让主页那部分徽标消失，属于功能回退。这一点在源码注释里写清楚了，避免下一位维护者"顺手优化"。
- 修法：加 `tempRowsMarked`（`null` = 本轮还没扫过）。只有"宿主报告 0 个临时会话 **且** 上次扫描没标记任何行"时才跳过；其它情况一律照扫，保证：
  - 首次仍扫一次，清掉上一代客户端残留的 TEMP 徽标；
  - 跟踪集合从有到无时，下一次 tick 仍然把徽标摘掉（不会留脏）。
- 证据（同一套夹具，5 个空闲 tick）：
  - 关掉该判断：`G6c -> queries=10`（2 次/tick）
  - 打开该判断：`G6c -> queries=5`（1 次/tick）
  - 无临时会话时，稳态空闲选择器查询从 **80 次/分钟降到 40 次/分钟**（1.5 s × 40 tick）。
- 回归保护：`tests/test_094.mjs` 新增 G6 / G6b / G6c —— 标记、清空后摘标、摘标后不再扫描，三条都锁住。

### R2（P3，保留）3 s 状态轮询常开

`status()` 只回内存快照 + 一次 `statSync(config)`（用于热重载），**没有目录遍历**；20 次/分钟的本地请求换来"改配置文件 ~3 s 生效"。改成按需/降频会牺牲已承诺的热重载手感，收益不成比例。

### R3（P3，保留）窗口拖动时每帧一次完整 pass

`resize` → `scheduleSync()` 经微任务合并，最多一帧一次；`paint()` 全是有守卫的属性写入，实测强制 pass 约 45 次逻辑查询（夹具口径）。这是布局代码的正常成本，且只在用户主动拖拽时发生。

### R4（P3，保留）打开设置页会请求 npm registry

`update-host.mjs` 成功缓存 10 分钟、失败缓存 60 秒、6 s 超时、拒绝跟随重定向、只接受固定 URL 的 JSON。不是轮询，保留。

### R5（P3，保留）API 页可见时每 1.5 s 在 guest 里执行一次取值

这是"扫码登录后自动记住登录"的必要代价；`saveWebLogin()` 用指纹去重，值没变不会写盘，失败重试窗口 4 s，页面隐藏即停。

---

## 3. 复核后判定"没问题"的项

- **定时器**：全部有对应 `clearInterval` / `clearTimeout`；Node 侧定时器都 `unref()`；页面 `document.hidden` 时心跳、轮询、登录抓取都跳过。
- **观察者**：三个 observer 都在 teardown 里 `disconnect()`；父级 observer 只认"自己的 root 被增删"，兄弟节点噪声被过滤（G5 已锁）。
- **无界增长**：`expandCooldown` 以分组 key 为界；`favoriteActionQueue` 有 `FAVORITE_QUEUE_MAX`；`degraded` 台账是有限枚举；`tabRecords` / `tabListeners` 在 teardown 清空。
- **DOM 注入**：全文件唯一一处 `innerHTML` 是插件图标（有信任边界说明），其余全部 `createElement` / `textContent`。
- **宿主路由**：temp / web-login / update / focus 四个模块的每个路由都过 `originGuard`（同源或 `dsh-app://app`）。
- **同步 IO**：`status()`、`config`、`list` 的常规路径只读内存与单文件；目录遍历只发生在 purge / trash 修剪 / 列表刷新这些用户动作或低频任务里。
- **样式**：无 `backdrop-filter`、无 `transition: all`、无 `will-change`；唯一的无限动画是 API 页呼吸点，且 `prefers-reduced-motion: reduce` 下关闭。
- **teardown**：控制栏、页签条、浮层、行菜单、行徽标、`html` 上的属性、全局句柄全部回收；`test_020` 锁"teardown 清行标记"，`test_089` / `test_095` 锁监听器与置前行为。

---

## 4. 修复后的验证

- `npm test`：**72 套件 / 2,228 通过 / 0 失败 / 6 跳过**（修复前 2,225；新增 G6 三条）。
- `node tests/test_094.mjs`：**16 条全绿**（原 13 条 + G6 三条）。
- `npm run check`：`node --check` 六个入口文件全过；`npm pack --dry-run` **26 文件 / 685.7 kB**。
- 兼容性结论不变：`engines.dsh = ">=0.3.0-rc.1 <0.4.0-0"`，rc.2 无需 `allow-version`。

---

## 5. 残余风险（如实记录）

1. **没有真实 Chromium 剖析**：本轮量化来自 DOM 夹具的查询计数，不含样式重算与合成层开销；R1 的收益是"少一次整树遍历"，方向确定，绝对毫秒数未知。
2. **rc.2 未做 GUI 点验**：主桌面授权超时（`switchDesktop('main')` → `not_dispatched`），与第一轮报告 R7 相同；布局代码相对 rc.1 零改动，风险由产物级比对兜底。
3. **R2/R3 是取舍不是缺陷**：若后续收到"笔记本耗电"类反馈，优先动 3 s 状态轮询（降频 + `visibilitychange` 立即补一次），而不是动心跳。