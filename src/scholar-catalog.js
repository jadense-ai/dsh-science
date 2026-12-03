// 文献检索技能与工具管理共用的 25 源目录、令牌元信息、CNKI / Web of Science 查询规划契约（零 Node 依赖，Host 与客户端共享）。

import { SCIENCE_COMMAND_BY_ID } from './science-commands.js'

export const SCHOLAR_COMMAND = SCIENCE_COMMAND_BY_ID['scholar-search']
export const SCHOLAR_SKILL_NAME = SCHOLAR_COMMAND.name
export const SCHOLAR_SKILL_PROVIDER = SCHOLAR_COMMAND.provider
export const SCHOLAR_SKILL_SOURCE = 'bundled'
export const SCHOLAR_SKILL_RANK = 600

export const SCHOLAR_SOURCE_GROUPS = [
  { id: 'general', label: '综合学术索引', description: '跨学科题录、引文图谱与开放获取聚合索引' },
  { id: 'preprint', label: '预印本与开放存档', description: '最新预印本、机构开放仓储与多学科存档' },
  { id: 'biomed', label: '生命科学与医学', description: '生物医学权威检索、预印本与临床试验库' },
  { id: 'stem', label: '计算机、物理与工程', description: 'CS 顶会书目、公开评审、高能物理与航空航天' },
  { id: 'browser', label: '本机浏览器 / 机构订阅源', description: '复用本机网络环境（校园网/VPN）或用户登录会话' },
]

export const SCHOLAR_SOURCES = [
  // ==================== 综合学术索引 ====================
  {
    id: 'openalex',
    name: 'OpenAlex',
    group: 'general',
    mode: 'api',
    webappCore: true,
    defaultEnabled: true,
    fields: '多学科综合',
    description: '开放学术图谱，涵盖论文、综述与预印本，返回摘要、引用数与 OA 链接。',
    token: {
      ref: 'OPENALEX_API_KEY',
      field: 'openalex',
      label: 'OpenAlex API Key',
      required: false,
      host: 'api.openalex.org',
      placeholder: '可选，填写后可提升 10× 每日配额',
      help: '免费注册账号即可获得个人 API Key，仅直连发送至 api.openalex.org；留空也可免密钥检索。',
    },
  },
  {
    id: 'semantic_scholar',
    name: 'Semantic Scholar',
    group: 'general',
    mode: 'api',
    webappCore: true,
    defaultEnabled: true,
    fields: '多学科 · AI/CS 强项',
    description: 'AI 驱动学术图谱，提供高准确度摘要、引用数与参考文献链路。',
    token: {
      ref: 'SEMANTIC_SCHOLAR_API_KEY',
      field: 'semanticScholarApiKey',
      label: 'Semantic Scholar API Key',
      required: false,
      host: 'api.semanticscholar.org',
      placeholder: '可选，填写后获得独享速率配额',
      help: '填写官方 API Key 可避免共享池限流，仅直连发送至 api.semanticscholar.org。',
    },
  },
  {
    id: 'crossref',
    name: 'Crossref',
    group: 'general',
    mode: 'api',
    webappCore: true,
    defaultEnabled: true,
    fields: '多学科 · DOI 权威库',
    description: '出版商官方 DOI 注册元数据，最适合精确 DOI 核验与书目补全。',
    token: null,
  },
  {
    id: 'google_scholar',
    name: 'Google Scholar',
    group: 'general',
    mode: 'api',
    webappCore: true,
    defaultEnabled: false,
    fields: '全学科网页学术索引',
    description: '通过用户本机直连 SerpApi 检索谷歌学术，覆盖广泛与高被引线索。',
    token: {
      ref: 'SERPAPI_API_KEY',
      field: 'serpApiKey',
      label: 'SerpApi API Key',
      required: true,
      host: 'serpapi.com',
      placeholder: '必填，填写个人 SerpApi Key',
      help: '由本机直接向 serpapi.com 发起请求，不经第三方中转。未配置 Key 时将自动跳过。',
    },
  },
  {
    id: 'core',
    name: 'CORE',
    group: 'general',
    mode: 'api',
    defaultEnabled: false,
    fields: '多学科开放全文仓储',
    description: '全球大型开放获取仓储聚合引擎，覆盖上万高校与机构库全文 PDF。',
    token: {
      ref: 'CORE_API_KEY',
      field: 'coreApiKey',
      label: 'CORE API Key',
      required: true,
      host: 'api.core.ac.uk',
      placeholder: '必填，填写 CORE 免费 API Key',
      help: '可在 core.ac.uk 免费申请个人 API Key，仅直连发送至 api.core.ac.uk。',
    },
  },
  {
    id: 'doaj',
    name: 'DOAJ',
    group: 'general',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '多学科开放获取期刊',
    description: '经质量审核的全球开放获取期刊目录，返回题录、摘要与全文入口。',
    token: null,
  },
  {
    id: 'datacite',
    name: 'DataCite',
    group: 'general',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '多学科 DOI 报告与论文',
    description: '检索登记 DOI 的期刊论文、预印本、技术报告与学位论文。',
    token: null,
  },
  {
    id: 'openaire',
    name: 'OpenAIRE',
    group: 'general',
    mode: 'api',
    defaultEnabled: true,
    fields: '欧洲与全球开放科学',
    description: '开放科学学术图谱，提供开放出版物元数据、引文影响力与访问状态。',
    token: null,
  },
  {
    id: 'springer',
    name: 'Springer Nature',
    group: 'general',
    mode: 'api',
    defaultEnabled: false,
    fields: '自然、工程与医学期刊',
    description: '直连 Springer Nature 官方 Meta API 检索旗下期刊与开放获取论文。',
    token: {
      ref: 'SPRINGER_API_KEY',
      field: 'springerApiKey',
      label: 'Springer Nature API Key',
      required: true,
      host: 'api.springernature.com',
      placeholder: '必填，填写 Springer Developer Meta API Key',
      help: '可在 dev.springernature.com 申请免费 Meta API Key，仅直连发送至 api.springernature.com。',
    },
  },
  {
    id: 'scopus',
    name: 'Scopus (Elsevier)',
    group: 'general',
    mode: 'api',
    defaultEnabled: false,
    fields: '全学科核心引文库',
    description: '通过 Elsevier 官方 Scopus API 检索核心期刊题录与被引频次。',
    token: {
      ref: 'ELSEVIER_API_KEY',
      field: 'elsevierApiKey',
      label: 'Elsevier Scopus API Key',
      required: true,
      host: 'api.elsevier.com',
      placeholder: '必填，填写 Elsevier Developer API Key',
      help: '需在 dev.elsevier.com 申请并在机构订阅网络环境下使用，仅直连发送至 api.elsevier.com。',
    },
  },

  // ==================== 预印本与开放存档 ====================
  {
    id: 'arxiv',
    name: 'arXiv',
    group: 'preprint',
    mode: 'api',
    webappCore: true,
    defaultEnabled: true,
    fields: '物理、数学、计算机、定量生物',
    description: '理工与 AI 前沿预印本库，提供完整摘要、版本与公开 PDF 直链。',
    token: null,
  },
  {
    id: 'biorxiv',
    name: 'bioRxiv',
    group: 'preprint',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '生物学与生命科学预印本',
    description: '生命科学领域最新未经同行评审预印本，支持关键词与 DOI 检索。',
    token: null,
  },
  {
    id: 'medrxiv',
    name: 'medRxiv',
    group: 'preprint',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '医学与健康科学预印本',
    description: '临床与公共卫生领域最新预印本，返回摘要与开放 PDF 链接。',
    token: null,
  },
  {
    id: 'hal',
    name: 'HAL',
    group: 'preprint',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '自然科学、工程与人文社科',
    description: '法国国家多学科开放学术存档，覆盖论文、预印本、学位论文与报告。',
    token: null,
  },
  {
    id: 'zenodo',
    name: 'Zenodo',
    group: 'preprint',
    mode: 'api',
    defaultEnabled: true,
    fields: '跨学科开放出版物',
    description: 'CERN 托管的跨学科开放研究库，检索带 DOI 的论文、预印本与报告。',
    token: null,
  },

  // ==================== 生命科学与医学 ====================
  {
    id: 'pubmed',
    name: 'PubMed',
    group: 'biomed',
    mode: 'api',
    webappCore: true,
    defaultEnabled: true,
    fields: '医学与生命科学权威库',
    description: 'NCBI 生物医学权威检索库，覆盖期刊论文、系统综述与 PMID。',
    token: {
      ref: 'NCBI_API_KEY',
      field: 'ncbiApiKey',
      label: 'NCBI API Key',
      required: false,
      host: 'eutils.ncbi.nlm.nih.gov',
      placeholder: '可选，填写后速率升至 10 次/秒',
      help: '免费 NCBI 账号可生成个人 Key 以提升并发速率，仅直连发送至 eutils.ncbi.nlm.nih.gov。',
    },
  },
  {
    id: 'europepmc',
    name: 'Europe PMC',
    group: 'biomed',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '生物医学与开放全文',
    description: '欧洲生物医学检索库，整合 PubMed、PMC 开放全文 PDF 与生物医学预印本。',
    token: null,
  },
  {
    id: 'plos',
    name: 'PLOS',
    group: 'biomed',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '生命科学、医学与交叉开放期刊',
    description: '直连 PLOS 系列开放获取期刊检索全文题录、摘要与可打印 PDF 链接。',
    token: null,
  },
  {
    id: 'clinicaltrials',
    name: 'ClinicalTrials.gov',
    group: 'biomed',
    mode: 'api',
    defaultEnabled: true,
    fields: '临床试验注册库',
    description: '美国国立医学图书馆官方临床试验库（v2 API），返回 NCT 编号、分期与研究摘要。',
    token: null,
  },

  // ==================== 计算机、物理与工程 ====================
  {
    id: 'dblp',
    name: 'DBLP',
    group: 'stem',
    mode: 'api',
    defaultEnabled: true,
    fields: '计算机科学顶会与期刊',
    description: '计算机领域权威书目库，精确收录 ACM/IEEE/NeurIPS/CVPR 等会议与期刊。',
    token: null,
  },
  {
    id: 'openreview',
    name: 'OpenReview',
    group: 'stem',
    mode: 'api',
    defaultEnabled: true,
    fields: 'AI / 机器学习会议与评审',
    description: 'ICLR、NeurIPS、ICML 等顶会公开投稿与同行评审记录，附 PDF 链接。',
    token: null,
  },
  {
    id: 'inspire',
    name: 'INSPIRE-HEP',
    group: 'stem',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '高能物理与粒子物理',
    description: '高能物理领域权威引文库，关联 arXiv 预印本与期刊正式发表记录。',
    token: null,
  },
  {
    id: 'nasa_ntrs',
    name: 'NASA NTRS',
    group: 'stem',
    mode: 'api',
    webappRadar: true,
    defaultEnabled: true,
    fields: '航空航天与空间工程',
    description: 'NASA 技术报告服务器，检索航空航天、推进系统与空间科学报告及论文。',
    token: null,
  },

  // ==================== 本机浏览器 / 机构订阅源 ====================
  {
    id: 'cnki',
    name: '中国知网 (CNKI)',
    group: 'browser',
    mode: 'browser',
    webappCore: true,
    defaultEnabled: true,
    fields: '中文期刊、硕博学位论文与会议',
    description: '通过用户本机浏览器（Agent 内置浏览器或 browser-use 接管用户浏览器）访问，复用校园网 IP 或个人登录态。',
    token: null,
    browserEntryUrl: 'https://kns.cnki.net/kns8s/AdvSearch',
    browserFallbackUrl: 'https://kns.cnki.net/kns8s/search',
  },
  {
    id: 'wos',
    name: 'Web of Science',
    group: 'browser',
    mode: 'browser',
    webappCore: true,
    defaultEnabled: true,
    fields: 'SCI / SSCI / AHCI 核心合集',
    description: '通过用户本机浏览器访问 Core Collection Query Builder，复用机构订阅网络或登录会话。',
    token: null,
    browserEntryUrl: 'https://www.webofscience.com/wos/woscc/advanced-search',
    browserFallbackUrl: 'https://webofscience.clarivate.cn/wos/woscc/advanced-search',
  },
]

export const SCHOLAR_SOURCE_MAP = Object.fromEntries(SCHOLAR_SOURCES.map(s => [s.id, s]))
export const SCHOLAR_API_SOURCE_IDS = SCHOLAR_SOURCES.filter(s => s.mode === 'api').map(s => s.id)
export const SCHOLAR_BROWSER_SOURCE_IDS = SCHOLAR_SOURCES.filter(s => s.mode === 'browser').map(s => s.id)
export const SCHOLAR_ALL_SOURCE_IDS = SCHOLAR_SOURCES.map(s => s.id)

export const SEARCH_KEYS = Object.fromEntries(
  SCHOLAR_SOURCES.filter(s => s.token).map(s => [s.token.field, s.token.ref]),
)

export const SCHOLAR_TOKEN_BY_REF = Object.fromEntries(
  SCHOLAR_SOURCES.filter(s => s.token).map(s => [s.token.ref, s]),
)

/** 规范化来源 ID（兼容历史简称 nasa -> nasa_ntrs）。 */
export function normalizeScholarSourceId(raw) {
  const id = String(raw || '').trim().toLowerCase()
  if (id === 'nasa') return 'nasa_ntrs'
  return SCHOLAR_SOURCE_MAP[id] ? id : null
}

/** 计算单个文献源在当前用户覆盖与本机密钥状态下的实际启用态。 */
export function resolveEffectiveSourceEnabled(source, overrides = {}, configuredKeys = {}) {
  if (!source) return false
  if (overrides && typeof overrides[source.id] === 'boolean') {
    return overrides[source.id]
  }
  if (source.token?.required) {
    return Boolean(configuredKeys?.[source.token.ref])
  }
  return Boolean(source.defaultEnabled)
}

// ==================== CNKI & Web of Science 浏览器检索规划契约 ====================

export const CNKI_SEARCH_FIELDS = ['TKA', 'SU', 'TI', 'KY', 'AB', 'AU']
export const CNKI_SEARCH_FIELD_LABELS = {
  TKA: '篇关摘',
  SU: '主题',
  TI: '篇名',
  KY: '关键词',
  AB: '摘要',
  AU: '作者',
}

export const WOS_SEARCH_FIELDS = ['TS', 'TI', 'AB', 'AK', 'AU', 'SO', 'DO', 'UT']
export const WOS_SEARCH_FIELD_LABELS = {
  TS: '主题 (Topic)',
  TI: '标题 (Title)',
  AB: '摘要 (Abstract)',
  AK: '作者关键词 (Author Keywords)',
  AU: '作者 (Author)',
  SO: '出版物名称 (Publication Name)',
  DO: 'DOI',
  UT: '入藏号 (Accession Number)',
}

export function normalizeCnkiField(value) {
  if (typeof value !== 'string') return 'SU'
  const upper = value.trim().toUpperCase()
  return CNKI_SEARCH_FIELDS.includes(upper) ? upper : 'SU'
}

export function normalizeWosField(value) {
  if (typeof value !== 'string') return 'TS'
  const upper = value.trim().toUpperCase()
  return WOS_SEARCH_FIELDS.includes(upper) ? upper : 'TS'
}

function cleanYear(value) {
  const num = Number(value)
  if (!Number.isInteger(num) || num < 1900 || num > 2100) return null
  return num
}

/**
 * 构造符合 Clarivate Core Collection Query Builder 官方规范的检索式：
 * - 未显式携带字段标签时包裹默认字段（TS）；
 * - 显式年份范围按官方建议切分为不超过 5 年的 PY=(...) 区间并以 OR 连接。
 */
export function buildWosSearchExpression({ query = '', searchExpression = '', searchField = 'TS', yearFrom = null, yearTo = null } = {}, currentYear = new Date().getFullYear()) {
  const supplied = String(searchExpression || '').trim()
  const keyword = String(query || '').trim()
  const terms = supplied || keyword
  if (!terms) return ''
  const unquoted = terms.replace(/"(?:[^"\\]|\\.)*(?:"|$)/g, '""')
  const hasFieldTag = /(?:^|\(|\bAND\b|\bOR\b|\bNOT\b)\s*[A-Z][A-Z0-9]{1,5}\s*=/i.test(unquoted) || /^\s*#\d+\b/.test(unquoted)
  const baseExpr = hasFieldTag ? terms : `${normalizeWosField(searchField)}=(${terms})`
  const from = cleanYear(yearFrom)
  const to = cleanYear(yearTo)
  if (!from && !to) return baseExpr
  const startYear = from ?? 1900
  const endYear = to ?? Math.max(currentYear, startYear)
  const lo = Math.min(startYear, endYear)
  const hi = Math.max(startYear, endYear)
  const ranges = []
  for (let y = lo; y <= hi; y += 5) {
    const end = Math.min(y + 4, hi)
    ranges.push(`PY=(${y === end ? y : `${y}-${end}`})`)
  }
  const pyClause = ranges.length === 1 ? ranges[0] : `(${ranges.join(' OR ')})`
  return `(${baseExpr}) AND ${pyClause}`
}

/**
 * 构造中国知网专业检索式与浏览器检索计划。
 */
export function buildCnkiSearchPlan({ query = '', searchExpression = '', searchField = 'SU', yearFrom = null, yearTo = null, limit = 10 } = {}) {
  const field = normalizeCnkiField(searchField)
  const supplied = String(searchExpression || '').trim()
  const keyword = String(query || '').trim()
  const terms = supplied || keyword
  const hasCnkiTag = /(?:^|\(|\bAND\b|\bOR\b|\bNOT\b)\s*(?:TKA|SU|TI|KY|AB|AU|AF|JN)\s*=/i.test(terms)
  const expression = terms ? (hasCnkiTag ? terms : `${field}='${terms.replace(/'/g, ' ')}'`) : ''
  const from = cleanYear(yearFrom)
  const to = cleanYear(yearTo)
  return {
    source: 'cnki',
    sourceName: '中国知网 (CNKI)',
    entryUrl: 'https://kns.cnki.net/kns8s/AdvSearch',
    simpleSearchUrl: 'https://kns.cnki.net/kns8s/search',
    searchField: field,
    searchFieldLabel: CNKI_SEARCH_FIELD_LABELS[field],
    query: keyword,
    expression,
    yearRange: from || to ? { from, to } : null,
    limit: Math.max(1, Math.min(30, Math.floor(Number(limit) || 10))),
    extractFields: ['title', 'authors', 'journal', 'publicationDate', 'database', 'citationCount', 'downloadCount', 'detailUrl', 'dbcode/filename'],
    blockerRules: [
      '若出现个人登录弹窗、机构统一认证（CARSI / 校园网登录）或滑块/图形验证码，必须暂停并请用户在可见浏览器窗口亲自完成，严禁绕过验证或编造结果。',
      '知网条目若无 DOI，可保留真实 detailUrl 与 dbcode/filename 作为会话级可追溯来源，切勿伪造 DOI。',
    ],
  }
}

/**
 * 构造 Web of Science Core Collection 浏览器检索计划。
 */
export function buildWosSearchPlan({ query = '', searchExpression = '', searchField = 'TS', yearFrom = null, yearTo = null, limit = 10 } = {}) {
  const field = normalizeWosField(searchField)
  const expression = buildWosSearchExpression({ query, searchExpression, searchField: field, yearFrom, yearTo })
  const from = cleanYear(yearFrom)
  const to = cleanYear(yearTo)
  return {
    source: 'wos',
    sourceName: 'Web of Science Core Collection',
    entryUrl: 'https://www.webofscience.com/wos/woscc/advanced-search',
    chinaMirrorUrl: 'https://webofscience.clarivate.cn/wos/woscc/advanced-search',
    searchField: field,
    searchFieldLabel: WOS_SEARCH_FIELD_LABELS[field],
    query: String(query || '').trim(),
    expression,
    yearRange: from || to ? { from, to } : null,
    limit: Math.max(1, Math.min(30, Math.floor(Number(limit) || 10))),
    extractFields: ['title', 'authors', 'journal', 'publicationDate', 'citationCount', 'detailUrl', 'doi', 'WOS accession (UT)'],
    blockerRules: [
      '仅保留页面真实返回的 WOS: 入藏号与 DOI，禁止由结果序号、标题哈希或检索会话链接合成身份标识。',
      '若出现机构登录（Shibboleth / CARSI / Institutional Sign In）、订阅受限提示或人机验证，必须暂停并请用户在可见浏览器窗口完成认证，严禁绕过权限检查。',
    ],
  }
}
