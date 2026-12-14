# 评审报告：dsh-sidebar-suite 2.0.2（DSH 0.3.0-rc.2 兼容复核）

- 评审对象：`dsh-sidebar-suite` 2.0.1 → 2.0.2
- 目标宿主：DeepSeek Harness **0.3.0-rc.2**（desktop 渠道，build `7196f87a0274d73be3e5317f856286ca0487a298`，`D:\program\harness`，`resources/app.asar`）
- 评审方式：独立读 diff + 宿主构建产物逐字节比对 + semver 行为实测 + 全量测试 / 兼容巡检
- 评审日期：2026-12-14
- 结论：**有问题 → 已修复 → 建议放行**

---

## 一、评审范围

1. `package.json`：`version`、`engines.dsh`、`description` 的兼容声明。
2. `lib/client.js`：版本常量、宿主闸门注释（布局代码未改）。
3. 测试：`test_047`（契约矩阵 + 闸门）、`test_058` / `test_061` / `test_062`（引擎断言）。
4. 工具链：`scripts/smoke-l5.mjs`（新跳过分支）、`scripts/verify-compat.mjs`（提示文案）。
5. 文档：`README.md`、`DETAIL.md`、`使用说明.md`、`CHANGELOG.md`、`docs/CONTRACT-1.0.md`。

## 二、宿主契约核对（无异议）

- `@deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.2` 与 rc.1：`SidebarRoot.tsx`（21,469 B）、`SidebarRoot.module.css`（25,905 B）、`contract/slots.ts`、`index.ts` 字节相同。
- 两侧 `lib/client.js` 归一化（把 `hHd-Xa_` / `wtg9ga_` / `IW6AQa_` / `hc2fJa_` 统一为占位、构建号统一为 `BUILD`）后 SHA-256 相同：`8ba35d47ea37…`，即只差哈希前缀与内嵌构建号。
- `ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` 的 `src` 与 rc.1 一致（只少几个 `.d.ts`）；`dsh-client-modules` 加载器契约不变；`dsh-plugin-manager` 未变。
- 宿主侧唯一功能差异：`dsh-app-boot` 新增 `migrate-cua.ts`（profile 加载时迁移 CUA bundle），不触碰侧栏。
- 结论：**布局代码不需要改**；2.0.2 只需把 rc.2 纳入证据链、收口声明。

## 三、发现的问题与处理

| # | 级别 | 问题 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| R1 | **P1** | L5 冒烟在 rc.2 上把“启动器退出 0”当成安装成功：实际桌面启动器会把请求转交给运行中的实例后退出 0，沙盒 profile 里什么都没写。这是**假 PASS**，比 FAIL 更危险。 | 单跑 `smoke-l5.mjs`：`[1/3] PASS` 0.6s，但 `%TEMP%\dsh-smoke-*\profiles\web` 为空，`node_modules/dsh-sidebar-suite` 不存在 | **已修**：安装后校验 `profiles/web/node_modules/dsh-sidebar-suite`；退出 0 但没写 profile 时明确 SKIP（退出码 3）。`test_047` 加 2 条源码契约断言防回退。 |
| R2 | **P1** | L5 的第二段把“已有 DSH 实例占用 user-data-dir”报成插件启动失败（Chromium `Unable to move the cache` 后无监听地址），会把环境问题算到插件头上。 | `verify-compat` 首次实跑：`L5.2 FAIL 未在 90s 内打印监听地址` + 缓存锁错误 | **已修**：识别该错误串后记 SKIP（退出码 3），汇总行改为“不适用（SKIP）”；临时目录按 SKIP 清理。 |
| R3 | **P2** | `engines.dsh` 原为 `>=0.3.0-0 <0.4.0-0`，按语义把从未验证的 `0.3.0-alpha.*` 也算成兼容，与“只声明验证过的版本”矛盾。 | `semver.satisfies('0.3.0-alpha.1', range, {includePrerelease:true})` 为 true | **已修**：下界收到 `>=0.3.0-rc.1`。实测：`0.3.0-alpha.1` false、`rc.1`/`rc.2`/`0.3.0`/`0.3.9` true、`0.4.0` 与 `0.2.3-alpha.2` false、带 commit 的 `0.3.0-rc.2-7196f87a` true。 |
| R4 | **P2** | rc.2 只写在文档里，契约矩阵与运行时闸门仍只认 rc.1；宿主再升级时没有可回归的具名目标。 | `test_047` 原 7 画像、闸门只挂 `0.3.0-rc.1-644b8bf` | **已修**：新增 `0.3.0-rc.2` 画像（8 个），闸门用例改为 rc.1 / rc.2 双构建（`0.3.0-rc.2-7196f87a`），并断言 `data-dsbs-host`、`host.version`、`host.supported`。 |
| R5 | **P2** | 文档里的测试数字会漂：CHANGELOG / README 写了 2,221 / 74 条，实跑不是这个数。 | 全量实跑 72 套件 / 2,225 通过 / 0 失败 / 6 跳过；`test_047` 80 条 | **已修**：统一为 2,225 与 68 → 80 条。 |
| R6 | **P3** | 文档把 CSS-module 哈希前缀写死成具体值（`wtg9ga_`），既会过期，也违反源码“不硬编码宿主哈希”的既有约束。 | `test_034` 首次跑红：`source: does not hardcode DSH 0.2.2 CSS-module hash` | **已修**：`lib/client.js` 与 DETAIL 契约表去掉字面量，只描述“哈希前缀随构建变、只匹配语义后缀”；`test_034` 转绿。 |
| R7 | **P3** | 本轮没能在 rc.2 上做 GUI 点验，只有产物比对 + 自动化证据。 | 切主桌面需要用户授权，授权超时（`Main desktop authorization failed`），工具侧无法继续 | **保留并记录**：宿主侧栏源码与 rc.1 字节相同，2.0.1 已在 rc.1 真机点验过全部功能，风险低；建议升级后手动看一眼 `data-dsbs-host` 与控制栏。 |
| R8 | **P3** | L5 的“已安装”判定假设 `<DSH_HOME>/profiles/web/node_modules/<pkg>` 存在；若未来宿主改安装位置，会误报 SKIP。 | `scripts/smoke-l5.mjs` `installed` 判定 | **接受**：方向是 fail-safe（宁可 SKIP 不放行假 PASS）；真换布局时再按新路径补探测。 |

## 四、修复后的验证

- `node --check`：`lib/*.js`、`lib/*.mjs`、`scripts/*.mjs`、改动过的 `tests/*.mjs` 全部通过。
- `node scripts/run-tests.mjs`：**72 套件 / 2,225 通过 / 0 失败 / 6 跳过**。
- `tests/test_047.mjs`：**80 条断言全绿**（8 画像；rc.1 / rc.2 双闸门；0.4.0 拒绝；冒烟防假 PASS 断言）。
- `npm run compat`：契约矩阵 PASS（80 条），L5 明确 SKIP（退出码 3），总退出码 0。
- `npm run check`：语法 + `npm pack --dry-run` 通过（26 个文件，685.1 kB）。
- semver 行为实测见 R3。
- 产物比对：侧栏包归一化后 SHA-256 相同（见第二节）。

## 五、放行意见

R1、R2 是本轮最有价值的发现：它们把工具链的“假绿”改成了“明确 SKIP”，避免以后拿一份没装上的包宣称通过。R3–R6 已闭环，R7、R8 属已记录的边界。产品代码零改动、声明收窄到验证过的范围、证据链（产物比对 + 双画像 + 闸门用例）完整，**同意作为 2.0.2 发布**。

遗留建议（不阻塞）：升级 DSH 后先看侧栏控制栏是否出现、`<html data-dsbs-host>` 是否为当前构建号；若宿主哪天改了 `scrollRegion` / `panelList` 结构，按 `DETAIL.md` 末尾契约表加一行画像即可。