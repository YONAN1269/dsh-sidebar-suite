# 评审报告：dsh-sidebar-suite 2.0.4（DSH 0.3.0-rc.4 兼容复核）

- 评审对象：`dsh-sidebar-suite` 2.0.3 → 2.0.4
- 目标宿主：DeepSeek Harness **0.3.0-rc.4**（desktop 渠道，build `63fc956a03bd0f5959dc06614651ee8016a6b53e`，`D:\program\harness`，`resources/app.asar`）
- 评审方式：独立读 diff + 安装后 `app.asar` 提取 11 个宿主包与 npm rc.3 包逐文件比对 + npm rc.4 包交叉核对 + 全量测试 / 兼容巡检
- 评审日期：2026-12-17
- 结论：**发现问题 → 已修复 → 建议放行**

---

## 一、评审范围

1. `package.json`：`version`、`description` 的兼容声明（`engines.dsh` 未动）。
2. `lib/client.js`：版本常量、宿主闸门注释（布局与运行时逻辑零改动）。
3. 测试：`tests/test_047.mjs`（新增 rc.4 画像 + 闸门）。
4. 工具链：`scripts/verify-compat.mjs`（矩阵提示文案）。
5. 文档：`README.md`、`DETAIL.md`、`使用说明.md`、`CHANGELOG.md`、`docs/CONTRACT-1.0.md`。

## 二、宿主契约核对（无异议）

- 从已安装的 rc.4 `resources/app.asar` 提取 11 个宿主相关包：`dsh-client-ui-sidebar` / `dsh-client-ui-workspace` / `dsh-client-ui-session` / `dsh-client-ui-renderer` / `dsh-client-ui-layout` / `dsh-client-ui-slots` / `dsh-client-ui-primitives` / `dsh-client-modules` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot`，与 `_probe/npm/*-0.3.0-rc.3/package` 逐文件 SHA-256 比对：除 `package.json`（版本号）与 `lib/` 构建产物外，所有 `src/**`、locale、文档等文件全部逐字节相同。
- `lib/` 构建产物差异只在 5 个文件：`ui-sidebar` / `ui-workspace` / `ui-layout` / `ui-primitives` 的 `lib/client.js` 与 `dsh-client-modules` 的 `lib/index.js`。把 CSS-module 哈希前缀与内嵌构建号 / release commit（`0.3.0-rc.3-4dc8703` → `0.3.0-rc.4-63fc956`，`dsh-client-modules` 的 `commit = "4dc8703"` → `"63fc956"`）归一化后，与 rc.3 产物完全相同。
- 桌面 asar 侧栏产物与留存的 rc.3 桌面 asar 侧栏产物对比：**只差内嵌构建号**，哈希前缀未变（asar 侧栏 `lib/client.js` 45,515 B；rc.4 sha256 `4AA4D73D…`，rc.3 asar sha256 `592E38EE…`，归一化后 sha256 `202a53f6…`）。此前与 npm 包比对时看到的「前缀不同」是桌面 asar 与 npm 包两条构建线的差异，不是 rc.3 → rc.4 的变化。
- npm rc.4 包交叉核对（`ui-sidebar` / `ui-workspace` / `ui-layout` / `ui-session` / `ui-renderer` / `ui-slots`）：workspace / layout / renderer / session / slots 的 `lib/client.js` 与 npm rc.3 逐字节相同；sidebar 只差构建号。
- 宿主侧使用的语义类名 / 接口（`scrollRegion` / `scrollArea` / `panelList` / `regionArea` / `[data-slot="sidebar.workspaces"]` / `sidebar.session.action` / `sidebar.panellist.actions` / `contextMenus.register()` / `remote.session.openWorkspacePath({action:'reveal'})` / `[data-row-key^="session:"]` / `button[data-row-key^="overflow:"]` / `data-platform`）均未变。
- 结论：**布局代码不需要改**；2.0.4 只需把 rc.4 纳入证据链并收口声明。

## 三、发现的问题与处理

| # | 级别 | 问题 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| R1 | **P1** | 初版把「rc.4 桌面 asar 对比 npm rc.3 包」的差异写成「rc.3 → rc.4 的 CSS-module 哈希前缀变了」，证据口径错误 | 交叉核对留存的 rc.3 asar 侧栏产物（`_probe/asar-sidebar-client.js`，sha256 `592E38EE…`）：rc.4 asar 与它只差内嵌构建号，哈希前缀相同；归一化后两者 sha256 相同 | **已修**：`lib/client.js` 注释、`tests/test_047.mjs` 注释、`README.md`、`DETAIL.md`、`使用说明.md`、`docs/CONTRACT-1.0.md`、`CHANGELOG.md` 全部改为「桌面 asar 侧栏只差构建号；与 npm 包比对时另有两条构建线的哈希前缀差异」 |
| R2 | **P2** | `使用说明.md` 开头在加入 rc.4 验证段后过长，`tests/test_025.mjs` 的 `guide: opens with the same positioning` 断言失败（定位句被挤出前 700 字符） | `npm test` 失败输出 | **已修**：压缩 `使用说明.md` 首段，测试恢复 |
| R3 | **P3** | `CHANGELOG.md` 初稿写「本机 rc.4 重载后确认插件版本 2.0.4」，但该 GUI 重载点验未实际完成 | 本机 rc.4 桌面版安装后仅确认了启动与侧栏控制栏挂载；后续多次切主桌面超时，未再做重载点验 | **已修**：改为「本机 rc.4 桌面版安装后已实际启动，侧栏控制栏正常挂载（2.0.4 与 2.0.3 运行时逻辑完全一致，只改 VERSION 常量与注释）」 |
| R4 | **P3** | 文档中「rc.4 宿主包全部非构建文件逐字节相同」的表述把会随版本变化的 `package.json` 也算进去了 | 11 个包的 `package.json` 均有版本号变化 | **已修**：统一改为「除 `package.json`（版本号）与 `lib/` 构建产物外全部文件逐字节相同」 |
| R5 | **P3** | 本轮未做 rc.4 真机上的 GUI 重载点验（切主桌面工具超时） | 仅完成「安装器装好 rc.4 → 启动 → 截图确认侧栏控制栏挂载」 | **保留并记录**：2.0.4 与 2.0.3 运行时逻辑完全一致（只改 `VERSION` 常量和注释），宿主契约归一化后与 rc.3 相同，风险低 |

另注（不阻塞、未改）：`tests/test_047.mjs` 首行注释仍写 `0.7.4`（历史遗留）；同文件内 `plugin: '0.7.4'` 是闸门用例的测试夹具数据，不能动，故首行注释保持原样避免无关 diff。工作区既有的未跟踪文件 `docs/REVIEW-2.0.0.md` 不纳入本次提交。

## 四、修复后的验证

- `npm run check`：语法检查 + `npm pack --dry-run` 通过（`dsh-sidebar-suite-2.0.4.tgz`，26 个文件，689.1 kB，unpacked 1.5 MB）。
- `npm test`：**72 套件 / 2,248 通过 / 0 失败 / 6 跳过**（跳过套件固定为 test_020 skips=1、test_092 skips=5）。
- `tests/test_047.mjs`：**100 条断言全绿**（10 个画像；rc.1 / rc.2 / rc.3 / rc.4 闸门；0.4.0 拒绝；`ADMITTED` 增加 `0.3.0-rc.4-63fc956a`）。
- `node scripts/verify-compat.mjs --matrix-only`：契约矩阵 PASS（100 passed, 0 failed），L5 按 `--matrix-only` 跳过。
- `git diff --check` 通过。

## 五、放行意见

R1–R4 已闭环；R5 属已记录边界。本轮产品逻辑零改动，只动版本、证据链与文档，**同意作为 2.0.4 发布**。

遗留建议（不阻塞）：装好 rc.4 后从托盘彻底退出 DSH 再打开，确认左侧栏控制栏可见、`<html data-dsbs-host>` 为当前 rc.4 构建串；`dsh-purge-community` 面板提示的 26 条宿主补丁尚未写盘（rc.4 为封装 `app.asar`），是否应用另行决定。