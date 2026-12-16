# 评审报告：dsh-sidebar-suite 2.0.3（DSH 0.3.0-rc.3 兼容复核）

- 评审对象：`dsh-sidebar-suite` 2.0.2 → 2.0.3
- 目标宿主：DeepSeek Harness **0.3.0-rc.3**（desktop 渠道，build `4dc8703c334f03becd46d65654a70ca4303424be`，`D:\program\harness`，`resources/app.asar`）
- 评审方式：独立读 diff + 宿主 npm 包 rc.2 / rc.3 逐文件比对 + 安装后 `app.asar` 提取复核 + 全量测试 / 兼容巡检
- 评审日期：2026-12-16
- 结论：**发现问题 → 已修复 → 建议放行**

---

## 一、评审范围

1. `package.json`：`version`、`engines.dsh`、`description` 的兼容声明。
2. `lib/client.js`：版本常量、宿主闸门注释（布局代码未改）。
3. 测试：`tests/test_047.mjs`（契约矩阵 + 闸门）。
4. 工具链：`scripts/verify-compat.mjs`（提示文案）。
5. 文档：`README.md`、`DETAIL.md`、`使用说明.md`、`CHANGELOG.md`、`docs/CONTRACT-1.0.md`。

## 二、宿主契约核对（无异议）

- npm 包的 rc.2 → rc.3 比对（`@deepseek-ai/dsh-client-ui-sidebar`）：除 `package.json` 外全包只差 `lib/client.js` 一处 —— 内嵌构建号 `0.3.0-rc.2-7196f87` → `0.3.0-rc.3-4dc8703`。四个源文件 SHA-256 逐字节相同：`SidebarRoot.tsx`（21,469 B，`21bf1b0a…`）、`SidebarRoot.module.css`（25,905 B，`0ff91df9…`）、`contract/slots.ts`（12,235 B，`28883c91…`）、`index.ts`（6,314 B，`61cc3341…`）。
- 安装后的 `resources/app.asar` 里的 sidebar 包共 26 个文件：其中 24 个与 npm rc.3 包逐字节相同；`package.json` 仅少 `scripts` 字段；`lib/client.js` 只差按构建生成的 CSS-module 哈希前缀（桌面构建为 `wtg9ga_` / `hc2fJa_` 一类）。把哈希前缀与构建号归一化后，桌面产物与 npm rc.2、npm rc.3 两份产物**完全相同**。
- 其余 9 个宿主包（`ui-workspace` / `ui-session` / `ui-renderer` / `ui-layout` / `ui-slots` / `ui-primitives` / `dsh-plugin-manager` / `dsh-client-shortcuts` / `dsh-app-boot`）：除各自 `package.json` 的版本号外**零文件差异**。
- `dsh-client-modules`：`lib/index.js` 只改了发布元数据里的 release commit（`7196f87` → `4dc8703`），`__ModuleLoader__.load()` 加载器契约不变。
- 宿主 rc.3 发布说明里的功能改动（CUA 默认启用并加投屏虚拟指针、聊天模式误带工具修复、Windows CUA 按键释放与 UWP 窗口误判修复）不触碰侧栏。
- 结论：**布局代码不需要改**；2.0.3 只需把 rc.3 纳入证据链并收口声明。

## 三、发现的问题与处理

| # | 级别 | 问题 | 证据 | 处理 |
| --- | --- | --- | --- | --- |
| R1 | **P2** | 初版 README 把全量测试数写成 2,237，与实际不符 | 实跑 72 套件 / 2,238 通过 / 0 失败 / 6 跳过 | **已修**：README 改为 2,238，与 CHANGELOG 一致 |
| R2 | **P2** | 第一轮探针把 asar 数据起点算成 `16 + JSON长度`，未按 4 字节对齐，整体错位 3 字节，导致误判「asar 与 npm 不一致」 | asar 头：`u32@4 = 6068724`，真实数据起点 `8 + u32@4 = 16 + align4(6068713) = 6068732`；修正后 4 个源文件 SHA-256 与 npm 包完全一致 | **已修**：`_probe/rc3-probe.cjs` 改用 `8 + u32@4` 并重新核对通过（探针在 `_probe/`，不进仓库、不进发布包） |
| R3 | **P3** | `DETAIL.md` 里旧的 rc.2 历史条目仍写「当前 desktop 正式渠道」，rc.3 发布后表述过时 | `DETAIL.md` 契约表 rc.2 条目 | **已修**：改为「当时 desktop 正式渠道」，并新增 rc.3「当前 desktop 渠道」条目 |
| R4 | **P3** | `tests/test_047.mjs` 两处注释还写「Both shipped 0.3 desktop builds」／「admits rc.1, rc.2…」 | `tests/test_047.mjs` 闸门段注释 | **已修**：改为 rc.1 / rc.2 / rc.3 三构建的描述 |
| R5 | **P3** | 闸门用例用 8 位 commit 后缀 `0.3.0-rc.3-4dc8703c`，而侧栏包内嵌是 7 位 `4dc8703`、宿主 `release.version` 为 `0.3.0-rc.3` | `lib/client.js` 的 `parseHostVersion` 只取前 3 段；`0.3.0-rc.3` / `-4dc8703` / `-4dc8703c` 均解析为 0.3.x | **接受**：与 rc.1 / rc.2 用例的 8 位后缀写法保持一致，只是「更长的构建串」覆盖；真实更短的版本串同样放行，解析器不动 |
| R6 | **P3** | 本轮未在 rc.3 桌面上做 GUI 真机点验（只有产物比对 + 自动化矩阵） | 运行中的 DSH 未重启，插件页实际加载状态未点开 | **保留并记录**：rc.3 侧栏语义与 rc.2 归一化后完全相同（且 2.0.1 已在 rc.1 真机点验过全部功能），风险低；重启后看一眼控制栏与 `data-dsbs-host` 即可 |

## 四、修复后的验证

- `npm run check`：语法检查 + `npm pack --dry-run` 通过（26 个文件，687.4 kB，`dsh-sidebar-suite-2.0.3.tgz`）。
- `node scripts/run-tests.mjs`：**72 套件 / 2,238 通过 / 0 失败 / 6 跳过**。
- `tests/test_047.mjs`：**90 条断言全绿**（9 个画像；rc.1 / rc.2 / rc.3 三闸门；0.4.0 拒绝；冒烟防假 PASS 断言）。
- `npm run compat`：契约矩阵 PASS（90 条），L5 在 0.3 桌面壳上明确 SKIP，总退出码 0。
- 产物比对：npm rc.2 ↔ rc.3 除 `package.json` 外只差 `lib/client.js` 构建号；安装后的 `app.asar` 26 个文件中 24 个与 npm rc.3 包逐字节相同，`package.json` 仅少 `scripts`，`lib/client.js` 归一化后与 rc.2 / rc.3 产物均相同。

## 五、放行意见

R1–R4 已闭环；R5 已评估接受；R6 属已记录边界。本轮产品逻辑零改动，只动版本、证据链与文档，**同意作为 2.0.3 发布**。

遗留建议（不阻塞）：装新版后从托盘彻底退出 DSH 再打开；确认侧栏控制栏出现、`<html data-dsbs-host>` 为当前 rc.3 构建串即可。