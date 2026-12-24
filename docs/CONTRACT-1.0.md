# 1.0 稳定性契约 / Stability Contract

> 自 **1.0.0** 起，这个插件对自己的公开接口做出承诺：**在 1.x 系列内不做破坏性变更**。
> Starting with **1.0.0**, this plugin makes a promise about its public surface: **no breaking changes within the 1.x line.**

本文件是承诺的唯一出处。README / DETAIL 只是摘要，遇到分歧以本文为准。
This file is the single source of truth. README/DETAIL summarise it; if they ever disagree, this file wins.

---

## 1. 什么算「公开接口」

只有下面四类属于承诺范围。其它一切（内部函数名、内部 `data-dsbs-*` 属性、DOM 结构、CSS 类名、日志文案）**都不承诺**，随时可能为修 bug 或改样式而调整。

Only these four categories are covered. Everything else — internal function names, internal `data-dsbs-*` markers, DOM structure, CSS class names, log wording — is **not** covered and may change at any time.

| # | 公开接口 | 说明 |
| --- | --- | --- |
| 1 | **配置键**（profile `cordis.patch.yml` 与 `temp-session-config.txt`） | 见 §2 |
| 2 | **`sidebarSuite` 服务**（供其它插件调用） | 见 §3 |
| 3 | **宿主 `/api/dsh-temp-session.*` 路由** | 见 §4 |
| 4 | **`<html>` 上的状态属性**（仅列出的一小组） | 见 §5 |

---

## 2. 配置键 / Config keys

### 2.1 profile 配置（`cordis.patch.yml` 的 `config:`）

| 键 | 取值 | 含义 |
| --- | --- | --- |
| `mode` | `b` / `c` / `n` | 启动默认布局：标签页 / 浮层 / 官方默认。旧值 `a` 会自动按 `n` 读取 |
| `tab` | `ext` / `ws` | 标签页布局下先显示哪一组 |
| `showQuickSwitch` | `true` / `false` | 是否在控制栏显示「换布局」按钮（默认 `false`） |
| `focusOnLaunch` | `true` / `false` | 启动完成时把被其它应用盖住的主窗口恢复并置前一次（1.1.3 追加；默认 `false`，仅 Windows，写入插件自己的配置表单，不在 `temp-session-config.txt`） |

### 2.2 临时会话配置（`~/.dsh/dsh-sidebar-suite/temp-session-config.txt`，11 个键）

`SHOW_TEMP_BUTTON`、`TEMP_IN_CHAT_MODE`、`TEMP_BUTTON_STYLE`、`EXPAND_ALL_SESSIONS`、`TEMP_ROW_MENU`、`DELETE_ON_EXIT`、`SCHEDULE_DELETE`、`SCHEDULE_TIME`、`MAX_KEPT`、`KEEP_DELETED`、`KEEP_DELETED_DAYS`

这些键的**名字与含义**在 1.x 内不变；新增键会在文档中标注默认值，不影响旧文件。

**承诺**：1.x 内删除或重命名任一配置键，视为破坏性变更，只会出现在 2.0。
Removing or renaming any config key in 1.x would be a breaking change and will only happen in 2.0.

---

## 3. `sidebarSuite` 服务 / The service

通过 `ctx.inject(['slots'])` 之后由本插件 `ctx.provide('sidebarSuite', …)` 发布。方法签名与语义在 2.x 内不变：

| 成员 | 签名 | 语义 |
| --- | --- | --- |
| `version` | `string` | 插件版本号 |
| `host` | `{ line: '0.3.x', version: string, supported: boolean }` | 2.0.0 起：本构建支持的宿主线、本次实际观察到的宿主版本（可能为空）、运行时闸门是否放行。非 0.3.x 时 `supported:false`，布局路径不运行 |
| `registerTab` | `(descriptor) => dispose` | 注册一个页签，返回自己的注销函数（可直接交给 `ctx.effect`） |
| `unregisterTab` | `(id) => void` | 注销指定页签 |
| `getTabs` | `() => Tab[]` | 当前已注册页签的快照 |
| `activateTab` | `(id) => void` | 切到某个页签（`null` 表示退回内建分组） |
| `getActiveTab` | `() => string \| null` | 当前活动页签 id，没有则 `null` |
| `subscribe` | `(listener) => dispose` | 订阅页签列表/选中变化，返回注销函数 |
| `getLayout` | `() => { mode, tab, activeTab, narrow, rail }` | 当前布局形状 |

**承诺**：1.x 内可以**新增**方法或给返回值**新增**字段（向后兼容），但不会删除已有方法、不会改变已有参数/返回字段的含义。
In 1.x we may **add** methods or **add** fields to return values, but never remove a method or change the meaning of an existing parameter or field.

> 页签只在第一次被打开时才执行 `mount`（懒挂载）；`mount` 抛错只影响它自己那一页。消费方永远只拿到发给它的容器，不能移动或重构宿主 DOM。

---

## 4. `/api/dsh-temp-session.*` 路由 / Routes

由宿主侧 `lib/temp-session-host.mjs` 注册，共 14 条：

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `.status` | GET | 状态与降级原因 |
| `.list` | GET | 当前临时会话列表 |
| `.probe` | GET | 自检 |
| `.paths` | GET | 展示用路径 |
| `.config` | GET / POST | 读写配置（POST 请求体上限 16KB，超限返回 413） |
| `.track` | POST | 登记一个临时会话（1.1.6 起只接受 10 分钟内新建的会话，更早的 id 返回 400 `session is not a new temporary session`；没有目录的 phantom id 与已登记的 id 仍放行） |
| `.untrack` | POST | 取消登记 |
| `.keep-all` | POST | 全部转正（1.1.5 起客户端两步确认：首击进入准备态、5 秒内二次点击才发起；路由与响应形状不变） |
| `.remove` | POST | 删除一个 |
| `.purge` | POST | 清理 |
| `.trash` | GET | 回收站列表（只读；列表本身不触发修剪） |
| `.trash-restore` | POST | 从回收站恢复 |
| `.trash-delete` | POST | 从回收站彻底删除 |
| `.trash-empty` | POST | 清空回收站 |

**承诺**：改状态的接口一律 **POST**（GET 绝不产生副作用）；响应统一形如 `{ ok: true, … }` 或 `{ ok: false, error }`。1.x 内不删除路由、不把 POST 改成 GET、不改变 `ok` 的形状。`.trash` GET 只返回列表，不触发保留期 / 容量修剪；到期与超上限条目的清理由启动引导与定时调度执行，不在列列表时顺手清理。
State-changing routes are POST-only and always answer `{ ok, … }` / `{ ok: false, error }`; this shape holds through 1.x. The `.trash` GET lists entries only — it never prunes; retention passes run on startup bootstrap and on the scheduled timer.

### 4.1 1.1.x 追加的内部路由 / Internal routes added in 1.1.x

下列路由随 1.1.0 / 1.1.3 / 1.1.5 追加，**属于插件内部使用，暂不列入 §1 的稳定性承诺**；路径、方法与响应形状在后续 1.x 仍可能为修 bug 或改体验而调整。此处列出仅为说明本插件实际注册了哪些 Host 接口，消费方插件不应直接调用。

| 路由 | 方法 | 用途 | 追加版本 |
| --- | --- | --- | --- |
| `/api/dsh-sidebar-suite.web-login-load` | GET | 读取某网页（`chat` / `api`）的登录快照 | 1.1.0 |
| `/api/dsh-sidebar-suite.web-login-save` | POST | 保存某网页的登录快照（请求体上限 128KB，超限返回 413） | 1.1.0 |
| `/api/dsh-sidebar-suite.web-login-clear` | POST | 清除某网页的登录快照 | 1.1.0 |
| `/api/dsh-sidebar-suite.focus-window` | POST | Windows-only，启动或「立即试一次」时恢复并置前主窗口；目标 PID 只取 Host 进程父进程链，请求体不能指定 PID | 1.1.3 |
| `/api/dsh-sidebar-suite.update-check` | GET | 只读，向 npm 查询最新版本号，不带本机参数；不跟随重定向、限制响应体大小，版本比较区分预发布版 | 1.1.5 |

**1.1.x 行为说明（`web-login-save`）**：凭据服务不可用或写入失败时，`POST /api/dsh-sidebar-suite.web-login-save` 返回 **HTTP 200**，body 为 `{ ok:false, reason:'credentials-unavailable', savedAt }`，不写明文条目；正常成功仍返回 `{ ok:true, savedAt, source, count }`。

这些内部路由与上面 §4 的 14 条 `dsh-temp-session.*` 路由不同：后者属于承诺范围，上表五条不在。

---

## 5. `<html>` 状态属性（承诺子集）/ State attributes

**只有下面这些**属于公开状态，供样式或其它插件对齐；其余 `data-dsbs-*`（如 `data-dsbs-btn`、`data-dsbs-seg`、`data-dsbs-rail-head` 等纯内部选择器）不在承诺内。

| 属性 | 取值 | 含义 |
| --- | --- | --- |
| `data-dsbs-mode` | `b` / `c` / `n` | 当前布局 |
| `data-dsbs-tab` | `ext` / `ws` | 标签页布局下当前组 |
| `data-dsbs-pop` | `true` | 浮层是否展开 |
| `data-dsbs-rail` | `true` | 是否处于窄栏图标态 |
| `data-dsbs-narrow` | `true` | 侧栏是否窄于 300px（图标/文字切换） |
| `data-dsbs-ptab` | `true` | 是否有插件页签正占用该列 |
| `data-dsbs-expand-all` | `true` | 会话默认全展开是否生效 |
| `data-dsbs-temp-mode` | `slot` / `dom` | 「临时」按钮走宿主插槽还是旧 DOM 路径 |

另外，会话收藏状态存在 renderer `localStorage` 的 `dsh-sidebar-suite:favorites.v1`（1.1.5 追加，按当前 profile 保存，不跨设备同步）；这是 renderer 侧存储键，不是 `<html>` 状态属性，同样不在承诺范围内。

---

## 6. 版本规则 / Versioning

遵循语义化版本（SemVer）：

| 变更类型 | 版本位 | 例子 |
| --- | --- | --- |
| 破坏 §1–§5 任一承诺 | **2.0.0** | 删除配置键、改服务方法签名 |
| 新增向后兼容的能力 | **1.x.0**（minor） | 新服务方法、新配置键（带默认值） |
| 修 bug、改文案、改样式 | **1.x.y**（patch） | 不改接口 |

---

## 7. 宿主兼容范围 / Host compatibility

`engines.dsh = ">=0.3.0-rc.1 <0.4.0-0"`（2.0.2 起；**只兼容 DSH 0.3 系列，下界为实际验证过的最早 0.3 构建**）。

- 已验证：DSH `0.3.0-rc.5`（desktop，build `2166715e`）宿主产物逐项比对 + 契约矩阵 rc.1 / rc.2 / rc.3 / rc.4 / rc.5 五画像；rc.5 的 11 个宿主包除 `package.json`（版本号与依赖版本引用）与 `lib/` 构建产物外全部文件与 rc.4 逐字节相同，构建产物只有 `ui-sidebar/lib/client.js` 与 `dsh-client-modules/lib/index.js` 的内嵌构建号/commit 不同（桌面 asar 侧栏 CSS-module 前缀未变，归一化后与 rc.4 逐字节相同）。1.x 时代的 `0.2.2-rc.1 → rc.5` 与 `0.2.3-alpha.2` 记录见 CHANGELOG。
- **明确拒绝 `0.2.x`、`0.3.0 alpha` 与 `0.4.x`**：0.2 的宿主契约本插件仍能跑，但 2.0.0 起不再声明；alpha 从未验证，不声称兼容；0.4 尚未发布/验证，等有画像再放宽。
- 运行时复核：客户端读 `window.__DSH_BOOT__.release.version`，已知且非 0.3.x 时**完全不碰宿主侧栏**，只保留设置页并记录降级原因。
- 遇到未知宿主时，1.0.0 起会**优雅降级**（隐藏自己的控件、保留宿主原样），而不是把侧栏搞崩。

2.0.0 admits only the 0.3 line; the client re-checks the published release at run time and degrades gracefully on anything else.

---

## 8. 不承诺的部分 / Explicitly out of scope

- 不承诺内部 DOM 结构与 CSS 类名（随时可能为修 bug 调整）。
- 不承诺 `<html>` 上未列出的 `data-dsbs-*` 内部属性。
- 不承诺日志/提示的**逐字文案**（会随语言与措辞优化而变）。
- 不承诺与其它第三方插件在 DOM 层面的相互行为（只保证通过 `sidebarSuite` 服务的协作）。
- 不承诺宿主本身的接口（那是 DSH 的事）。
