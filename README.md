# 攻玉科研 · Jadense Science

**简体中文** · [English](./README.en.md)

在 DeepSeek Harness（DSH）里读论文、核对 AI 引用的原文段落，再把工作区数据做成可编辑的科研插图。导入 PDF、批注、笔记和绘图导出都可在本机完成，无需攻玉账号。

[下载 v1.0.0 插件安装包](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.0/jadense-dsh-science-1.0.0.tgz) · [图文指南](https://jadense-ai.github.io/dsh-science/) · [发行说明](https://github.com/jadense-ai/dsh-science/releases/tag/v1.0.0) · [SHA256SUMS](https://github.com/jadense-ai/dsh-science/releases/download/v1.0.0/SHA256SUMS) · [反馈问题](https://github.com/jadense-ai/dsh-science/issues)

**安装到桌面版。** 下载上方的 `.tgz` 安装包，保留原文件名，无需解压。首次打开 DeepSeek Harness Desktop，等待主界面加载并初始化桌面 profile，再完全退出应用（Windows 请从系统托盘退出）。在下载目录打开终端，按系统运行一条命令，完成后重新打开宿主。Web Host 和旧内测版用户请见[安装与升级](#安装与升级)。[DeepSeek Harness 官方下载](https://www.deepseek.com/harness/)

Windows PowerShell

```powershell
dsh plugin --profile desktop add (Resolve-Path .\jadense-dsh-science-1.0.0.tgz).Path
```

macOS 终端

```sh
dsh plugin --profile desktop add "$PWD/jadense-dsh-science-1.0.0.tgz"
```

![DSH 绘图库中的可编辑论文图例](./docs/screenshots/figure-gallery.png)

## 安装与升级

已验证的宿主版本为 `0.2.2-rc.5`，插件声明的 DSH 版本范围为 `^0.2.2-rc.3`。Windows 桌面版若找不到 `dsh`，可以从宿主安装目录的 `resources/runtime/cli/bin` 调用 `dsh.cmd`，并传入相同参数。

**安装到本机 Web Host。** 下载同一份 `.tgz`，停止运行中的宿主，在下载目录执行对应命令，再重新启动 Web Host。如果一直用 `npx` 启动宿主，将命令开头的 `dsh` 换成 `npx @deepseek-ai/dsh@0.2.2-rc.5`。

Windows PowerShell

```powershell
dsh plugin --profile web add (Resolve-Path .\jadense-dsh-science-1.0.0.tgz).Path
```

macOS 或 Linux 终端

```sh
dsh plugin --profile web add "$PWD/jadense-dsh-science-1.0.0.tgz"
```

**校验下载文件。** 将 `SHA256SUMS` 与安装包保存在同一个目录。Windows PowerShell 可运行 `(Get-FileHash -Algorithm SHA256 .\jadense-dsh-science-1.0.0.tgz).Hash`，与校验文件中该包的摘要对照。macOS 可运行 `shasum -a 256 -c SHA256SUMS`，Linux 可运行 `sha256sum -c SHA256SUMS`。[v1.0.0 全部附件](https://github.com/jadense-ai/dsh-science/releases/tag/v1.0.0)

**从旧内测包升级。** 如果同一 profile 中已安装 `jadense-in-dsh`，先运行 `dsh plugin --profile desktop remove jadense-in-dsh`（Web Host 改用 `web`），再按上面的命令安装下载的插件包。继续使用原来的 DSH 数据目录和工作区，即可重新打开已有的文献库、插图和会话。

## 第一次读一篇论文

1. 重启 DSH，打开左栏「文献库」，选择「全局个人文献库」或当前工作区的文献库。
2. 将一份有可选文字的 PDF 拖入列表。选中条目，点击「打开学术阅读器」，在右侧切换「原文」和「阅读模式」。
3. 划选一句话，添加高亮或写一条 Markdown 笔记。重新打开论文即可核对批注。配置了对话模型后，还可以点击「引用问 AI」，再从回答中的引用跳回原文核对。

## 工作台

| 用途 | 在 DSH 中可以做什么 |
| --- | --- |
| 文献管理 | 混合拖入 PDF、BibTeX、RIS 和 CSL-JSON，自动合并重复条目。按文件夹、星标和原件状态筛选，导出 BibTeX、CSL-JSON 或 Markdown 引用。仅有题录的论文也可入库。 |
| 精读与引用 | 对照 PDF 原页和重排正文，查看图表，跨视图同步四色高亮与 Markdown 笔记。引用链接可预览、定位到原文段落。对没有文字层的扫描页，按页标记文字提取缺口。 |
| 科研模式 | 在输入栏按会话选择「自动」「开」「关」。默认「自动」在已有工作区文献库或选用攻玉科研预设时加载科研指引，日常代码工作区沿用宿主原有提示。 |
| 科研绘图 | 从左栏「绘图库」新建画板，或在对话里启用「科研绘图」。在图层上修改图形、文字、箭头和位图，可跨会话继续编辑，并在本地导出 PNG、分层 SVG 和 PDF。 |
| 文献检索与技能 | 从本机网络查询 arXiv、OpenAlex、Crossref、PubMed、Semantic Scholar 和 Google Scholar，结果可直接入库。各数据源有自己的访问和配额要求。无需登录攻玉即可浏览在线技能目录，并从 GitHub 安装到工作区或 DSH 全局。订阅会员还可选择有镜像的技能，从 CDN 下载。 |
| 模型与云服务 | 在「设置 → 连接攻玉」授权后，可使用账号开放的模型、个人云盘、论文收藏和项目迁移。云端项目可断点续传至本地目录。账号生图消耗攻玉积分，也可在「绘图配置」使用自己的 OpenAI Images、Seedream 或 Gemini 密钥，费用遵循所选服务。 |

### 可编辑论文图例

绘图库内置八类中英双语图例。选择一幅并点击「使用此样例」，即可更改图层、文字和版面。图注区分了示意、模拟数据和计算方法。[查看图文指南](https://jadense-ai.github.io/dsh-science/)

<details>
<summary>查看八类原创样例的内容与出版物参考</summary>

| 图型 | 本地样例 | 出版物参考 |
| --- | --- | --- |
| 机理剖面图 | 用陶板截面、孔隙与浸润前沿解释毛细供水。 | *Nature Communications*，[被动辐射降温和取水，图 5](https://www.nature.com/articles/s41467-026-74110-z/figures/5) |
| 分类对照图 | 比较屋顶遮阳、通风和蒸发构造与逐时温度。 | *Nature Reviews Clean Technology*，[建筑被动降温，图 1](https://www.nature.com/articles/s44359-026-00177-y/figures/1) |
| 实验流程图 | 从探针和扫描网格追到原始高度、校正值与残差。 | *Nature Photonics*，[压缩显微成像，图 1](https://www.nature.com/articles/s41566-026-01974-4/figures/1) |
| 定量结果组合图 | 并列展示土柱配对观测、空间剖面、时间变化和置信区间。 | *Nature Climate Change*，[冠层与冻土气候反馈，图 3](https://www.nature.com/articles/s41558-026-02692-z/figures/3) |
| 闭环优化图 | 将光斑观测、代理模型预测和下一候选测量对应起来。 | *Nature Synthesis*，[自驱动反应优化实验室，图 2](https://www.nature.com/articles/s44160-026-01053-0/figures/2) |
| 流程图 | 从衍射环标定到全谱拟合，检查差谱与峰形。 | *Nature Communications*，[晶体结构解析，图 1](https://www.nature.com/articles/s41467-026-70035-9/figures/1) |
| 架构图 | 对照多尺度编码器、跳跃连接、缺测地形与重建剖面。 | *Nature Communications*，[Cross-Unet，图 9](https://www.nature.com/articles/s41467-026-73817-3/figures/9) |
| 综述圆盘图 | 用九个介质扇区展示显热、潜热和热化学储能。 | *Nature Reviews Clean Technology*，[电气化热储能，补充图 1，第 22 页](https://static-content.springer.com/esm/art%3A10.1038%2Fs44359-025-00131-4/MediaObjects/44359_2025_131_MOESM1_ESM.pdf#page=22) |

</details>

要使用自己的数据，可以将 `measurements.csv` 放进工作区，开启对话中的「科研绘图」，然后问：“用这份数据画一条带误差带的均值曲线，放到 B 面板。”模型可运行工作区绘图脚本，将生成的 SVG 或 PNG 插入画板。后续要改坐标轴时，可重跑脚本并更新同一图层。

## 数据保存在什么地方

| 内容 | 默认位置 |
| --- | --- |
| 全局个人文献库 | `$DSH_HOME/jadense/library/`，可在「设置 → 常规」更改 |
| 工作区论文与批注 | 工作区的 `papers/` 保存原件，`.jadense/papers/` 保存题录、正文、批注和笔记，`.jadense/INDEX.md` 提供索引 |
| 跨会话的插图 | `$DSH_HOME/jadense/plotfig/` |
| 已安装技能 | 工作区 `.dsh/skills/` 或全局 `$DSH_HOME/skills/` |

PDF 解析、字体和画板预览随插件交付。检索、在线补全题录和下载技能会访问相应网络服务。向 AI 提问或生成图片则使用所选模型服务。攻玉账号当前可连接中国站。[攻玉](https://jadense.cn)

## 从源码构建

本版本已用 Node.js 24.10.0 和 npm 11.6.1 验证源码构建。在仓库根目录执行以下命令。`npm test` 会先构建客户端、PDF 解析器和绘图预览组件，再运行单元测试。`npm pack` 会生成可交给 DSH 安装的 `jadense-dsh-science-1.0.0.tgz`。

```sh
npm ci
npm test
npm pack
```

在安装了 DSH 桌面版和 Microsoft Edge 的 Windows 上，可将 `DSH_DESKTOP_EXE` 设为本机宿主可执行文件的完整路径，再运行 `node test/smoke.mjs --package ./jadense-dsh-science-1.0.0.tgz --browser --transfers`。脚本使用临时 DSH 数据目录和测试账号数据。若需导出全部图例，可运行 `node tools/export-journal-samples.mjs ./journal-samples` 生成 SVG、PDF、PNG、图注和配套数据。

维护发行站时，在 `tools/site-content/` 编辑双语文案和模板，在 `docs/assets/` 编辑样式与浏览器交互。运行 `npm run docs:build` 可离线生成中英文四页及 Plotfig 双栏 SVG。将生成文件随源码一起提交，GitHub Pages 直接读取 `main` 的 `/docs`。

## 许可与反馈

原创源码采用 AGPL-3.0-only。第三方组件按各自许可分发，产品名称和三鲸标志遵循独立的品牌政策。[源代码许可](./LICENSE) · [第三方声明](./THIRD_PARTY_NOTICES.md) · [品牌政策](./BRAND.md)

反馈问题时，请附上 DSH 版本、插件版本、所用 profile 和可复现步骤。[GitHub Issues](https://github.com/jadense-ai/dsh-science/issues)
