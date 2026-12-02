// 攻玉科研文献检索服务（ScholarService）：
// 1. 持久化管理工具启用态与 25 个文献源的开关配置（绝不落盘明文密钥，所有 Access Token 走宿主加密 ctx.credentials）；
// 2. 通过 DSH ctx.skills 注册内置 /scholar-search 技能，结合 agent/pre-step 与 system-prompt/assemble 实现多轮会话续期且普通对话 0 字节系统提示词污染；
// 3. 为中国知网 (CNKI) 与 Web of Science 提供本机双浏览器渠道规划（1. Agent 内置浏览器；2. Agent browser-use 接管用户浏览器，含安全只读本机环境检测）。
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getSvc } from './research-mode.js'
import {
  buildCnkiSearchPlan,
  buildWosSearchPlan,
  normalizeScholarSourceId,
  resolveEffectiveSourceEnabled,
  SCHOLAR_API_SOURCE_IDS,
  SCHOLAR_BROWSER_SOURCE_IDS,
  SCHOLAR_SKILL_NAME,
  SCHOLAR_SKILL_PROVIDER,
  SCHOLAR_SKILL_RANK,
  SCHOLAR_SKILL_SOURCE,
  SCHOLAR_SOURCE_GROUPS,
  SCHOLAR_SOURCE_MAP,
  SCHOLAR_SOURCES,
  SCHOLAR_TOKEN_BY_REF,
  SEARCH_KEYS,
} from './scholar-catalog.js'
import { queryScholar } from './scholar.js'

export {
  SCHOLAR_SKILL_NAME,
  SCHOLAR_SKILL_PROVIDER,
  SCHOLAR_SKILL_RANK,
  SCHOLAR_SKILL_SOURCE,
}

export const SCHOLAR_SKILL_DESCRIPTION =
  '文献检索：本机直连 23 个全球学术数据库检索与去重排序，并通过本机浏览器会话访问中国知网 (CNKI) 与 Web of Science'

const SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g

export function hasScholarSkillGesture(messages, skillName = SCHOLAR_SKILL_NAME) {
  if (!Array.isArray(messages) || !messages.length) return false
  for (const msg of messages) {
    if (!msg || msg.role !== 'user') continue
    if (msg.source?.kind !== 'user') continue
    const blocks = typeof msg.content === 'string'
      ? [{ type: 'text', text: msg.content }]
      : (Array.isArray(msg.content) ? msg.content : [])
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      SKILL_GESTURE.lastIndex = 0
      let match
      while ((match = SKILL_GESTURE.exec(block.text)) !== null) {
        if (match[2] === skillName) return true
      }
    }
  }
  return false
}

export const SCHOLAR_SKILL_POLICY = [
  '# 科研文献检索技能（/scholar-search）',
  '',
  '面向严谨学术调研、开题查新、系统综述与精准引文核验。全部网络请求均从**用户本机**直接发起，绝不经由第三方代理；知网与 Web of Science 严格使用用户本机网络环境或登录后的浏览器会话。',
  '',
  '## 一、检索工作流（融合攻玉学术检索规范与开源高星文献技能最佳实践）',
  '1. **区分检索类型与制定检索策略**：',
  '   - **精确查证**（已知 DOI、arXiv ID、PMID、NCT 编号或完整篇名+作者）：使用单一精确检索词与最匹配的权威源（`crossref`、`openalex`、`arxiv`、`pubmed`、`datacite`）。',
  '   - **探索性/系统性综述**：先按研究问题拆解概念维度（如 PICO：对象/方法/对照/指标，或中英文同义词簇），构造 **1–4 条互补检索词** 传入 `queryScholar({ queries: [...], providers: [...] })`，一次完成多词并发检索与跨源 DOI/标题自动去重排序。',
  '2. **按学科路由选择 1–3 个最匹配数据源（严禁默认全库盲扫）**：',
  '   - **多学科正式发表 / 引文分析 / 综述**：首选 `openalex`，补充 `semantic_scholar`、`doaj`、`openaire`、`core`（已配 Token）、`scopus` / `springer`（已配 Token）。',
  '   - **前沿预印本 / AI / 计算机科学**：`arxiv` + `dblp`（顶会书目）+ `openreview`（顶会评审）+ `semantic_scholar`；需要同时兼顾正式发表与引用时配对 `arxiv` 与 `openalex`。',
  '   - **生物医学 / 临床 / 生命科学**：`pubmed` + `europepmc`（含 OA 全文 PDF）+ `biorxiv` / `medrxiv` + `plos`；涉及临床试验方案与分期时加选 `clinicaltrials`。',
  '   - **高能物理 / 航空航天 / 跨学科开放仓储**：`inspire`（高能物理）、`nasa_ntrs`（航空航天工程）、`hal`、`datacite`、`zenodo`。',
  '   - **精确 DOI / 出版商书目核对**：`crossref`（不建议作为宽泛自由词探索主源）。',
  '   - **Google Scholar 广谱检索**：仅在用户明确需要且已配置 `SERPAPI_API_KEY` 时选用 `google_scholar`。',
  '   - **中文核心文献与 SCI/SSCI 核心合集**：`cnki`（中国知网）与 `wos`（Web of Science），走下方「二、知网与 Web of Science 本机浏览器检索协议」。',
  '3. **有界两轮检索与按需补全**：',
  '   - 默认执行 1 轮高质量多词 `queryScholar` 调用（`limit` 为召回预算，默认 10、上限 30）。',
  '   - 仅当首轮命中不足、关键论文缺摘要或学科跨度大时，执行第 2 轮扩展同义词、追加 1–2 个互补源，或传 `enrich: true` 自动补全摘要与题录。',
  '   - **严禁臆造时间范围**：仅在用户明确要求发表年份窗口时传入 `yearFrom` / `yearTo` 或 `dateRange`；未要求时不添加时间限制。',
  '4. **三层证据溯源与零幻觉红线**：',
  '   - 严格区分：① **来源可追溯的学术检索记录**（`queryScholar` 或本机浏览器实际返回的真实记录）、② **本地已精读原文证据**（已通过 `jadense_paper_library` 入库并用 `jadense_paper_read` 读取正文，须附 `jadense-cite://` 链接）、③ **模型综合分析与推荐理由**（须明确表述为相关性分析，不可冒充论文作者结论）。',
  '   - 仅有题录（无摘要/无全文）时，**只能陈述篇名、作者、期刊/会议、年份、DOI、被引数等书目事实**，严禁仅凭标题推断实验方法、样本量或定量结果。',
  '   - 严禁编造任何 DOI、PMID、arXiv ID、`WOS:` 入藏号或知网 `dbcode/filename`。',
  '5. **主题化对比输出与本地文献库联动**：',
  '   - 从候选中精选最贴合需求的文献（通常 5–15 篇，最多 20 篇），按**研究脉络/方法路线/共识与分歧/研究空白**组织结构化对比表或主题综述，每篇附真实年份、来源库、DOI/访问链接与核心要点。',
  '   - 主动提示用户：可将选中论文一键导入本地文献库（`jadense_paper_library(action="import")`）或导出 BibTeX / CSL-JSON；若结果包含合法公开 OA PDF 链接（`sourceMetadata.pdfUrl`），可按用户确认后协助下载或阅读。',
  '',
  '## 二、中国知网 (CNKI) 与 Web of Science 本机浏览器检索协议',
  '知网（`cnki`）与 Web of Science（`wos`）**必须继续坚持使用用户本机网络环境（校园网 IP / 机构 VPN）或用户登录后的浏览器凭证**，禁止绕过认证或调用未授权代理。执行前按以下固定顺序：',
  '1. **规划检索式**：先调用 `queryScholar(action="prepare_browser_query", source="cnki" | "wos", query=..., searchExpression?, searchField?, yearFrom?, yearTo?, limit?)` 校验来源已开启并生成规范检索式与官方入口地址：',
  '   - **Web of Science Core Collection**：使用英文学术术语与 Query Builder 字段标签（默认 `TS`，可选 `TI`/`AB`/`AK`/`AU`/`SO`/`DO`/`UT`），用括号明确优先级（如 `TS=(("machine learning" OR "deep learning") AND perovskite*)`）；`NEAR/n` 操作数内不可嵌套 `AND`；年份通过 `yearFrom`/`yearTo` 自动按官方建议切分为不超过 5 年的 `PY=(...)` 区间。',
  '   - **中国知网 (CNKI)**：支持 `TKA`（篇关摘）、`SU`（主题）、`TI`（篇名）、`KY`（关键词）、`AB`（摘要）、`AU`（作者），切勿混用 WoS 字段标签。',
  '2. **优先渠道 1 — Agent 内置浏览器**：',
  '   - 检查当前会话是否提供内置浏览器工具；若有，优先使用内置浏览器打开返回的专业检索入口（CNKI: `https://kns.cnki.net/kns8s/AdvSearch`；WoS: `https://www.webofscience.com/wos/woscc/advanced-search` 或中国站 `https://webofscience.clarivate.cn/wos/woscc/advanced-search`），提交规范检索式并从可见结果列表抽取题名、作者、期刊、日期、被引/下载数、详情页 URL、真实 DOI 或 `WOS:` 入藏号。',
  '3. **备选/复用登录态渠道 2 — Agent `browser-use` 接管用户本地浏览器（AI 必须先检测环境）**：',
  '   - 当用户已在日常 Chrome/Edge 登录知网/WoS，或当前无内置浏览器工具时，**必须先调用 `queryScholar(action="check_browser_env")`**（检查结果也会随 `prepare_browser_query` 一并返回）核验本机是否已安装 `browser-use` 且检测到用户浏览器 / CDP 调试配置。',
  '   - 仅在环境检测确认支持时，再通过 `browser-use` 连接用户本地浏览器（如已开启 `chrome://inspect/#remote-debugging` 或配置 `BU_CDP_URL`）执行可见页面检索。',
  '   - 若本机尚未安装 `browser-use` 或未开启浏览器远程调试，直接向用户展示缺失项与简明启用步骤（或建议先使用内置浏览器 / 改用 OpenAlex、Crossref、Europe PMC 等开放数据源），严禁强行失败重试或编造结果。',
  '4. **登录、机构认证与验证码人工接管红线**：',
  '   - 无论使用渠道 1 还是渠道 2，一旦页面出现账号登录、CARSI / Shibboleth / 校园统一身份认证、滑块或图形验证码、订阅权限受限提示，**立即暂停并明确提示用户在可见浏览器窗口亲自完成登录或验证**，待用户确认后再继续提取结果。严禁尝试破解、绕过验证码或访问控制。',
].join('\n')

export const SCHOLAR_SESSION_CONTINUATION_POLICY = [
  '## 攻玉科研文献检索上下文（已在本会话通过 /scholar-search 激活）',
  '- 继续遵循 `/scholar-search` 文献检索规范：使用 `queryScholar` 从本机直连已开启的学术数据库，按学科挑选 1–3 个最匹配来源并执行有界检索与跨源去重；严禁凭标题推断实验细节或编造 DOI/PMID/WOS 入藏号。',
  '- 若需检索中国知网 (`cnki`) 或 Web of Science (`wos`)，先调用 `queryScholar(action="prepare_browser_query", ...)`，再按「1. Agent 内置浏览器 → 2. 环境核验后的 browser-use 用户浏览器」在用户本机网络/登录态下执行，遇登录或验证码即暂停交由用户完成。',
].join('\n')

async function atomicWriteJson(filePath, data) {
  await mkdir(resolve(filePath, '..'), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

function execCheck(cmd, args, timeout = 3000) {
  return new Promise(resolvePromise => {
    try {
      execFile(cmd, args, { windowsHide: true, timeout }, (error, stdout, stderr) => {
        if (error) {
          resolvePromise({ ok: false, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() })
          return
        }
        resolvePromise({ ok: true, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() })
      })
    } catch {
      resolvePromise({ ok: false, stdout: '', stderr: '' })
    }
  })
}

async function fileExists(targetPath) {
  if (!targetPath) return false
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

async function detectLocalBrowsers(platform = process.platform, env = process.env) {
  const candidates = []
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files'
    const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const local = env.LOCALAPPDATA || ''
    candidates.push(
      { name: 'Google Chrome', paths: [join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), local ? join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''] },
      { name: 'Microsoft Edge', paths: [join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')] },
      { name: 'Brave', paths: [join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), local ? join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : ''] },
    )
  } else if (platform === 'darwin') {
    candidates.push(
      { name: 'Google Chrome', paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] },
      { name: 'Microsoft Edge', paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] },
      { name: 'Brave', paths: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'] },
    )
  } else {
    candidates.push(
      { name: 'Google Chrome', paths: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'] },
      { name: 'Chromium', paths: ['/usr/bin/chromium', '/usr/bin/chromium-browser'] },
      { name: 'Microsoft Edge', paths: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'] },
    )
  }

  const found = []
  for (const item of candidates) {
    for (const p of item.paths) {
      if (p && await fileExists(p)) {
        found.push(item.name)
        break
      }
    }
  }
  return found
}

export class ScholarService {
  constructor({ ctx, dataRoot, fetchFn = fetch, execCheckFn = execCheck, detectBrowsersFn = detectLocalBrowsers } = {}) {
    this.ctx = ctx
    this.dataRoot = dataRoot
    this.fetchFn = fetchFn
    this.execCheckFn = execCheckFn
    this.detectBrowsersFn = detectBrowsersFn
    this.configFile = dataRoot ? join(dataRoot, 'scholar-config.json') : null
    this.loaded = false
    this.state = {
      version: 1,
      skillEnabled: true,
      sources: {},
    }
    this.sessionActivated = new Set()
    this.promptCache = new WeakMap()
    this.skillInvalidators = new Set()
  }

  invalidateSkillCatalog() {
    for (const invalidate of this.skillInvalidators) {
      try {
        invalidate()
      } catch {
        // 忽略宿主清理期间的缓存刷新异常
      }
    }
  }

  async ensureLoaded() {
    if (this.loaded) return this.state
    if (this.configFile) {
      try {
        const raw = JSON.parse(await readFile(this.configFile, 'utf8'))
        if (raw && typeof raw === 'object') {
          const sources = {}
          if (raw.sources && typeof raw.sources === 'object') {
            for (const [k, v] of Object.entries(raw.sources)) {
              const id = normalizeScholarSourceId(k)
              if (id && typeof v === 'boolean') sources[id] = v
            }
          }
          this.state = {
            version: 1,
            skillEnabled: raw.skillEnabled !== false,
            sources,
          }
        }
      } catch {
        // 首次运行或配置缺失时使用安全默认值
      }
    }
    this.loaded = true
    return this.state
  }

  async persistState() {
    if (!this.configFile) return
    await atomicWriteJson(this.configFile, this.state)
  }

  async readConfiguredKeys() {
    const creds = this.ctx?.credentials
    const entries = await Promise.all(
      Object.values(SEARCH_KEYS).map(async (ref) => {
        try {
          return [ref, Boolean(creds ? (await creds.resolve(ref))?.value : false)]
        } catch {
          return [ref, false]
        }
      }),
    )
    return Object.fromEntries(entries)
  }

  async getConfig() {
    await this.ensureLoaded()
    const configuredKeys = await this.readConfiguredKeys()
    const sources = SCHOLAR_SOURCES.map(src => {
      const hasToken = src.token ? Boolean(configuredKeys[src.token.ref]) : false
      const explicitEnabled = typeof this.state.sources[src.id] === 'boolean' ? this.state.sources[src.id] : null
      const enabled = resolveEffectiveSourceEnabled(src, this.state.sources, configuredKeys)
      return {
        ...src,
        enabled,
        explicitEnabled,
        hasToken,
      }
    })
    const enabledSources = sources.filter(s => s.enabled)
    return {
      skillName: SCHOLAR_SKILL_NAME,
      skillEnabled: this.state.skillEnabled !== false,
      groups: SCHOLAR_SOURCE_GROUPS,
      sources,
      keys: configuredKeys,
      summary: {
        totalCount: sources.length,
        enabledCount: enabledSources.length,
        apiTotalCount: SCHOLAR_API_SOURCE_IDS.length,
        apiEnabledCount: enabledSources.filter(s => s.mode === 'api').length,
        browserTotalCount: SCHOLAR_BROWSER_SOURCE_IDS.length,
        browserEnabledCount: enabledSources.filter(s => s.mode === 'browser').length,
        configuredTokenCount: Object.values(configuredKeys).filter(Boolean).length,
      },
    }
  }

  async saveConfig(input = {}) {
    await this.ensureLoaded()
    let changed = false

    if (typeof input.skillEnabled === 'boolean' && input.skillEnabled !== this.state.skillEnabled) {
      this.state.skillEnabled = input.skillEnabled
      changed = true
    }

    if (input.resetDefaults === true) {
      this.state.sources = {}
      changed = true
    }

    if (input.sourceId && typeof input.enabled === 'boolean') {
      const id = normalizeScholarSourceId(input.sourceId)
      if (!id) throw new Error(`未知文献源：${String(input.sourceId)}`)
      this.state.sources[id] = input.enabled
      changed = true
    }

    if (input.sources && typeof input.sources === 'object') {
      for (const [rawId, val] of Object.entries(input.sources)) {
        const id = normalizeScholarSourceId(rawId)
        if (!id || typeof val !== 'boolean') continue
        this.state.sources[id] = val
        changed = true
      }
    }

    if (input.token && typeof input.token === 'object') {
      const ref = String(input.token.ref || '').trim()
      if (!SCHOLAR_TOKEN_BY_REF[ref]) throw new Error('未知文献检索令牌项。')
      const trimmed = typeof input.token.value === 'string' ? input.token.value.trim() : ''
      if (trimmed) {
        await this.ctx.credentials.set(ref, trimmed)
        const owner = SCHOLAR_TOKEN_BY_REF[ref]
        // 首次配置必填 Token 时自动启用该数据源，除非用户刚在同一请求显式关闭
        if (owner?.token?.required && typeof input.sources?.[owner.id] !== 'boolean' && this.state.sources[owner.id] === undefined) {
          this.state.sources[owner.id] = true
        }
      } else {
        await this.ctx.credentials.unset(ref)
        const owner = SCHOLAR_TOKEN_BY_REF[ref]
        if (owner?.token?.required && this.state.sources[owner.id] === true) {
          delete this.state.sources[owner.id]
        }
      }
      changed = true
    }

    if (changed) {
      await this.persistState()
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
    }
    return this.getConfig()
  }

  async saveSearchKey(ref, value) {
    if (!Object.values(SEARCH_KEYS).includes(ref)) throw new Error('未知检索源。')
    await this.saveConfig({ token: { ref, value: value || '' } })
    return this.readConfiguredKeys()
  }

  /**
   * 安全只读检测本机浏览器与 browser-use 环境支持情况（不启动浏览器，不扫描未声明端口）。
   */
  async checkBrowserEnv() {
    const [cliRes, uvxRes, pyRes, browsers] = await Promise.all([
      this.execCheckFn('browser-use', ['--version']),
      this.execCheckFn('uvx', ['--version']),
      this.execCheckFn(process.platform === 'win32' ? 'python' : 'python3', [
        '-c',
        'import importlib.util; print("ok" if importlib.util.find_spec("browser_use") else "no")',
      ]),
      this.detectBrowsersFn(process.platform, process.env),
    ])

    const cliAvailable = cliRes.ok
    const pythonModuleAvailable = pyRes.ok && pyRes.stdout.includes('ok')
    const uvxAvailable = uvxRes.ok
    const cdpUrlConfigured = Boolean(String(process.env.BU_CDP_URL || '').trim())
    const browserUseReady = Boolean((cliAvailable || pythonModuleAvailable || uvxAvailable) && browsers.length > 0)

    const setupHints = []
    if (!cliAvailable && !pythonModuleAvailable && !uvxAvailable) {
      setupHints.push('未检测到 browser-use CLI 或 Python browser_use 包（可按需运行 pip install browser-use 或使用 uvx browser-use）。')
    }
    if (!browsers.length) {
      setupHints.push('未在常规安装路径检测到 Chrome / Edge / Brave 浏览器。')
    }
    if (!cdpUrlConfigured) {
      setupHints.push('如需复用日常 Chrome 的已登录知网/WoS 会话，可在 Chrome 地址栏打开 chrome://inspect/#remote-debugging 开启远程调试，或设置环境变量 BU_CDP_URL。')
    }

    return {
      checkedAt: new Date().toISOString(),
      platform: process.platform,
      channels: {
        builtinBrowser: {
          priority: 1,
          name: 'Agent 内置浏览器',
          note: '若当前 DSH 会话已挂载内置浏览器工具，优先使用其直接打开知网 / Web of Science 官方页面。',
        },
        browserUse: {
          priority: 2,
          name: 'Agent browser-use 用户浏览器',
          supported: browserUseReady,
          cliAvailable,
          cliVersion: cliAvailable ? (cliRes.stdout || 'detected') : null,
          pythonModuleAvailable,
          uvxAvailable,
          detectedBrowsers: browsers,
          cdpUrlConfigured,
          setupHints,
        },
      },
    }
  }

  async prepareBrowserQuery(input = {}) {
    const source = normalizeScholarSourceId(input.source || input.browserSearchSource)
    if (source !== 'cnki' && source !== 'wos') {
      throw new Error('prepare_browser_query 仅支持 cnki（中国知网）或 wos（Web of Science）。')
    }
    const cfg = await this.getConfig()
    if (!cfg.skillEnabled) {
      return {
        allowed: false,
        code: 'SKILL_DISABLED',
        source,
        message: '文献检索技能已在「设置 → 工具管理 → 文献检索」中停用。',
      }
    }
    const meta = cfg.sources.find(s => s.id === source)
    if (!meta?.enabled) {
      return {
        allowed: false,
        code: 'SOURCE_DISABLED',
        source,
        message: `${meta?.name || source} 已在「设置 → 工具管理 → 文献检索」中关闭，请先开启后再检索。`,
      }
    }

    const plan = source === 'wos' ? buildWosSearchPlan(input) : buildCnkiSearchPlan(input)
    const browserEnv = await this.checkBrowserEnv()
    return {
      allowed: true,
      ...plan,
      executionChannels: [
        {
          priority: 1,
          channel: 'agent_builtin_browser',
          label: 'Agent 内置浏览器',
          instruction: `若当前会话具备内置浏览器工具，请直接打开 ${plan.entryUrl}，在用户当前网络环境或登录态下输入检索式并提取可见结果；遇登录或验证码即暂停提示用户亲自完成。`,
        },
        {
          priority: 2,
          channel: 'agent_browser_use_user_browser',
          label: 'Agent browser-use 接管用户本地浏览器',
          supported: browserEnv.channels.browserUse.supported,
          instruction: browserEnv.channels.browserUse.supported
            ? `本机环境已检测到可用浏览器（${browserEnv.channels.browserUse.detectedBrowsers.join(' / ')}）与 browser-use 能力，可复用用户已登录的日常浏览器会话执行检索。`
            : `本机尚未就绪 browser-use 用户浏览器通道：${browserEnv.channels.browserUse.setupHints.join(' ')}`,
        },
      ],
      browserEnv,
    }
  }

  async executeTool(input = {}, signal, { bypassPolicy = false } = {}) {
    const action = String(input?.action || 'search').trim().toLowerCase()
    if (action === 'sources') {
      const cfg = await this.getConfig()
      return {
        action: 'sources',
        skillEnabled: cfg.skillEnabled,
        summary: cfg.summary,
        sources: cfg.sources.map(s => ({
          id: s.id,
          name: s.name,
          group: s.group,
          mode: s.mode,
          fields: s.fields,
          enabled: s.enabled,
          tokenRequired: Boolean(s.token?.required),
          tokenSupported: Boolean(s.token),
          hasToken: s.hasToken,
        })),
      }
    }
    if (action === 'check_browser_env') {
      return {
        action: 'check_browser_env',
        ...(await this.checkBrowserEnv()),
      }
    }
    if (action === 'prepare_browser_query') {
      return {
        action: 'prepare_browser_query',
        ...(await this.prepareBrowserQuery(input)),
      }
    }

    await this.ensureLoaded()
    return queryScholar(input, this.ctx?.credentials, signal, this.fetchFn, {
      skillEnabled: this.state.skillEnabled !== false,
      sourceOverrides: this.state.sources,
      bypassPolicy,
    })
  }

  async buildSkillContent() {
    const cfg = await this.getConfig()
    const enabledApi = cfg.sources.filter(s => s.mode === 'api' && s.enabled)
    const disabledApi = cfg.sources.filter(s => s.mode === 'api' && !s.enabled)
    const browserStates = cfg.sources.filter(s => s.mode === 'browser')

    const apiLines = enabledApi.map(s => {
      const tokenNote = s.token
        ? (s.hasToken ? '（已配置本机 Token）' : (s.token.required ? '（缺少必填 Token）' : '（免密钥/可选 Token）'))
        : '（免密钥）'
      return `- \`${s.id}\` · ${s.name}（${s.fields}）${tokenNote}`
    })
    const browserLines = browserStates.map(s =>
      `- \`${s.id}\` · ${s.name}：${s.enabled ? '已开启（走本机浏览器双渠道）' : '已在设置中关闭'}`,
    )

    const snapshot = [
      '## 当前本机已启用的文献源快照',
      `- 总计开启：${cfg.summary.enabledCount} / ${cfg.summary.totalCount} 个文献源（全部由用户本机发起请求）`,
      '### 已开启 API 文献源（通过 `queryScholar` 直连）',
      ...(apiLines.length ? apiLines : ['- （当前无开启的 API 文献源，请提示用户在「设置 → 工具管理 → 文献检索」开启）']),
      '### 本机浏览器 / 机构订阅源（通过 `queryScholar(action="prepare_browser_query", ...)`）',
      ...browserLines,
      ...(disabledApi.length
        ? [`### 当前已关闭的 API 文献源（请勿主动调用）：${disabledApi.map(s => `\`${s.id}\``).join('、')}`]
        : []),
    ].join('\n')

    return `${SCHOLAR_SKILL_POLICY}\n\n${snapshot}`
  }

  activateSession(session) {
    if (!session?.id) return
    this.sessionActivated.add(session.id)
    if (this.sessionActivated.size > 200) {
      const oldest = this.sessionActivated.values().next().value
      if (oldest) this.sessionActivated.delete(oldest)
    }
    this.ctx?.emit?.('system-prompt/change')
  }

  async buildPromptBlocks(session) {
    await this.ensureLoaded()
    if (!session?.id || !this.sessionActivated.has(session.id) || this.state.skillEnabled === false) {
      return { policy: '', context: '' }
    }
    const cfg = await this.getConfig()
    const activeIds = cfg.sources.filter(s => s.enabled).map(s => s.id)
    return {
      policy: SCHOLAR_SESSION_CONTINUATION_POLICY,
      context: `当前会话已激活 /${SCHOLAR_SKILL_NAME} 文献检索工作流；已开启文献源（${activeIds.length}）：${activeIds.join(', ') || '无'}。`,
    }
  }

  installPromptHooks(scopeCtx = this.ctx) {
    const mountSkill = targetCtx => {
      const skills = getSvc(targetCtx, 'skills')
      if (!skills) return
      let control = null
      const buildCandidate = () => ({
        name: SCHOLAR_SKILL_NAME,
        description: SCHOLAR_SKILL_DESCRIPTION,
        invocation: { modelInvocable: true, userInvocable: true },
        provider: SCHOLAR_SKILL_PROVIDER,
        source: SCHOLAR_SKILL_SOURCE,
        rank: SCHOLAR_SKILL_RANK,
        locator: SCHOLAR_SKILL_NAME,
      })

      let disposeSkill = null
      if (typeof skills.registerProvider === 'function') {
        disposeSkill = skills.registerProvider(ctrl => {
          control = ctrl || null
          return {
            name: SCHOLAR_SKILL_PROVIDER,
            list: async () => {
              await this.ensureLoaded()
              if (this.state.skillEnabled === false) return []
              return [buildCandidate()]
            },
            get: async cand => {
              await this.ensureLoaded()
              if (this.state.skillEnabled === false) return undefined
              const requested = typeof cand === 'string' ? cand : cand?.name
              if (requested && requested !== SCHOLAR_SKILL_NAME) return undefined
              const base = buildCandidate()
              return {
                name: base.name,
                description: base.description,
                invocation: base.invocation,
                provider: base.provider,
                source: base.source,
                content: await this.buildSkillContent(),
              }
            },
          }
        })
      } else if (typeof skills.register === 'function') {
        const base = buildCandidate()
        disposeSkill = skills.register({
          name: base.name,
          description: base.description,
          invocation: base.invocation,
          provider: base.provider,
          source: base.source,
          content: SCHOLAR_SKILL_POLICY,
        })
      }

      const invalidate = () => {
        try {
          control?.invalidate?.()
        } catch {
          // 忽略宿主清理异常
        }
      }
      this.skillInvalidators.add(invalidate)
      targetCtx.effect?.(() => () => {
        this.skillInvalidators.delete(invalidate)
        disposeSkill?.()
      })
    }

    const mountSystemPrompt = targetCtx => {
      const systemPrompt = getSvc(targetCtx, 'systemPrompt')
      if (!systemPrompt) return

      const disposeSec = systemPrompt.section({
        name: 'jadense:scholar-policy',
        order: 956,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeCtx = systemPrompt.context({
        name: 'jadense:scholar-context',
        order: 156,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.context) || ''
        },
      })

      const disposeAssemble = targetCtx.on?.(
        'system-prompt/assemble',
        async (_assembly, context, next) => {
          const session = context?.agent?.session
          if (!session) return next()
          const computed = await this.buildPromptBlocks(session)
          this.promptCache.set(session, computed)
          const assembly = await next()

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:scholar-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:scholar-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:scholar-context')
          if (computed.context) {
            const entry = { name: 'jadense:scholar-context', text: computed.context, interpolate: false }
            if (ctxIdx >= 0) assembly.contexts[ctxIdx] = entry
            else assembly.contexts.push(entry)
          } else if (ctxIdx >= 0) {
            assembly.contexts.splice(ctxIdx, 1)
          }
          return assembly
        },
        { prepend: true },
      )

      targetCtx.effect?.(() => () => {
        disposeAssemble?.()
        disposeSec?.()
        disposeCtx?.()
      })
    }

    const disposePreStep = scopeCtx?.on?.(
      'agent/pre-step',
      async (payload, next) => {
        const session = payload?.agent?.session
        if (session && hasScholarSkillGesture(payload?.messages)) {
          this.activateSession(session)
        }
        return next()
      },
      { prepend: true },
    )
    scopeCtx?.effect?.(() => () => {
      disposePreStep?.()
    })

    if (typeof scopeCtx?.inject === 'function') {
      scopeCtx.inject(['skills'], sub => mountSkill(sub))
      scopeCtx.inject(['systemPrompt'], sub => mountSystemPrompt(sub))
    } else {
      if (getSvc(scopeCtx, 'skills')) mountSkill(scopeCtx)
      if (getSvc(scopeCtx, 'systemPrompt')) mountSystemPrompt(scopeCtx)
    }
  }
}
