# 侧栏布局大师 · Sidebar Suite

> **中文**：**这是一款专门针对改进 DSH 左侧栏体验的插件。** 左侧栏里「扩展」和「工作区」永远在抢同一块高度；装了几个插件之后，找一个入口要滚半天；项目一多，扩展就被挤没。它只解决这一处，但要把它做到**既强实用、又好看**：标签页 / 浮层 / 官方默认三种布局一键切换、**默认布局就在本页最上方**、会话列表默认全部展开、临时会话默认在退出 DSH 时删除（每天定时清理默认关，可在本页开启）；界面全程沿用宿主原生配色、圆角与间距，不另起一套皮肤。
>
> **English**: **This is a plugin dedicated to improving the DSH sidebar experience.** The panels group and the workspaces group fight for the same vertical space; once you install a few plugins, finding anything means scrolling; add more projects and the panels vanish entirely. It fixes only that one surface, but fixes it properly — **seriously practical and native-looking**: three layouts in one click, the **startup-default picker at the very top of this page**, an always-expanded session list, temp sessions deleted when DSH quits by default (daily cleanup off unless enabled), and a UI built entirely from the host's own colours, radii and spacing instead of a custom skin.
>
> **宿主要求 / Host requirement**：**仅兼容 DSH 0.4.x**（`engines.dsh = ">=0.4.0-rc.1 <0.5.0-0"`；已核对 **0.4.0-rc.1**，build `ffc697be`）。0.3.x 请用插件 2.0.5；0.2.x 请用插件 1.1.9；0.5 及以后需等新版本。 / **DSH 0.4.x only** (`engines.dsh = ">=0.4.0-rc.1 <0.5.0-0"`, verified against **0.4.0-rc.1**, build `ffc697be`); 0.3.x stays on 2.0.5, 0.2.x stays on 1.1.9 and 0.5+ needs a newer release.
>
> **当前版本 / Current**：**3.0.0** — 兼容 DSH **0.4.0-rc.1**（build `ffc697be`）：0.4 把运行时重新完整打进 `resources/app.asar`，并从本机 asar 提取 23 个 `@deepseek-ai/*` 宿主相关包与留存的 0.3.0-rc.5 提取目录逐文件比对。侧栏契约保持兼容——`SidebarRoot.tsx` 只把指针跟踪迁到 `scroll-handoff`（去掉 `.quietBars`，改用 `data-sidebar-scrollbar-quiet` 属性）、给 `sidebar.workspaces` 新增 `collapsed` owner prop、微调 macOS `topStrip` 拖拽条件；`scrollRegion` → `scrollArea`（同一套四行 Grid）、`panelList` / `regionArea`、`[data-slot="sidebar.workspaces"]`、`sidebar.session.action`、`sidebar.panellist.actions`、`sidebar.workspaces.session.row.action` 全部保留。`ui-workspace` 新增工作区搜索/标题栏、`EditProjectDialog`、`SearchResultItem` 与公开的 `connectWorkspace`；右侧栏拆成新包；`plugin-manager` / `app-boot` 的 `engines.dsh` 校验和 bundle 清单规则未变。布局与插槽代码保持零改动；本轮把宿主线从 0.3 切到 0.4（单宿主线主版本 3.0.0）、新增 0.4 契约画像与 `scroll-handoff` DOM 断言，并修复一处真实的投影缓存路径缺陷：现代 DSH 会话 id 自带 `session-` 前缀、缓存文件就是 `<id>.json`，旧写法会拼成 `session-session-…` 导致清理/标题回退找不到文件。 / **3.0.0** targets DSH **0.4.0-rc.1** (build `ffc697be`): its runtime ships fully inside `resources/app.asar`; 23 host-side `@deepseek-ai/*` packages were extracted and diffed against the saved 0.3.0-rc.5 tree. The sidebar contract is preserved — `SidebarRoot.tsx` only moves pointer tracking into `scroll-handoff` (dropping `.quietBars` in favour of `data-sidebar-scrollbar-quiet`), adds a `collapsed` owner prop to `sidebar.workspaces`, and tweaks the macOS `topStrip` drag condition; `scrollRegion` → `scrollArea` (same four-row grid), `panelList` / `regionArea`, `sidebar.workspaces`, `sidebar.session.action`, `sidebar.panellist.actions` and `sidebar.workspaces.session.row.action` all remain. `ui-workspace` adds workspace search/header, `EditProjectDialog`, `SearchResultItem` and a public `connectWorkspace`; the right sidebar moved to new packages; `plugin-manager` / `app-boot` keep the same engines gate and bundle manifest. Layout and slot code is unchanged; this release switches the single supported host line from 0.3 to 0.4 (major 3.0.0), adds the 0.4 contract profile and a `scroll-handoff` DOM assertion, and fixes a real projection-cache path bug: modern DSH Session ids already carry the `session-` prefix and their cache file is `<id>.json`, so the old helper built a non-existent `session-session-…` path for cleanup/title fallback.

---

## 布局 / Layouts

| 模式 / Mode | 中文 | English |
| --- | --- | --- |
| `b` 标签页 / Toggle (**默认 / default**) | 两组共用一栏，用顶部按钮互斥切换，侧栏再长也不打架。 | Both groups share one space; the bar swaps between them. The sidebar stays short. |
| `c` 浮层 / Overlay | 工作区常驻，扩展以浮层盖在上面，随时展开/收起。 | Workspaces stay put; panels open as a floating layer you can show or hide. |
| `n` 官方默认 / Default | 两组都常驻，插件既不写隐藏样式也不在运行时隐藏任何一组。 | Both groups stay exactly as DSH drew them; no layout override at all. |

> **0.5.0 砍掉了旧的 `a` 折叠布局。** 它用两个独立开关控制两组，4 种组合里有 2 种是无效状态：两组都收起 = 空白侧栏，两组都展开 = 与官方默认完全相同；剩下「只留一组」两态又已被 `b` 标签页覆盖。控件语义也与「互斥胶囊」冲突，窄侧栏里两个箭头只能靠单/双折线区分。旧配置里的 `mode: a` 现在自动按官方默认打开。Removed because it had no useful, unique state and added two dead states.

每张布局卡片都画了示意图，选中的那张标着「当前默认 / Current」。点一下就通过官方配置层写入，**立刻生效、下次启动照旧**。
Each card draws a small diagram of its layout, and the selected one is marked as the current default. A click writes through the official config layer — **effective immediately and on every future launch**.

## 这是一款什么插件 / What this plugin is

**定位 / Focus**：只做左侧栏。不改会话内容、不换模型、不做独立面板、不接云端服务 —— 把「找得到、切得快、看着顺」这一件事做透。
**In one line**: this is a **sidebar-experience plugin**, and nothing else. It does not touch your conversations, swap models, add a floating dashboard or call a server; it makes the one strip on the left findable, fast and calm.

### 强实用性 / Seriously practical

- **设置项置顶 / Settings first** — 图形化设置被提到详情页最上方，长说明、版本信息、组件列表都排在它后面；打开页面第一眼就能改启动默认布局。The graphical defaults are pinned above the long description, version info and component list.
- **窗口被盖住能拉回来 / Bring the window back（1.1.3，Windows；1.1.5 加自测）** — 详情页「窗口」开关打开后，DSH 启动完成时会把被其他全屏应用盖住的主窗口恢复并置前一次；默认关闭，仅 Windows，运行中不反复抢焦点。1.1.5 旁边加「立即试一次」，当场显示成功 / 失败 / 系统不支持，不用重启验证。The opt-in Window switch restores and foregrounds the main window once after launch when another app covers it; off by default, Windows only, and it never steals focus repeatedly while running. Since 1.1.5 a Test now button reports success, failure or unsupported immediately, without a restart.
- **会话收藏 / Session favorites（1.1.5）** — 会话行悬浮多一颗星，右键菜单多「收藏会话」；收藏后标题前显示金色 ★，列表顶部出现可折叠的「收藏夹」分组（数量、最近更新排序、归档会话不显示、当前打开的收藏高亮、超过 8 条自动出现标题搜索），行高/字号/缩进对齐宿主会话行；状态存本机 profile，重启和双窗口都保留。装了 `@michengai/dsh-archive-manager` 时优先共用它的收藏集合，并隐藏自己那颗星，避免双星。Favorited rows get a gold star before the title and a collapsible 收藏夹 group above the workspace list, matching the host row rhythm, marking the open favorite and offering a title filter past eight items; state is per profile and shared across windows. When archive-manager is present its favourite set is reused and its star wins so titles never show two stars.
- **版本一眼可见 / Update check（1.1.5）** — 详情页标题旁显示当前版本和 npm 最新版本；有新版本时给一个「复制更新命令」按钮。只查版本号，不上传本机信息，结果缓存 10 分钟。The settings header shows current and latest npm versions; a newer version offers a one-line install command to copy. It sends no local data and caches the lookup for ten minutes.
- **收起再展开不跑位 / Pills stay put（2.0.1）** — Windows 标题栏下点「收起侧边栏」再展开，`对话 / Chat / API` 仍贴在品牌右侧，不会跑到左边压住字标，品牌也保持紧凑缩放。Collapsing and re-expanding the sidebar keeps the page pills on the right of the wordmark; the brand stays compact and the pills never cover it.
- **会话与默认分离 / Session ≠ default** — 侧栏上临时换布局只影响本次会话，不写盘；只有详情页的设置会改默认值。Switching from the sidebar bar is session-only; only this page changes the startup default.
- **零侵入 / Zero rewrites** — 只往 `<html>` 上写属性、加一条控制栏，绝不重构宿主 DOM，React 重绘后自动重新挂载，也不影响 `dsh-deepseek-chat` 这类别的插件。Only `<html>` attributes and one control bar; the host's markup is never restructured, everything re-resolves after React rebuilds, and other sidebar plugins keep working.
- **会话不用再点「展开其余」/ No more "Show N more"** — 已展开的分组不再折成 5 条，展开完成后「收起」按钮不再显示；按宿主自己的按钮展开、不改宿主 DOM。折叠的分组保持折叠（那是宿主自己的持久化状态）。`EXPAND_ALL_SESSIONS=off` 可恢复原样。Expanded groups are driven through the host's own overflow button until nothing is hidden; folded groups stay folded because that state belongs to the host store. `EXPAND_ALL_SESSIONS=off` restores DSH's folding.
- **临时会话 / Temporary session** — 点「临时」在左侧栏开一个**真正的 DSH 会话**（原生窗口、当前模型与工具链、可并行多任务），**默认在退出 DSH 时删除**（0.8.0 起先移进本机回收站留 7 天，误删可恢复）；**每天定时清理默认关**，需要时在本页开启并设时间；两个开关都在本页顶部，改完立即生效。Opens a real DSH session in the sidebar with the native window and current model/toolchain; it is **deleted when DSH quits by default** (since 0.8.0 the bytes go to a local trash for 7 days first), while the **optional daily cleanup is off by default** — both switches live at the top of this page.
- **删错了能捡回来 / Deletion is undoable（0.8.0，0.8.1 补细节）** — 删除改成先把会话移进本机回收站（保留 7 天可改、上限 20 条 / 200MB），详情页「最近删除」里能恢复、彻底删除、清空；恢复出来的是普通会话，不再算临时。列表以会话自己的标题开头（取不到时显示 ID），页脚写明「共 N 条 · 占用 · 上限 20 条 / 200MB」；「彻底删除」「清空」要点两次并可以「取消」，任何其它操作都会解除那个确认。Deletion moves the session into a local trash first (7 days by default, capped at 20 items / 200 MB); the "Recently deleted" section restores, purges or empties it, and a restored session becomes an ordinary one. The list leads with the session's own title, the footer states the caps and the total, and both irreversible buttons ask twice with an explicit cancel.
  - 已知边界 / known limit：`trash/<条目>/meta.json` 是用户目录里的普通文件。手改其中的 `bytes` 可以绕过体积上限——列表刻意读这个缓存值（不每次递归走盘，8000 个文件时这是 531ms 与 25ms 的差别），要发现「被改过」就得重新走一遍盘，正好抵消掉这个优化。属于自担风险。`bytes` in `meta.json` is trusted as a cache on purpose; hand-editing it is the owner's own risk.
- **生命周期一页管完 / Manage the lifecycle in one place（0.8.4–0.8.5）** — 详情页新增「当前临时会话」区：列出此刻所有临时会话（标题取自会话缓存，取不到显示 ID），每条都能「保留为正式会话 / 立即删除」，与侧栏右键菜单同一批动作、同一批后端路由；「全部保留」一键把整个列表转正（单次写盘）。清理策略区同时显示「上次清理」结果与「下次定时清理」时间——以前它们只出现在反馈报告里。An "Active temporary sessions" section lists every temp session with keep/delete actions shared with the row menu, a Keep-all button promotes the whole list in one store write, and the policy card shows the last cleanup result and the next scheduled run — facts that previously only reached the feedback report.
- **反馈有确定入口 / Feedback that reaches someone** — 详情页底部三个按钮：复制报告（自动带上版本、系统、布局、最近错误；0.7.5 起末尾附 Discussions 与 issue 地址）、预填的 GitHub Issue、插件市场规定的评论区。Three channels at the bottom of this page, with version, OS, layout and last error already filled in; since 0.7.5 the copied report also ends with the Discussions and issue addresses.
- **不联网 / Offline** — 收款码随插件打包由宿主本地提供，配置只落在本机 profile。The QR ships with the bundle and is served locally; config stays in your profile.
- **界面双语 / Bilingual UI** — 界面文案、本详情文档与设置说明中英对照；随包附带的分步使用说明（`使用说明.md`）为中文。UI labels, this document and the settings copy are bilingual; the shipped step-by-step guide (`使用说明.md`) is in Chinese.

### 美观性 / Looks native

- **不另起一套皮肤 / No custom skin** — 颜色、边框、文字层级全部取宿主的设计变量（`--dsw-alias-*`），深色 / 浅色主题自动跟随，侧栏里不会出现一块「外来的」色块。Colours, borders and text levels come from the host's own design tokens, so light and dark themes both look native.
- **栅格对齐 / On the host's grid** — 控制栏不是另起一条边距：它镜像宿主每一个行都在用的 `margin-inline: calc(var(--dsh-sidebar-paint-inset) + 1px)`，所以胶囊的左缘和「新会话」按钮、会话行的左缘在同一条竖线上（0.8.10 修掉了 4px 的偏差；宿主调整 inset 时自动跟随）。The bar mirrors the inline margin every host row uses, so the pill lines up with the New-session button and the session rows above and below it.
- **视觉重量对齐 / Same visual weight** — 0.2.9 起控制栏换成 **28×26 的图标按钮 + 16px 矢量图标**：三个布局装进一枚圆角胶囊（选中项白底 + 1px 投影），动作按钮用 1px 竖线分隔。图标是 CSS mask（`currentColor` 上色），所以跟着宿主主题走；窄侧栏只留图标，宽于 300px 时动作按钮把文字长回来。Since 0.2.9 the bar is 28×26 icon buttons with 16 px vector glyphs: the three layouts share a rounded pill (active = light fill + 1 px shadow), and a 1 px divider separates the action buttons. The glyphs are CSS masks painted in `currentColor`, so they follow the host theme; icon-only when narrow, labelled again past 300 px.
- **看得懂的示意图 / Diagrams, not words** — 三张布局卡各画一个 36×24 的迷你侧栏示意，选中的那张标「当前默认」，不用读说明也能分辨。Each layout card draws a 36×24 mini sidebar and marks the current default.
- **不遮挡、不闪烁 / No jumps** — 隐藏分组用 `display:none` + `aria-hidden` + `inert`，切换是纯 CSS 显隐，不卸载重建节点；浮层用 10px 圆角和柔和阴影盖在工作区上方，不把内容挤走。Pure-CSS show/hide, no unmounting; the overlay uses a 10 px radius and a soft shadow.
- **标记不破坏行高 / Unobtrusive badges** — 「临时」标签由 CSS `::after` 画在会话行上，不插入新节点，行高、缩进、悬停态跟原生会话完全一致。The TEMP badge is a CSS pseudo-element, so rows keep their native height, indent and hover state.
- **克制 / Restrained** — 没有弹窗、没有引导蒙层、没有独立设置窗口；新增内容只收在侧栏顶部一排按钮和本页原有的卡片里。No popups, no onboarding overlay, no separate settings window.

## 支持作者 / Support the author

如果这个插件让你每天少滚几次侧栏，欢迎请作者喝杯咖啡 —— **完全自愿，无任何回报承诺，也没有付费墙**。
If this plugin saves you a few scrolls every day, you can buy the author a coffee. **Entirely voluntary, no rewards promised, no paywall.**

![微信支付收款码 / WeChat Pay QR code](assets/wechat-pay.jpg)

**微信支付 / WeChat Pay** — 打开微信「扫一扫」即可 / open WeChat → Scan.
作者本机另外把同一个码登记进了 **dsh-tip-jar 打赏罐**；那份注册表属于本机配置，**不随本插件分发**。
The author also registers the same QR locally in the **dsh-tip-jar** sponsor centre; that registry is **not shipped with this bundle**.

---

## 反馈 / Feedback

插件详情页最下面有一块「反馈 · Feedback」：写一句描述，然后选三个按钮之一 ——「复制反馈内容」把「描述 + 环境」整段放进剪贴板；「在 GitHub 提 issue」打开一个**已填好标题和正文**的 issue 页面；「插件市场评论区」打开 `dsh-market` 规定的那条插件讨论。
The plugin detail page ends with a **Feedback** box: describe the problem, then **Copy report**, **Open an issue** (pre-filled), or **Marketplace comments** — the discussion thread the plugin market defines for this plugin.

DSH 宿主没有第三方插件的反馈字段（插件管理详情页不读 `bugs`）；`package.json` 的 `bugs.url` 是 npm 标准字段，只给工具/网页用。市场这一侧由 `dsh-market` 规定：每个插件一条 GitHub Discussion，落在公开目录仓库 `awesome-dsh-plugin/awesome-dsh-plugin`，标题带 `plugin:YONAN1269/dsh-sidebar-suite`。所以本插件直接接了这条，而不是再自造第四个入口。
DSH itself defines no feedback field for third-party bundles; the market's `dsh-market` does: one GitHub Discussion per plugin in the public catalog repository, keyed on `plugin:<owner/repo>`.

自动带上的环境信息：插件版本（读自 `package.json`）、DSH 桌面客户端版本、Node / Electron、操作系统与位数、当前默认布局、临时按钮模式、临时会话数、后端路由条数、最近一次清理结果、最近一次错误。
The report always carries: plugin version (read from `package.json`, so it cannot drift from the code you run), desktop client version, Node / Electron, OS and arch, current layout, Temp-button mode, tracked session count, registered route count, the last cleanup result and the last error.

- 草稿存在浏览器本地 `localStorage` 的 `dsh-sidebar-suite:feedback-draft`，关掉页面再回来还在。 / The draft lives in `localStorage`, so closing the page does not lose it.
- 不想跳浏览器就走剪贴板 —— 0.7.5 起报告末尾自带 Discussions 与 issue 地址，粘过去即可送达（**复制不会自动发送**）。 / Prefer to stay in the app? Since 0.7.5 the copied report ends with the Discussions and issue addresses; copied text is never sent automatically.
- **作者在哪收到 / Where the author sees it**：issue 进本仓库 [Issues](https://github.com/YONAN1269/dsh-sidebar-suite/issues)（仓库所有者默认自动 watch，会收到通知；也可在仓库页 `Watch` → `All Activity` 确认）；市场评论进 [目录仓库的 Discussions](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/discussions?discussions_q=%22plugin%3AYONAN1269%2Fdsh-sidebar-suite%22)（**不在本仓库**，作者需要 watch 那条讨论）；统一收件箱 [github.com/notifications](https://github.com/notifications)。
- 市场评论区第一次打开可能显示「There are no matching discussions.」——说明还没人留言；回 DSH 插件市场点该插件卡片的「评论」，第一条留言会自动建帖。 / If the marketplace thread is empty, press "评论 / Comments" on the plugin card inside the market — the first comment creates the discussion.
- 直接开网页：[Issues](https://github.com/YONAN1269/dsh-sidebar-suite/issues/new/choose)（问题）、[Discussions](https://github.com/YONAN1269/dsh-sidebar-suite/discussions)（用法讨论）。

---

## 控制栏在哪 / Where the controls are

侧栏顶部是一条分段控件：`[标签页 | 浮层 | 官方默认] │ 动作按钮`。三个互斥，装在同一枚胶囊里，选中的那个白底高亮；竖线右边是当前布局专用的动作按钮（换标签页、浮出面板）。**官方默认没有任何动作按钮**（竖线一并隐藏），但胶囊保留 —— 这是 `showQuickSwitch: false` 时唯一的退出口。
The toolbar is one segmented control: `[toggle | overlay | default] │ actions`. The three are mutually exclusive inside a single pill with the active one highlighted; right of the divider sit the buttons that act on the chosen layout. Default has no actions, but the pill always stays visible so the user can switch back.

`换布局 / Cycle` 默认不出现（`showQuickSwitch`），打开后和其它动作按钮共用同一套图标。`Cycle` is off by default and shares the icon set when enabled.

0.8.3 的窄条入口：`[data-dsbs-rail-menu]` 是控制栏的**兄弟节点**，只在两种宽度出现。1) <100px（`data-dsbs-rail`）时控制栏整条隐藏，浮层放三种布局（复用 `setMode()`，仍为会话级）和新建临时会话（复用 `createTempSession()`）；2) 100–170px 时控制栏还在、只有「临时」座位被 `[data-dsbs-temp-solo]` 藏掉，此时浮层**只放临时会话那一项**，布局按钮不重复出现。宽栏下节点带 `hidden`，插件页签占列时同样隐藏。浮层是 `position:fixed`，Esc、外侧点击、离开该宽度都会关闭并回焦；创建在途时该行与宽栏按钮一致地置灰并显示「正在创建…」。

**这两档背后宿主真实的宽度**（按 0.2.2-rc.5 源码与构建产物核对）：`columns.ts` 固定 `SIDEBAR_MIN=264`、`SIDEBAR_MAX=420`、`SIDEBAR_COLLAPSED=56`；`AppFrame.tsx:188` 在 `drawer || darwin || windowsTitlebar` 时把折叠宽度取 **0**，否则 56；`preload-app.cjs:1787` 在 win32 上无条件写 `data-windows-titlebar`。所以 **Windows 桌面版折叠后是 0px**（列被 `overflow:hidden` 裁掉，`width>0` 不成立），这枚菜单在桌面版不出现；浏览器版与 macOS 版折叠成 56px 图标条，才走 `rail` 档。展开态由宿主拖拽，范围 264–420，这一段由 `data-dsbs-narrow`（<300 只显示图标）承担。100–170px 只剩浏览器抽屉（视口 <768 且非 Windows 标题栏）里窗口约 150–220px 宽时才可能出现，保留它是为了让「临时座位被藏、又没有入口」的死状态不会出现。
Rail entry (0.8.3): `[data-dsbs-rail-menu]` is a **sibling** of the toolbar and appears at two widths. Below 100px (`data-dsbs-rail`) the toolbar is hidden, so the panel hosts the three layouts (through `setMode()`, session-only) and the temp session (through `createTempSession()`); between 100 and 170px the toolbar stays and only the Temp seat is hidden by `[data-dsbs-temp-solo]`, so the panel carries the temp action alone and never repeats the pills. A `hidden` attribute removes it in wide columns and while a plugin tab owns the column. The fixed panel closes on Escape, outside pointerdown, or leaving the band, handing focus back; while a create is in flight the row disables and says so, exactly like the wide button.

**Real widths behind those two bands** (host 0.2.2-rc.5, source and built artifact both checked): `dsh-client-ui-layout/src/client/columns.ts` fixes `SIDEBAR_MIN=264`, `SIDEBAR_MAX=420`, `SIDEBAR_COLLAPSED=56`, and `AppFrame.tsx:188` sets `collapsedWidth` to **0** when `drawer || darwin || windowsTitlebar`, else 56. `lib/preload-app.cjs:1787` writes `data-windows-titlebar` unconditionally on win32, so **the Windows desktop build collapses to 0px** — the column is clipped by `overflow:hidden`, `width>0` fails, and this menu never appears. Browser and macOS builds collapse to the 56px rail, where it does. Expanded columns drag between 264 and 420, and that range is covered by `data-dsbs-narrow` (<300). The 100–170px band survives only in the browser drawer (viewport <768, non-Windows caption), when the viewport is roughly 150–220px wide; it is kept so that case never ends up with a hidden Temp seat and no entry point.

## 第三方页签 / Third-party tabs（0.3.0）

侧栏从 0.3.0 起是一个**可插拔的页容器**：别的插件通过 `ctx.sidebarSuite` 注册自己的页，用户点一下就能在你的界面和你自己的界面之间切换。

```js
export const inject = ['sidebarSuite']

export function apply(ctx) {
  ctx.effect(() => ctx.sidebarSuite.registerTab({
    id: 'my-plugin',
    title: { zh: '我的面板', en: 'My panel' },
    icon: '<svg viewBox="0 0 16 16">…</svg>',   // 或一个 emoji
    order: 100,
    mount(container, tab) {
      container.textContent = 'hello'
      return () => { /* 清理 */ }
    },
  }))
}
```

设计取舍 / Why it looks like this：

- **给 DOM 容器，不给 React 组件** — 消费方可以是任何技术栈写的插件，不必和本插件的 React 版本对齐。A plain container works for every consumer regardless of framework.
- **懒挂载** — `mount` 只在页签第一次被打开时执行，没打开过的页签不跑任何代码。Mount runs on first activation only.
- **`registerTab` 返回自己的 dispose** — 正好是 `ctx.effect` 要的形状，消费方不用自己维护注销；消费方卸载时页签自动消失。The returned disposer plugs straight into `ctx.effect`.
- **同 id 重注册 = 原地替换** — 客户端热重载会重复注册，替换能保证只有一个页签。Re-registering an id replaces in place, which is what a hot client reload needs.
- **失败只烂在自己那一页** — `mount` 抛异常时，错误写进它自己的容器并 `console.error` 一次，侧栏其余部分不受影响。A throwing consumer is contained inside its own page.
- **"失去这一列"只有一种通知方式** — 不管是被另一个插件页顶掉、被用户再点一次退回、还是布局 B 下点了「扩展 / 工作区」，走的都是同一次 `subscribe('active', null)`；在两个内置组之间来回切则不通知，因为对消费方来说什么都没变。订阅者不必自己推断"我现在还在不在屏幕上"。Losing the column always arrives as one notification, whoever took it; switching between two built-ins stays silent because nothing changed for the consumer.
- **进不去的边界** — 页签只拿到发给它的容器，没有能力移动、覆盖或重构宿主 DOM。A tab owns its container and nothing else.
- **键盘能走完整条 / Keyboard-complete（0.8.10）** — 页签条是一个真正的 `tablist`：只有当前选中项在 Tab 顺序里（roving tabindex），`←/→/Home/End` 在页签之间移动焦点，回车或空格打开。采用手动激活而不是「焦点到哪就开哪页」，因为每个页签第一次打开都要挂载消费方的页面，方向键划过三个页签不该把三个页面都跑一遍。One tab is in the Tab order at a time, arrows/Home/End move focus, Enter or Space opens — manual activation, so arrowing across three tabs does not mount three pages.

三种布局的差异 / Under the three layouts：

- B 标签页：`[扩展][工作区][你的页…]` 并排，都是页。
- C 浮层、N 官方默认：**只有第三方页**进条；内置两组仍由宿主自己显示，因为这两种布局不是页签模型。官方默认下插件页被激活时仍会接管整列（这是消费方的显式动作，不是布局覆盖）。
- 没有任何第三方注册：页签条本身带 `hidden`，不占高度、不参与布局，看到的和 0.2.x 一模一样（只是多一个隐藏的空容器）。With no consumer the strip carries `hidden`: zero height, no layout impact — visually identical to 0.2.x.

选中态存 `localStorage["dsh-sidebar-suite:active-tab"]`，不写插件配置；再点当前页签退回原来的组。

## 安装与生效 / Install & apply

```sh
dsh plugin --profile desktop add dsh-sidebar-suite
```

本地开发可把包名换成本目录路径或 `.tgz` 安装包。已在 **DSH 0.4.0-rc.1（build `ffc697be`，desktop profile，本机 `D:\program\harness`）** 核对宿主产物；0.3.x 停在插件 2.0.5，0.2.x 停在插件 1.1.9，0.5 及以后要等新画像。逐项 DOM 对照见本文末尾「宿主兼容与契约表」。
For local development, point the same command at this folder or a packed `.tgz`. Verified against **DSH 0.4.0-rc.1** (build `ffc697be`, desktop profile); 0.3.x stays on 2.0.5, 0.2.x stays on 1.1.9 and 0.5+ waits for a new profile. See the host compatibility table at the end of this document for the per-version DOM diff.

**升级插件包后仍需重启 / Upgrading the plugin package still needs a restart** — 安装新版或改 `lib/` 下的代码后，请完全退出并重新打开 DSH（客户端代码不热重载）。**但改配置不用重启**：0.2.8 起 `temp-session-config.txt` 的改动、以及详情页的任何开关，都在约 3 秒内原地生效。 / Config edits are the exception: from 0.2.8 they hot-reload in place within seconds.

**0.6.1 起配置文件的存放位置变了 / The config moved in 0.6.1** — 可写副本在 `~/.dsh/dsh-sidebar-suite/temp-session-config.txt`（Windows：`%USERPROFILE%\.dsh\dsh-sidebar-suite\temp-session-config.txt`），和跟踪库 `temp-sessions.json` 同目录。首次启动把包内模板复制过去，此后包内文件只读；这样 `pnpm add` 升级替换包目录时不会把用户设置冲掉。`status` / `config` / `probe` 都会返回 `configFile`（真实完整路径）和 `configMigrated`（本次是否发生过迁移）。 / The writable copy lives in DSH home next to `temp-sessions.json`; the packaged file is a read-only factory template seeded on first boot, so upgrades cannot reset user settings. `status` / `config` / `probe` expose the real `configFile` path and a `configMigrated` flag.

> 组合包自带的 `cordis.patch.yml` 会自动挂载，不要再往 profile 的 `cordis.patch.yml` 里加同名行，否则会加载两次。
> The bundle patch mounts the plugin automatically; do not add a manual mount line or it loads twice.

## 已知限制 / Known limits

- `[data-slot="sidebar.workspaces"]` 与 `panelList` 是宿主的半稳定约定；若宿主改版，插件会退化成「有控制栏但无效果」而不是抛错。**0.2.2-rc.2 实测**：根节点 `wtg9ga_scrollArea`、扩展面板 `nav.wtg9ga_panelList`、工作区容器 `wtg9ga_regionArea` —— CSS-module 哈希前缀 `wtg9ga_` 会在 DSH 重新构建时变，插件只匹配 `panelList` 这个语义后缀与上面那个 `data-slot`，从不硬编码完整类名；`tests/test_034.mjs` 会验证换哈希、纯哈希类名、以及缺少 workspaces 插槽时的行为。These host markup contracts are semi-stable; a host change degrades gracefully instead of throwing. On 0.2.2-rc.2 the real classes are `wtg9ga_scrollArea` / `nav.wtg9ga_panelList` / `wtg9ga_regionArea`; only the semantic suffix and the slot are matched, never the generated prefix.
- **侧栏根节点可能是 flex，也可能是 grid（0.4.1 / 0.5.0）** — 0.2.2-rc.2 把 `wtg9ga_scrollArea` 从纵向 flex 改成三列 CSS Grid（`4px 264px 6px`），而且是**四行** `8px / max-content / 2px / max-content`：宿主把 `nav.panelList` 钉在 `grid-row:2`、`wtg9ga_regionArea` 钉在 `grid-row:4`。0.4.1 让注入节点 `grid-column:1/-1` 修好了 4px 挤压与标题重叠；但没有指定行的节点仍被自动排进隐式行、落在两个宿主面板**之后**，`order` 也压不过显式的 `grid-row`。所以控制栏与页签条改为放进 grid 的父级 `wtg9ga_scrollRegion`（稳定的 flex 列，React 不重建），DOM 顺序即视觉顺序；只有第三方 tab 页面仍留在 grid 里，保留跨列规则与 4px / 6px 内边距。**不改宿主节点、不依赖生成类名、不做版本嗅探**；旧 flex 根上这套定位同样成立。The host root may be flex (rc.1) or a grid with explicitly pinned rows (rc.2); the header lives in the flex wrapper above that grid, and only a plugin page still spans its columns.
- **「新会话」那一行改用宿主官方插槽（0.6.0）** — 0.2.2-rc.3 声明了 `sidebar.session.action`（`hoc` 类型）：占用者拿到宿主按钮作为 `children` 和 `{ wide }`，可以包一层并在旁边加控件；同一版里按钮外面还多了一层 `div.newSessionRow`（横向 flex + `gap`）。所以「临时」按钮不再走「压窄新会话 `calc(100% - 92px)` + `-44px` 负边距拉回上一行」那套手术，而是注册一个占用者、渲染一个空座位、把按钮挂进座位 —— 行内布局、`gap`、折叠淡入、宽/窄切换全由宿主负责。旧宿主没声明这个插槽时会抛错（已捕获），自动退回兄弟节点路径，由 `html[data-dsbs-temp-mode="dom"]` 那批规则承担；两种模式互斥，同一时刻只有一个按钮。顺带修掉 `TEMP_BUTTON_STYLE=own`：标记过去写成布尔 `"true"`，而规则等的是字符串 `own`，两者从未匹配，所以这个选项从 0.2.8 起一直是死的；现在改由宿主行 `flex-wrap:wrap` + 座位 `flex:0 0 100%` 实现真正的一行。Since rc.3 the row is a flex container with an official hoc slot; we occupy it instead of rewriting host geometry, and keep the old path behind a mode attribute.
- 浮层定位依赖 `:has()`，需要 Chromium 内核（DSH 桌面端即是）。Overlay positioning uses `:has()`, so it needs a Chromium-based client.
- **收藏是本机 profile 数据（1.1.5）** — 存在 renderer 的 `localStorage`（`dsh-sidebar-suite:favorites.v1`），不是宿主账号数据，也不跨设备同步；清理 DSH 站点数据 / 换 profile 会丢。标题星靠宿主的 `data-row-key` 和标题 class 生成 CSS，宿主改这两处时星可能不显示，但收藏夹分组和收藏本身还在，不会抛错。装了 archive-manager 时以它的收藏集合为准，卸载它之后本插件用最后一次同步到本地的缓存继续显示。Favorites live in per-profile localStorage and do not sync across machines; clearing site data or switching profiles loses them. The title star is generated CSS keyed on the host row key/title class, so a host rename can hide the star without breaking the group; when archive-manager is installed its favorite set is authoritative.
- 标签页模式会整块隐藏工作区区域，里面的其它入口也一并隐藏 —— 这是「一组一栏」的刻意设计；官方默认则两组都不隐藏。Toggle mode hides the whole workspaces region; the official default hides neither group.

## 1.0 稳定性契约 / Stability contract（1.0.0）

从 **1.0.0** 起，插件保证 **1.x 系列内不做破坏性变更**。承诺范围只有四类：**配置键**（profile 的 `mode`/`tab`/`showQuickSwitch` + `temp-session-config.txt` 的 11 个键）、**`sidebarSuite` 服务**（`registerTab`/`unregisterTab`/`getTabs`/`activateTab`/`getActiveTab`/`subscribe`/`getLayout`/`version`）、**14 条 `/api/dsh-temp-session.*` 路由**（改状态的只用 POST，响应恒为 `{ok,…}`）、**8 个 `<html>` 状态属性**（`data-dsbs-mode`/`-tab`/`-pop`/`-rail`/`-narrow`/`-ptab`/`-expand-all`/`-temp-mode`）。1.1.0 **只追加** 3 条 `/api/dsh-sidebar-suite.web-login-*` 路由和 `data-dsbs-page` 属性，上面四类既有契约不变。1.1.2 只修正登录快照恢复判断（空 `userToken` 包装不再视为已登录），不新增、不删除、不改变任何公开契约。1.1.3 **追加** 一条内部 Host 路由 `/api/dsh-sidebar-suite.focus-window`（POST，Windows-only，目标 PID 不可由请求指定）和插件配置键 `focusOnLaunch`（默认 false），原有四类契约不变。1.1.5 **追加** 一条只读 Host 路由 `/api/dsh-sidebar-suite.update-check`（GET，只向 npm 查询版本号），并新增会话收藏 UI（标题星 + 收藏夹分组；状态在本机 profile，不新增 Host 路由），不改变任何既有配置键或状态属性。其中 1.1.x 追加的这几条 `dsh-sidebar-suite.*` Host 路由（`web-login-load` / `web-login-save` / `web-login-clear`、`focus-window`、`update-check`）与收藏本地存储键均为插件内部使用，暂不列入上述四类承诺。`.trash` GET 只列列表、不触发修剪，保留期 / 容量清理由启动引导与定时调度执行。请求体上限：登录快照保存 128KB、临时会话配置 16KB，超限返回 413。

内部 DOM 结构、CSS 类名、其余 `data-dsbs-*` 内部标记、日志逐字文案**都不承诺**——它们随时可能为修 bug 或改样式而变。

- 逐条契约：[docs/CONTRACT-1.0.md](docs/CONTRACT-1.0.md)
- 0.8.x → 1.0.0 升级指南：[docs/UPGRADE-1.0.md](docs/UPGRADE-1.0.md)（**不用改配置**）

Since 1.0.0 the public surface is frozen for the 1.x line: config keys, the `sidebarSuite` service, the temp-session routes, and eight `<html>` state attributes. Internal DOM, class names, other `data-dsbs-*` markers and log wording are explicitly not covered.

## 临时会话 / Temporary session（0.2.0）

> **默认行为 / Defaults**：`DELETE_ON_EXIT=on` —— 临时会话**默认在退出 DSH 时删除**（0.8.0 起数据先移进本机回收站，默认留 7 天可恢复，`KEEP_DELETED=off` 才是当年那种直接删）；`SCHEDULE_DELETE=off` —— **每天定时清理默认关**，只有你在详情页打开它并设了时间才会按天清理。两项互不影响，可以同时开。
> **Defaults**: temp sessions are **deleted when DSH quits by default**; **daily cleanup is off by default** and only runs after you enable it and pick a time. The two switches are independent.

「临时」按钮创建的**是一个真正的 DSH 会话**，因此：在左侧栏可见、用原生会话窗口、继承当前模型和工具链、可以随意切换任务；只有「退出即删除」这一点是插件加的。

实现路径（在 `app.asar` 0.2.2-rc.1 上核实，2026-11-12 在 rc.2 真机复核，2026-11-19 在本机 0.3.0-rc.5 复核，2026-12-27 在 0.4.0-rc.1 的 `app.asar` 宿主包上再次核对，调用链无变化；0.4 的运行时重新完整打进 `app.asar`）：

- **创建**：Client 半调用 `ctx.get('uiWorkspace').createNamed({ workspaceId })` 再 `openSession(id)` —— 与宿主「新会话」按钮同一条链路（`dsh-client-ui-workspace` 的 `createInWorkspace` → `sessions.create` → `session/create`）。不传 `sessionId`，所以不会复用你已有的空白会话。0.4 新增公开的 `connectWorkspace()`，但它会复用已有空白会话，可能把普通空白会话误纳入临时清理，因此继续优先用 `createNamed()`（0.4 运行时仍保留），失败才退到 `startSession()`。
- **标记**：把会话 id POST 给 Host 半，写进 `~/.dsh/dsh-sidebar-suite/temp-sessions.json`；侧栏行按 `data-row-key="session:<id>"` 打 `data-dsbs-temp-row` 属性，用 CSS `::after` 画「临时」标签（只加属性、不加节点，React 重渲染不会弄丢）。
- **删除**：Host 半删 `~/.dsh/sessions/<项目>/<id>/` 与 `storages/session_projcache/sessions/<id>.json`（现代 id 自带 `session-` 前缀，缓存文件就是 `<id>.json`；旧的无前缀 id 同时兼容 `<id>.json` 与 `session-<id>.json`，标题读取优先取存在的文件，清理时两个候选一并删除，不会漏删或拼成不存在的 `session-session-…`）。两道保险：`process.on('exit')` 同步删；下次启动时对残留 id 再删一遍。删除失败（文件被占用）才退回 `workspaceRegistry.archiveSession()` 先隐藏，并在下次启动重试。

**为什么必须自己删**：`dsh-api-remotes` 暴露了 `session/create`、`session/rename`、`workspace/archiveSession`、`workspace/unarchiveSession`，但**没有 session delete**；`dsh-session-query-sqlite` 只在自己内部 `DELETE FROM persisted_sessions`，那是索引维护，不是用户可用的删除。所以「官方删除」并不存在。

**为什么删除是安全的**：`dsh-session-query-sqlite` 的 `_reconcile()` 会拿「磁盘上实际存在的会话」和索引行对比，多出来的行直接 `persistentDeletes`，因此删目录之后搜索索引会自愈，不会留下点不开的幽灵会话。

配置：`SHOW_TEMP_BUTTON` / `TEMP_IN_CHAT_MODE` / `TEMP_BUTTON_STYLE` / `EXPAND_ALL_SESSIONS` / `TEMP_ROW_MENU` / `DELETE_ON_EXIT` / `SCHEDULE_DELETE` / `SCHEDULE_TIME` / `MAX_KEPT` / `KEEP_DELETED` / `KEEP_DELETED_DAYS` —— **全部 11 项都能在详情页设**，用记事本改 DSH 数据目录里那份文件（`~/.dsh/dsh-sidebar-suite/temp-session-config.txt`）的等号右边也行，保存后约 3 秒自动生效，不用重启。

**详情页设置（0.2.2）**：插件详情页顶部卡片新增「临时会话自动删除」区块 —— 「退出 DSH 时删除」和「每天定时清理 + 时间」两个独立开关。它不走 `configForms`，而是 `GET/POST /api/dsh-temp-session.config` 交给 Host 半执行，因为**只有一个数据源**：DSH 数据目录里的 `temp-session-config.txt`。Host 半按行替换（`KEY=value` 只换 `= ` 右边），注释、空行、键顺序原样保留，用户手写的内容不会丢；缺失的键追加到末尾。POST 请求体上限 16KB，超限返回 413。保存后立即 `restartScheduler()`，无需重启。

**全部设置图形化 + 热重载（0.2.8）**：详情页新增「侧栏与临时会话」卡，把剩下的 5 个键也做成开关 / 选项按钮 / 数字框，并加了一个「立即清理临时会话」按钮。至此 DSH 数据目录里的 `temp-session-config.txt` **没有任何一项**需要用户手改文本。Host 半在每次 `status` / `config` / `probe` 请求时比对文件的 `mtime + size`，变化就重解析、重排定时清理计划、递增 `configRevision`；Client 半每 2.5–3 秒轮询一次，只在版本变化时原地重应用（按钮显隐、按钮摆法、CHAT 兼容策略、会话全展开）。`saveConfig()` 写盘前也会先重新读文件，避免 UI 的一次保存覆盖掉用户刚刚手改的其它行。不用 `fs.watch`，因为编辑器保存通常是「写临时文件再改名」，且监听器会拖住宿主进程。 / Every remaining key now has a control; a stamp-based reload makes both the switches and Notepad edits live within seconds, with no restart and no lost hand edits.

**定时清理（0.2.2）的实现要点**：

- 调度器是 `setInterval(30s)` + `computeNextRun(HH:MM)`，`timer.unref()` 保证它不会把宿主进程吊住；每次 apply/保存都先 `stopScheduler()` 再重建，避免重载后出现两个定时器。
- 触发时调用 `purgeAll('scheduled', { skipActiveMs: 3min })`：**最近 3 分钟内有写入的会话跳过**（打开着的会话会持续写转写文件），并把重试时间设到 5 分钟后（`scheduled-retry`），而不是干等到明天。
- 没有可靠的「这个会话是否打开」信号可以从 bundle 里读到，所以用文件 mtime 代替：这是有意保守的选择 —— 删掉一个正在打开的会话，宿主的窗口会指向一个已经不存在的目录。
- 退出删除（`DELETE_ON_EXIT`）不受 `skipActiveMs` 保护：退出本身就是用户要求清理，而且进程马上消失，没有「下次再说」的机会。
- 两个开关互相独立，可以同时开：白天不关 DSH 的人要「每晚 3 点清」，每天关机的人要「退出即清」。

**单条转正 / 立即删除（0.4.0）**

之前临时会话是「要么全删、要么全留」：想留下某一个，只能关掉 `DELETE_ON_EXIT`，代价是**所有**临时会话一起变成永久。0.4.0 补上了单行入口 —— 右键带「临时」标签的会话行。

四个设计取舍：

- **入口用右键，不在行里加按钮**。会话行由 React 拥有，往里塞节点会被下一次重渲染清掉；`data-dsbs-temp-row` 是属性，`applyTempRows()` 随时能补回来，节点不行。右键是零 DOM 侵入的入口。
- **只拦自己的行**。`onTempContextMenu` 先解析 `data-row-key`，id 不在 `tempIds` 里就直接 `return`，`preventDefault()` 根本不会执行。所以宿主或别的插件的右键菜单在普通会话上照常工作 —— 这是这条功能唯一的兼容性风险，用「不碰」消掉它。真撞上了还有 `TEMP_ROW_MENU=off` 整条让出。
- **注册成功 ≠ 菜单会出现（0.8.7）**。0.7.4 起优先注册宿主的 `contextMenus`（`target: 'session'`），注册成功就卸掉自有 DOM 菜单。0.2.3-alpha.2 保留了服务、保留了 `session` 目标的全部内置项（置顶 / 重命名 / 标为未读 / 分叉 / 打开目录 / 复制 ID），**但会话行不再绑定右键手势**，于是右键什么都不会弹，注册是「死的」。现在监听器在两种模式下都常驻，右键时读 `contextMenus.active`：非空 = 宿主自己开了，直接放行；为空 = 没人开，就用同一个 `session` 目标调 `contextMenus.open(target, point)`，宿主菜单与本插件三项合并显示（真机截图核对过）；`open` 不存在或抛错才退回自有 DOM 菜单。普通会话行仍然完全不碰：不 preventDefault、不 stopPropagation。三处配套细节：① 键盘点出的 `contextmenu` 坐标为 0,0（宿主自己的 trigger 也按这个约定处理），照抄会把菜单钉在窗口左上角，所以 0,0 时改用行的 `getBoundingClientRect()` 定位 —— 自有 DOM 菜单走同一个取点函数，两条路径一起修好；② 合成 target 的 `displayTitle` 优先取会话列表快照的 `byId[id].displayTitle`（宿主行传的 `row.title` 就是它），取不到才退回行文本，否则下游读 `displayTitle` 的地方会看到「标题 + 相对时间」；③ 宿主把整个 `contextMenus` 插件销毁时**不会静默失效**：`MenuRegistry.resolve()` 在销毁后抛 `Menu registry is disposed`，`open()` 里那次同步 `resolve` 会把这个异常抛出来，`openNativeTempMenu` 捕获后返回 false，于是照常落到自有 DOM 菜单 —— 0.8.7 之前写的「销毁后右键静默失效」是错的，已按宿主源码（`dsh-client-ui-context-menu/src/client/{index,registry}.ts`）更正。真正剩下的盲区只有一个：宿主保留服务、却把 `session` 目标的贡献全部撤掉，此时弹层会打开但没有任何项；本插件不为此加活性探测，因为多探一次 `registeredKinds` 的代价是给「异步打开的宿主」多留一条双弹层路径。
- **「保留」复用已有后端**。0.2.0 起就有 `POST /api/dsh-temp-session.untrack`，只是当时没有 UI 入口。所以转正是纯前端改动，Host 半一行没动。
- **「删除」新增路由，且只能删 tracked**。`POST /api/dsh-temp-session.remove?sessionId=…` 走 `removeOne()`：先 `removeSession()` 删目录，再用 `sessionDirsSync()` 确认真的空了；没删掉就 `hideSession()` 归档隐藏。关键在**只接受 `state.tracked` 里的 id，且在调用任何文件操作之前就拒绝** —— 这条路由能从页面调到，不能变成「按 id 删任意会话」的通用删除接口。删除失败时不从 tracked 移除，下次启动继续重试（与 `purgeAll` 一致），否则会留下「已经不算临时、却还在磁盘上」的孤儿。
- **id 与目标路径各校验一次（0.5.1）**。只信 tracked 还不够：`normalizeId` 的字符类允许 `.`，而 `join(root, workspace, '..')` 会折叠成工作区目录本身，`rm -r` 就会删掉该工作区下的全部会话；存储文件 `temp-sessions.json` 是明文，被写入 `..` 时启动 / 退出清理会照单执行。所以现在两层都拦：`isUnsafeId` 把 `.`/`..`/任何含 `..` 的串判为非 id；`safeSessionDir()` 再要求目标正好是 `<sessions>/<工作区>/<id>` 两层、`relative()` 不以 `..` 开头、`realpath` 后仍在真实的 sessions 根内，且 `lstat` 必须是真目录（symlink 一律跳过，避免 `rm -r` 顺着链接删到别处）。回归见 `tests/test_037.mjs`——同一套测试跑已发布的 0.5.0 会失败 8 项，其中包括两个工作区的会话目录被整个删掉。

菜单本身：`role="menu"` + `role="menuitem"`，首项自动获得焦点；方向键在各项间循环，`Esc` 关闭并把焦点还给那一行，点外部 / `scroll` / `resize` 都会关闭（菜单是 `position:fixed`，不关就会飘在错误的行旁边）。视口边缘翻转用 `getBoundingClientRect()` 实测，读不到时退回 `offsetWidth`/`offsetHeight` 与保守的 220×96。

Plain English: right-clicking a temporary row opens a three-item menu. "Keep" simply calls the untrack route that has existed since 0.2.0; "Delete now" goes through a new single-id route that refuses anything outside the tracked set before touching the filesystem, hides the row when a file is locked, and keeps the id tracked so the next launch retries; "Open session folder" reveals the log directory in the file manager and falls back to copying the path when the Remote is unavailable. The menu never touches rows this plugin does not own.

**详情页管理当前临时会话（0.8.4–0.8.5）**

0.4.0 的管理入口只有侧栏右键，而「最近删除」反而有整页界面——生命周期缺了「现在」这一页。0.8.4 起详情页新增「当前临时会话」区，0.8.5 补上批量动作与可见性：

- **列表**：`GET /api/dsh-temp-session.list?titles=1` 可选返回每条的标题（与回收站同一来源：宿主会话投影缓存，取不到退回 id）和 `maxKept`；侧栏自己的轮询**不带参**，仍是零开销的 `{ok, ids, count}`，旧宿主没有 titles 支持时页面退回纯 id 行。
- **单条动作**：「保留为正式会话」走既有 `untrack`，「立即删除」走既有 `remove`（进本机回收站），删除沿用回收站的「点两次确认」；两个入口共用 `tempMenuActions()` 单点定义，行为永不分叉。动作后页面的列表、侧栏徽标、宿主会话列表同步刷新。
- **批量动作（0.8.5）**：「全部保留」调用新增的 `POST /api/dsh-temp-session.keep-all`（第 14 条路由）——**一次 store 写入**代替 N 次逐条 untrack（在 OneDrive 目录上每次原子替换都肉眼可见）；目录不动，保留 ≠ 删除；空列表时按钮退场，重复调用是幂等 no-op。健康自检的必需路由清单同步为 14 条。1.1.5 起「全部保留」改为客户端两步确认：首击只进入 armed 准备态（按钮提示「再点一次确认」），5 秒内第二次点击才发 `keep-all`；超时自动解除，切换到逐行保留 / 删除等其它动作也会解除，确认范围只影响当前这一批。路由与响应形状不变。
- **页面活性**：详情页以 ids-only 轮询侦测集合变化，变了才重读标题；在侧栏新建/删除临时会话，页面几秒内跟上。
- **清理信息可见（0.8.5）**：策略区显示「上次清理 · removed+zombies/tried · 原因 @ 时间」与「下次定时清理 · 时间」（字段一直躺在 status 里，此前只进反馈报告）；点「立即清理」（1.1.7 起两步确认：首击只进入 armed 准备态，5 秒内第二次点击才发 `purge`）后该行立即采纳本次报告，改定时设置后 POST 响应自带新的 scheduler 状态，同样即时。
- **临时按钮悬停计数（0.8.4）**：「临时」按钮 tooltip 末尾带当前数量（`· N active / N 个临时会话`），来自 status/列表，未知时不追加；保留/创建后随下一帧刷新。

Plain English: the detail page gains an active-temp-session section — titles via the opt-in `?titles=1` list shape (bare ids/count unchanged for the sidebar), keep/delete sharing the row menu's routes, a Keep-all route that promotes everything in one store write, the live count in the Temp button's tooltip, and the policy card finally showing the last cleanup result and the next scheduled run.

**限制 / Limits**

- 退出前会话仍写在磁盘上（原生窗口的前提）。
- 强杀 DSH 时退出钩子来不及跑，残留会话在下一次启动时删除。
- 文件被占用导致删不掉时，先归档隐藏，下一次启动再删。
- CHAT 官网模式下临时按钮默认隐藏（那条链路是 DeepSeek 网页账号，和 DSH 会话不是一回事）；`TEMP_IN_CHAT_MODE=show` 可强显，`TEMP_BUTTON_STYLE=own` 可完全避开与侧栏顶部控件的抢位。
- 右键菜单只作用于**临时会话行**。若另一个插件也接管了这些行的右键，把 `TEMP_ROW_MENU` 改成 `off` 让出位置（详情页有同一个开关）。
- 菜单动作是异步的：删除/保留/清理/恢复成功后，插件会主动调用 `uiWorkspace().sessions.reload/refresh/reloadSessions/invalidate` 让宿主重读列表；宿主没有这些 API 时也不会卡住，插件会同步摘掉自己的临时行标记，行在宿主下次刷新列表时消失。
- **新建时沿用当前会话的 Agent 预设（0.8.9）**。宿主在建会话之前先解析预设：显式传入的优先，否则用 `agent-preset-registry` 的 `selectedDefault`。那个默认值只是 profile 里一行字符串，提供该预设的插件被卸载后它**不会**消失 —— 于是该 profile 下所有新建会话都会 `agent-preset/not-found`（宿主自己的「新会话」按钮同样失败）。现在新建临时会话会读主栏当前会话的 `byId[id].projectionValues.agentPreset` 并显式传入，读不到（没有当前会话 / 没有该字段 / 不是字符串）才退回 `{ workspaceId }`；真拿不到任何可用预设时，提示会点名那个失效的预设、说明这是宿主侧配置问题，并给出两条出路。

**侧栏顶部按钮的 DOM 约束（0.2.1）**：`dsh-deepseek-chat` 的侧栏适配器（`lib/client.js` 里的 `attachSidebarAdapter`）会从 `sidebar.brand.name` 插槽往上走五层，然后要求侧栏根节点下 `<button>` 子元素**恰好 1 个**（`controls()` 里的 `buttons.length === 1 && buttons[0] === row.nextElementSibling`）。0.2.0 把「临时」按钮作为根节点的第 2 个 `<button>` 插进去，适配器直接 `return null`，于是它在切换器下渲染「当前侧栏不兼容：顶部新会话仍使用 HARNESS」并且不再接管「新会话」。0.2.1 把按钮装进 `[data-dsbs-temp-slot]`（`<div>`），根节点的 `<button>` 计数回到 1，适配器恢复。回归测试见 `_probe/chat-compat.mjs`：它从插件 bundle 里抽出真实的 `attachSidebarAdapter` 跑一遍假 DOM。

Plain English: the Temp button now creates a real DSH session (sidebar entry, native conversation window, real tools and model) and deletes it on quit — synchronously from `process.on('exit')`, plus a sweep on the next launch for anything a hard kill left behind. DSH has no public session-delete API, so the plugin removes the session directory itself and the search index reconciles on its own.

---

## 宿主兼容与契约表 / Host compatibility & contracts（3.0.0）

> **维护者须知 / For maintainers**：本插件靠嗅探 DSH 侧栏的类名后缀和插槽来定位节点，不硬编码 CSS-module 哈希。DSH 每次改侧栏结构，按这张表逐项核对即可 —— 这是宿主假设的**唯一集中记录**，源码里的对应点都带 `rc.2` / `rc.3` / `0.4` 注释。改版时先搜这里的关键词。
>
> **宿主版本要求 / Requirement**：`package.json` 的 `engines.dsh = ">=0.4.0-rc.1 <0.5.0-0"` —— **仅 DSH 0.4 系列，下界是实际验证过的第一个 0.4 构建（rc.1）**。rc.1 与后续 0.4 rc / 0.4 正式版放行；从未验证的 0.4.0 alpha、0.3.x、0.2.x 与 0.5.x 一律拒绝。下界不写 `0.4.0-0`：那是"整条 0.4 线全放行"的写法，会把没测过的 alpha 也算成兼容；写 `0.4.0-rc.1` 既放行 rc 线，又只承诺验证过的范围。宿主自 v0.2.1-alpha.3 起在**安装与 profile 启动时强制校验**该字段（`evaluatePluginCompatibility` → `semver.satisfies(version, engines.dsh, { includePrerelease: true })`，不匹配则拒绝加载，可用 `allow-version` 按精确版本豁免）；客户端另读 `window.__DSH_BOOT__.release.version` 做运行时复核，非 0.4.x 时完全不碰宿主侧栏（只留设置页与降级原因）。已验证 = **0.4.0-rc.1（build `ffc697be`；desktop 发布串 `0.4.0-rc.1`，模块清单 commit `ffc697b`）宿主产物逐项比对 + 契约矩阵新增 0.4.0-rc.1 画像（共十二画像）**；**放宽区间必须与契约矩阵新增画像同步**，不要只改数字。The manifest admits only the 0.4 line and floors it at the first build actually verified (rc.1), so rc.1, later 0.4 rc/final builds pass while untested 0.4 alphas, 0.3.x, 0.2.x and 0.5.x are refused. The host enforces the field when installing and when a profile boots, and the client re-checks the published release string at run time. Widen the range only together with a new contract-matrix profile.

| 依赖的宿主约定 / Contract | 用在源码哪里 / Where | 对应 DSH 版本 | 改版时怎么找 / On host change |
| --- | --- | --- | --- |
| `[data-slot="sidebar.workspaces"]` | `client.js` `resolveSidebar()` 定位工作区组 | rc.1+ 稳定 | 搜 `data-slot` |
| `div.<hash>_scrollArea`（正则 `/scrollArea/`；哈希前缀随构建变，只匹配语义后缀） | `resolveSidebar()` 定位侧栏滚动容器 | rc.2 起是 CSS Grid（4 行） | 搜 `scrollArea` |
| `div.<hash>_scrollRegion`（正则 `/scrollRegion/`） | 控制栏/页签条的挂载宿主（flex 列，React 不重建） | rc.2+ | 搜 `scrollRegion` |
| `nav.<hash>_panelList`（正则 `/panelList/`） | 识别「扩展」面板组 | rc.1+ 稳定 | 搜 `panelList` |
| `button[data-row-key^="overflow:"]` | `expandAllSessions()` 折叠分组的展开按钮 | rc.1+ 稳定 | 搜 `overflow:` |
| `[data-row-key^="session:"]` | 标记临时会话行、右键菜单定位 | 稳定 | 搜 `data-row-key` |
| `sidebar.session.action` 插槽（hoc，`{ wide }`） | 临时按钮挂进「新会话」行的座位 | **rc.3 新增**；旧宿主自动回退到负边距路径 | 搜 `sidebar.session.action` |
| `ctx.contextMenus.register()`（`target: 'session'`） | 临时会话行的 keep/delete/openDir 菜单 | **rc.1 新增**；旧宿主回退到 DOM `contextmenu` | 搜 `contextMenus`、`tempMenuActions` |
| `ctx.slots.entriesOfSlot('sidebar.panellist.actions')` | 判断宿主是否已有原生「更多」收纳，决定是否隐藏自建页签条 | **rc.2 新增** | 搜 `nativeTabsAvailable` |
| `remote.session.openWorkspacePath({ action: 'reveal' })` | 「打开会话目录」在资源管理器中显示路径 | 0.2.2 公开 Remote；失败退回复制路径 | 搜 `openSessionFolder` |
| `/api/dsh-temp-session.paths`（GET，私有） | 返回被跟踪会话的日志目录绝对路径，供上面 reveal 使用；status 的 `routes.paths` 逐项参与健康徽标核对 | 插件自有路由 0.7.4 | 搜 `dsh-temp-session.paths` |
| `[data-dsh-chat-content],[data-dsh-chat-layout]` | `chatModeActive()` 探测 dsh-deepseek-chat 的 CHAT 模式 | 第三方插件 | 搜 `dsh-chat-content` |

**已适配的宿主改动史 / History of host DOM changes**

- **0.4.0-rc.1（2026-12-27，当前 desktop 渠道，build `ffc697be`）**：0.4 把运行时完整打进 `resources/app.asar`（`@deepseek-ai/dsh-desktop@0.4.0-rc.1`，`dshBuildCommit = ffc697bec91f2534da31a64de8202ae0f2deae60`）；从本机 asar 提取 23 个宿主相关包与留存的 0.3.0-rc.5 提取目录做 SHA-256 对比：`dsh-client-ui-sidebar` 26 文件差 11（除 `package.json` 10 个）；`ui-workspace` 差异 20（除 `package.json` 19，另新增 `EditProjectDialog.tsx/.module.css`、`rows/SearchResultItem.tsx`）；`ui-session` 差 6；`ui-renderer` 差 4；`ui-layout` 差 12（实际 `AppFrame` / `columns.ts` 无语义变化，主要是新增右栏与注释/文档）；`ui-slots` 差 2（类型注释）；`ui-primitives` 差 40 / +7；`dsh-client-modules` 差 13 / +2（新 `boot-graph.ts`、`protocol.ts`）；`dsh-plugin-manager` 差 16；`dsh-client-shortcuts` 差 2；`dsh-app-boot` 差 8（`plugin-compatibility.ts` 无变化，`index.ts` 仅新增 `'credentials'` 服务项等）。新增拆分包：`dsh-client-ui-sidebar-right` / `sidebar-files` / `sidebar-browser` / `sidebar-documentpreview` / `sidebar-terminal` / `session-panel` / `session-status` / `plugin-manager` / `shortcuts` / `dsh-desktop-host` / `experimental-session-titles-bundle` / `experimental-session-search`。逐项核对：`SidebarRoot.tsx` 只改了指针跟踪（`scrollHandoff.setPointerInside` 取代本地 state）、去掉 `.quietBars` class（改用滚动元素上的 `data-sidebar-scrollbar-quiet`）、给 `sidebar.workspaces` owner props 新增 `collapsed: boolean`（`slots.ts` 同步声明）、微调 macOS `topStrip` 的 `data-window-drag`；`scrollRegion` / `scrollArea` 仍是四行 CSS Grid（`panelList` row 2、`regionArea` row 4），`data-sidebar-scrollport` 仍在 `.scrollArea`，`.scrollFade` 仍是其后兄弟；`sidebar.session.action`（hoc、`{ wide }`）、`sidebar.panellist.actions`、`sidebar.workspaces.session.row.action`（`{ sessionId, displayTitle }`）名称和 props 未变，宿主自己的 archive / pin 行操作仍是 order 100 / 200（本插件收藏 seat order 20 仍排在最前）。`ui-workspace` 把搜索/标题栏、搜索页脚与 `SearchResultItem` 拆出，新增 `EditProjectDialog` 与公开的 `connectWorkspace`（会复用空白会话），原有 `createNamed` / `startSession` / `openSession` / `mainReference` / `archivedSessionIds` / `openWorkspacePath` 仍存在；`Rows.tsx` 的 `data-row-key`、`role="treeitem"`、标题 `span[class*="title"]` 与 `WorkspaceBrowser` 的 `overflow:` 按钮都保留。`plugin-manager` / `app-boot` 的 `engines.dsh` 语义校验（`semver.satisfies(runtimeVersion, range, { includePrerelease: true })`）与 bundle 清单未变；`dsh-client-modules` 的 `window.__ModuleLoader__.load({ id, factory })` 契约未变，`release = { version: "0.4.0-rc.1", commit: "ffc697b" }`。**对插件的影响**：DOM/插槽契约无破坏，布局代码零改动；3.0.0 把单宿主线从 0.3 切到 0.4（`HOST_LINE_MINOR = 4`、`engines.dsh` 收紧为 0.4 单线；按 2.0.0 的先例，淘汰旧宿主线属于主版本变更）；另修正 `projectionCacheFile()`：真实会话目录与缓存文件名都等于完整 Session id（如 `session-dfb0…json`），旧代码无条件前拼 `session-` 会查 `session-session-…json`，导致临时会话清理/标题回退失效，现兼容带前缀与历史裸 UUID 两种 id。契约矩阵新增 0.4.0-rc.1 画像及 `scroll-handoff`（属性静音、`scrollFade` 兄弟）断言；`test_020` 新增带 `session-` 前缀会话 id 的 track/purge 缓存清理断言。3.0.0 真机验证与全量回归见 `docs/REVIEW-3.0.0.md`。
- **rc.2（2026-11-12）**：侧栏根从 flex 列改成 CSS Grid，宿主面板被显式钉在特定行；`0.4.1` 把控制栏/页签条从 grid 移到父级 `scrollRegion`。
- **rc.3（2026-11-13）**：「新会话」行新增 `sidebar.session.action` 官方插槽；`0.6.0` 把临时按钮从负边距 hack 改挂该插槽，同时保留旧宿主回退。
- **rc.5（2026-11-18）**：宿主源码从 `app.asar` 解包到 `resources/app`；`DSH_CLIENT_VERSION` 仍由桌面主进程注入，侧栏 / 菜单 / Remote 契约无变化。搜索计费策略调整未触及本插件。`scripts/smoke-l5.mjs` 已同时识别两种安装布局，L5 冒烟 3/3 通过。
- **0.2.3-alpha.2（2026-11-23，nightly 渠道）**：安装包里带的是 `resources/app.asar`，但**桌面更新器装完就把这个 asar 解包成 `resources/app/`**（本机 `resources/app.asar.purge-20261123-1842.bak` 就是被改名的旧包），所以同一版本在真实机器上会呈现两种布局，`scripts/smoke-l5.mjs` 两种都认（0.8.7 及以前文档里「0.2.3 退回 app.asar」只对了安装包那一半，已更正）；`schemastery` 3.19→3.20-alpha.1、`cordis` 4.1→4.2-alpha.1，但本插件只用 `schemastery` 的 schema 声明，用法未变。客户端三处变动与本插件相关：① `sidebar.panel.trailing` 新增官方插槽（面板行尾计数）——纯增量，本插件不占；② 侧栏滚动条从「JS 计时 2s」改成 CSS 过渡（`quietBars` 的 `transition`）——纯样式，互不影响；③ `theme-presenter` 新增对 `document.head` 的 `MutationObserver`，本插件的样式节点只在挂载/热重载时插一次，不会形成反馈环。真正影响功能的是**会话行不再绑定右键手势**：`contextMenus` 服务与 `session` 目标的贡献仍在，注册也仍然成功，但右键会话行不再打开共享菜单，于是「保留为正式会话 / 立即删除」在 0.8.6 上无声消失。0.8.7 改为「读一次弹层状态再决定」：右键时读 `contextMenus.active`，宿主已经打开就什么都不做；没打开就用同一个 `session` 目标自己调 `contextMenus.open()`，宿主原有的置顶/重命名/标为未读/分叉与本插件三项**出现在同一张菜单**里；`open()` 不可用或抛错时退回自有 DOM 菜单。已在解包出的 0.2.3-alpha.2 真机（隔离 `DSH_HOME`）逐项验证：三种布局、临时会话创建/计数/保留、详情页九个开关与配置热写、56px 图标条菜单与 Esc 回焦、右键原生菜单。
- **0.3.0-rc.5（2026-12-24，上一 desktop 线，build `2166715e`）**：11 个宿主相关包（`ui-sidebar` / `ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` / `ui-primitives` / `dsh-client-modules` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot`）安装后 `resources/app.asar` 与留存的 rc.4 桌面 asar 提取目录对比：除 `package.json`（版本号与依赖版本引用随 rc.5 更新）与 `lib/` 构建产物外的全部文件（`src/**`、`locale`、文档等）**逐字节相同**。构建产物只有 2 个文件不同：`ui-sidebar` 的 `lib/client.js`（45,515 B）——仅内嵌构建号 `0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`，CSS-module 哈希前缀 `wtg9ga` / `hc2fJa` 未变；`dsh-client-modules` 的 `lib/index.js`——仅内嵌 commit `63fc956` → `2166715`。把构建号/commit 归一化后与 rc.4 逐字节相同。其余 9 个包除 `package.json` 外零差异。2.0.5 因此只补 rc.5 画像 / 闸门用例、升版本与文档，布局代码零改动。
- **0.3.0-rc.4（2026-12-17，desktop 渠道，build `63fc956a`）**：11 个宿主相关包（`ui-sidebar` / `ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` / `ui-primitives` / `dsh-client-modules` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot`）安装后 `resources/app.asar` 的非构建文件（`src/**`、`locale`、文档等）与 npm `0.3.0-rc.3` 包 **逐字节相同**。构建产物方面：桌面 asar 侧栏 `lib/client.js` 与留存的 rc.3 asar 侧栏产物除内嵌构建号（`0.3.0-rc.3-4dc8703` → `0.3.0-rc.4-63fc956`）外**逐字节相同**（哈希前缀 `wtg9ga` / `hc2fJa` 未变）；与 npm rc.3 包比对时，`ui-sidebar` / `ui-workspace` / `ui-layout` / `ui-primitives` 的 `lib/client.js` 与 `dsh-client-modules` 的 `lib/index.js` 共 5 个产物有差异，差异只来自 npm 包与桌面 asar 两条构建线各自的 CSS-module 哈希前缀以及内嵌构建号/commit（`4dc8703` → `63fc956`），归一化后与 rc.3 完全相同；交叉核对 npm rc.4 包：`ui-workspace` / `ui-layout` / `ui-renderer` / `ui-session` / `ui-slots` 构建产物与 npm rc.3 逐字节相同，侧栏 npm 包只差内嵌构建号。2.0.4 因此只补 rc.4 画像 / 闸门用例、升版本与文档，布局代码零改动。
- **0.3.0-rc.3（2026-12-16，当时 desktop 渠道，build `4dc8703c`）**：`@deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.3` 的 `src/**`（`SidebarRoot.tsx` / `SidebarRoot.module.css` / `contract/slots.ts` / `index.ts`）与 rc.2 **逐字节相同**，`lib/client.js` 只差内嵌构建号（`0.3.0-rc.2-7196f87` → `0.3.0-rc.3-4dc8703`）；安装后的 `resources/app.asar` 侧栏源文件与 npm 包 SHA-256 一致，产物只差按构建生成的 CSS-module 哈希前缀（归一化后与 rc.2 产物相同）。`ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` / `ui-primitives` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot` 除 `package.json` 版本号外零差异；`dsh-client-modules` 只改了发布元数据里的 commit（`7196f87` → `4dc8703`）。宿主 rc.3 的功能改动（CUA 默认启用、投屏虚拟指针等）不碰侧栏。2.0.3 因此只补 rc.3 画像 / 闸门用例、升版本与文档，布局代码零改动。
- **0.3.0-rc.2（2026-12-14，当时 desktop 渠道，build `7196f87a`）**：侧栏包只重算了 CSS-module 前缀（`hHd-Xa_` → `wtg9ga_`）和内嵌构建号，`SidebarRoot.tsx` / `SidebarRoot.module.css` / `slots.ts` / `index.ts` 与 rc.1 **逐字节相同**，`panelList` / `scrollArea` / `scrollRegion` / `regionArea` 的 `grid-row` 与槽位集合未变，所以插件布局代码零改动。宿主侧唯一功能差异是 `dsh-app-boot` 新增的 CUA bundle 迁移（改 profile 组合，不碰侧栏）。打包形态回到 `resources/app.asar`（`resources/app` 解包目录已不存在），smoke 与宿主文件探测两种形态仍都认。2.0.2 因此只补 rc.2 画像 / 闸门用例、把 `engines.dsh` 下界收到 `0.3.0-rc.1`、升版本与文档。

- **0.3.0-rc.1（2026-12-12，首个 0.3 desktop 构建）**：宿主升级指南 `v0.3.0-alpha.1` 只记录了一条插件侧破坏性变更 —— 移除实验性的 `@deepseek-ai/dsh-client-ui-rewind` bundle、`ctx.rewind` 服务与 `rewind` Remote（已发送消息下的撤回控件随之消失）。本插件从未 import 该包、从未读 `ctx.rewind`，所以行为不受影响。逐项核对侧栏构建产物（`dsh-client-ui-sidebar/lib/client.js`，0.3.0-rc.1）：树仍是 `scrollRegion` → `scrollArea`（`grid-template-rows: 8px max-content 2px max-content`，`panelList` 在 `2/2`、`regionArea` 在 `4/2`），`[data-slot="sidebar.workspaces"]`、`sidebar.session.action`（hoc）、`sidebar.panellist.actions`、`plugins.bundle.config` 全部保留。2.0.0 因此只做两件事：把 `engines.dsh` 收紧成 0.3 单线，并在客户端加一道运行时版本闸门；布局代码一行未改。
- **0.3.0-rc.2（2026-12-14，当时 desktop 正式渠道，build `7196f87a`）**：与 rc.1 的差异只有两处 —— ① `@deepseek-ai/dsh-app-boot` 新增 `migrate-cua.ts`，在 `loadProfileDirectory` 里把旧的 CUA bundle 迁成新名字（动的是 profile 组合，不碰侧栏）；② 侧栏包重新构建，CSS-module 哈希前缀从 `hHd-Xa_` 变成 `wtg9ga_`，内嵌构建号从 `0.3.0-rc.1-644b8bf` 变成 `0.3.0-rc.2-7196f87`。`SidebarRoot.tsx`、`SidebarRoot.module.css`、`slots.ts`、`index.ts` 与 rc.1 **逐字节相同**；`ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` 的 `src` 也与 rc.1 一致（只少了几个 `.d.ts`），`dsh-client-modules` 的加载器契约不变。插件只匹配类名里的语义片段（`panelList` / `scrollArea` / `scrollRegion` / `regionArea` / `newSessionRow`），不匹配哈希前缀，所以 2.0.2 布局代码零改动：只补 rc.2 画像与闸门用例、把 `engines.dsh` 下界收到 `0.3.0-rc.1`、升版本号与文档。真机侧注意：rc.2 已回到 `resources/app.asar` 打包形态（`resources/app` 解包目录不存在），插件的宿主文件探测与 L5 冒烟对两种形态都做了覆盖。

**约定原则 / Rules**：只匹配语义后缀（`/scrollArea/`、`/panelList/`），绝不匹配构建生成的哈希前缀；宿主改版优先走官方插槽/服务，其次才用 DOM 嗅探；嗅探逻辑集中在 `resolveSidebar()` 一处。

回归：`tests/test_047.mjs` 是可重复的**宿主契约矩阵**——用表驱动的 rc.1 / rc.2 / rc.3 / rc.4 / rc.5 / 0.2.3-alpha.2 / 0.3.0-rc.1 / 0.3.0-rc.2 / 0.3.0-rc.3 / 0.3.0-rc.4 / 0.3.0-rc.5 / 0.4.0-rc.1 十二个画像驱动真实 bundle，逐项核对侧栏解析、控制栏归属、会话插槽、原生菜单注册与实际「打开目录」分支（无 Remote 时复制、有 Remote 时带 signal reveal）；rc.3/rc.4/rc.5/0.2.3/0.3.0-rc.1/0.3.0-rc.2/0.3.0-rc.3/0.3.0-rc.4/0.3.0-rc.5/0.4.0-rc.1 客户端契约相同这点在矩阵里显式断言；0.4.0-rc.1 画像额外模拟 `scroll-handoff` 宿主（`data-sidebar-scrollbar-quiet` 属性 + `scrollFade` 兄弟节点），断言控制栏仍位于 `scrollArea` 之前（允许 tab strip 夹在两者之间），且 `scrollFade` 紧随 `scrollArea`；打包布局（`resources/app.asar` 归档形态与更新器解包后的 `resources/app/` 形态）由 smoke 工具的启动器探测覆盖，两种都认。新宿主版本只需加一行画像。`tests/test_034.mjs` 固化 rc.2 的 DOM 类名契约；`tests/test_035.mjs` 盯住 `scrollArea`/`scrollRegion` 解析；`tests/test_038.mjs` 盯住 rc.3 插槽；`tests/test_045.mjs` 盯住缺关键路由时徽标转红；`tests/test_046.mjs` 覆盖 rc.1 统一菜单、rc.2 原生收纳让位与「打开会话目录」；`tests/test_020.mjs` 覆盖现代 `session-` 前缀 id 的临时会话删除与投影缓存清理。跑 `npm test` 全绿即视为契约未被破坏。
