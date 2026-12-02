// 攻玉科研「文献管理」工具核心策略服务（LiteratureService）：
// 1. 持久化「对 Agent 自动开放」开关（<dataRoot>/literature-config.json，默认开启）；
// 2. 通过 DSH ctx.skills 注册内置 /literature-manage 技能（userInvocable 恒为 true，modelInvocable 跟随 autoOpen）；
// 3. 经 agent/pre-step 同时识别直接用户输入中的 @文献管理、@literature-manage 与 /literature-manage，显式解锁当前会话并经 system-prompt/assemble 注入多轮续期上下文；
// 4. 为全局文献库操作提供访问策略闸门（autoOpen 关闭且未显式激活时返回 LITERATURE_AUTO_OPEN_DISABLED）与防 SSRF 公开 PDF URL 安全下载器。
import { randomUUID } from 'node:crypto'
import { lookup as dnsLookup } from 'node:dns/promises'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { getSvc } from './research-mode.js'

export const LITERATURE_SKILL_NAME = 'literature-manage'
export const LITERATURE_SKILL_PROVIDER = 'jadense-literature'
export const LITERATURE_SKILL_SOURCE = 'bundled'
export const LITERATURE_SKILL_RANK = 600
export const LITERATURE_MENTION_LABEL = '@文献管理'
export const LITERATURE_SLASH_LABEL = `/${LITERATURE_SKILL_NAME}`
export const LITERATURE_SKILL_DESCRIPTION =
  '文献管理：快捷取用、组织与管理全局文献库条目和树形收藏夹，支持多格式导入、为条目补充 PDF，以及将全局文献与收藏夹复制到当前项目'

export const MAX_REMOTE_PDF_BYTES = 80 * 1024 * 1024
const REMOTE_PDF_TIMEOUT_MS = 45000

const SLASH_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/gi
const MENTION_GESTURE = /(?:^|[\s(（【「《,，。.:：;；])@(文献管理|literature-manage)(?=$|[\s)）】」》,，。.:：;；!！?？、])/gi

/**
 * 仅识别直接用户输入（source.kind === 'user'）中的显式文献管理唤起词元：
 * - DSH 原生斜杠命令：/literature-manage
 * - 对话显式 @ 提及：@文献管理、@literature-manage
 * 防止工具返回、文件路径或邮箱地址伪造解锁。
 */
export function hasLiteratureGesture(messages, skillName = LITERATURE_SKILL_NAME) {
  if (!Array.isArray(messages) || !messages.length) return false
  const targetSkill = String(skillName || LITERATURE_SKILL_NAME).toLowerCase()
  for (const msg of messages) {
    if (!msg || msg.role !== 'user') continue
    if (msg.source?.kind !== 'user') continue
    const blocks = typeof msg.content === 'string'
      ? [{ type: 'text', text: msg.content }]
      : (Array.isArray(msg.content) ? msg.content : [])
    for (const block of blocks) {
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      const text = block.text
      SLASH_GESTURE.lastIndex = 0
      let match
      while ((match = SLASH_GESTURE.exec(text)) !== null) {
        if (String(match[2] || '').toLowerCase() === targetSkill) return true
      }
      MENTION_GESTURE.lastIndex = 0
      if (MENTION_GESTURE.test(text)) return true
    }
  }
  return false
}

export const LITERATURE_SKILL_POLICY = [
  '# 全局文献库管理工具准则（@文献管理 / /literature-manage）',
  '',
  '面向用户本机的**全局个人文献库**（`scope="global"`）与当前项目文献库（`scope="project"`）的统一组织、多格式建库、PDF 原件补全、结构化精读与跨库同步。',
  '',
  '## 一、快捷取用与目录结构管理（`jadense_paper_library`）',
  '1. **浏览与定位**：优先使用 `jadense_paper_library(action="list_collections", scope="global")` 了解收藏夹层级，再用 `action="list"` / `"search"` 配合 `query`、`collectionId`、`unfiledOnly`、`onlyWithPdf`、`onlyMissingPdf`、`offset`、`limit` 精确筛选；需核对完整字段与笔记时调用 `action="get"`。',
  '2. **收藏夹全组织权限**：支持 `create_collection`、`rename_collection`、`move_collection`、`delete_collection` 与 `set_paper_collections`（支持单篇 `id` 或批量 `paperIds`，`mode="add" | "remove" | "replace"`）。注意：删除收藏夹仅移除目录归类，绝不会删除文献条目或 PDF 原件。',
  '3. **资产保护红线**：严禁删除文献条目或覆盖、删除原始 PDF 文件；若用户确实要删除某条文献记录，提示其在文献库界面手动执行。',
  '',
  '## 二、导入生成新文献与为已有条目补充 PDF',
  '1. **导入生成新文献库资源**：',
  '   - 单篇导入或公开 PDF 链接：`jadense_paper_library(action="import", scope="global", pdfPath? | pdfUrl?, title?, authors?, year?, venue?, doi?, arxiv?, collectionIds?, tags?, notes?)`。',
  '   - 多格式本地文件导入（工作区或全局库内的 `.pdf` / `.bib` / `.ris` / `.json` / `.csljson` / `.csv` / `.tsv` / `.txt` DOI 清单）：使用 `action="import_file"`（传 `filePath` 或 `filePaths`）。',
  '   - 原始题录文本或批量结构化数组（如刚检索到的文献列表）：使用 `action="import_data"`（传 `text` + `format?` 或 `entries: [...]`）。',
  '   - 扫描全局库内尚未登记的存量 PDF：`action="scan", scope="global"`；补全缺失题录：`action="recognize", scope="global"`。',
  '2. **为已有条目补充 PDF 原件**：',
  '   - 严禁用 `import` 猜测新建来补 PDF；必须先用 `list(onlyMissingPdf=true)` 或 `search` 定位目标条目 `id`，再调用 `jadense_paper_library(action="attach_pdf", scope="global", id="<paperId>", pdfPath? | pdfUrl?)`。',
  '   - 若目标条目已关联本地 PDF，默认会拦截防误覆写；仅在用户明确要求替换原件时才传入 `replaceExisting: true`。',
  '',
  '## 三、结构化精读与复制到当前项目',
  '1. **读取全局文献原文**：调用 `jadense_paper_read(id="<paperId>", scope="global", mode="overview" | "pages" | "section" | "search" | "annotations")` 按需精读，并在引用原文论断时输出返回的真实 `citeUrl`（`jadense-cite://...`）。',
  '2. **将全局文献库资源复制到当前项目**：',
  '   - 使用 `jadense_paper_library(action="copy_to_project", id? | paperIds? | collectionId?, includeSubcollections?, preserveCollections?, targetCollectionIds?, targetDir?, exportBibFile?, copyMode?)`。',
  '   - 默认无损同步至当前项目文献库（含 `<project>/papers/` PDF 原件、元数据、笔记、批注，复制收藏夹时默认镜像层级结构）；如需额外把 PDF 或 `.bib` 放入项目特定子目录（如 `refs/`），传 `targetDir` 与 `exportBibFile`。',
].join('\n')

export const LITERATURE_SESSION_CONTINUATION_POLICY = [
  '## 攻玉全局文献管理上下文（已在本会话显式启用 @文献管理）',
  '- 本会话已授权通过 `jadense_paper_library` 与 `jadense_paper_read` 访问与管理全局文献库（`scope="global"`），支持条目与收藏夹全组织（建/改/移/删收藏夹与批量归类）、多格式文件/文本/公开 PDF URL 导入、为已有条目补充 PDF（`action="attach_pdf"`），以及将单篇/批量/整棵收藏夹复制到当前项目（`action="copy_to_project"`）。',
  '- 严禁删除文献条目或原件；引用已读原文时输出 `jadense-cite://` 可点击溯源链接。',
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

function parseIpv4Octets(ip) {
  const parts = String(ip || '').split('.')
  if (parts.length !== 4) return null
  const nums = parts.map(p => (/^\d{1,3}$/.test(p) ? Number(p) : -1))
  if (nums.some(n => n < 0 || n > 255)) return null
  return nums
}

function isPrivateIpv4(ip) {
  const octets = parseIpv4Octets(ip)
  if (!octets) return true
  const [a, b] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // RFC 6598 CGNAT
  if (a === 192 && b === 0) return true // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true // Benchmark
  if (a >= 224) return true // Multicast & Reserved
  return false
}

/**
 * 校验目标 IP 是否属于本地/内网/链路本地/保留段，防止公开 PDF URL 下载引发 SSRF。
 */
export function isBlockedIpAddress(rawIp) {
  const ip = String(rawIp || '').trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase()
  const family = isIP(ip)
  if (family === 4) return isPrivateIpv4(ip)
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length)
      if (isIP(mapped) === 4) return isPrivateIpv4(mapped)
      const hexParts = mapped.split(':')
      if (hexParts.length === 2 && /^[0-9a-f]{1,4}$/.test(hexParts[0]) && /^[0-9a-f]{1,4}$/.test(hexParts[1])) {
        const hi = parseInt(hexParts[0], 16)
        const lo = parseInt(hexParts[1], 16)
        return isPrivateIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`)
      }
      return true
    }
    if (/^f[cd][0-9a-f]{2}:/.test(ip) || ip === 'fc00::' || ip === 'fd00::') return true // ULA fc00::/7
    if (/^fe[89ab][0-9a-f]:/.test(ip)) return true // Link-local fe80::/10
    if (/^ff[0-9a-f]{2}:/.test(ip)) return true // Multicast ff00::/8
    if (/^64:ff9b::/.test(ip)) return true // NAT64
    return false
  }
  return true
}

async function assertPublicHttpUrl(rawUrl, lookupFn = dnsLookup) {
  let parsed
  try {
    parsed = new URL(String(rawUrl || '').trim())
  } catch {
    throw new Error('无效的 PDF 下载链接（仅支持标准 http/https 公开地址）。')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('PDF 下载链接仅支持 http:// 或 https:// 协议。')
  }
  if (parsed.username || parsed.password) {
    throw new Error('PDF 下载链接不得包含内嵌账号密码。')
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname.endsWith('.localhost')) {
    throw new Error('拒绝访问本机或内网地址的 PDF 链接。')
  }
  if (isIP(hostname)) {
    if (isBlockedIpAddress(hostname)) {
      throw new Error('拒绝访问本机或私有网络 IP 的 PDF 链接。')
    }
    return parsed
  }
  let records
  try {
    records = await lookupFn(hostname, { all: true })
  } catch {
    throw new Error(`无法解析目标 PDF 链接主机名：${hostname}`)
  }
  const list = Array.isArray(records) ? records : (records ? [records] : [])
  if (!list.length) {
    throw new Error(`目标 PDF 链接未解析到有效公网地址：${hostname}`)
  }
  for (const rec of list) {
    if (isBlockedIpAddress(rec?.address)) {
      throw new Error('目标 PDF 链接解析到内网或保留 IP 地址，已出于安全策略拦截。')
    }
  }
  return parsed
}

function parseFilenameFromHeaders(headers, fallbackUrl) {
  const disp = headers?.get?.('content-disposition') || ''
  const starMatch = disp.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i)
  if (starMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''))
      if (decoded) return decoded
    } catch {
      // 回退常规 filename
    }
  }
  const plainMatch = disp.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i)
  const rawName = (plainMatch?.[1] || plainMatch?.[2] || '').trim()
  if (rawName) return basename(rawName)

  try {
    const u = new URL(fallbackUrl)
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '')
    if (seg) return seg.toLowerCase().endsWith('.pdf') ? seg : `${seg}.pdf`
  } catch {
    // 使用默认文件名
  }
  return 'paper.pdf'
}

async function readResponseWithLimit(response, maxBytes) {
  const contentLen = Number(response.headers?.get?.('content-length') || 0)
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    throw new Error(`目标 PDF 文件体积超出上限（最大支持 ${Math.round(maxBytes / (1024 * 1024))} MB）。`)
  }
  if (!response.body || typeof response.body[Symbol.asyncIterator] !== 'function') {
    const arr = Buffer.from(await response.arrayBuffer())
    if (arr.byteLength > maxBytes) {
      throw new Error(`目标 PDF 文件体积超出上限（最大支持 ${Math.round(maxBytes / (1024 * 1024))} MB）。`)
    }
    return arr
  }
  const chunks = []
  let total = 0
  for await (const chunk of response.body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.byteLength
    if (total > maxBytes) {
      throw new Error(`目标 PDF 文件体积超出上限（最大支持 ${Math.round(maxBytes / (1024 * 1024))} MB）。`)
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

/**
 * 安全下载公开 HTTP(S) PDF 文件（零凭据透传、逐跳防 SSRF 重定向校验、上限 80 MB 与 %PDF- 魔数核验）。
 */
export async function downloadPublicPdfUrl(
  rawUrl,
  {
    signal = undefined,
    fetchFn = fetch,
    lookupFn = dnsLookup,
    maxBytes = MAX_REMOTE_PDF_BYTES,
    maxRedirects = 5,
    timeoutMs = REMOTE_PDF_TIMEOUT_MS,
  } = {},
) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const effectiveSignal = signal ? AbortSignal.any([timeout, signal]) : timeout

  let currentUrl = (await assertPublicHttpUrl(rawUrl, lookupFn)).href
  let response = null
  for (let hop = 0; hop <= maxRedirects; hop++) {
    response = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      signal: effectiveSignal,
      headers: {
        Accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.5',
        'User-Agent': 'JadenseScience-DSH/1.0 (+https://github.com/jadense-ai/dsh-science)',
      },
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.('location')
      if (!location) {
        throw new Error(`PDF 链接重定向缺少目标地址（HTTP ${response.status}）。`)
      }
      if (hop >= maxRedirects) {
        throw new Error('PDF 链接重定向次数过多，已停止下载。')
      }
      const nextUrl = new URL(location, currentUrl).href
      currentUrl = (await assertPublicHttpUrl(nextUrl, lookupFn)).href
      continue
    }
    break
  }

  if (!response?.ok) {
    throw new Error(`下载公开 PDF 失败（HTTP ${response?.status || 'unknown'}），该链接可能需要机构登录或暂不可访问。`)
  }
  const bytes = await readResponseWithLimit(response, maxBytes)
  const headText = bytes.subarray(0, Math.min(bytes.byteLength, 1024)).toString('latin1')
  if (!headText.includes('%PDF-')) {
    throw new Error('该链接返回的不是有效 PDF 文件（可能返回了网页、登录页或付费墙提示）。')
  }
  const filename = parseFilenameFromHeaders(response.headers, currentUrl)
  return {
    bytes,
    filename: filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`,
    finalUrl: currentUrl,
  }
}

export class LiteratureService {
  constructor({
    ctx = null,
    dataRoot = null,
    paperStore = null,
    modeCoordinator = null,
    fetchFn = fetch,
    lookupFn = dnsLookup,
  } = {}) {
    this.ctx = ctx
    this.dataRoot = dataRoot
    this.paperStore = paperStore
    this.modeCoordinator = modeCoordinator
    this.fetchFn = fetchFn
    this.lookupFn = lookupFn
    this.configFile = dataRoot ? join(dataRoot, 'literature-config.json') : null
    this.loaded = false
    this.state = {
      version: 1,
      autoOpen: true,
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
          this.state = {
            version: 1,
            autoOpen: raw.autoOpen !== false,
          }
        }
      } catch {
        // 首次运行或配置缺失时默认自动开放
      }
    }
    this.loaded = true
    return this.state
  }

  async persistState() {
    if (!this.configFile) return
    await atomicWriteJson(this.configFile, this.state)
  }

  async readGlobalLibraryStats() {
    const libraryDir = this.modeCoordinator
      ? await this.modeCoordinator.getGlobalLibraryRoot().catch(() => '')
      : ''
    if (!this.paperStore || !libraryDir) {
      return {
        libraryDir,
        summary: {
          totalPapers: 0,
          pdfCount: 0,
          missingPdfCount: 0,
          collectionCount: 0,
          unfiledCount: 0,
        },
        collectionNodes: [],
      }
    }
    try {
      const snap = await this.paperStore.listPapers({ scope: 'global' })
      const totalPapers = Number(snap?.total) || 0
      const pdfCount = Number(snap?.pdfCount) || 0
      const collectionNodes = Array.isArray(snap?.collectionNodes) ? snap.collectionNodes : []
      return {
        libraryDir: snap?.root || libraryDir,
        summary: {
          totalPapers,
          pdfCount,
          missingPdfCount: Math.max(0, totalPapers - pdfCount),
          collectionCount: collectionNodes.length,
          unfiledCount: Number(snap?.unfiledCount) || 0,
        },
        collectionNodes,
      }
    } catch {
      return {
        libraryDir,
        summary: {
          totalPapers: 0,
          pdfCount: 0,
          missingPdfCount: 0,
          collectionCount: 0,
          unfiledCount: 0,
        },
        collectionNodes: [],
      }
    }
  }

  async getConfig() {
    await this.ensureLoaded()
    const stats = await this.readGlobalLibraryStats()
    return {
      skillName: LITERATURE_SKILL_NAME,
      mentionTrigger: LITERATURE_MENTION_LABEL,
      slashTrigger: LITERATURE_SLASH_LABEL,
      autoOpen: this.state.autoOpen !== false,
      libraryDir: stats.libraryDir,
      summary: stats.summary,
    }
  }

  async saveConfig(input = {}) {
    await this.ensureLoaded()
    let changed = false
    if (typeof input.autoOpen === 'boolean' && input.autoOpen !== this.state.autoOpen) {
      this.state.autoOpen = input.autoOpen
      changed = true
    }
    if (changed) {
      await this.persistState()
      this.invalidateSkillCatalog()
      this.ctx?.emit?.('system-prompt/change')
    }
    return this.getConfig()
  }

  activateSession(session) {
    if (!session?.id) return false
    const already = this.sessionActivated.has(session.id)
    this.sessionActivated.add(session.id)
    if (this.sessionActivated.size > 200) {
      const oldest = this.sessionActivated.values().next().value
      if (oldest) this.sessionActivated.delete(oldest)
    }
    if (!already) {
      this.ctx?.emit?.('system-prompt/change')
    }
    return !already
  }

  isSessionActivated(session) {
    return Boolean(session?.id && this.sessionActivated.has(session.id))
  }

  /**
   * 校验当前 Agent 会话是否被允许访问全局文献库：
   * - 当「对 Agent 自动开放」开启时直接放行；
   * - 当关闭时，仅对已通过 @文献管理 / /literature-manage 显式解锁的会话放行，否则返回结构化策略引导。
   */
  async checkGlobalAccess(session) {
    await this.ensureLoaded()
    if (this.state.autoOpen !== false || this.isSessionActivated(session)) {
      return { allowed: true }
    }
    return {
      allowed: false,
      code: 'LITERATURE_AUTO_OPEN_DISABLED',
      skillName: LITERATURE_SKILL_NAME,
      mentionTrigger: LITERATURE_MENTION_LABEL,
      slashTrigger: LITERATURE_SLASH_LABEL,
      message: `「文献管理」工具当前未对 Agent 自动开放。如需在当前对话取用或管理全局文献库，请提示用户输入 ${LITERATURE_MENTION_LABEL} 或 ${LITERATURE_SLASH_LABEL} 显式启用，或在「设置 → 工具管理 → 文献管理」中开启自动开放。`,
    }
  }

  async downloadPdfFromUrl(rawUrl, signal) {
    return downloadPublicPdfUrl(rawUrl, {
      signal,
      fetchFn: this.fetchFn,
      lookupFn: this.lookupFn,
    })
  }

  async buildGlobalSnapshotLines() {
    const stats = await this.readGlobalLibraryStats()
    const { summary, libraryDir, collectionNodes } = stats
    const lines = [
      '## 当前本机全局文献库概览',
      `- 存储路径：${libraryDir || '默认全局文献库目录'}`,
      `- 收录统计：共 ${summary.totalPapers} 篇文献（${summary.pdfCount} 篇含本地 PDF 原件，${summary.missingPdfCount} 篇待补充 PDF），${summary.collectionCount} 个收藏夹，${summary.unfiledCount} 篇未分类`,
    ]
    if (collectionNodes.length > 0) {
      const preview = collectionNodes
        .slice(0, 16)
        .map(n => `\`${n.id}\` ${n.fullPath || n.name}（${n.totalCount ?? n.directCount ?? 0}）`)
        .join('；')
      const suffix = collectionNodes.length > 16 ? `；…其余 ${collectionNodes.length - 16} 个可调用 list_collections 查看` : ''
      lines.push(`- 收藏夹结构：${preview}${suffix}`)
    }
    return lines
  }

  async buildSkillContent() {
    const snapshot = await this.buildGlobalSnapshotLines()
    return `${LITERATURE_SKILL_POLICY}\n\n${snapshot.join('\n')}`
  }

  async buildPromptBlocks(session) {
    await this.ensureLoaded()
    if (!this.isSessionActivated(session)) {
      return { policy: '', context: '' }
    }
    const snapshot = await this.buildGlobalSnapshotLines()
    return {
      policy: LITERATURE_SESSION_CONTINUATION_POLICY,
      context: snapshot.join('\n'),
    }
  }

  installPromptHooks(scopeCtx = this.ctx) {
    const mountSkill = targetCtx => {
      const skills = getSvc(targetCtx, 'skills')
      if (!skills) return
      let control = null
      const buildCandidate = () => ({
        name: LITERATURE_SKILL_NAME,
        description: LITERATURE_SKILL_DESCRIPTION,
        invocation: {
          modelInvocable: this.state.autoOpen !== false,
          userInvocable: true,
        },
        provider: LITERATURE_SKILL_PROVIDER,
        source: LITERATURE_SKILL_SOURCE,
        rank: LITERATURE_SKILL_RANK,
        locator: LITERATURE_SKILL_NAME,
      })

      let disposeSkill = null
      if (typeof skills.registerProvider === 'function') {
        disposeSkill = skills.registerProvider(ctrl => {
          control = ctrl || null
          return {
            name: LITERATURE_SKILL_PROVIDER,
            list: async () => {
              await this.ensureLoaded()
              return [buildCandidate()]
            },
            get: async cand => {
              await this.ensureLoaded()
              const requested = typeof cand === 'string' ? cand : cand?.name
              if (requested && requested !== LITERATURE_SKILL_NAME) return undefined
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
          content: LITERATURE_SKILL_POLICY,
        })
      }

      const invalidate = () => {
        try {
          control?.invalidate?.()
        } catch {
          // 忽略宿主清理期间的缓存刷新异常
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
        name: 'jadense:literature-policy',
        order: 957,
        interpolate: false,
        text: context => {
          const session = context?.agent?.session
          return (session && this.promptCache.get(session)?.policy) || ''
        },
      })

      const disposeCtx = systemPrompt.context({
        name: 'jadense:literature-context',
        order: 157,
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

          const secIdx = assembly.sections.findIndex(s => s.name === 'jadense:literature-policy')
          if (computed.policy) {
            const entry = { name: 'jadense:literature-policy', text: computed.policy, interpolate: false }
            if (secIdx >= 0) assembly.sections[secIdx] = entry
            else assembly.sections.push(entry)
          } else if (secIdx >= 0) {
            assembly.sections.splice(secIdx, 1)
          }

          const ctxIdx = assembly.contexts.findIndex(c => c.name === 'jadense:literature-context')
          if (computed.context) {
            const entry = { name: 'jadense:literature-context', text: computed.context, interpolate: false }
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
        if (session && hasLiteratureGesture(payload?.messages)) {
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
