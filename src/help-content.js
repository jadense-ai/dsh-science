// 面向 Agent 工具新手的技能库「提示」文案与「帮助文档」侧边面板结构化内容；上游无外部运行时依赖，下游供 skill-library.jsx、help-panel.jsx 与单元测试直接消费。

export const TIPS_PREFERENCE_KEY = 'tips'
export const TIPS_DEFAULT_OPEN = true

export const SKILL_TIP_EXAMPLE = '帮我找一个适合做系统综述的科研技能，并安装到当前项目。'

/**
 * 技能库首页底部「提示」条目（控制在 5 条以内），专为初次接触本地 Agent 工具的研究者解答核心概念与操作方式。
 */
export const SKILL_TIPS = [
  {
    id: 'what-is-skill',
    title: '什么是科研技能？',
    body: '科研技能是保存在本地的一套专业研究流程说明（如系统综述筛选、光谱分析、图表核查）。安装后相当于给 AI 配备了领域操作手册，让它按严谨的学术步骤执行任务，而非仅凭通用印象回答。',
  },
  {
    id: 'install-location',
    title: '装到「当前项目」还是「DSH 全局」？',
    body: '选「当前项目」（.dsh/skills）仅对本项目文件夹生效，便于不同课题独立管理；选「DSH 全局」（$DSH_HOME/skills）则在这台电脑的所有对话中都能随时复用。',
  },
  {
    id: 'why-ai-download',
    title: '为什么可以「让 AI 帮忙下载」？',
    body: 'DSH 中的 AI 能受控调用攻玉插件工具。你既可点卡片「直接下载」一键安装，也可点「让 AI 帮忙下载」复制指令发到对话（或直接用自然语言说出需求），由 AI 自动检索并安装；若本地已有同名技能，DSH 会先征求你的替换确认。',
  },
  {
    id: 'cdn-vs-github',
    title: 'CDN 与 GitHub 下载怎么选？',
    body: '所有开源技能均支持免费的 GitHub 下载；右上角带玉绿云端闪电图标的技能已生成国内镜像，攻玉学术付费会员（GO / PLUS / PRO / MAX）可选 CDN 下载高速直连并自动校验文件完整性。',
  },
  {
    id: 'how-to-invoke',
    title: '安装后怎么在对话里调用？',
    body: '直接描述研究任务，AI 会按需自动参考已装技能；也可在消息开头输入 / 选择或直接输入 /技能名 再写任务来精准点名调用。',
  },
]

/**
 * 帮助文档侧边面板的顶部章节导航定义。
 */
export const HELP_SECTIONS = [
  { id: 'overview', label: '快速认识', title: 'DSH 与攻玉插件是什么关系？' },
  { id: 'quickstart', label: '3 步上手', title: '新手 3 步开始第一次科研协作' },
  { id: 'dsh-basics', label: 'DSH 用法', title: '掌握 DSH 的 4 个关键习惯' },
  { id: 'plugin-features', label: '攻玉能力', title: '攻玉科研插件功能速查' },
  { id: 'faq', label: '常见问题', title: '新手常见问题' },
]

/**
 * 第 1 节：DSH 工作台与攻玉插件职责对照。
 */
export const HELP_ROLES = [
  {
    id: 'dsh-host',
    name: 'DeepSeek Harness（DSH 工作台）',
    summary: '运行在你电脑上的本地 AI 研究工作台。不同于只输出文字的普通网页聊天，DSH 绑定你的本地项目文件夹，负责会话管理、步骤规划（/plan）、技能发现与本地文件安全授权。',
  },
  {
    id: 'jadense-plugin',
    name: 'Jadense Science · 攻玉科研（@jadense/dsh-science）',
    summary: '面向 DSH 的开源科研工作台（AGPL-3.0-only）：本地原生提供结构化文献库与保活学术阅读器、可编辑科研插图无限画布、开源科研技能库与本机多源学术检索，并可按需连接攻玉文本模型、云存储或技能镜像，也可在「图像模型」中接入攻玉或第三方生图 API。',
  },
]

/**
 * 第 2 节：新手 3 步快速开始流程（顺序步骤）。
 */
export const HELP_QUICKSTART_STEPS = [
  {
    step: 1,
    title: '打开本地工作区',
    body: '用 DSH 打开课题文件夹，将参考论文或实验数据放入其中。需要与 AI 协作时，在输入框的模型菜单（或输入 /model）选择已配置的模型。',
  },
  {
    step: 2,
    title: '安装科研技能或直接下达研究任务',
    body: '在「科研工坊 → 技能库」挑选适合课题的技能安装到当前项目，或直接在对话框描述你的文献调研、数据分析与写作核查需求。',
    action: { label: '前往技能库', target: { tab: '技能库', library: '首页' } },
  },
  {
    step: 3,
    title: '按需连接攻玉服务',
    body: '使用攻玉文本模型、图像模型或云存储时，可在「设置 → 连接攻玉」或「科研工坊 → 账号信息」登录。接入自定义第三方生图 API 请在「设置 → 图像模型」添加模型提供商，默认科研绘图模型在「设置 → 工具管理 → 科研绘图」中设定。',
    action: { label: '前往账号信息', target: { tab: '账号信息' } },
  },
]

/**
 * 第 3 节：DSH 核心操作习惯。
 */
export const HELP_DSH_HABITS = [
  {
    id: 'workspace',
    title: '本地项目目录与文件协作',
    body: '每个 DSH 会话都关联一个本地工作目录或项目目录。将论文 PDF、实验表格放入目录后，可直接让 AI 读取分析，生成的图表与报告也会保存在本地目录中。',
  },
  {
    id: 'slash-commands',
    title: '善用斜杠命令与 @显式启用：/plan · /paper-* · /scholar-search · /literature-manage · /plotfig-sci · /slides-sci · /model',
    body: '输入框开头键入 / 可唤出原生命令：/plan 开启「先规划再执行」模式，让 AI 先列出分步方案经你确认后再动手；/paper-xray、/paper-card、/paper-exemplar、/paper-ideate、/paper-proposal、/paper-write、/paper-polish、/paper-docx、/paper-refs、/paper-audit、/paper-review、/paper-check、/paper-rebuttal 覆盖从论文精读拆解、选题开题、正文写作润色、纯本地 Word 合规排版到引文核查、模拟审稿与返修回复的 13 项正交论文工作流（可在「设置 → 工具管理 → 科研模式偏好」一键切换轻盈/均衡/硬核全局预设）；/scholar-search 启动多源文献检索技能，本机直连 23 个学术库并支持通过本机浏览器访问知网与 Web of Science；@文献管理 或 /literature-manage 可显式启用全局文献管理工具（可在「设置 → 工具管理 → 文献管理」设置是否对 Agent 自动开放）；/plotfig-sci 启用当前会话科研绘图工作流并加载可编辑期刊插图准则；/slides-sci 启用科研与竞赛 PPT 演示工作流，支持套用高校母版离线导出原生可编辑 .pptx；/model 切换当前会话模型；/技能名 可点名调用已安装的科研技能。',
    example: '/plan 请先梳理阅读当前目录内光谱数据并提取特征峰的分析步骤，等我确认后再执行。',
    exampleButtonLabel: '复制 /plan 示例',
  },
  {
    id: 'approval-safety',
    title: '受控权限与覆盖确认',
    body: '当 AI 尝试替换已有同名技能或执行需要授权的操作时，DSH 会在对话中弹出确认提示。拒绝操作会完整保留本地原有内容，无需担心误改文件。',
  },
  {
    id: 'side-panels',
    title: '右侧边面板切换与宽度调节',
    body: '点击会话顶栏的「科研工坊」（显微镜图标）、「文献库」（书本图标）、「科研绘图」（画板图标）、「科研PPT」（画屏图标）或「帮助文档」（问号图标）可打开对应侧栏标签页，每个入口的右下角都有三鲸标记；拖拽面板左边缘可按需调整阅读、绘图、PPT 与检索宽度。',
  },
]

/**
 * 第 4 节：攻玉科研插件功能模块说明。
 */
export const HELP_PLUGIN_CAPABILITIES = [
  {
    id: 'research-mode',
    title: '双模兼容「科研模式」与原生工作区零污染',
    body: '输入框左下角的三鲸图标支持在「自动感知 / 开启 / 关闭」间随时切换科研模式：自动感知在项目具有文献库与绘图库时自动启用科研 Harness，普通项目保持休眠与零提示词注入；也可在当前会话手动开启或关闭科研 Harness。',
    action: { label: '打开本地文献库', target: { mainPanel: 'jadense-library' } },
  },
  {
    id: 'paper-library-and-reader',
    title: '双形态文献库、AI 文献管理、Zotero 10 级阅读模式与证据溯源引用',
    body: '既可点会话顶栏书本图标在右侧栏随时检索当前工作区或全局文献库、查看干净摘要并点「引用」插入提问框，也可从左侧栏「文献库」进入全屏工作台重识别题录与导出 BibTeX；也可在对话中让 AI（或输入 @文献管理 / /literature-manage 显式启用）直接管理全局文献库条目与多级收藏夹、多格式导入 PDF/BibTeX/RIS/CSL-JSON/CSV、为已有条目补充 PDF 原件，并将全局文献或整棵收藏夹复制到当前项目。学术阅读器提供「原文 | 阅读模式」双视图：左上栏常驻「批注 / 章节」一键展开左侧边栏，右上栏提供「笔记 / 信息 / @引用本篇」切换轻量 Markdown 笔记或文献信息栏；阅读模式支持双栏重排、原页图表高清裁图与双向四色高亮批注；AI 与笔记中的原文引用胶囊均支持悬停预览并一键跳往精确段落。',
    action: { label: '打开文献库侧栏', target: { rightTab: 'jadense-library' } },
  },
  {
    id: 'editable-plotfig',
    title: '对话融合「可编辑科研插图」（/plotfig-sci）、多图标签隔离画布与左侧「绘图库」',
    body: '在对话框输入 /plotfig-sci（或键入 / 从菜单选择 plotfig-sci）并描述绘图需求，即可通过原生技能在当前会话启用科研绘图 Harness，普通对话保持零提示词注入；启用后同一对话内的后续微调无需重复输入 /plotfig-sci。连接攻玉账号后可在「设置 → 图像模型」查看当前可用及订阅锁定的图像模型，也可按 DSH 原生风格添加自己的 OpenAI Images、Seedream 或 Gemini 提供商及密钥；在「设置 → 工具管理 → 科研绘图」选择默认图像模型，画幅比例与学术风格则由 AI 根据图件结构自主决定或按你的对话要求生成。会话右侧保活「科研绘图」标签页采用单画布多插图页签隔离设计：每幅插图独立拥有各自的图层栈、视口与撤销记录并支持单独导出，AI 正在操作某幅图时自动锁定该图交互防止冲突（可自由切换编辑其他图页）；左侧主导航栏「绘图库」则汇总全部插图资产，支持缩略图翻阅、文字检索与多版本切换。每幅插图都是独立资产，可在绘图库点「继续编辑」回到原对话，或从下拉菜单选择在当前对话、新对话中继续（同一插图可同时关联多个对话，另一对话的 AI 正在修改时会提示稍后再试）；编辑台「从本对话移除」只解除关联，插图仍保留在绘图库。',
    example: '/plotfig-sci 请用当前工作区的 measurements.csv 画出带误差带的均值曲线放到 B 面板，按 183 mm 双栏、7 pt 字号排版。',
    exampleButtonLabel: '复制 /plotfig-sci 示例',
    action: { label: '打开绘图库', target: { mainPanel: 'jadense-plotfig' } },
  },
  {
    id: 'slides-sci',
    title: '高校母版保真「科研PPT」（/slides-sci）与离线可编辑 PPTX',
    body: '在对话输入 /slides-sci 或打开右侧保活「科研PPT」标签页，可直接拖入学校、重点实验室或赛事官方 .pptx / .potx 母版（自动识别标准母版与页面层外壳并计算安全内容区，保留校徽横幅与水印），也可从 4 套内置学术主题中任选并按校色衍生。全程本地离线运行，直连文献库引用与 plotfig 科研插图，内置 LaTeX/化学式转原生公式及版式检查，一键导出 PowerPoint/WPS 可双击编辑的 .pptx、离线 .pdf 与单文件 .html 演讲台。',
    example: '/slides-sci 请基于当前工作区论文与 plotfig 插图，套用已上传的高校模板制作一份 12 页学位论文答辩 PPT 并完成学术质检。',
    exampleButtonLabel: '复制 /slides-sci 示例',
    action: { label: '打开科研PPT', target: { rightTab: 'jadense-slides' } },
  },
  {
    id: 'paper-harness',
    title: '论文全流程 13 项技能（/paper-*）与离线合规核查及 Word 排版',
    body: '内置覆盖「论文推理拆解（/paper-xray）、精读卡片与双语导读（/paper-card）、写作范式提炼（/paper-exemplar）、选题构思与概念评审（/paper-ideate）、实验设计与开题（/paper-proposal）、论文分节起草（/paper-write）、学术润色与中译英（/paper-polish）、离线 Word 合规排版导出（/paper-docx）、引文真伪核查（/paper-refs）、统计与一致性核查（/paper-audit）、多视角模拟审稿（/paper-review）、双盲与投稿预检（/paper-check）、审稿回复与返修闭环（/paper-rebuttal）」13 项独立技能；在「设置 → 工具管理 → 科研模式偏好」可一键切换「轻盈 / 均衡 / 硬核」全局预设，并在「高级配置」中按需调整各检查项与「结果待填」开关。',
    example: '/paper-polish 请将以下中文结果与讨论段落译为自然流畅的学术英文，保持全部数值、公式与结论分寸不变。',
    exampleButtonLabel: '复制 /paper-polish 示例',
    action: { label: '打开文献库侧栏', target: { rightTab: 'jadense-library' } },
  },
  {
    id: 'models-and-points',
    title: '攻玉模型连接与每日签到',
    body: '连接账号后自动同步可用模型至 DSH 原生模型菜单，按标准 API 费率结算；在「账号信息」页可查看实时可用积分并每日点击「签到」领取积分奖励。',
    action: { label: '查看账号与签到', target: { tab: '账号信息' } },
  },
  {
    id: 'skill-library',
    title: '科研技能库（直接下载 & 让 AI 帮忙下载）',
    body: '支持按科研分类筛选与关键词搜索。既可在卡片点「直接下载」安装到当前项目或 DSH 全局，也可复制指令或在对话中让 AI 调用 jadense_search_skills 与 jadense_install_skill 检索安装；个人订阅用户可使用 CDN 高速镜像。',
    example: SKILL_TIP_EXAMPLE,
    exampleButtonLabel: '复制找技能示例',
    action: { label: '浏览开源技能', target: { tab: '技能库', library: '开源项目' } },
  },
  {
    id: 'scholar-search',
    title: '本机多源文献检索技能（/scholar-search · queryScholar）',
    body: '在对话中输入 /scholar-search 或直接提出文献调研需求，插件全部通过本机网络直连 OpenAlex、arXiv、Crossref、PubMed、Semantic Scholar、Europe PMC、bioRxiv、medRxiv、DBLP、OpenReview、HAL、DataCite、DOAJ、OpenAIRE、INSPIRE-HEP、NASA NTRS、PLOS、ClinicalTrials.gov、Zenodo 等学术库，以及配置本机 Token 后的 Google Scholar、CORE、Springer Nature、Scopus；中国知网 (CNKI) 与 Web of Science 则通过本机浏览器（Agent 内置浏览器或环境核验后的 browser-use 用户浏览器）复用校园网或登录态检索。可在「设置 → 工具管理 → 文献检索」按源开启/关闭并加密填写 Access Token。',
    example: '/scholar-search 请检索近三年关于二维层状材料时间分辨光谱的代表性论文，按研究方法分类整理核心结论。',
    exampleButtonLabel: '复制检索示例',
  },
  {
    id: 'cloud-and-favorites',
    title: '云端项目一键迁移、个人云盘与论文收藏原文下载',
    body: '支持将全部云端研究项目一键迁移至本地 DSH：在「设置 → 连接攻玉」或「科研工坊 → 账号信息 / 云存储」打开迁移工作台，选定本地总目录后按虚拟文件空间创建各项目目录、自动注册为原生 DSH 项目并登记本地文献库，且支持读取/保存状态与多次断点续传。日常也可在「云存储」浏览云盘文件与论文收藏夹，一键「导入文献库」或「下载原文」。',
    action: { label: '打开论文收藏', target: { tab: '云存储', storage: '论文收藏' } },
  },
  {
    id: 'lab-resources',
    title: '实验资源台账（jadense_lab_resources）',
    body: '在「云存储 → 实验资源」按名称检索并查看仪器、试剂或数据集详情；也可在对话中让 AI 查询、新增或按版本记录安全更新个人实验资源。',
    action: { label: '查看实验资源', target: { tab: '云存储', storage: '实验资源' } },
  },
]

/**
 * 第 5 节：新手常见问题（折叠问答）。
 */
export const HELP_FAQS = [
  {
    id: 'without-login',
    question: '不登录攻玉账号能使用插件吗？',
    answer: '可以。未登录时仍可使用本地结构化文献库与学术阅读器、浏览技能库并通过 GitHub 下载开源科研技能，以及使用 queryScholar 访问免密钥公开学术源。登录账号后可解锁攻玉模型调用、订阅 CDN 加速下载、个人云盘、论文收藏原文下载、实验资源与每日签到积分。',
  },
  {
    id: 'slash-menu-refresh',
    question: '刚安装好的技能，为什么输入 / 没立刻出现在菜单里？',
    answer: '部分情况下当前会话菜单尚未刷新：你可以直接复制安装回执中的完整 /技能名 发送，或新建会话选择；同时只要技能允许模型参考，直接用自然语言描述任务时 AI 也会自动读取已装技能。',
  },
  {
    id: 'reauthorize-scopes',
    question: '升级后提示重新连接账号时怎么办？',
    answer: '在「设置 → 连接攻玉」点击「连接账号」，在浏览器中确认后返回。首次从旧版登录方式迁移时需要连接一次，此后的插件升级可继续使用有效的浏览器会话。',
  },
  {
    id: 'local-save-paths',
    question: '安装的技能、下载的云文件和论文原文保存在电脑哪里？',
    answer: '项目技能保存在项目根目录 .dsh/skills/，全局技能保存在 $DSH_HOME/skills/；论文收藏原文默认保存在项目根目录 papers/（未绑定项目的会话为当前工作目录 papers/）；云盘文件下载默认保存在对话工作目录或所选项目目录，每次操作回执都会显示完整本地路径。',
  },
  {
    id: 'cloud-project-migration',
    question: '如何将攻玉云端研究项目整体迁移到本地 DSH，中途断开能继续吗？',
    answer: '在「设置 → 连接攻玉」或右侧栏「科研工坊 → 账号信息 / 云存储」点击「打开迁移工作台」（或「项目迁移」），先选择一个本地总目录：插件会在总目录下按云端虚拟文件空间（paper / lab / upload / temp / outputs / work 及嵌套子目录）为每个项目建立独立目录，自动注册为原生 DSH 项目并将论文原位登记到本地文献库。迁移状态会自动保存在总目录 .jadense-migration/state.json（也支持手动读取/保存或导入导出快照），随时暂停或断网重连后点击「继续断点续传」即可跳过已完成文件并按字节续传未完成大文件。',
  },
]
