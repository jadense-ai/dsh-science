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
    body: '所有开源技能均支持免费的 GitHub 下载；右上角带鲸蓝云端闪电图标的技能已生成国内镜像，攻玉学术付费会员（GO / PLUS / PRO / MAX）可选 CDN 下载高速直连并自动校验文件完整性。',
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
    summary: '面向 DSH 的开源科研工作台（AGPL-3.0-only）：本地原生提供结构化文献库与保活学术阅读器、可编辑科研插图无限画布、开源科研技能库与本机多源学术检索，并可按需连接攻玉文本模型、云存储或技能镜像，也可在绘图配置中接入攻玉或第三方生图 API。',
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
    body: '使用攻玉文本模型或云存储时，可在「设置 → 连接攻玉」或「科研工坊 → 账号信息」登录。使用攻玉或第三方生图 API，则在「设置 → 绘图配置」填写对应服务的密钥。',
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
    title: '善用斜杠命令：/plan · /model · /技能名',
    body: '输入框开头键入 / 可唤出原生命令：/plan 开启「先规划再执行」模式，让 AI 先列出分步方案经你确认后再动手；/model 切换当前会话模型；/技能名 可点名调用已安装的科研技能。',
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
    body: '点击会话顶栏的「科研工坊」（显微镜图标）、「文献库」（书本图标）、「科研绘图」（画板图标）或「帮助文档」（问号图标）可打开对应侧栏标签页，每个入口的右下角都有三鲸标记；拖拽面板左边缘可按需调整阅读、绘图与检索宽度。',
  },
]

/**
 * 第 4 节：攻玉科研插件功能模块说明。
 */
export const HELP_PLUGIN_CAPABILITIES = [
  {
    id: 'research-mode',
    title: '双模兼容「科研模式」与原生工作区零污染',
    body: '输入框左侧胶囊支持在「自动 / 开启 / 关闭」间随时切换科研模式：普通代码目录默认零提示词注入，保持纯净原生 DSH；当工作区已导入本地论文（.jadense/papers）或手动开启时，自动启用分层精读与精确页码证据溯源准则。',
    action: { label: '打开本地文献库', target: { mainPanel: 'jadense-library' } },
  },
  {
    id: 'paper-library-and-reader',
    title: '双形态文献库、Zotero 10 级阅读模式与证据溯源引用',
    body: '既可点会话顶栏书本图标在右侧栏随时检索当前工作区或全局文献库、查看干净摘要并点「引用」插入提问框，也可从左侧栏「文献库」进入全屏工作台重识别题录与导出 BibTeX。两处都可以将 PDF、BibTeX、RIS 和 CSL-JSON 文件一起拖入文献库。学术阅读器提供「原文 | 阅读模式」双视图：左上栏常驻「批注 / 章节」一键展开左侧边栏，右上栏提供「笔记 / 信息 / @引用本篇」切换轻量 Markdown 笔记或文献信息栏；阅读模式支持双栏重排、原页图表高清裁图与双向四色高亮批注；AI 与笔记中的原文引用胶囊均支持悬停预览并一键跳往精确段落。',
    action: { label: '打开文献库侧栏', target: { rightTab: 'jadense-library' } },
  },
  {
    id: 'editable-plotfig',
    title: '对话融合「可编辑科研插图」、多图标签隔离画布与左侧「绘图库」（BYOK）',
    body: '点击对话输入框左下侧的「科研绘图」纯图标按钮即可在当前会话开启绘图模式并选择生图模型、视觉风格与画幅比例。连接攻玉账号并授权模型调用后，可直接使用标有「攻玉账号」的模型，按账号积分计费。也可以在「设置 → 绘图配置」添加自己的 OpenAI、Seedream 或 Gemini 接口及密钥。会话右侧保活「科研绘图」标签页采用单画布多插图页签隔离设计：每幅插图独立拥有各自的图层栈、视口与撤销记录并支持单独导出，AI 正在操作某幅图时自动锁定该图交互防止冲突（可自由切换编辑其他图页）；左侧主导航栏「绘图库」则汇总全部插图资产，支持缩略图翻阅、文字检索与多版本切换。每幅插图都是独立资产，可在绘图库点「继续编辑」回到原对话，或从下拉菜单选择在当前对话、新对话中继续（同一插图可同时关联多个对话，另一对话的 AI 正在修改时会提示稍后再试）；编辑台「从本对话移除」只解除关联，插图仍保留在绘图库。',
    action: { label: '打开绘图库', target: { mainPanel: 'jadense-plotfig' } },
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
    title: '本机多源学术文献检索（queryScholar）',
    body: '在对话中直接让 AI 检索文献，插件通过本机网络直连 ArXiv、OpenAlex、Crossref、PubMed、Semantic Scholar 与 Google Scholar 返回题录和摘要。可在「设置 → 工具管理」配置个人 API Key（Google Scholar 需配置 SerpApi Key）。',
    example: '请使用 queryScholar 检索近三年关于二维层状材料时间分辨光谱的代表性论文，并整理研究方法与核心结论。',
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
    question: '提示「当前连接缺少部分服务权限」时怎么办？',
    answer: '旧版浏览器授权连接可能尚未包含论文收藏读取或签到等新增权限。在「科研工坊 → 账号信息」点击「升级浏览器授权」，在浏览器确认后即可无感补齐权限；中途取消也会保留原有连接。',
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
