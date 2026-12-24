# 评审报告：dsh-sidebar-suite 2.0.5（DSH 0.3.0-rc.5 兼容复核）

- 评审对象：`dsh-sidebar-suite` 2.0.4 → 2.0.5
- 目标宿主：DeepSeek Harness **0.3.0-rc.5**（desktop 渠道，build `2166715e06e8545311716ac63f070f8ee8edcb19`，`D:\program\harness`，`resources/app.asar`）
- 评审方式：独立读 diff + 安装后的 rc.5 `app.asar` 与留存的 rc.4 桌面 asar 提取目录逐文件比对 + 归一化产物比对 + 全量测试 / 兼容巡检
- 评审日期：2026-12-24
- 结论：**发现问题 → 已修复 → 建议放行**

---

## 一、评审范围

1. `package.json`：`version`、`description` 的兼容声明（`engines.dsh` 未动）。
2. `lib/client.js`：版本常量、宿主闸门注释（布局与运行时逻辑零改动）。
3. 测试：`tests/test_047.mjs`（新增 rc.5 画像 + 闸门；修正打包布局断言的匹配方式）。
4. 工具链：`scripts/verify-compat.mjs`（矩阵提示文案）。
5. 文档：`README.md`、`DETAIL.md`、`使用说明.md`、`CHANGELOG.md`、`docs/CONTRACT-1.0.md`。

## 二、宿主契约核对（无异议）

- 从已安装的 rc.5 `resources/app.asar` 提取 11 个宿主相关包：`dsh-client-ui-sidebar` / `dsh-client-ui-workspace` / `dsh-client-ui-session` / `dsh-client-ui-renderer` / `dsh-client-ui-layout` / `dsh-client-ui-slots` / `dsh-client-ui-primitives` / `dsh-client-modules` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot`，与 `_probe/rc4-host`（留存的 rc.4 桌面 asar 提取目录）逐文件 SHA-256 比对：文件数完全相同，除 `package.json` 与 `lib/` 构建产物外，所有 `src/**`、locale、文档等文件全部逐字节相同。
- `package.json` 的差异只有版本号与依赖版本引用（`version` 由 `0.3.0-rc.4` → `0.3.0-rc.5`，`dependencies` / `devDependencies` / `peerDependencies` 里的 `@deepseek-ai/*` 引用同步到 rc.5；外部依赖区间未变）。
- `lib/` 构建产物差异只在 2 个文件：
  - `dsh-client-ui-sidebar/lib/client.js`（45,515 B；rc.4 sha256 `4AA4D73D…`，rc.5 sha256 `8828308D…`）：只差内嵌构建号 `0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`；桌面 asar 的 CSS-module 哈希前缀 `wtg9ga` / `hc2fJa` 与 rc.4 **完全相同**。归一化后 sha256 `ff89d3ec…`，与 rc.4 归一化结果相同。
  - `dsh-client-modules/lib/index.js`（rc.5 sha256 `9D03BEC0…`）：只差内嵌 commit `63fc956` → `2166715`；归一化后 sha256 `f72fffe0…`，与 rc.4 归一化结果相同。
- 其余 9 个包除 `package.json` 外零差异，`src/**` 等文件全部逐字节一致。
- 宿主侧使用的语义类名 / 接口（`scrollRegion` / `scrollArea` / `panelList` / `regionArea` / `[data-slot="sidebar.workspaces"]` / `sidebar.session.action` / `sidebar.panellist.actions` / `contextMenus.register()` / `remote.session.openWorkspacePath({action:'reveal'})` / `[data-row-key^="session:"]` / `button[data-row-key^="overflow:"]` / `data-platform`）均未变。
- 结论：**布局代码不需要改**；2.0.5 只需把 rc.5 纳入证据链、契约矩阵与版本声明。

## 三、发现的问题与处理

| # | 级别 | 问题 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| R1 | **P2** | `使用说明.md` 开头的验证段加入 rc.5 证据后变长，把 `**这是一款专门针对改进 DSH 左侧栏体验的插件**` 推到第 680 字符处，完整定位句超出前 700 字符，`tests/test_025.mjs` 的 `guide: opens with the same positioning` 会失败 | 脚本量测定位句起始下标 680，`guide.slice(0,700).includes(...)` 为 false | **已修**：删去首段中重复的本机路径括注；定位句起始下标回到 651，`slice(0,700)` 命中，全量测试通过 |
| R2 | **P2** | `tests/test_047.mjs` 的打包布局断言用 `PROFILES.find((p) => p.name.includes('rc.5'))`，新增 `0.3.0-rc.5` 画像后该条件会同时匹配旧 `rc.5 (current, unpacked app)` 与新画像，属于靠数组顺序才碰巧正确的脆弱断言 | 旧画像名 `rc.5 (current, unpacked app)` 与新画像名 `0.3.0-rc.5 (current desktop, app.asar)` 都包含 `rc.5` | **已修**：改为 `p.name.startsWith('rc.5 ')`，明确锁定 0.2 时代 `resources/app` 解包画像 |
| R3 | **P3** | 初始核对口径写「`package.json` 仅版本号变化」不准确：实际还包含 `dependencies` / `devDependencies` / `peerDependencies` 里的 `@deepseek-ai/*` 版本引用更新 | 11 个包的 `package.json` 字段级 diff | **已修**：所有改动文案（`lib/client.js` 注释、`tests/test_047.mjs` 注释、README / DETAIL / 使用说明 / CONTRACT / CHANGELOG / 本报告）统一改为「版本号与依赖版本引用」 |
| R4 | **P3** | `tests/test_047.mjs` rc.5 注释出现「Verified against the installed asar against the archived rc.4 desktop asar」句式重复 | 人工读 diff | **已修**：改为「Verified against the installed asar and the archived rc.4 desktop asar」 |
| R5 | **P3** | 本轮未再在 rc.5 真机做 GUI 重载点验；也未下载 npm rc.5 包做交叉核对（本机到 registry.npmjs.org 的 TLS 当前失败） | 本机 rc.5 桌面进程运行中（启动于 2026-12-24 22:32）；本轮以实际运行的 desktop asar 为准；2.0.5 与 2.0.4 运行时逻辑完全一致（只改 `VERSION` 常量与注释） | **保留并记录**：桌面 asar 是用户实际运行的产物，11 包逐文件比对 + 契约矩阵 110 条断言足以放行；风险低 |

另注（不阻塞、未改）：`tests/test_047.mjs` 首行注释仍写 `0.7.4`（历史遗留，沿用 2.0.4 评审结论）；工作区既有的未跟踪文件 `docs/REVIEW-2.0.0.md` 不纳入本次提交。

## 四、修复后的验证

- `npm run check`：语法检查 + `npm pack --dry-run` 通过（`dsh-sidebar-suite-2.0.5.tgz`，26 个文件，689.8 kB，unpacked 1.5 MB）。
- `npm test`：**72 套件 / 2,258 通过 / 0 失败 / 6 跳过**（跳过套件固定为 test_020 skips=1、test_092 skips=5）。
- `tests/test_047.mjs`：**110 条断言全绿**（11 个画像；rc.1 / rc.2 / rc.3 / rc.4 / rc.5 闸门；0.4.0 拒绝；`ADMITTED` 增加 `0.3.0-rc.5-2166715e`）。
- `node scripts/verify-compat.mjs --matrix-only`：契约矩阵 PASS（110 passed, 0 failed），L5 按 `--matrix-only` 跳过。
- `git diff --check` 通过。

## 五、放行意见

R1–R4 已闭环；R5 属已记录边界。本轮产品逻辑零改动，只动版本、证据链与文档，**同意作为 2.0.5 发布**。

遗留建议（不阻塞）：重启 DSH 后在插件详情页确认显示 2.0.5，并观察左侧栏控制栏正常；若后续需要与 npm 发布的 rc.5 包做交叉核对，可在网络恢复后补做。