<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="攻玉科研 Jadense Science 标志">
</p>

<h1 align="center">攻玉科研 · Jadense Science</h1>

<p align="center"><strong>在 DeepSeek Harness 里读论文、查原文出处、做可编辑科研配图</strong></p>

<p align="center">
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/DeepSeek_Harness-%5E0.2.2--rc.3-0fa76e" alt="DeepSeek Harness ^0.2.2-rc.3"></a>
  <a href="https://github.com/jadense-ai/dsh-science/releases/latest"><img src="https://img.shields.io/github/v/release/jadense-ai/dsh-science?color=0fa76e" alt="GitHub Release"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-475569" alt="AGPL-3.0-only"></a>
  <a href="#data-and-privacy"><img src="https://img.shields.io/badge/本地优先-免账号可用-0fa76e" alt="本地优先 · 免账号可用"></a>
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/jadense-dsh-science-1.0.3.tgz"><strong>⬇️ 下载 v1.0.3 插件包 (.tgz)</strong></a> ·
  <a href="https://jadense-ai.github.io/dsh-science/">🌐 在线演示</a> ·
  <a href="#quick-start">⚡ 3 分钟上手</a> ·
  <a href="#可编辑论文图例">🎨 8 幅可编辑论文图例</a> ·
  <a href="https://jadense-ai.github.io/dsh-science/guide.html">📖 图文使用指南</a> ·
  <a href="https://github.com/jadense-ai/dsh-science/issues">💬 问题反馈</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/hero-banner-zh-dark.svg">
    <img src="./docs/readme/hero-banner-zh.svg" alt="攻玉科研主视觉：在 DeepSeek Harness 中核对论文原文出处并逐层编辑科研配图" width="100%">
  </picture>
</p>

**攻玉科研（Jadense Science）** 是为科研工作者与高校同学打造的 **DeepSeek Harness（DSH）** 本地科研插件。把课题 PDF 放进工作区，就能一边阅读做笔记、一边向 AI 提问并点击页码跳回原文核对数据，还能把实验结果整理成文字、箭头与曲线分层独立的矢量论文配图。**无需安装 Python 环境，也无需注册账号**，装好即可在本地使用；平时打开普通代码项目写程序时插件会自动静默，互不打扰。

---

<a id="features"></a>

## 核心功能一览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/readme/feature-panorama-zh-dark.svg">
    <img src="./docs/readme/feature-panorama-zh.svg" alt="攻玉科研四大日常科研场景：双栏论文轻松读、AI回答句句有出处、科研配图分层可改、查文献装技能开箱即用" width="100%">
  </picture>
</p>

| 日常科研痛点 | 普通网页聊天与拼图工具 | 攻玉科研（DeepSeek Harness 本地工作区） |
| --- | --- | --- |
| **核对文献数据** | AI 给出的数字不知道出自哪一页，得回 PDF 里手动搜索，容易漏看错漏 | 回答里的关键结论自带页码引用，悬停可看原句，点击直接跳到 PDF 对应段落；遇到无文字层的扫描页会主动提醒，不瞎编内容 |
| **修改论文配图** | 生成的是一张合并好的死图，改字号、挪箭头或换一组新测数据就得重画 | 文字、箭头与数据曲线分层独立保存；重跑作图脚本可只更新曲线而不打乱排好的版面，支持按 `183 mm` 双栏设置字号并导出矢量 SVG |
| **兼顾日常写代码** | 全局科研提示词一直挂着，写普通工程代码时也占上下文、干扰回答 | 默认「自动」模式只在包含论文的课题目录中启用，平时写普通代码项目完全不注入额外提示词 |

- **个人总库与课题文献分开整理**：常用文献可放入「个人文献库」跨课题复用，当前项目的文献放入「工作区文献库」随课题归档；支持把 PDF、BibTeX、RIS、CSL-JSON 混合拖入，自动识别标题与作者并合并重复条目。阅读器同时提供 **PDF 原文**与**单栏阅读模式**（把密排的双栏英文论文重排成舒适单栏，保留高清图表与规范三线表），四色划线高亮与 Markdown 读书笔记在两种视图间实时同步。[阅读与批注指南 →](https://jadense-ai.github.io/dsh-science/guide.html#reader)
- **边聊边改的分层科研配图**：左侧「绘图库」集中管理你的所有配图，右侧「科研绘图」在对话旁按独立标签页修改当前插图。你可以从内置双语图例起步，也可以让 AI 用工作区里的 CSV 数据生成子图；每个标注、箭头和曲线都保留在独立图层上，本地免费导出高清 PNG、分层矢量 SVG（可继续放入 Illustrator / Inkscape 精修）与 PDF。[科研绘图指南 →](https://jadense-ai.github.io/dsh-science/guide.html#figures)
- **公开学术检索与开源科研技能**：直接通过本机网络检索 arXiv、PubMed、Crossref、OpenAlex、Semantic Scholar 与 Google Scholar，搜到的论文可一键收入文献库；无需登录即可从 GitHub 安装文献综述筛选、统计检验、投稿前自查等开源科研技能。[科研工坊指南 →](https://jadense-ai.github.io/dsh-science/guide.html#workshop)
- **可选连接云端算力与课题迁移**：需要时可在设置中连接[攻玉中国站](https://jadense.cn)账号，直接使用账号下的对话与生图模型、个人云盘与论文收藏，或将云端研究课题完整下载到本地电脑继续推进（支持大文件断点续传）。不连接账号完全不影响所有本地功能。[课题迁移指南 →](https://jadense-ai.github.io/dsh-science/guide.html#migration) · [完整功能介绍 →](https://jadense-ai.github.io/dsh-science/features.html)

在对话中输入 `/jds-slides`，说明听众、时长和主要结果。技能会帮你安排讲述顺序，为每页选择论据和图表，并按学校或赛事的模板要求检查版式与可读性。制作 PowerPoint 文件时，DSH 可调用宿主内置的 `office-pptx` 技能。读取模板、制作可编辑的 PPTX、预览页面或导出 PDF 取决于当前会话启用的本地工具。

---

<a id="quick-start"></a>

## ⚡ 3 分钟上手

### 安装前准备

1. **软件环境**：电脑已安装 [DeepSeek Harness](https://www.deepseek.com/harness/)（兼容 `^0.2.2-rc.3`，已在 `0.2.2-rc.5` 桌面端与本机 Web 版验证）。
2. **免配环境、免账号**：不用预装 Python，也不用注册攻玉账号，即可使用全部本地文献管理、阅读批注与矢量配图功能。
3. **对话模型**：论文问答与脚本画图直接沿用你在 DSH 里已经配好的对话模型；如需 AI 生成位图插画，可在设置中填入你自己的 API 密钥（BYOK）或连接攻玉账号。

### 第一步：安装插件（桌面端 Desktop）

通过 npm 安装本版时，在 Windows 桌面端的「插件 → 添加插件」中输入 `@jadense/dsh-science@1.0.3`，安装后点「立即启用」。使用终端时，退出宿主后运行 `dsh plugin --profile desktop add @jadense/dsh-science@1.0.3`，完成后重新打开宿主。

也可下载安装包，保留原文件名，直接按下方步骤安装。[下载 jadense-dsh-science-1.0.3.tgz](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/jadense-dsh-science-1.0.3.tgz)

**Windows 桌面端**

在 DSH 左侧栏打开 **「插件 → 添加插件」**。在 Windows 文件资源管理器中复制安装包的完整路径，粘贴到「包名或地址」并去掉两端引号，也可直接粘贴上方安装包的下载链接。点击「安装」，完成后点击 **「立即启用」**。

**使用终端安装（Windows / macOS）**

如果用终端安装，请先打开一次 DeepSeek Harness 桌面端，等主界面加载后完全退出。Windows 从系统托盘退出，macOS 按 `⌘Q`。在下载文件夹运行对应命令，等终端提示符重新出现，再打开 DSH。

**Windows PowerShell**

```powershell
dsh plugin --profile desktop add (Resolve-Path .\jadense-dsh-science-1.0.3.tgz).Path
```

**macOS 终端**

```sh
dsh plugin --profile desktop add "$PWD/jadense-dsh-science-1.0.3.tgz"
```

<details>
<summary><strong>使用本机 Web 版 · PowerShell 提示找不到 dsh · 从旧内测版升级 · 文件校验（点击展开）</strong></summary>

- **安装到本机 Web Host（Windows / macOS / Linux）**：下载同一个 `.tgz` 包，先停止正在运行的 Web Host，把上面命令里的 `--profile desktop` 改成 `--profile web` 执行，等命令结束后再重启 Web Host。如果平时用 `npx` 启动，请把命令开头的 `dsh` 换成 `npx @deepseek-ai/dsh@0.2.2-rc.5`。
- **Windows PowerShell 提示找不到 `dsh`？**：桌面版的命令行工具位于软件安装目录下的 `resources\runtime\cli\bin\dsh.cmd`。把命令开头的 `dsh` 换成 `& "C:\你的安装路径\resources\runtime\cli\bin\dsh.cmd"`，后面的参数保持不变即可。
- **从早期内测版 `jadense-in-dsh` 升级**：如果之前装过旧版内测包，先运行 `dsh plugin --profile desktop remove jadense-in-dsh`（Web 版把 `desktop` 改为 `web`），再安装新版 `.tgz`。原有的文献库、高亮批注、画板和对话记录都会完整保留。
- **校验安装包完整性（SHA-256）**：把 [SHA256SUMS](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.3/SHA256SUMS) 下载到同一目录。Windows PowerShell 运行 `(Get-FileHash -Algorithm SHA256 .\jadense-dsh-science-1.0.3.tgz).Hash` 比对结果；macOS 运行 `shasum -a 256 -c SHA256SUMS`；Linux 运行 `sha256sum -c SHA256SUMS`。也可打开 **[在线安装向导](https://jadense-ai.github.io/dsh-science/install.html)** 按系统一键复制命令。

</details>

### 第二步：读第一篇可查出处的论文

1. 在 DSH 中点击左侧栏 **「文献库」**，在顶部选择「全局个人文献库」或当前课题的工作区文献库。
2. 把任意可以正常选中文字的论文 PDF 拖进去，点击 **「打开学术阅读器」**，在右侧切换体验 **「原文」** 与单栏重排的 **「阅读模式」**。
3. 划选正文标上高亮，或在 **「笔记」** 里记几句要点；点击阅读器顶部的 **`@引用本篇`** 向 AI 提问，把鼠标停在或点击回答里的蓝色页码引用上，就能立即跳回原文对应段落核对。

### 第三步：做第一幅可编辑论文配图

- **新建空白画板**：在左侧「绘图库」点击「＋新建画板」，即可创建期刊双栏空白画板。空库中的论文图例可用于试用图层编辑与本地导出。
- **用自己的实验数据画图**：把实验数据 `measurements.csv` 放进当前工作区，在输入框输入 **`/jds-figure`**（或键入 `/` 选择 `jds-figure`）并发送：*“/jds-figure 用这份数据画一条带误差带的均值曲线放到 B 面板，按 183 mm 双栏、7 pt 坐标字号排版。”* 后续在同一对话里微调坐标范围或字号时无需重复输入 `/jds-figure`，直接让 AI 重跑脚本更新曲线即可，你手调好的其他面板和文字位置不会乱。

---

<a id="可编辑论文图例"></a>

## 界面预览与 8 幅可编辑论文图例

<p align="center">
  <img src="./docs/readme/workbench-showcase-zh.png" alt="攻玉科研在 DeepSeek Harness 中的实际界面：点击引用核对原文、修改科研配图、整理课题文献与安装科研技能" width="100%">
</p>

插件「绘图库」内置了 **8 类中英双语原创论文图例**，统一按学术期刊常见的 `183 mm` 双栏印刷宽度、面板字母 `8 pt`、常规标注 `5–7 pt` 排好版，直线、曲线与文字全部保留为可独立编辑的矢量图层。下面展示其中 4 幅，点击图片可查看清晰矢量原图，也可以去 **[在线图例展厅](https://jadense-ai.github.io/dsh-science/features.html#vector-gallery)** 切换中英文并查看逐面板说明：

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="./docs/samples/zh/transport-section.svg"><img src="./docs/samples/zh/transport-section.svg" alt="机理剖面图：水如何穿过多孔陶板" width="100%"></a>
      <p align="center"><sub><strong>01 · 机理剖面图</strong>（多孔陶板毛细供水示意 · 196 个可编辑图层）</sub></p>
    </td>
    <td width="50%" valign="top">
      <a href="./docs/samples/zh/strategy-atlas.svg"><img src="./docs/samples/zh/strategy-atlas.svg" alt="分类对照图：同一屋面的三种被动降温策略" width="100%"></a>
      <p align="center"><sub><strong>02 · 分类对照图</strong>（三种屋面被动降温构造与温度曲线 · 388 个可编辑图层）</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="./docs/samples/zh/ablation-compare.svg"><img src="./docs/samples/zh/ablation-compare.svg" alt="定量结果组合图：配对观测、深度剖面与置信带" width="100%"></a>
      <p align="center"><sub><strong>04 · 定量结果组合图</strong>（配对土柱观测、深度剖面与误差置信带）</sub></p>
    </td>
    <td width="50%" valign="top">
      <a href="./docs/samples/zh/thermal-storage-wheel.svg"><img src="./docs/samples/zh/thermal-storage-wheel.svg" alt="综述圆盘图：九扇区热储能介质与弧形文字排版" width="100%"></a>
      <p align="center"><sub><strong>08 · 综述圆盘图</strong>（九扇区热储能分类 · 可编辑弧形文字排版）</sub></p>
    </td>
  </tr>
</table>

<details>
<summary><strong>查看全部 8 类双语论文图例的适用场景与期刊版式参考（点击展开）</strong></summary>

| 图例类型 | 适用场景与内置示意内容（均为原创图形与模拟数据） | 期刊版式参考 |
| --- | --- | --- |
| **机理剖面图** | 展示材料内部结构与物理化学过程，如多孔陶板剖切、微孔弯月面与浸润前沿。 | *Nature Communications*，[被动辐射降温与取水，图 5](https://www.nature.com/articles/s41467-026-74110-z/figures/5) |
| **分类对照图** | 横向对比多种实验方案与实测曲线，如遮阳、通风与蒸发三种降温屋面及逐时温度。 | *Nature Reviews Clean Technology*，[建筑被动降温，图 1](https://www.nature.com/articles/s44359-026-00177-y/figures/1) |
| **实验流程图** | 串联从采样测量到数据校正的完整步骤，如探针扫描网格、原始高度场与残差分布。 | *Nature Photonics*，[压缩显微成像，图 1](https://www.nature.com/articles/s41566-026-01974-4/figures/1) |
| **定量结果组合图** | 多面板组合呈现实验统计结果，如配对观测、空间深度剖面、时间序列与置信区间。 | *Nature Climate Change*，[冠层与冻土气候反馈，图 3](https://www.nature.com/articles/s41558-026-02692-z/figures/3) |
| **闭环优化图** | 表达「实验测量 → 模型预测 → 下一轮采样」的迭代研究闭环。 | *Nature Synthesis*，[自驱动反应优化实验室，图 2](https://www.nature.com/articles/s44160-026-01053-0/figures/2) |
| **分支流程图** | 呈现带质量检查与分支判定的数据处理管线，如衍射环标定、全谱拟合与差谱核查。 | *Nature Communications*，[晶体结构解析，图 1](https://www.nature.com/articles/s41467-026-70035-9/figures/1) |
| **多尺度架构图** | 展示神经网络或算法模型结构及重建效果对比，如多尺度编码器、跳跃连接与高程剖线。 | *Nature Communications*，[Cross-Unet，图 9](https://www.nature.com/articles/s41467-026-73817-3/figures/9) |
| **综述圆盘图** | 在综述论文中按象限与扇区归纳学科体系，内置原生弧形文字排版。 | *Nature Reviews Clean Technology*，[电气化热储能，补充图 1，第 22 页](https://static-content.springer.com/esm/art%3A10.1038%2Fs44359-025-00131-4/MediaObjects/44359_2025_131_MOESM1_ESM.pdf#page=22) |

</details>

---

<a id="data-and-privacy"></a>

## 数据隐私与文件存储：未发表资料留在自己电脑里

| 使用方式 | 需要准备什么 | 数据去向与费用说明 |
| --- | --- | --- |
| **纯本地使用（默认）** | 不用注册账号、不用额外配密钥 | PDF 文字解析、单栏重排阅读、高亮批注、读书笔记与 PNG / SVG / PDF 配图导出全部在你自己电脑上离线完成。公开文献检索、在线题录补全与 GitHub 技能下载仅由本机直连对应公开网站。 |
| **自备生图密钥（BYOK）** | 问答沿用你在 DSH 配好的对话模型；如需 AI 生图，可在「设置 → 绘图配置」填入 OpenAI Images 兼容、火山方舟 Seedream 或 Google Gemini 密钥 | API 密钥加密保存在系统凭据库中，不会明文暴露给界面或大模型；请求由本机直连你填写的服务商结算，且付费生图请求失败后**不会自动重试**，避免重复扣费。 |
| **可选连接攻玉账号** | 在「设置 → 连接攻玉」主动授权登录（目前开放[攻玉中国站](https://jadense.cn)） | 按你勾选的权限使用账号下的对话与生图模型、访问个人云盘与论文收藏、使用会员技能高速镜像，或将云端课题断点续传下载到本地。不登录对本地功能没有任何限制。 |

**本地文件默认保存在哪里（纯文本与标准格式，随时可备份迁移）：**

| 内容 | 默认保存目录 |
| --- | --- |
| 个人文献总库 | `$DSH_HOME/jadense/library/`（可在「设置 → 常规」改到你习惯的磁盘目录） |
| 课题目录内的论文与笔记 | `<课题目录>/papers/` 存 PDF 原件，`.jadense/papers/<id>/` 存题录、提取正文、高亮批注与 Markdown 笔记 |
| 科研配图与画板工程 | `$DSH_HOME/jadense/plotfig/` |
| 已安装的科研技能 | 当前课题 `.dsh/skills/` 或全局 `$DSH_HOME/skills/` |

---

<a id="architecture"></a>

## 从源码构建与技术细节

本项目已在 **Node.js 24.10.0** 与 **npm 11.6.1** 下完成独立构建验证。克隆仓库即可在本机完成编译、单元与站点契约测试并打出安装包，不依赖私有后端：

```sh
npm ci
npm test
npm pack
```

- `npm pack` 会在根目录生成可直接用 `dsh plugin add` 安装的 `jadense-dsh-science-1.0.3.tgz`。
- 生成双语图文指南站（GitHub Pages `/docs`）可运行 `npm run docs:build`；更新 README 插图可运行 `node tools/build-readme-assets.mjs`。
- 在安装了 DSH Desktop 与 Microsoft Edge 的 Windows 电脑上设置 `DSH_DESKTOP_EXE` 后，可运行 `node test/smoke.mjs --package ./jadense-dsh-science-1.0.3.tgz --browser --transfers` 执行隔离环境端到端验收；运行 `node tools/export-journal-samples.mjs ./journal-samples` 可导出全部 8 套图例。

<details>
<summary><strong>面向插件开发者的架构设计与 9 项受控 Agent 工具边界（点击展开）</strong></summary>

1. **按需激活与零提示词污染**：科研模式按 `会话手动开关 (on|off) → 工作区含 .jadense/papers → 选用 jadense-research 预设 → 默认自动模式 (auto)` 顺序判定；科研绘图 Harness 通过 DSH 原生 `ctx.skills` 注册为内置 `/jds-figure` 技能（`userInvocable: true, modelInvocable: false`），并由 `agent/pre-step` 与 `system-prompt/assemble` 钩子在用户输入 `/jds-figure`（或从绘图库选择「继续编辑」）后自动激活当前会话的动态画布上下文。未激活时，前置钩子完全剥离科研与绘图提示词（普通代码会话 **`0 B` 注入**）；所有包含论文标题或文件路径的动态提示块均声明 `interpolate: false`，防止标题中的 LaTeX `{{...}}` 触发模板解析错误。
2. **开放五层本地论文存储**：每篇入库文献在 `.jadense/papers/<paperId>/` 下保存为人类与程序均可直接读取的文件：`meta.json`（标准题录与去重键）、`outline.json`（章节树、带归一化页内坐标的段落块 `blocks` 与三线表矩阵）、`fulltext.md`（按页锚定正文）、`annotations.jsonl`（四色批注）与 `notes.md`。未导入论文的普通文件夹不会生成隐藏目录。
3. **插图资产隔离与单图并发锁**：每幅插图独立存储于 `plotfig/figures/<figureId>/`，共享内容寻址图像池；AI 编排或付费生图期间登记单图独占锁（并发写入返回 `423 PLOTFIG_FIGURE_BUSY`），并可通过离线 `preview` 合成整图 PNG 供多模态模型自检排版。

| 工具名称 | 核心职责 | 安全与权限边界 |
| --- | --- | --- |
| `jadense_paper_library` | 检索本地文献库、导入题录/工作区 PDF、更新标签与笔记、导出引文 | 仅限当前授权工作区或个人文献库；禁止模型删除文献或读取任意系统路径 |
| `jadense_paper_read` | 按概览、页码范围、章节、全文搜索或批注分页读取论文 | 单次最多返回 8 页，附带 `jadense-cite://` 段落链接与扫描缺字页提示 `missingTextPages` |
| `queryScholar` | 检索 6 大公开学术数据库并支持一键导入文献库 | 走本机网络直连公开数据源，遵循各数据库自身访问与配额规则 |
| `jadense_plotfig_canvas` | 查看、新建或修改分层画板，导入工作区脚本生成的子图，设置印刷 `pt` 字号与整图预览 | 仅允许操作当前对话已挂载的插图，受单图独占锁与工作区真实路径校验保护 |
| `jadense_plotfig_generate` | 调用已选账号模型或 BYOK 接口生成配图、多版本链或透明图层 | 扣费前完成挂载与锁核验，请求参数指纹防重扣，失败零自动重试 |
| `jadense_search_skills` | 搜索公开开源科研技能目录与版本信息 | 只读查询公开目录元数据 |
| `jadense_install_skill` | 将指定技能安装到当前课题目录或全局目录 | 覆盖同名技能须经用户确认；会员高速镜像由服务端核验资格 |
| `jadense_cloud_files` | 浏览、上传与下载个人攻玉云盘文件 | 须用户主动登录授权，本地读写严格限制在授权工作区内 |
| `jadense_lab_resources` | 读取与更新个人云端实验资源记录 | 须用户主动登录授权，写入时核对版本号防止并发覆盖 |

</details>

---

<a id="support"></a>

## 支持与鼓励

如果 **攻玉科研（Jadense Science）** 帮你省下了一点核对论文页码或调整配图版面的时间，欢迎在页面右上角点亮一颗 **Star ⭐**，或者把它分享给同课题组的师兄师姐、师弟师妹与同事。

如果你愿意请维护团队喝杯咖啡，也欢迎自愿赞赏支持本项目的长期开源维护：

- ☕ **[打开微信 / 支付宝赞赏说明页](./support/README.md)**（赞赏完全自愿，不是软件功能门槛，也不兑换任何模型额度、会员订阅或商业技术支持）。

## Star 增长趋势

<p align="center">
  <a href="https://www.star-history.com/#jadense-ai/dsh-science&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=jadense-ai/dsh-science&amp;type=Date&amp;theme=dark">
      <img alt="Jadense Science Star 增长趋势图" src="https://api.star-history.com/svg?repos=jadense-ai/dsh-science&amp;type=Date" width="100%">
    </picture>
  </a>
</p>

## 开源许可与问题反馈

- **开源协议与品牌说明**：本项目原创客户端代码采用 **[AGPL-3.0-only](./LICENSE)** 开源许可证，随包分发的第三方开源组件遵循各自原有许可（见 **[第三方声明](./THIRD_PARTY_NOTICES.md)**）。「攻玉」「攻玉科研」「Jadense Science」名称及「三鲸玉玦」图形标志受 **[品牌与商标政策](./BRAND.md)** 保护；界面设计规范见 **[DESIGN.md](./DESIGN.md)**。
- **问题反馈**：遇到安装或使用问题，欢迎前往 **[GitHub Issues](https://github.com/jadense-ai/dsh-science/issues)** 提交反馈，并附上你的操作系统、DSH 版本、插件版本、运行方式（`desktop` 或 `web`）及复现步骤（请勿在公开 Issue 中粘贴个人 API 密钥或未发表论文隐私内容）。
