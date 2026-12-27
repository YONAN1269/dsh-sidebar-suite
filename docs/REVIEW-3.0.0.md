# 评审报告：dsh-sidebar-suite 3.0.0（DSH 0.4 兼容改造）

- 评审对象：`dsh-sidebar-suite` 3.0.0（相对 2.0.5 的兼容改造）
- 目标宿主：DeepSeek Harness **0.4.0-rc.1**（桌面版，build `ffc697be`，commit `ffc697bec91f2534da31a64de8202ae0f2deae60`，`D:\program\harness`）
- 评审方式：独立阅读 diff + 23 个宿主包产物比对（0.4.0-rc.1 vs 0.3.0-rc.5）+ 陈旧版本引用扫描 + 全量测试 + 语法/tarball 检查 + 0.4.0-rc.1 真机重启点验
- 评审日期：2026-12-27
- 结论：**发现问题已全部修复并复验，建议放行 3.0.0**

---

## 一、评审范围

1. `package.json`：版本号 `3.0.0`、`engines.dsh = ">=0.4.0-rc.1 <0.5.0-0"`、描述与文件白名单。
2. `lib/client.js`：`VERSION`、`HOST_LINE_MAJOR = 0` / `HOST_LINE_MINOR = 4`、运行时闸门、`createNamed` 选择说明。
3. `lib/temp-session-host.mjs`：`projectionCacheFile()` / 投影缓存清理、桌面版本注入注释。
4. 测试：`test_047` 契约矩阵新增 0.4.0-rc.1 画像与 `scroll-handoff` 断言；`test_020` / `test_051` 夹具；`test_025` / `test_042` / `test_058` / `test_061` / `test_062` 同步；`tests/dom-stub.mjs` 0.4 DOM 选项。
5. 文档与工具链：`README.md`、`DETAIL.md`、`使用说明.md`、`CHANGELOG.md`、`docs/CONTRACT-1.0.md`、`scripts/verify-compat.mjs`、`scripts/smoke-l5.mjs`。

## 二、宿主契约核对（布局与插槽无需改动）

- 0.4.0-rc.1 把运行时重新完整打进 `resources/app.asar`（不再有 `resources/app/dsh` 目录）；提取 23 个 `@deepseek-ai/*` 宿主相关包，与留存的 0.3.0-rc.5 目录做 SHA-256 对比。
- `SidebarRoot.tsx` 只有三处实际变化：指针跟踪迁到 `scroll-handoff`（去掉 `.quietBars`，改用 `data-sidebar-scrollbar-quiet` 属性）、`sidebar.workspaces` owner props 新增 `collapsed: boolean`、macOS `topStrip` 拖拽条件微调。插件不读取 `.quietBars` 或 `collapsed`，无影响。
- 侧栏契约全部保留：`scrollRegion` > `scrollArea`（四行 Grid，`[data-sidebar-scrollport]` 在 `scrollArea`）、`panelList` row 2、`regionArea` row 4、`.scrollFade`、`newSessionRow` / `sidebar.session.action`（hoc、`{ wide }`）、`sidebar.panellist.actions`、`sidebar.workspaces.session.row.action`（`{ sessionId, displayTitle }`；宿主 archive/pin order 100/200，本插件收藏 seat order 20）。
- `ui-workspace` 新增工作区搜索/标题栏、`EditProjectDialog`、`SearchResultItem` 与公开的 `connectWorkspace`（会复用已有空白会话）；原有 `createNamed` / `startSession` / `openSession` / `mainReference` / `archivedSessionIds` / `openWorkspacePath` 仍在。插件仍优先用 `createNamed`，避免把用户普通空白会话误纳入临时清理。
- `plugin-compatibility` 的 `engines.dsh` 校验规则（`semver.satisfies(..., { includePrerelease: true })`）、`dsh-client-modules` 的 `load({ id, factory })`、`release = { version: "0.4.0-rc.1", commit: "ffc697b" }` 均未变；`sidebars-right` / `sidebar-files` / `sidebar-browser` 等右侧栏拆包不被插件引用。
- 投影缓存实测仍为 JSON `version: 7`，`record.rows.title.val` 结构可正常读取标题；JSONL 会话格式仍为 v4。真实会话缓存文件名为 `<完整 Session id>.json`（如 `session-dfb0f24f-…json`）。
- 按 2.0.0 先例，淘汰旧宿主线（0.3 → 0.4）属于主版本变更，单宿主线主版本定为 **3.0.0** 合理。

## 三、发现的问题与处理

| # | 级别 | 问题 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| R1 | **P1** | `projectionCacheFile(sessionId)` 无条件拼 `session-${sessionId}.json`；现代 DSH 会话 id 自带 `session-` 前缀，缓存文件就是 `<id>.json`，旧写法会找不存在的 `session-session-….json`，导致临时会话删除后缓存不清、回收站/当前临时会话标题回退为空。 | 真实缓存 `storages/session_projcache/sessions/session-dfb0f24f-b197-4e4f-b234-c4a109f68e9d.json`（version 7，`record.rows.title.val` 存在）；代码原 `projectionCacheFile()` | **已修**：改为候选列表，优先 `<id>.json`，对无前缀旧 id 保留 `session-<id>.json` 兼容候选；标题读取取存在的候选；同步/异步删除清理全部候选。`test_020` 覆盖带前缀 id 的 track/purge/缓存清理，以及旧裸 UUID 两种缓存拼写一并清理。 |
| R2 | **P1** | `test_047` 新增的 0.4 `scroll-handoff` 断言最初要求控制栏与 `scrollArea` 相邻（`bar.nextSibling === scrollArea`），但插件源码明确只要求控制栏位于 `scrollArea` 之前，真实稳态允许 tab strip 夹在两者之间；该断言会误杀合法布局。 | 首次全量测试失败；`lib/client.js` 解析注释约定为顺序比较而非相邻 | **已修**：改为在 `scrollRegion.children` 中比较 `bar` 位于 `scrollArea` 之前，并保留 `data-sidebar-scrollbar-quiet`、`data-sidebar-scrollport` 与 `.scrollFade` 紧随 `scrollArea` 的断言；`DETAIL.md` 同步措辞。`test_047` 116 条全绿。 |
| R3 | **P1** | `test_051` 的 `seedTitle()` 夹具无条件写 `session-<id>.json`，对带 `session-` 前缀的 `LABELED` 会话会生成双前缀文件，导致回收站标题测试失败。 | 首次全量测试 `test_051` 失败 | **已修**：夹具按真实缓存命名写 `<id>.json`（仅无前缀 id 才补 `session-`）；回收站标题回归通过。 |
| R4 | **P2** | 0.4 适配初版缺少带 `session-` 前缀 id 的删除/缓存清理用例，现代会话（当前主流）路径未被测试盯住。 | `test_020` 原只有裸 UUID 用例 | **已修**：`test_020` 新增 `ID_PREFIXED = 'session-4444…'` 的 track / purge / 目录与缓存删除断言，并断言不会生成双前缀文件；旧 `ID1` 同时断言两种历史缓存拼写都被清理。 |
| R5 | **P2** | 文档/测试收口不完整：`使用说明.md` 0.4 说明过长，开篇定位句被挤出前 700 字符导致 `test_025` 失败；`CHANGELOG.md` 缺 3.0.0 小节导致 `test_030` 失败；多处原文仍写 0.3 专属 / `HOST_LINE_MINOR = 3` / 旧 engines。 | 首次全量测试 `test_025`、`test_030` 失败；陈旧版本引用扫描 | **已修**：精简说明、补 3.0.0 CHANGELOG 小节；统一 README / DETAIL / 使用说明 / CONTRACT 的 0.4 声明与 0.3 用户降级指引（0.3.x 留 2.0.5、0.2.x 留 1.1.9）；`locale` 中英文描述切到 0.4；剩余 0.3 引用均为历史记录/降级指引。 |
| R6 | **P3** | 注释与文案细节不准确：`lib/client.js` 称 0.4 本地构建会把 commit 拼进 `release.version`（实测 `desktopClientVersion()` 返回纯 `"0.4.0-rc.1"`，commit 是 `release.commit` 单独字段）；`lib/temp-session-host.mjs` 注释“formerly inside app.asar”表述别扭；`docs/CONTRACT-1.0.md` 仍写“2.x 内不变”；`test_047` 闸门用例名出现 “desktop build desktop build” 重复。 | 0.4 `app.asar` 内 `lib/main.js`、`dsh-client-modules` 产物；diff 字符串检查 | **已修**：注释改为“本地/旧构建可能追加 commit 后缀，仅解析前导 major.minor.patch”；桌面版本注入注释改为“verified against the installed 0.4.0-rc.1 app.asar”；CONTRACT 改为“2.x / 3.x 内保持不变”；用例标签改为 `0.4.0-rc.1 build ffc697be`。 |
| R7 | **P3** | `test_042` 的源码断言绑定旧调用形态 `rm(projectionCacheFile`；R1 改为清理全部候选后该断言误报，说明测试对实现细节耦合过紧。 | 全量测试 `test_042` 失败 1 条 | **已修**：断言改为校验同一契约——`moved > 0` 后通过 `projectionCacheFiles(sessionId)` 清理缓存；`test_042` 29 条全绿。 |

## 四、保留事项与边界（不阻塞）

- `engines.dsh = ">=0.4.0-rc.1 <0.5.0-0"` 是单宿主线策略：只保证已核对的 0.4.0-rc.1 及后续 0.4 兼容，未验证的 0.4 alpha 和 0.5+ 一律拒绝；后续 0.4 版本若改 DOM 需按契约表追加画像。
- `connectWorkspace` 未接入：0.4 的新 API 会复用空白会话，不符合临时会话“新建独立会话”的语义；保留 `createNamed` 优先、`startSession` 兜底。
- L5 冒烟在 0.3/0.4 桌面壳不适用（CLI 不再提供 `plugin` 子命令）；0.4 验证以宿主产物逐文件比对 + 十二画像契约矩阵 + 真机重启点验为准，工具链已保留 SKIP 说明。
- 投影缓存清理只删会话对应的缓存文件，不触碰其他会话；镜像/备份/回收站元数据格式不变。

## 五、修复后的验证

- `npm test`：**72 套件 / 2,268 通过 / 0 失败 / 6 跳过**（最近一次全量日志 `_probe/test-run-final.log`）。跳过项与改动前一致（`test_020` 可选 dsh-deepseek-chat 兼容、`test_092` 的 5 个环境相关用例）。
- `npm run check`：退出码 0；各入口 `node --check` 通过；`npm pack --dry-run` 识别版本 **3.0.0**、26 个文件、包大小约 695.5 kB。
- `tests/test_047.mjs`：**116 条断言全绿**；12 个宿主画像（含 `0.4.0-rc.1 (current desktop, app.asar)` 的 `scroll-handoff` 模拟）；运行时闸门放行 `0.4.0-rc.1`、`0.4.0-rc.1-ffc697be`、`0.4.0`，拒绝 `0.3.0-rc.5-2166715e` 与 `0.5.0`。
- 真机验证：完整退出并重启本机 DSH **0.4.0-rc.1**（profile 中 `dsh-sidebar-suite` 为指向本仓库的 link/junction，package version 3.0.0）；重启后界面正常：左侧栏三布局控制栏、`新会话` / `临时` 按钮、收藏星标与分组均正常显示，无插件降级或加载失败提示。
- 与 `CHANGELOG.md` 3.0.0 小节、`README.md` / `DETAIL.md` / `使用说明.md` / `docs/CONTRACT-1.0.md` 中的版本、宿主差异、测试统计一致。

## 六、放行意见

R1–R7 已全部修复并复验；保留事项均属已记录的产品边界，不阻塞。本次改造范围克制——布局/插槽代码零改动，仅切宿主线、补 0.4 画像与契约断言、修复一处真实存量缓存路径缺陷，并完成完整回归与 0.4.0-rc.1 真机加载验证。**同意作为 3.0.0 发布。**