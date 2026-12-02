// 攻玉论文全流程 Harness 技能目录、分组元数据与四层可控开关契约（纯 JS 零 Node 依赖，供 Host 与前端设置页共用）。

export const PAPER_SKILL_PROVIDER = 'jadense-paper-harness'
export const PAPER_SKILL_SOURCE = 'bundled'
export const PAPER_SKILL_BASE_RANK = 560

/**
 * 「设置 → 工具管理」5 大科研阶段分组（统合全部 17 项内置工具：已有 4 项 + 新增 13 项论文技能）。
 */
export const TOOL_STAGE_GROUPS = [
  {
    id: 'literature-reading',
    title: '文献检索、管理与精读',
  },
  {
    id: 'ideation-proposal',
    title: '选题论证与实验开题',
  },
  {
    id: 'writing-typesetting',
    title: '正文写作、润色与排版',
  },
  {
    id: 'audit-review-rebuttal',
    title: '核查、审稿与返修回复',
  },
  {
    id: 'visuals-slides',
    title: '科研视觉与演示汇报',
  },
]

export const VALID_MODULE_STATES = ['off', 'auto', 'on']
export const VALID_PROJECT_MODULE_STATES = ['inherit', 'off', 'auto', 'on']
export const VALID_INVOCATION_MODES = ['auto', 'manual']
export const VALID_PROJECT_INVOCATION_MODES = ['inherit', 'auto', 'manual']

/**
 * L2 模块级增强开关（常规三态：off 关闭 / auto 按需 / on 开启；课题覆盖态额外支持 inherit 继承全局）。
 */
export const PAPER_ENHANCEMENT_MODULES = [
  {
    id: 'humanizationPass',
    label: '精简空话与套话',
    defaultValue: 'on',
    category: '表达与范式',
    costHint: '直陈研究方法、结果与推论，删去空泛铺垫和过度辩解。',
  },
  {
    id: 'exemplarGrounding',
    label: '参考范文段落结构',
    defaultValue: 'auto',
    category: '表达与范式',
    costHint: '起草或重写章节时参考已收藏论文的行文结构，不照搬原句。',
  },
  {
    id: 'consistencySweep',
    label: '术语、单位与数值一致性',
    defaultValue: 'auto',
    category: '核查与严谨度',
    costHint: '检查全文术语前后不一、缩略语漏定义、小数位数与单位混用。',
  },
  {
    id: 'externalRefVerify',
    label: '联网核对参考文献',
    defaultValue: 'auto',
    category: '核查与严谨度',
    costHint: '联网校验 DOI、作者与期刊信息；离线或涉密课题可设为关闭。',
  },
  {
    id: 'statisticalRigorGate',
    label: '图表与统计表述核对',
    defaultValue: 'auto',
    category: '核查与严谨度',
    costHint: '核对样本量说明、误差范围标注，以及正文结论是否与图表一致。',
  },
  {
    id: 'multiReviewerBlind',
    label: '多视角模拟审稿',
    defaultValue: 'auto',
    category: '评审深度',
    costHint: '模拟审稿时分别从创新性、方法与可读性独立评审；关闭则做单次快评。',
  },
]

export const PAPER_MODULE_IDS = PAPER_ENHANCEMENT_MODULES.map(m => m.id)
export const PAPER_MODULE_MAP = Object.freeze(
  Object.fromEntries(PAPER_ENHANCEMENT_MODULES.map(m => [m.id, m])),
)

/**
 * L3 高风险红色警示开关（严格二态 false / true，禁止 auto；课题覆盖态支持 inherit / false / true）。
 */
export const PAPER_RISK_SWITCHES = [
  {
    id: 'resultsPendingDraft',
    label: '允许「结果待填」初稿',
    defaultValue: false,
    warningBadge: '谨慎开启',
    description:
      '实验数据未齐时允许先写出带标记的分析框架；默认关闭，仅保留 [待补充] 空白。',
  },
]

/**
 * L4 底层安全准则（恒定生效，无关闭开关）。
 */
export const PAPER_HARD_GUARDRAILS = [
  {
    id: 'zero-fabrication',
    title: '不编造数据与引文',
    detail: '不编造实验数据、DOI 或未读过的原文页码；遇到扫描页缺字时如实提示。',
  },
  {
    id: 'manuscript-privacy',
    title: '未发表手稿保护',
    detail: '未发表手稿与审稿意见仅在本地处理，不把原文句子直接拼入公网检索词。',
  },
  {
    id: 'canonical-asset-safety',
    title: '论文原件只读',
    detail: '不覆盖或删除 papers/ 目录下的原件，避免生成多份混乱副本。',
  },
  {
    id: 'explicit-turn-priority',
    title: '对话要求优先',
    detail: '即使默认设为「轻盈」，你在对话中明确提出的核查或对比要求仍会完整执行。',
  },
]

/**
 * 一键偏好预设（切换仅更新常规检查项，「结果待填」开关在所有预设下均保持关闭）。
 */
export const PAPER_HARNESS_PRESETS = [
  {
    id: 'lean',
    label: '轻盈',
    summary: '适合日常改句与单段润色，仅保留基础表达优化。',
    modules: {
      humanizationPass: 'on',
      exemplarGrounding: 'off',
      consistencySweep: 'off',
      externalRefVerify: 'off',
      statisticalRigorGate: 'off',
      multiReviewerBlind: 'off',
    },
    riskSwitches: {
      resultsPendingDraft: false,
    },
  },
  {
    id: 'balanced',
    label: '均衡',
    summary: '日常研究默认项，按任务需要自动启用文献、术语与图表核对。',
    modules: {
      humanizationPass: 'on',
      exemplarGrounding: 'auto',
      consistencySweep: 'auto',
      externalRefVerify: 'auto',
      statisticalRigorGate: 'auto',
      multiReviewerBlind: 'auto',
    },
    riskSwitches: {
      resultsPendingDraft: false,
    },
  },
  {
    id: 'submission',
    label: '硬核',
    summary: '适合投稿前定稿与大修返修，默认开启全部核查与多视角审稿。',
    modules: {
      humanizationPass: 'on',
      exemplarGrounding: 'on',
      consistencySweep: 'on',
      externalRefVerify: 'on',
      statisticalRigorGate: 'on',
      multiReviewerBlind: 'on',
    },
    riskSwitches: {
      resultsPendingDraft: false,
    },
  },
]

export const PAPER_PRESET_MAP = Object.freeze(
  Object.fromEntries(PAPER_HARNESS_PRESETS.map(p => [p.id, p])),
)

/**
 * 13 项职责正交的内置论文技能目录（各自拥有独立 /paper-* 指令、@中文唤起词、单一交付契约与关联模块开关）。
 */
export const PAPER_SKILLS = [
  {
    id: 'paper-xray',
    groupId: 'literature-reading',
    title: '论文推理拆解',
    slashTrigger: '/paper-xray',
    mentionTrigger: '@论文拆解',
    aliases: ['@论文精读', '@X-Ray拆解'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['exemplarGrounding', 'statisticalRigorGate'],
    supportsResultsPending: false,
    description: '梳理单篇论文的核心问题、关键假设与推导过程，对照消融实验分析各模块实际作用，并用简单数值演算关键公式。',
    skillDescription:
      '拆解单篇学术论文的论证逻辑：梳理核心问题与前提假设、结合消融实验区分关键设计与辅助模块、为主要公式补充具体数值演算示例，并附上 jadense-cite:// 原页引用',
    deliverable: '带原页引用的论文拆解笔记（核心问题 / 消融分析 / 公式演算 / 结论边界）',
    capabilities: [
      { title: '核心问题与前提梳理', detail: '跳出引言铺垫，提炼作者真正要解决的问题与成立条件。' },
      { title: '消融实验逐项对照', detail: '结合消融表与对照实验，分辨真正带来提升的关键模块。' },
      { title: '关键公式数值演算', detail: '用小规模具体数字逐步算出核心公式，直观理解每项含义。' },
      { title: '图表细节与局限核对', detail: '检查误差范围、坐标轴尺度与适用边界，避免过度解读结论。' },
    ],
    examplePrompt: '/paper-xray 请结合本地文献库精读这篇论文，梳理核心方法、消融实验结论，并用简单数值演算关键公式。',
    keywords: ['论文拆解', '精读', 'xray', 'paper-xray', '公式推导', '消融', '@论文拆解'],
  },
  {
    id: 'paper-card',
    groupId: 'literature-reading',
    title: '精读卡片与双语导读',
    slashTrigger: '/paper-card',
    mentionTrigger: '@精读卡片',
    aliases: ['@双语导读', '@论文卡片'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['statisticalRigorGate'],
    supportsResultsPending: false,
    description: '按固定结构整理研究问题、方法、实验证据与局限性精读卡，或生成保留公式图表的双语对照导读，可同步存入文献笔记。',
    skillDescription:
      '根据原文可用程度（含页码 PDF / 纯文本结构 / 仅摘要题录）生成结构化论文精读卡或中英双语对照导读，可同步保存至本地文献库笔记',
    deliverable: '结构化精读卡片或中英双语对照导读（可同步保存至文献库条目笔记）',
    capabilities: [
      { title: '按原文状态如实标注出处', detail: '区分含页码 PDF、无页码文稿与仅摘要条目，不编造页码。' },
      { title: '结构化全篇精读卡', detail: '涵盖研究问题、方法流程、实验与结论对应关系、局限性及后续思路。' },
      { title: '术语统一的双语导读', detail: '保留原始公式与图表编号，全文统一专业术语译法。' },
      { title: '同步保存至文献库', detail: '可将生成的精读卡归档并同步写入对应文献笔记。' },
    ],
    examplePrompt: '/paper-card 请为这篇论文生成带原页引用的结构化精读卡，并同步保存到文献库笔记。',
    keywords: ['精读卡片', '双语导读', '全文翻译', '笔记', 'paper-card', 'reader', '@精读卡片'],
  },
  {
    id: 'paper-exemplar',
    groupId: 'literature-reading',
    title: '顶刊写作范式提炼',
    slashTrigger: '/paper-exemplar',
    mentionTrigger: '@写作范式',
    aliases: ['@范文提炼'],
    defaultEnabled: true,
    defaultInvocationMode: 'manual',
    relevantModules: ['exemplarGrounding'],
    supportsResultsPending: false,
    description: '从代表性论文中提炼引言过渡、方法阐述、图表解读与局限讨论的段落结构，存入个人或课题范文库，不照搬原句。',
    skillDescription:
      '从指定论文或章节中提炼可复用的段落论证结构与衔接方式，存入课题或个人范文库（严格标记不可照搬的原文成句）',
    deliverable: '段落写作结构卡（存入课题或个人范文库，供起草与润色时参考）',
    capabilities: [
      { title: '提炼段落论证结构', detail: '拆解问题引入、方法解释、主表分析与局限讨论的常见写法。' },
      { title: '课题与个人双层收藏', detail: '支持存入当前课题或个人通用范文库，按章节按需检索。' },
      { title: '隔离原句防止照搬', detail: '只总结行文逻辑与常用句型框架，明确排除原文专有表述与成句。' },
    ],
    examplePrompt: '/paper-exemplar 请分析这篇论文 Introduction 从研究缺口过渡到核心方法的段落写法，提炼为范式卡加入个人范文库。',
    keywords: ['写作范式', '范文', '句式', '模仿结构', 'exemplar', 'paper-exemplar', '@写作范式'],
  },
  {
    id: 'paper-ideate',
    groupId: 'ideation-proposal',
    title: '选题构思与概念评审',
    slashTrigger: '/paper-ideate',
    mentionTrigger: '@选题构思',
    aliases: ['@选题评审'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['humanizationPass', 'externalRefVerify'],
    supportsResultsPending: false,
    description: '打磨初步研究想法（厘清问题缺口、核心机制与结论边界），或从审稿视角独立评估选题新颖性与可行性。',
    skillDescription:
      '协助打磨学术选题或独立评估早期研究想法：打磨模式将初步点子梳理为清晰研究问题与验证路径；评审模式聚焦新颖性、逻辑自洽度与潜在拒稿风险',
    deliverable: '选题梳理方案（含预期结论边界与最小验证实验）或选题可行性评估报告',
    capabilities: [
      { title: '区分思路打磨与严格评审', detail: '评审时直接指出潜在硬伤，打磨时给出可执行的改进方向。' },
      { title: '早期评估不苛求完整数据', detail: '针对初步想法重点审视问题价值与方法逻辑，不因尚无实验表简单否定。' },
      { title: '结合文献查新界定边界', detail: '配合多源文献检索排查相近工作，评估现有思路能支撑的结论范围。' },
    ],
    examplePrompt: '/paper-ideate 请评审以下两个研究选题的新颖性与逻辑自洽性并排序，指出各自最可能被拒的关键问题。',
    keywords: ['选题', '构思', '创新点', 'idea', 'paper-ideate', '概念评审', '查新', '@选题构思'],
  },
  {
    id: 'paper-proposal',
    groupId: 'ideation-proposal',
    title: '实验设计与开题方案',
    slashTrigger: '/paper-proposal',
    mentionTrigger: '@实验与开题',
    aliases: ['@开题报告', '@实验设计'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['humanizationPass', 'statisticalRigorGate', 'externalRefVerify'],
    supportsResultsPending: true,
    description: '围绕研究假设设计主实验、消融对照与样本量方案，或按研究问题、文献脉络与技术路线起草开题报告。',
    skillDescription:
      '设计学术论文主实验、消融对照、稳健性检验与样本量方案，或起草学位论文开题报告与研究方案（不编造未做的实验结果）',
    deliverable: '实验与消融设计表（含对照目的与统计方案）或结构化开题报告草稿',
    capabilities: [
      { title: '主实验与消融对照设计', detail: '明确每组对照实验要验证的具体假设，避免盲目堆砌表格。' },
      { title: '样本量与统计方案规划', detail: '提前明确独立样本定义、误差指标与统计检验方式。' },
      { title: '结构化开题报告起草', detail: '先梳理研究问题、文献脉络、技术路线与风险预案，再成稿正文。' },
    ],
    examplePrompt: '/paper-proposal 请根据当前课题的研究假设设计主实验、消融对照与稳健性检验方案，并规划结果表结构（不要虚构实验数值）。',
    keywords: ['实验设计', '消融实验', '开题报告', '研究方案', 'proposal', 'paper-proposal', '@实验与开题'],
  },
  {
    id: 'paper-write',
    groupId: 'writing-typesetting',
    title: '论文分节起草',
    slashTrigger: '/paper-write',
    mentionTrigger: '@论文起草',
    aliases: ['@论文写作'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['humanizationPass', 'exemplarGrounding', 'consistencySweep', 'statisticalRigorGate'],
    supportsResultsPending: true,
    description: '动笔前统一关键术语与图表证据对应关系，按学术论文各章节规范起草或重写中英文正文。',
    skillDescription:
      '起草或重写学术论文各章节（摘要、引言、相关工作、方法、结果、讨论与结论）：提前统一核心术语与证据对应关系，区分正文主线、图注与补充材料内容',
    deliverable: '章节正文草稿 + 同步整理的课题核心术语表与证据对照表',
    capabilities: [
      { title: '核心术语与缩写前后统一', detail: '起草前固定方法名、指标名、单位与首次缩写展开，避免同义词混用。' },
      { title: '正文、图注与补充材料分工', detail: '突出核心发现与关键支撑，将次要稳健性细节合理归入图注或补充材料。' },
      { title: '先写清逻辑再精简篇幅', detail: '优先保证推理链条完整，再按目标期刊字数要求压缩冗余铺垫。' },
    ],
    examplePrompt: '/paper-write 请基于当前工作区的实验结果与本地文献库，统一关键术语后起草 Introduction 与 Results 核心小节。',
    keywords: ['论文起草', '论文写作', '写摘要', '写引言', '写讨论', 'writing', 'paper-write', '@论文起草'],
  },
  {
    id: 'paper-polish',
    groupId: 'writing-typesetting',
    title: '学术润色与中译英',
    slashTrigger: '/paper-polish',
    mentionTrigger: '@论文润色',
    aliases: ['@学术翻译', '@去AI味'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['humanizationPass', 'exemplarGrounding', 'consistencySweep'],
    supportsResultsPending: false,
    description: '保持原始实验数值、公式与结论分寸不变，理顺句间逻辑、删去空话与生硬套话，支持地道学术中译英与字数压缩。',
    skillDescription:
      '学术文稿润色、中译英与篇幅精简：严格保持原意、数值精度、引用键与限定条件不变，清理空泛过渡句与生硬翻译腔',
    deliverable: '润色或翻译后的文稿 + 主要修改说明（原意与数据保持不变）',
    capabilities: [
      { title: '严守原意与数据边界', detail: '不改动数值、单位、公式与引用键，不擅自夸大原有结论语气。' },
      { title: '清理套话与过度铺垫', detail: '删去空洞起手句、生硬连接词与冗余辩解，让论述更直接清晰。' },
      { title: '地道中译英与篇幅压缩', detail: '摆脱逐字直译，按英文期刊行文习惯重组句子，支持按比例压缩字数。' },
    ],
    examplePrompt: '/paper-polish 请将以下中文方法与实验讨论译为自然流畅的学术英文，保持全部数值、公式与结论分寸不变。',
    keywords: ['论文润色', '润色', '中译英', '翻译', '去AI味', 'humanization', '降重压缩', 'polish', 'paper-polish', '@论文润色'],
  },
  {
    id: 'paper-docx',
    groupId: 'writing-typesetting',
    title: 'Word 合规排版导出',
    slashTrigger: '/paper-docx',
    mentionTrigger: '@论文排版',
    aliases: ['@论文转Word'],
    defaultEnabled: true,
    defaultInvocationMode: 'manual',
    relevantModules: ['consistencySweep'],
    supportsResultsPending: false,
    description: '离线将学术 Markdown 与 .bib 编译为标准 Word（.docx）文档，支持双击可编辑公式、学术三线表、4 套引文格式与高校模板。',
    skillDescription:
      '本机离线将学术 Markdown + BibTeX 编译为符合期刊或学位论文规范的可编辑 Word（.docx）：支持原生可编辑公式与编号、学术三线表、plotfig 插图题注、GB/T 7714 / Nature / IEEE / APA 引文格式及高校 .docx 模板正文注入',
    deliverable: '公式可双击编辑的标准排版 .docx 文档 + 导出前格式检查摘要',
    capabilities: [
      { title: '原生可编辑公式与编号', detail: '离线将 LaTeX 与化学式转为 Word 原生公式对象，支持右对齐编号。' },
      { title: '学术三线表与高清插图', detail: '自动生成标准学术三线表，嵌入工作区与绘图库插图及题注。' },
      { title: '多套引文格式与高校模板', detail: '内置 GB/T 7714、Nature、IEEE、APA 格式，可保留学校模板封面并写入正文。' },
    ],
    examplePrompt: '/paper-docx 请将当前工作区的 manuscript.md 与 references.bib 按中文学位论文规范（GB/T 7714 引文 + 三线表 + 原生公式）导出为 Word 文档。',
    keywords: ['论文排版', '转Word', 'docx', '学位论文', '三线表', '公式', 'GB/T 7714', 'paper-docx', 'paper2word', '@论文排版'],
  },
  {
    id: 'paper-refs',
    groupId: 'audit-review-rebuttal',
    title: '引文真伪与支撑核查',
    slashTrigger: '/paper-refs',
    mentionTrigger: '@引文核查',
    aliases: ['@文献校验'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['externalRefVerify'],
    supportsResultsPending: false,
    description: '批量核对 .bib 或文末参考文献：排查失效或错配的 DOI、漏列作者与卷期页码偏差，核查原文是否支撑正文引述，并生成修正版 BibTeX。',
    skillDescription:
      '批量核验参考文献题录与正文引用支撑度：排查失效 DOI、题录错配、作者遗漏、卷期页码更新及未定义或未引用的文献键，输出核查清单与修正版 BibTeX',
    deliverable: '参考文献核查报告（严重问题 / 待确认 / 已核实）+ 修正版 BibTeX',
    capabilities: [
      { title: '排查虚假与错配 DOI', detail: '优先校验 DOI 是否有效、标题与第一作者是否一致，定位编造或串行文献。' },
      { title: '逐项核对题录细节', detail: '交叉比对作者名单、发表年份、正式发表后的卷期页码及未引用条目。' },
      { title: '核查引文是否支撑论点', detail: '对本地文献库已有全文的引文，进一步核对原文内容是否与正文表述一致。' },
    ],
    examplePrompt: '/paper-refs 请核查当前工作区 references.bib 与正文引用，排查失效或错配 DOI、作者遗漏和卷期页码偏差，并给出修正后的 BibTeX。',
    keywords: ['引文核查', '参考文献校验', '假DOI', 'bibtex', 'ref-verifier', 'paper-refs', '@引文核查'],
  },
  {
    id: 'paper-audit',
    groupId: 'audit-review-rebuttal',
    title: '统计与一致性核查',
    slashTrigger: '/paper-audit',
    mentionTrigger: '@统计与一致性',
    aliases: ['@一致性核查', '@统计审查'],
    defaultEnabled: true,
    defaultInvocationMode: 'auto',
    relevantModules: ['consistencySweep', 'statisticalRigorGate', 'humanizationPass'],
    supportsResultsPending: false,
    description: '扫描全文术语不一、缩略语漏定义、小数位数冲突与单位混用，并检查样本量说明、误差标注与图表数字闭合。',
    skillDescription:
      '检查手稿全文一致性与统计汇报规范：定位术语前后不一、缩略语漏展开、跨表小数位数不一致、同量不同单位混用（如 mm 与 cm），并核查样本量定义、效应量与图注误差范围说明',
    deliverable: '带具体行号与图表位置的核查清单（只列修改建议，不直接改动原稿）',
    capabilities: [
      { title: '术语、缩略语与单位扫描', detail: '自动避开公式与代码块，按行号标出术语不一、小数位冲突与单位混用。' },
      { title: '样本量与误差标注检查', detail: '检查样本量是否交代清楚独立实验单元，以及图注是否说明误差棒含义。' },
      { title: '摘要、正文与表格数字核对', detail: '逐项比对摘要数据、正文描述与结果表格中的数值是否完全一致。' },
    ],
    examplePrompt: '/paper-audit 请对当前手稿进行全文一致性与统计规范检查，核对正文与表格中的小数位、单位、缩略语及样本量说明。',
    keywords: ['一致性核查', '统计审查', '伪重复', '样本量', '单位混用', '数值冲突', 'statistics', 'paper-audit', '@统计与一致性'],
  },
  {
    id: 'paper-review',
    groupId: 'audit-review-rebuttal',
    title: '预投稿模拟审稿',
    slashTrigger: '/paper-review',
    mentionTrigger: '@模拟审稿',
    aliases: ['@论文审稿', '@同行评审'],
    defaultEnabled: true,
    defaultInvocationMode: 'manual',
    relevantModules: ['multiReviewerBlind', 'statisticalRigorGate', 'consistencySweep', 'externalRefVerify'],
    supportsResultsPending: false,
    description: '只提审稿意见、不直接改稿：从领域创新、方法严谨度与可读性独立模拟同行评审，支持返修前后对比复审。',
    skillDescription:
      '模拟期刊或会议审稿人对完整手稿进行独立同行评审或返修复审：按问题编号（如 R1-M1）与具体位置列出主要问题和细节建议，不直接改写原稿',
    deliverable: '模拟审稿报告（含总体评价与带位置编号的 Major / Minor 修改意见）',
    capabilities: [
      { title: '只审不改、直接指出问题', detail: '站在独立审稿人角度结合原文位置指出不足，不替作者辩解，也不擅改原稿。' },
      { title: '多视角独立审视', detail: '分别从研究新颖性、实验与统计方法、跨方向可读性给出具体意见。' },
      { title: '返修稿改进度对比', detail: '复审时区分「上一轮意见是否落实」与「当前稿件整体发表成熟度」。' },
    ],
    examplePrompt: '/paper-review 请按期刊同行评审标准审阅当前手稿，给出带具体位置编号的 Major / Minor 意见与修改建议。',
    keywords: ['模拟审稿', '预投稿评审', '审稿人', '同行评审', 'reviewer', 'paper-review', '@模拟审稿'],
  },
  {
    id: 'paper-check',
    groupId: 'audit-review-rebuttal',
    title: '投稿合规与匿名预检',
    slashTrigger: '/paper-check',
    mentionTrigger: '@投稿预检',
    aliases: ['@双盲检查', '@合规预检'],
    defaultEnabled: true,
    defaultInvocationMode: 'manual',
    relevantModules: ['consistencySweep', 'externalRefVerify'],
    supportsResultsPending: false,
    description: '投稿前检查双盲匿名信息残留（姓名、单位、基金号、本机路径等）、字数与图表数量限制、数据开源声明及引用断链。',
    skillDescription:
      '投稿前格式与合规预检：排查双盲匿名信息残留、统计摘要与正文字数及图表数量、检查数据与代码可用性及伦理利益冲突声明、定位交叉引用断链与未填占位符',
    deliverable: '投稿前检查清单（按行号列出需优先处理的阻断项与提醒项）',
    capabilities: [
      { title: '双盲匿名信息排查', detail: '检测正文、致谢、链接与文件路径中残留的姓名、单位、基金号及自引暴露。' },
      { title: '字数、图表与必备声明核对', detail: '统计各部分字数与图表数，检查数据可用性、伦理审批与利益冲突声明。' },
      { title: '断链与待填占位符检查', detail: '排查未闭合的图表公式引用，以及残留的 TODO、TBD 或 [待补充] 标记。' },
    ],
    examplePrompt: '/paper-check 这篇稿件准备投双盲会议，请做投稿前检查，排查匿名信息残留、待填占位符、必备声明与引用断链。',
    keywords: ['投稿预检', '双盲匿名', '字数检查', '数据可用性', 'Data Availability', 'submission', 'paper-check', '@投稿预检'],
  },
  {
    id: 'paper-rebuttal',
    groupId: 'audit-review-rebuttal',
    title: '审稿回复与返修闭环',
    slashTrigger: '/paper-rebuttal',
    mentionTrigger: '@审稿回复',
    aliases: ['@返修回复', '@Rebuttal'],
    defaultEnabled: true,
    defaultInvocationMode: 'manual',
    relevantModules: ['humanizationPass', 'consistencySweep', 'statisticalRigorGate'],
    supportsResultsPending: false,
    description: '拆解审稿意见并建立返修清单，起草礼貌克制、有理有据的逐点回复信（Response Letter / Rebuttal），核对回复信与修订稿一致。',
    skillDescription:
      '解析审稿意见并协助完成返修：整理逐条审稿意见跟进清单，起草逐点回复信、会议精简 Rebuttal 与 Cover Letter，并在完成后核对回复信摘录与最新修订稿是否一致（绝不编造未补做的实验结果）',
    deliverable: '返修跟进清单 + 逐点回复信（Response Letter / Rebuttal）+ Cover Letter',
    capabilities: [
      { title: '审稿疑问转化为清晰度改进', detail: '遇到审稿人未注意到的已有内容，礼貌致谢并优化正文引导，避免生硬反驳。' },
      { title: '逐条跟进且不编造补实验', detail: '按编号跟踪每条意见进度；尚缺新实验数据时明确标出待补项，绝不虚构结果。' },
      { title: '回复信与修订稿同步核对', detail: '改完正文后自动核对回复信中引用的修改段落、页码与图表编号是否一致。' },
    ],
    examplePrompt: '/paper-rebuttal 请拆解这封审稿意见邮件，整理逐条返修清单，并为每位审稿人起草逐点回复框架与待补实验列表。',
    keywords: ['审稿回复', '返修', 'rebuttal', 'response letter', 'cover letter', '大修', '小修', 'paper-rebuttal', '@审稿回复'],
  },
]

export const PAPER_SKILL_IDS = PAPER_SKILLS.map(s => s.id)
export const PAPER_SKILL_MAP = Object.freeze(
  Object.fromEntries(PAPER_SKILLS.map(s => [s.id, s])),
)

export function createDefaultGlobalPaperConfig() {
  const modules = {}
  for (const mod of PAPER_ENHANCEMENT_MODULES) {
    modules[mod.id] = mod.defaultValue
  }
  const skills = {}
  for (const sk of PAPER_SKILLS) {
    skills[sk.id] = {
      enabled: sk.defaultEnabled,
      invocationMode: sk.defaultInvocationMode,
    }
  }
  return {
    version: 1,
    revision: 1,
    activePreset: 'balanced',
    modules,
    riskSwitches: {
      resultsPendingDraft: false,
    },
    skills,
  }
}

export function createEmptyProjectPaperOverride() {
  return {
    version: 1,
    revision: 1,
    modules: {},
    riskSwitches: {},
    skills: {},
  }
}

/**
 * 判断当前模块开关配置是否完全匹配某个预设（忽略 L3 结果待填开关，若 L3 开启则标记自定义）。
 */
export function detectMatchingPreset(modules = {}, riskSwitches = {}) {
  if (riskSwitches?.resultsPendingDraft === true) return 'custom'
  for (const preset of PAPER_HARNESS_PRESETS) {
    const allMatch = PAPER_ENHANCEMENT_MODULES.every(
      mod => (modules[mod.id] || mod.defaultValue) === preset.modules[mod.id],
    )
    if (allMatch) return preset.id
  }
  return 'custom'
}

/**
 * 合并全局配置与可选的当前课题（.jadense/paper-harness/config.json）覆盖项，返回最终生效配置与来源标注。
 */
export function resolveEffectivePaperConfig(globalRaw = null, projectRaw = null) {
  const defaults = createDefaultGlobalPaperConfig()
  const gModules = globalRaw?.modules && typeof globalRaw.modules === 'object' ? globalRaw.modules : {}
  const gRisk = globalRaw?.riskSwitches && typeof globalRaw.riskSwitches === 'object' ? globalRaw.riskSwitches : {}
  const gSkills = globalRaw?.skills && typeof globalRaw.skills === 'object' ? globalRaw.skills : {}

  const pModules = projectRaw?.modules && typeof projectRaw.modules === 'object' ? projectRaw.modules : {}
  const pRisk = projectRaw?.riskSwitches && typeof projectRaw.riskSwitches === 'object' ? projectRaw.riskSwitches : {}
  const pSkills = projectRaw?.skills && typeof projectRaw.skills === 'object' ? projectRaw.skills : {}

  const effectiveModules = {}
  const moduleSources = {}
  for (const mod of PAPER_ENHANCEMENT_MODULES) {
    const gVal = VALID_MODULE_STATES.includes(gModules[mod.id]) ? gModules[mod.id] : mod.defaultValue
    const pVal = pModules[mod.id]
    if (VALID_MODULE_STATES.includes(pVal)) {
      effectiveModules[mod.id] = pVal
      moduleSources[mod.id] = 'project'
    } else {
      effectiveModules[mod.id] = gVal
      moduleSources[mod.id] = VALID_MODULE_STATES.includes(gModules[mod.id]) ? 'global' : 'default'
    }
  }

  const gPending = gRisk.resultsPendingDraft === true
  const hasProjectPending = typeof pRisk.resultsPendingDraft === 'boolean'
  const effectiveResultsPending = hasProjectPending ? pRisk.resultsPendingDraft : gPending
  const riskSources = {
    resultsPendingDraft: hasProjectPending ? 'project' : typeof gRisk.resultsPendingDraft === 'boolean' ? 'global' : 'default',
  }

  const effectiveSkills = {}
  let enabledSkillCount = 0
  for (const sk of PAPER_SKILLS) {
    const gSk = gSkills[sk.id] && typeof gSkills[sk.id] === 'object' ? gSkills[sk.id] : {}
    const pSk = pSkills[sk.id] && typeof pSkills[sk.id] === 'object' ? pSkills[sk.id] : {}

    const gEnabled = typeof gSk.enabled === 'boolean' ? gSk.enabled : sk.defaultEnabled
    const hasProjEnabled = typeof pSk.enabled === 'boolean'
    const enabled = hasProjEnabled ? pSk.enabled : gEnabled

    const gMode = VALID_INVOCATION_MODES.includes(gSk.invocationMode) ? gSk.invocationMode : sk.defaultInvocationMode
    const hasProjMode = VALID_INVOCATION_MODES.includes(pSk.invocationMode)
    const invocationMode = hasProjMode ? pSk.invocationMode : gMode

    if (enabled) enabledSkillCount++
    effectiveSkills[sk.id] = {
      enabled,
      invocationMode,
      enabledSource: hasProjEnabled ? 'project' : typeof gSk.enabled === 'boolean' ? 'global' : 'default',
      invocationSource: hasProjMode ? 'project' : VALID_INVOCATION_MODES.includes(gSk.invocationMode) ? 'global' : 'default',
    }
  }

  const hasAnyProjectOverride =
    Object.values(moduleSources).includes('project') ||
    riskSources.resultsPendingDraft === 'project' ||
    Object.values(effectiveSkills).some(s => s.enabledSource === 'project' || s.invocationSource === 'project')

  return {
    activePreset: detectMatchingPreset(effectiveModules, { resultsPendingDraft: effectiveResultsPending }),
    modules: effectiveModules,
    moduleSources,
    riskSwitches: {
      resultsPendingDraft: effectiveResultsPending,
    },
    riskSources,
    skills: effectiveSkills,
    summary: {
      totalSkills: PAPER_SKILLS.length,
      enabledSkills: enabledSkillCount,
      hasProjectOverride: hasAnyProjectOverride,
      resultsPendingDraft: effectiveResultsPending,
    },
  }
}
