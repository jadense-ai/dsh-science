// 云端个人研究项目迁移到本地 DSH 工作区服务：
// 1. 先由用户选定本地总目录（rootDir），支持系统原生选择器、Host 目录浏览与手动绝对路径校验；
// 2. 每个云端项目在独立子目录先行备份项目记忆，再按云端虚拟文件空间还原目录树；
// 3. 自动通过 ctx.workspaceRegistry.create 注册为原生 DSH 项目，并将 paper/ 文献原位（inPlaceRelPath）登记至 .jadense/papers/；
// 4. 双锚点持久化迁移状态（<rootDir>/.jadense-migration/state.json + 插件数据目录），支持显式读取/保存状态与项目/文件/HTTP Range 双层多次断点续传。
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { getSvc } from './research-mode.js'

export const MIGRATION_SCOPES = ['files:read', 'favorites:read', 'lab:read']
export const MIGRATION_SCHEMA_VERSION = 1

const ROOT_STATE_SUBDIR = '.jadense-migration'
const ROOT_STATE_FILENAME = 'state.json'
const PROJECT_RECEIPT_REL = join('.jadense', 'cloud-migration.json')
const MEMORY_BACKUP_NAME = /^project-memory(?:-\d+)?\.json$/
const PART_SUBDIR_REL = join('.jadense', 'migration-part')
const DEFAULT_FILE_CONCURRENCY = 3

function toPosix(relPath) {
  return String(relPath || '').split(sep).join('/')
}

function inside(root, target, message = '迁移路径超出所选总目录边界。') {
  const rel = relative(root, target)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || /^[A-Za-z]:/.test(rel)) {
    throw new Error(message)
  }
  return target
}

/**
 * 将云端项目名或文件名片段清洗为跨平台（尤其 Windows NTFS）安全的单个目录/文件名段，保留中文与 NFC 规范化。
 */
export function sanitizeMigrationSegment(raw, fallback = 'untitled') {
  const normalized = String(raw ?? '')
    .normalize('NFC')
    .replace(/[/\\:*?"<>|\x00-\x1f\x7f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 140)
    .replace(/[. ]+$/g, '')
  if (!normalized || normalized === '.' || normalized === '..') return fallback
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(normalized)) {
    return `_${normalized}`
  }
  return normalized
}

const MAX_MIGRATION_SEGMENT_LEN = 140

/**
 * 清洗云端文件名为跨平台安全文件名：
 * - 超长截断时优先保留扩展名（如 .pdf / .docx / .csv），避免 .slice(0, 140) 误切后缀导致文件无法打开；
 * - 若调用方指定 requiredExt（如 '.pdf'），强制确保最终文件名以该后缀结尾。
 */
export function sanitizeMigrationFileName(raw, fallback = 'file', requiredExt = null) {
  const cleaned = String(raw ?? '')
    .normalize('NFC')
    .replace(/[/\\:*?"<>|\x00-\x1f\x7f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')

  const normalizedReqExt = requiredExt
    ? (String(requiredExt).startsWith('.') ? String(requiredExt) : `.${requiredExt}`).toLowerCase()
    : null

  let ext = ''
  let stem = cleaned
  if (normalizedReqExt) {
    if (cleaned.toLowerCase().endsWith(normalizedReqExt)) {
      ext = cleaned.slice(-normalizedReqExt.length)
      stem = cleaned.slice(0, -normalizedReqExt.length).replace(/[. ]+$/g, '')
    } else {
      ext = normalizedReqExt
      stem = cleaned
    }
  } else if (cleaned) {
    const rawExt = extname(cleaned)
    if (
      rawExt.length >= 2 &&
      rawExt.length <= 16 &&
      /^\.[a-z0-9][a-z0-9_-]*$/i.test(rawExt) &&
      cleaned.length > rawExt.length
    ) {
      ext = rawExt
      stem = cleaned.slice(0, -rawExt.length).replace(/[. ]+$/g, '')
    }
  }

  const maxStemLen = Math.max(1, MAX_MIGRATION_SEGMENT_LEN - ext.length)
  stem = stem.slice(0, maxStemLen).replace(/[. ]+$/g, '')
  if (!stem || stem === '.' || stem === '..') {
    const fallbackClean = sanitizeMigrationSegment(fallback, 'file')
    stem = ext && fallbackClean.toLowerCase().endsWith(ext.toLowerCase())
      ? fallbackClean.slice(0, -ext.length).replace(/[. ]+$/g, '') || 'file'
      : fallbackClean
    stem = stem.slice(0, maxStemLen).replace(/[. ]+$/g, '') || 'file'
  }

  let result = `${stem}${ext}`
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(result)) {
    const reservedStem = `_${stem}`.slice(0, maxStemLen).replace(/[. ]+$/g, '') || '_file'
    result = `${reservedStem}${ext}`
  }
  return result
}

function isPdfMimeType(mimeType) {
  if (typeof mimeType !== 'string') return false
  const baseMime = mimeType.split(';')[0].trim().toLowerCase()
  return baseMime === 'application/pdf' || baseMime === 'application/x-pdf'
}

function isGenericBinaryMime(mimeType) {
  if (!mimeType || typeof mimeType !== 'string') return true
  const baseMime = mimeType.split(';')[0].trim().toLowerCase()
  return !baseMime || baseMime === 'application/octet-stream' || baseMime === 'binary/octet-stream'
}

function contentDispositionIndicatesPdf(headerValue) {
  if (typeof headerValue !== 'string' || !headerValue) return false
  const extMatch = /filename\*\s*=\s*(?:[^']*)'[^']*'([^;\r\n]+)/i.exec(headerValue)
  if (extMatch) {
    const rawToken = extMatch[1].trim()
    try {
      if (decodeURIComponent(rawToken).toLowerCase().endsWith('.pdf')) return true
    } catch {
      if (rawToken.toLowerCase().endsWith('.pdf')) return true
    }
  }
  const plainMatch = /filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i.exec(headerValue)
  const plainName = (plainMatch?.[1] || plainMatch?.[2] || '').trim()
  return plainName.toLowerCase().endsWith('.pdf')
}

function bufferHasPdfMagicHeader(buf) {
  if (!buf || buf.byteLength < 6) return false
  let offset = 0
  if (buf.byteLength >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    offset = 3
  }
  while (
    offset < buf.byteLength &&
    offset < 16 &&
    (buf[offset] === 0x20 || buf[offset] === 0x09 || buf[offset] === 0x0a || buf[offset] === 0x0d)
  ) {
    offset++
  }
  if (buf.byteLength - offset < 6) return false
  return (
    buf[offset] === 0x25 && // %
    buf[offset + 1] === 0x50 && // P
    buf[offset + 2] === 0x44 && // D
    buf[offset + 3] === 0x46 && // F
    buf[offset + 4] === 0x2d && // -
    buf[offset + 5] >= 0x30 &&
    buf[offset + 5] <= 0x39
  )
}

async function fileHasPdfMagicHeader(filePath) {
  let fh = null
  try {
    fh = await open(filePath, 'r')
    const buf = Buffer.alloc(32)
    const { bytesRead } = await fh.read(buf, 0, 32, 0)
    return bytesRead >= 6 && bufferHasPdfMagicHeader(buf.subarray(0, bytesRead))
  } catch {
    return false
  } finally {
    await fh?.close().catch(() => {})
  }
}

function inferEntryRequiredExt(entry, paperInfo = null) {
  if (!entry) return null
  if (isPdfMimeType(entry.mimeType)) return '.pdf'
  if (paperInfo?.hasPdf) return '.pdf'
  const rawName = String(entry.path || entry.name || '').trim()
  if (
    entry.sourceKind === 'favorite_item' &&
    entry.representation !== 'metadata' &&
    isGenericBinaryMime(entry.mimeType) &&
    !/\.(?:md|markdown|txt|json|bib|ris|csl|html|htm|xml)$/i.test(rawName)
  ) {
    return '.pdf'
  }
  if (
    rawName.toLowerCase().endsWith('.pdf') ||
    String(entry.name || '').trim().toLowerCase().endsWith('.pdf') ||
    String(paperInfo?.originalFilename || '').trim().toLowerCase().endsWith('.pdf')
  ) {
    return '.pdf'
  }
  return null
}

async function atomicWriteText(filePath, text) {
  await mkdir(dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(temp, text, 'utf8')
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}

async function atomicWriteJson(filePath, value) {
  await atomicWriteText(filePath, JSON.stringify(value, null, 2) + '\n')
}

async function streamSha256AndSize(filePath) {
  const hash = createHash('sha256')
  let size = 0
  const headerChunks = []
  let headerLen = 0
  const stream = createReadStream(filePath)
  for await (const chunk of stream) {
    size += chunk.byteLength
    hash.update(chunk)
    if (headerLen < 32) {
      const need = Math.min(chunk.byteLength, 32 - headerLen)
      headerChunks.push(chunk.subarray(0, need))
      headerLen += need
    }
  }
  const headerBuf = headerLen > 0 ? Buffer.concat(headerChunks, headerLen) : Buffer.alloc(0)
  return {
    size,
    sha256: hash.digest('hex'),
    isPdfHeader: bufferHasPdfMagicHeader(headerBuf),
  }
}

function parseContentRangeStart(headerValue) {
  if (typeof headerValue !== 'string') return null
  // 形如 "bytes 1024-4095/4096" 或 "bytes 1024-4095/*"
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(headerValue.trim())
  if (!match) return null
  const start = Number(match[1])
  return Number.isSafeInteger(start) && start >= 0 ? start : null
}

const PHASE_LABELS = {
  syncing_catalog: '正在同步云端项目清单…',
  preparing_workspace: '正在构建虚拟文件空间与注册 DSH 项目…',
  backing_up_memory: '正在备份项目记忆与候选记录…',
  transferring_files: '正在并发传输项目文件',
  indexing_papers: '正在原位登记本地文献库与题录…',
}

function buildPathCrumbs(absPath) {
  if (!absPath || typeof absPath !== 'string') return []
  const resolved = resolve(absPath)
  const parsed = parse(resolved)
  const root = parsed.root || sep
  const rest = resolved.slice(root.length).split(/[\\/]+/).filter(Boolean)
  const crumbs = [{ name: root.replace(/[\\/]+$/, '') || root, path: root }]
  let cursor = root
  for (const seg of rest) {
    cursor = join(cursor, seg)
    crumbs.push({ name: seg, path: cursor })
  }
  return crumbs
}

function recordRunBytes(runRef, deltaBytes) {
  const delta = Number(deltaBytes)
  if (!runRef || !Number.isFinite(delta) || delta <= 0) return
  const now = Date.now()
  runRef.sessionDeltaBytes = (runRef.sessionDeltaBytes || 0) + delta
  const samples = runRef.speedSamples || (runRef.speedSamples = [{ t: runRef.startedAtMs || now, bytes: 0 }])
  const last = samples[samples.length - 1]
  if (last && now - last.t < 120) {
    last.t = now
    last.bytes = runRef.sessionDeltaBytes
  } else {
    samples.push({ t: now, bytes: runRef.sessionDeltaBytes })
  }
  const cutoff = now - 4000
  while (samples.length > 2 && samples[1].t < cutoff) {
    samples.shift()
  }
}

function computeSmoothedSpeed(runRef, now = Date.now()) {
  const samples = runRef?.speedSamples
  if (!Array.isArray(samples) || samples.length < 2) return 0
  const latest = samples[samples.length - 1]
  if (now - latest.t > 3500) return 0
  const windowStart = now - 3500
  let anchor = samples[0]
  for (let i = samples.length - 2; i >= 0; i--) {
    if (samples[i].t <= windowStart) {
      anchor = samples[i]
      break
    }
    anchor = samples[i]
  }
  const dtMs = Math.max(now, latest.t) - anchor.t
  const dBytes = latest.bytes - anchor.bytes
  if (dtMs < 180 || dBytes <= 0) return 0
  return Math.round((dBytes * 1000) / dtMs)
}

function buildFallbackPaperMarkdown(paper) {
  const lines = [`# ${paper.title || '未命名文献'}`]
  if (Array.isArray(paper.authors) && paper.authors.length > 0) {
    lines.push(`## Authors\n\n${paper.authors.join(', ')}`)
  }
  const metaLines = [
    paper.venue ? `- Venue: ${paper.venue}` : null,
    paper.year ? `- Year: ${paper.year}` : null,
    paper.doi ? `- DOI: ${paper.doi}` : null,
    paper.arxiv ? `- arXiv: ${paper.arxiv}` : null,
    paper.sourceUrl ? `- URL: ${paper.sourceUrl}` : null,
  ].filter(Boolean)
  if (metaLines.length > 0) {
    lines.push(`## Source\n\n${metaLines.join('\n')}`)
  }
  if (paper.abstract) {
    lines.push(`## Abstract\n\n${paper.abstract}`)
  }
  if (paper.notes) {
    lines.push(`## Notes\n\n${paper.notes}`)
  }
  if (Array.isArray(paper.tags) && paper.tags.length > 0) {
    lines.push(`## Tags\n\n${paper.tags.join(', ')}`)
  }
  return lines.join('\n\n') + '\n'
}

function createEmptyRootState(rootDir, meta = {}) {
  const now = new Date().toISOString()
  return {
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    rootDir,
    origin: meta.origin || null,
    userId: meta.userId || null,
    userDisplay: meta.userDisplay || null,
    includeArchived: Boolean(meta.includeArchived),
    status: 'idle',
    lastError: null,
    createdAt: now,
    updatedAt: now,
    projectsOrder: [],
    projects: {},
  }
}

/**
 * 规范化读取的状态对象，同时容忍未知附加字段以保证跨版本向后/向前兼容。
 */
function normalizeRootState(raw, fallbackRootDir) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyRootState(fallbackRootDir)
  }
  const now = new Date().toISOString()
  const projects = {}
  const rawProjects = raw.projects && typeof raw.projects === 'object' && !Array.isArray(raw.projects)
    ? raw.projects
    : {}
  for (const [projectId, pVal] of Object.entries(rawProjects)) {
    if (!pVal || typeof pVal !== 'object' || Array.isArray(pVal)) continue
    const files = {}
    const rawFiles = pVal.files && typeof pVal.files === 'object' && !Array.isArray(pVal.files)
      ? pVal.files
      : {}
    for (const [entryId, fVal] of Object.entries(rawFiles)) {
      if (!fVal || typeof fVal !== 'object' || Array.isArray(fVal)) continue
      files[entryId] = {
        ...fVal,
        entryId: String(fVal.entryId || entryId),
        cloudPath: String(fVal.cloudPath || ''),
        localRelPath: String(fVal.localRelPath || ''),
        zone: String(fVal.zone || 'upload'),
        sourceKind: String(fVal.sourceKind || 'asset'),
        representation: fVal.representation || 'source',
        sourceId: String(fVal.sourceId || ''),
        sourceVersion: fVal.sourceVersion ?? null,
        mimeType: String(fVal.mimeType || 'application/octet-stream'),
        expectedBytes: Number.isFinite(Number(fVal.expectedBytes)) && fVal.expectedBytes != null
          ? Number(fVal.expectedBytes)
          : null,
        expectedSha256: typeof fVal.expectedSha256 === 'string' ? fVal.expectedSha256 : null,
        transferredBytes: Number.isFinite(Number(fVal.transferredBytes)) ? Math.max(0, Number(fVal.transferredBytes)) : 0,
        status: ['pending', 'downloading', 'completed', 'failed', 'skipped_no_pdf'].includes(fVal.status)
          ? fVal.status
          : 'pending',
        lastError: fVal.lastError ? String(fVal.lastError) : null,
        updatedAt: fVal.updatedAt || now,
      }
    }
    projects[projectId] = {
      ...pVal,
      projectId: String(pVal.projectId || projectId),
      name: String(pVal.name || '未命名项目'),
      description: pVal.description ?? null,
      cloudStatus: String(pVal.cloudStatus || 'active'),
      localFolderName: pVal.localFolderName ? sanitizeMigrationSegment(pVal.localFolderName, `project-${projectId.slice(0, 8)}`) : '',
      dshWorkspaceId: pVal.dshWorkspaceId ? String(pVal.dshWorkspaceId) : null,
      dshWorkspaceTitle: pVal.dshWorkspaceTitle ? String(pVal.dshWorkspaceTitle) : null,
      status: ['pending', 'running', 'paused', 'completed', 'partial_failed', 'skipped_archived'].includes(pVal.status)
        ? pVal.status
        : 'pending',
      directories: Array.isArray(pVal.directories) ? pVal.directories.map(String) : [],
      papersIndexed: Boolean(pVal.papersIndexed),
      memoryBackup: typeof pVal.memoryBackup?.fileName === 'string' && MEMORY_BACKUP_NAME.test(pVal.memoryBackup.fileName) ? {
        fileName: pVal.memoryBackup.fileName,
        sha256: typeof pVal.memoryBackup.sha256 === 'string' ? pVal.memoryBackup.sha256 : null,
      } : null,
      memoryBackupError: typeof pVal.memoryBackupError === 'string' ? pVal.memoryBackupError : null,
      manifestLoaded: Boolean(pVal.manifestLoaded),
      lastError: pVal.lastError ? String(pVal.lastError) : null,
      updatedAt: pVal.updatedAt || now,
      files,
    }
  }

  const order = Array.isArray(raw.projectsOrder)
    ? raw.projectsOrder.map(String).filter(id => Boolean(projects[id]))
    : Object.keys(projects)
  for (const id of Object.keys(projects)) {
    if (!order.includes(id)) order.push(id)
  }

  return {
    ...raw,
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    rootDir: fallbackRootDir || (typeof raw.rootDir === 'string' ? raw.rootDir : ''),
    origin: typeof raw.origin === 'string' ? raw.origin : null,
    userId: typeof raw.userId === 'string' ? raw.userId : null,
    userDisplay: typeof raw.userDisplay === 'string' ? raw.userDisplay : null,
    includeArchived: Boolean(raw.includeArchived),
    status: ['idle', 'running', 'paused', 'completed', 'partial_failed'].includes(raw.status)
      ? raw.status
      : 'idle',
    lastError: raw.lastError ? String(raw.lastError) : null,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    projectsOrder: order,
    projects,
  }
}

export class ProjectMigrationService {
  constructor({ ctx, account, dshHome, dataRoot, paperStore, fileConcurrency = DEFAULT_FILE_CONCURRENCY }) {
    this.ctx = ctx
    this.account = account
    this.dshHome = dshHome
    this.dataRoot = dataRoot
    this.paperStore = paperStore
    this.fileConcurrency = Math.max(1, Number(fileConcurrency) || DEFAULT_FILE_CONCURRENCY)

    this.profileStatePath = join(dataRoot, 'project-migration-state.json')
    this.profileState = null
    this.activeRootDir = null
    this.state = null

    this.activeRun = null // { controller, promise, pauseRequested, currentItem }
    this.persistChain = Promise.resolve()
  }

  accountKey() {
    const uid = this.account?.session?.user?.id || ''
    const origin = this.account?.origin || ''
    return uid ? `${origin}|${uid}` : 'anonymous'
  }

  pickerCapability() {
    return getSvc(this.ctx, 'directoryPicker')?.capability?.() ?? null
  }

  async ensureProfileState() {
    if (this.profileState) return this.profileState
    try {
      const parsed = JSON.parse(await readFile(this.profileStatePath, 'utf8'))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.profileState = {
          ...parsed,
          version: 1,
          activeRootDir: typeof parsed.activeRootDir === 'string' ? parsed.activeRootDir : null,
          includeArchived: Boolean(parsed.includeArchived),
          rootsByAccount: parsed.rootsByAccount && typeof parsed.rootsByAccount === 'object'
            ? { ...parsed.rootsByAccount }
            : {},
          recentRoots: Array.isArray(parsed.recentRoots) ? parsed.recentRoots.filter(r => typeof r === 'string') : [],
        }
        return this.profileState
      }
    } catch {
      // 首次使用尚无本地偏好文件
    }
    this.profileState = {
      version: 1,
      activeRootDir: null,
      includeArchived: false,
      rootsByAccount: {},
      recentRoots: [],
    }
    return this.profileState
  }

  async saveProfileState() {
    const p = await this.ensureProfileState()
    await atomicWriteJson(this.profileStatePath, p)
  }

  /**
   * 校验并规范化用户选择的总目录路径：必须为非盘符根、非 DSH 内部配置区的合法目录（不存在时创建）。
   */
  async validateAndPrepareRootDir(rawPath) {
    if (!rawPath || typeof rawPath !== 'string') {
      throw new Error('请先选择一个本地迁移总目录。')
    }
    const trimmed = rawPath.trim()
    if (!isAbsolute(trimmed)) {
      throw new Error('迁移总目录必须是完整的本地绝对路径。')
    }
    const resolved = resolve(trimmed)
    const parsed = parse(resolved)
    if (resolved === parsed.root) {
      throw new Error('为保护磁盘根目录整洁，请选择或新建一个具体文件夹作为迁移总目录（不要直接选盘符根目录）。')
    }
    if (this.dshHome) {
      const dshInternal = [join(this.dshHome, 'profiles'), join(this.dshHome, 'plugins')]
      for (const internal of dshInternal) {
        const rel = relative(resolve(internal), resolved)
        if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep) && !/^[A-Za-z]:/.test(rel)) {
          throw new Error('不能选择 DSH 内部运行时目录作为项目迁移总目录。')
        }
      }
    }
    await mkdir(resolved, { recursive: true })
    const real = await realpath(resolved)
    const info = await stat(real)
    if (!info.isDirectory()) {
      throw new Error('所选路径不是文件夹，请重新选择迁移总目录。')
    }
    return real
  }

  /**
   * 在已验证的总目录或子项目目录内逐级创建并校验真实目录，阻断符号链接/目录联接越界。
   */
  async ensureSafeDirectory(realAnchor, relPath = '') {
    const normalizedRel = String(relPath || '')
      .replace(/\\/g, '/')
      .split('/')
      .filter(Boolean)
    let current = realAnchor
    for (const rawSeg of normalizedRel) {
      if (rawSeg === '.' || rawSeg === '..') {
        throw new Error('非法的相对目录段。')
      }
      const safeSeg = sanitizeMigrationSegment(rawSeg, 'folder')
      const nextCandidate = join(current, safeSeg)
      let existingStat = await lstat(nextCandidate).catch(err => {
        if (err.code === 'ENOENT') return null
        throw err
      })
      if (existingStat?.isSymbolicLink()) {
        throw new Error(`检测到符号链接或目录联接（${safeSeg}），已拒绝向外部路径写入。`)
      }
      if (!existingStat) {
        await mkdir(nextCandidate).catch(async err => {
          if (err.code !== 'EEXIST') throw err
          const racedStat = await lstat(nextCandidate)
          if (racedStat.isSymbolicLink() || !racedStat.isDirectory()) {
            throw new Error(`路径冲突：${safeSeg} 已存在且不是普通目录。`)
          }
        })
      } else if (!existingStat.isDirectory()) {
        throw new Error(`路径冲突：${safeSeg} 已作为文件存在，无法创建同名目录。`)
      }
      const nextReal = await realpath(nextCandidate)
      current = inside(realAnchor, nextReal)
    }
    return current
  }

  rootStateFilePath(realRootDir) {
    return join(realRootDir, ROOT_STATE_SUBDIR, ROOT_STATE_FILENAME)
  }

  /**
   * 检测用户是否已为历史下载的无后缀 PDF 手动补齐了 .pdf 后缀（或已存在校验一致的同源 .pdf 文件）。
   * 仅认领未被其他条目占用的项目内常规非符号链接文件，且校验字节数与 SHA-256（或 PDF 魔数头）。
   */
  async findMatchingLocalPdfCandidate(
    projDir,
    projState,
    fileRec,
    { requireSha256 = false, extraCandidates = [], expectedBytesOverride = undefined, expectedSha256Override = undefined } = {},
  ) {
    const baseRel = String(fileRec?.localRelPath || '').trim()
    if (!projDir || !baseRel) return null

    const rawCandidates = []
    if (!baseRel.toLowerCase().endsWith('.pdf')) {
      rawCandidates.push(`${baseRel}.pdf`, `${baseRel}.PDF`)
    }
    for (const extra of extraCandidates) {
      if (typeof extra === 'string' && extra.trim()) rawCandidates.push(extra.trim())
    }

    const claimedLower = new Set(
      Object.values(projState?.files || {})
        .filter(f => f && f.entryId !== fileRec.entryId && f.localRelPath)
        .map(f => String(f.localRelPath).toLowerCase()),
    )

    const expectedBytes = expectedBytesOverride !== undefined
      ? (expectedBytesOverride != null && Number.isFinite(Number(expectedBytesOverride)) ? Number(expectedBytesOverride) : null)
      : (fileRec.expectedBytes != null && Number.isFinite(Number(fileRec.expectedBytes)) ? Number(fileRec.expectedBytes) : null)
    const rawSha = expectedSha256Override !== undefined ? expectedSha256Override : fileRec.expectedSha256
    const expectedSha256 = typeof rawSha === 'string' && /^[a-f0-9]{64}$/i.test(rawSha)
      ? rawSha.toLowerCase()
      : null

    if (requireSha256 && !expectedSha256) return null

    const tried = new Set()
    for (const candRel of rawCandidates) {
      if (!candRel.toLowerCase().endsWith('.pdf')) continue
      const candKey = candRel.toLowerCase()
      if (tried.has(candKey) || claimedLower.has(candKey)) continue
      tried.add(candKey)

      let absCand
      try {
        absCand = inside(projDir, join(projDir, ...candRel.split('/')))
      } catch {
        continue
      }
      const candLstat = await lstat(absCand).catch(() => null)
      if (!candLstat || candLstat.isSymbolicLink() || !candLstat.isFile()) continue
      const candReal = await realpath(absCand).catch(() => null)
      if (!candReal) continue
      try {
        inside(projDir, candReal)
      } catch {
        continue
      }

      if (expectedBytes != null) {
        if (candLstat.size !== expectedBytes) continue
      } else if (candLstat.size <= 0) {
        continue
      }

      if (expectedSha256) {
        const verified = await streamSha256AndSize(absCand).catch(() => null)
        if (!verified || verified.sha256 !== expectedSha256) continue
        return {
          relPath: candRel,
          size: verified.size,
          sha256: verified.sha256,
          isPdfHeader: verified.isPdfHeader,
        }
      }

      const isPdfHeader = await fileHasPdfMagicHeader(absCand)
      const likelyPdf =
        isPdfHeader ||
        isPdfMimeType(fileRec.mimeType) ||
        (fileRec.sourceKind === 'favorite_item' && fileRec.representation !== 'metadata')
      if (!likelyPdf) continue
      return {
        relPath: candRel,
        size: candLstat.size,
        sha256: null,
        isPdfHeader,
      }
    }
    return null
  }

  async relinkPaperInStore(projDir, oldRelPath, newRelPath) {
    if (!this.paperStore?.relinkInPlacePdf || !projDir || !oldRelPath || !newRelPath || oldRelPath === newRelPath) {
      return
    }
    const res = await this.paperStore
      .relinkInPlacePdf({ projectPath: projDir, oldRelPath, newRelPath })
      .catch(() => null)
    if (res?.updated > 0) {
      this.ctx?.emit?.('system-prompt/change')
    }
  }

  /**
   * 结合本地磁盘真实文件状态对已读取的 state 进行自愈核对：
   * - 若某文件标记为 completed 但本地已丢失或大小不符，自动回退为 pending 以便断点续传补齐；
   * - 若用户已为历史无后缀 PDF 手动补齐 .pdf 后缀，自动认领该 .pdf 文件并更新状态与文献库路径，避免续传重复下载；
   * - 若上次进程异常退出残留 downloading 状态，按 .part 实际大小恢复为 pending 待续传。
   */
  async reconcileStateWithDisk(realRootDir, state) {
    const registry = getSvc(this.ctx, 'workspaceRegistry')
    const registeredList = registry?.list?.() ?? []

    for (const projectId of state.projectsOrder) {
      const proj = state.projects[projectId]
      if (!proj) continue

      let projDir = null
      if (proj.localFolderName) {
        const cand = join(realRootDir, proj.localFolderName)
        const realCand = await realpath(cand).catch(() => null)
        if (realCand && !relative(realRootDir, realCand).startsWith('..')) {
          const st = await stat(realCand).catch(() => null)
          if (st?.isDirectory()) projDir = realCand
        }
      }

      if (projDir) {
        const matchedWs = registeredList.find(
          ws => ws?.path && resolve(ws.path).toLowerCase() === resolve(projDir).toLowerCase(),
        )
        if (matchedWs) {
          proj.dshWorkspaceId = String(matchedWs.id)
          proj.dshWorkspaceTitle = matchedWs.title || proj.name
        } else if (proj.dshWorkspaceId && !registeredList.some(ws => String(ws.id) === proj.dshWorkspaceId)) {
          proj.dshWorkspaceId = null
        }
      } else {
        proj.dshWorkspaceId = null
      }

      // 导入旧状态或备份被同长度内容覆盖时，继续迁移必须重新补齐。
      if (proj.memoryBackup?.sha256) {
        const backupPath = projDir && join(projDir, '.jadense', proj.memoryBackup.fileName)
        const safePath = backupPath && await realpath(backupPath).catch(() => null)
        const regular = safePath === backupPath && backupPath && (await lstat(backupPath).catch(() => null))?.isFile()
        const actual = regular && await streamSha256AndSize(backupPath).catch(() => null)
        if (actual?.sha256 !== proj.memoryBackup.sha256) proj.memoryBackup.sha256 = null
      }

      for (const fileRec of Object.values(proj.files || {})) {
        if (fileRec.status === 'skipped_no_pdf') continue
        if (!projDir || !fileRec.localRelPath) {
          if (fileRec.status === 'completed' || fileRec.status === 'downloading') {
            fileRec.status = 'pending'
            fileRec.transferredBytes = 0
          }
          continue
        }

        const absFile = join(projDir, ...fileRec.localRelPath.split('/'))
        if (fileRec.status === 'completed') {
          const fStat = await stat(absFile).catch(() => null)
          const origMatches =
            Boolean(fStat?.isFile()) &&
            (fileRec.expectedBytes == null || fStat.size === Number(fileRec.expectedBytes))

          if (!fileRec.localRelPath.toLowerCase().endsWith('.pdf')) {
            const matchedPdf = await this.findMatchingLocalPdfCandidate(projDir, proj, fileRec, {
              requireSha256: origMatches,
            })
            if (matchedPdf) {
              const prevRelPath = fileRec.localRelPath
              fileRec.localRelPath = matchedPdf.relPath
              fileRec.transferredBytes = matchedPdf.size
              if (fileRec.expectedBytes == null) fileRec.expectedBytes = matchedPdf.size
              if (matchedPdf.sha256 && !fileRec.expectedSha256) fileRec.expectedSha256 = matchedPdf.sha256
              if (matchedPdf.isPdfHeader && isGenericBinaryMime(fileRec.mimeType)) {
                fileRec.mimeType = 'application/pdf'
              }
              await this.relinkPaperInStore(projDir, prevRelPath, matchedPdf.relPath)
              continue
            }
          }

          if (!origMatches) {
            fileRec.status = 'pending'
            fileRec.transferredBytes = 0
          } else {
            fileRec.transferredBytes = fStat.size
          }
        } else if (fileRec.status === 'downloading' || fileRec.status === 'pending' || fileRec.status === 'failed') {
          if (!fileRec.localRelPath.toLowerCase().endsWith('.pdf') && fileRec.expectedSha256) {
            const matchedPdf = await this.findMatchingLocalPdfCandidate(projDir, proj, fileRec, {
              requireSha256: true,
            })
            if (matchedPdf) {
              const prevRelPath = fileRec.localRelPath
              fileRec.localRelPath = matchedPdf.relPath
              fileRec.status = 'completed'
              fileRec.transferredBytes = matchedPdf.size
              fileRec.lastError = null
              if (fileRec.expectedBytes == null) fileRec.expectedBytes = matchedPdf.size
              if (matchedPdf.isPdfHeader && isGenericBinaryMime(fileRec.mimeType)) {
                fileRec.mimeType = 'application/pdf'
              }
              await this.relinkPaperInStore(projDir, prevRelPath, matchedPdf.relPath)
              continue
            }
          }

          const partPath = join(projDir, PART_SUBDIR_REL, `${sanitizeMigrationSegment(fileRec.entryId, 'entry')}.part`)
          const pStat = await stat(partPath).catch(() => null)
          fileRec.transferredBytes = pStat?.isFile() ? pStat.size : 0
          if (fileRec.status === 'downloading') {
            fileRec.status = 'pending'
          }
        }
      }

      this.recomputeProjectStatus(proj, {
        dirExists: Boolean(projDir),
        registrySupported: Boolean(registry),
      })
    }

    this.recomputeOverallStatus(state)
    return state
  }

  recomputeProjectStatus(proj, { dirExists = true, registrySupported = false } = {}) {
    if (proj.cloudStatus === 'archived' && proj.status === 'skipped_archived') {
      return
    }
    if (proj.memoryBackupError) {
      proj.status = 'partial_failed'
      proj.lastError = proj.memoryBackupError
      return
    }
    const fileList = Object.values(proj.files || {})
    if (!proj.manifestLoaded) {
      if (proj.status === 'running' || proj.status === 'completed') proj.status = 'paused'
      return
    }
    if (!dirExists || (registrySupported && !proj.dshWorkspaceId)) {
      proj.status = fileList.some(f => f.status === 'completed' || f.transferredBytes > 0) ? 'paused' : 'pending'
      return
    }
    const hasFailed = fileList.some(f => f.status === 'failed')
    const hasPending = fileList.some(f => f.status === 'pending' || f.status === 'downloading')
    if (!hasFailed && !hasPending && proj.papersIndexed !== false && proj.memoryBackup?.sha256) {
      if (proj.localFolderName) {
        proj.status = 'completed'
        proj.lastError = null
      }
    } else if (hasFailed && !hasPending) {
      proj.status = 'partial_failed'
    } else if (proj.status === 'completed' || proj.status === 'running') {
      proj.status = 'paused'
    }
  }

  recomputeOverallStatus(state) {
    if (this.activeRun) {
      state.status = 'running'
      return
    }
    const activeProjects = state.projectsOrder
      .map(id => state.projects[id])
      .filter(p => p && p.status !== 'skipped_archived')
    if (activeProjects.length === 0) {
      state.status = 'idle'
      return
    }
    if (activeProjects.every(p => p.status === 'completed')) {
      state.status = 'completed'
      state.lastError = null
    } else if (activeProjects.some(p => p.status === 'partial_failed')) {
      state.status = 'partial_failed'
    } else if (activeProjects.some(p => p.status === 'paused' || p.status === 'completed')) {
      const anyProgress = activeProjects.some(
        p => p.manifestLoaded || p.status === 'completed' || Object.values(p.files || {}).some(f => f.status === 'completed' || f.transferredBytes > 0),
      )
      state.status = anyProgress ? 'paused' : 'idle'
    } else {
      state.status = 'idle'
    }
  }

  /**
   * 串行化原子写入总目录状态文件与插件本地配置记忆。
   */
  enqueueSaveState(projectToReceipt = null) {
    const task = this.persistChain.then(async () => {
      if (!this.activeRootDir || !this.state) return
      this.state.updatedAt = new Date().toISOString()
      await atomicWriteJson(this.rootStateFilePath(this.activeRootDir), this.state)

      if (projectToReceipt?.localFolderName) {
        const projDir = join(this.activeRootDir, projectToReceipt.localFolderName)
        const dirExists = await lstat(projDir).then(s => s.isDirectory(), () => false)
        const metadataDir = dirExists && await lstat(join(projDir, '.jadense')).catch(err => {
          if (err.code !== 'ENOENT') throw err
          return null
        })
        if (dirExists && (!metadataDir || metadataDir.isDirectory())) {
          await atomicWriteJson(join(projDir, PROJECT_RECEIPT_REL), {
            schemaVersion: MIGRATION_SCHEMA_VERSION,
            projectId: projectToReceipt.projectId,
            name: projectToReceipt.name,
            dshWorkspaceId: projectToReceipt.dshWorkspaceId,
            status: projectToReceipt.status,
            updatedAt: projectToReceipt.updatedAt,
            filesCount: Object.keys(projectToReceipt.files || {}).length,
          })
        }
      }

      const prof = await this.ensureProfileState()
      prof.activeRootDir = this.activeRootDir
      prof.includeArchived = Boolean(this.state.includeArchived)
      const acctKey = this.accountKey()
      if (acctKey !== 'anonymous') {
        prof.rootsByAccount[acctKey] = this.activeRootDir
      }
      prof.recentRoots = [
        this.activeRootDir,
        ...(prof.recentRoots || []).filter(r => resolve(r).toLowerCase() !== resolve(this.activeRootDir).toLowerCase()),
      ].slice(0, 8)
      await this.saveProfileState()
    })
    this.persistChain = task.catch(() => {})
    return task
  }

  async ensureActiveStateLoaded() {
    if (this.activeRootDir && this.state) return this.state
    const prof = await this.ensureProfileState()
    const candidateRoot = prof.rootsByAccount[this.accountKey()] || prof.activeRootDir
    if (!candidateRoot) return null
    try {
      const realRoot = await realpath(candidateRoot)
      const info = await stat(realRoot)
      if (!info.isDirectory()) return null
      await this.loadStateFromRoot(realRoot, { fallbackEmpty: true })
      return this.state
    } catch {
      return null
    }
  }

  async loadStateFromRoot(realRootDir, { fallbackEmpty = true } = {}) {
    const stateFile = this.rootStateFilePath(realRootDir)
    let loaded = null
    try {
      loaded = JSON.parse(await readFile(stateFile, 'utf8'))
    } catch (err) {
      if (err.code !== 'ENOENT' || !fallbackEmpty) {
        throw new Error(err.code === 'ENOENT' ? '该目录下尚未保存项目迁移状态文件。' : '迁移状态文件格式损坏，无法解析。')
      }
    }
    const normalized = loaded
      ? normalizeRootState(loaded, realRootDir)
      : createEmptyRootState(realRootDir, {
          origin: this.account?.origin || null,
          userId: this.account?.session?.user?.id || null,
          includeArchived: this.profileState?.includeArchived ?? false,
        })
    normalized.rootDir = realRootDir
    await this.reconcileStateWithDisk(realRootDir, normalized)
    this.activeRootDir = realRootDir
    this.state = normalized
    return normalized
  }

  /**
   * 为云端项目分配总目录下的唯一子目录名；若已绑定则稳定复用以保证断点续传落入原目录。
   */
  async allocateProjectFolderName(realRootDir, state, projectId, projectName) {
    const existingProj = state.projects[projectId]
    if (existingProj?.localFolderName) {
      return existingProj.localFolderName
    }
    const base = sanitizeMigrationSegment(projectName, `project-${String(projectId).slice(0, 8)}`)
    const claimedLower = new Set(
      Object.values(state.projects)
        .filter(p => p.projectId !== projectId && p.localFolderName)
        .map(p => p.localFolderName.toLowerCase()),
    )

    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base} (${n})`
      if (claimedLower.has(candidate.toLowerCase())) continue

      const absCandidate = join(realRootDir, candidate)
      const diskStat = await lstat(absCandidate).catch(err => (err.code === 'ENOENT' ? null : Promise.reject(err)))
      if (!diskStat) {
        return candidate
      }
      if (diskStat.isDirectory() && !diskStat.isSymbolicLink()) {
        // 若磁盘目录内已有属于同一 projectId 的迁移回执，或该目录为空目录，则可直接安全复用
        const receipt = await readFile(join(absCandidate, PROJECT_RECEIPT_REL), 'utf8')
          .then(txt => JSON.parse(txt), () => null)
        if (receipt?.projectId === projectId) {
          return candidate
        }
        const entries = await readdir(absCandidate).catch(() => ['non-empty'])
        if (entries.length === 0) {
          return candidate
        }
      }
    }
  }

  /**
   * 为单个云端虚拟文件条目计算项目目录内安全相对路径，并在同目录清洗碰撞时稳定去重。
   */
  allocateEntryLocalRelPath(projState, entry, overrideExt = null) {
    const prev = projState.files?.[entry.id]
    const entryCloudPath = String(entry.path || '')
    if (
      prev?.localRelPath &&
      prev.cloudPath === entryCloudPath &&
      (!overrideExt || prev.localRelPath.toLowerCase().endsWith(overrideExt.toLowerCase()))
    ) {
      return prev.localRelPath
    }
    const rawParts = String(entry.path || entry.name || 'file')
      .replace(/\\/g, '/')
      .split('/')
      .filter(Boolean)
    const dirParts = rawParts.slice(0, -1).map(seg => sanitizeMigrationSegment(seg, 'folder'))
    const fileBase = sanitizeMigrationFileName(rawParts.at(-1) || entry.name || 'file', 'file', overrideExt)

    const takenLower = new Set(
      Object.values(projState.files || {})
        .filter(f => f.entryId !== entry.id && f.localRelPath)
        .map(f => f.localRelPath.toLowerCase()),
    )

    const ext = extname(fileBase)
    const stem = ext ? fileBase.slice(0, -ext.length) : fileBase
    for (let n = 0; ; n++) {
      const tryName = n === 0 ? fileBase : `${stem} (${n})${ext}`
      const relPosix = [...dirParts, tryName].join('/')
      if (!takenLower.has(relPosix.toLowerCase())) {
        return relPosix
      }
    }
  }

  /**
   * 将项目本地目录自动注册为原生 DSH Workspace（幂等：已注册则直接返回原 Workspace）。
   */
  async ensureDshWorkspace(projectDir, desiredTitle) {
    const registry = getSvc(this.ctx, 'workspaceRegistry')
    if (!registry) {
      return { id: null, title: desiredTitle, supported: false }
    }
    const realTarget = await realpath(projectDir)
    const targetNorm = resolve(realTarget).toLowerCase()

    const byPath = await registry.resolveByPath?.(realTarget).catch(() => undefined)
    if (byPath) {
      return { id: String(byPath.id), title: byPath.title, supported: true, reused: true }
    }

    const existingList = registry.list?.() ?? []
    for (const ws of existingList) {
      if (!ws?.path || !isAbsolute(ws.path)) continue
      const wsReal = await realpath(ws.path).catch(() => null)
      if (wsReal && resolve(wsReal).toLowerCase() === targetNorm) {
        return { id: String(ws.id), title: ws.title, supported: true, reused: true }
      }
    }

    const cleanBase = String(desiredTitle || basename(realTarget)).trim() || basename(realTarget)
    const existingTitles = new Set(existingList.map(w => String(w?.title || '').trim()))
    let uniqueTitle = cleanBase
    for (let n = 2; existingTitles.has(uniqueTitle); n++) {
      uniqueTitle = `${cleanBase} (${n})`
    }

    const created = await registry.create(realTarget, uniqueTitle)
    if (created && created.title !== uniqueTitle && typeof created.setTitle === 'function') {
      await created.setTitle(uniqueTitle).catch(() => {})
    }
    return {
      id: created?.id ? String(created.id) : null,
      title: created?.title || uniqueTitle,
      supported: true,
      reused: false,
    }
  }

  async fetchCloudJson(queryObj, signal, scopes = MIGRATION_SCOPES) {
    const qs = new URLSearchParams(queryObj)
    const resp = await this.account.authorizedFetch(
      `/api/extension/dsh/service/projects?${qs.toString()}`,
      { method: 'GET', signal },
      scopes,
    )
    return resp.json()
  }

  /**
   * 拉取云端项目目录并与当前本地迁移状态合并预览（不触发文件下载，仅更新待迁移项目清单）。
   */
  async refreshCloudCatalog(signal) {
    if (!this.activeRootDir || !this.state) {
      throw new Error('请先选择本地迁移总目录。')
    }
    const session = await this.account.ensureSession(MIGRATION_SCOPES)
    if (this.state.userId && session?.user?.id && this.state.userId !== session.user.id) {
      throw new Error('当前总目录保存的迁移状态属于另一攻玉账号，请更换总目录或切换回原账号。')
    }
    this.state.origin = this.account.origin
    this.state.userId = session?.user?.id || this.state.userId
    const data = await this.fetchCloudJson({ action: 'list', includeArchived: 'true' }, signal)
    const cloudProjects = Array.isArray(data?.projects) ? data.projects : []
    const now = new Date().toISOString()

    const nextOrder = []
    for (const cp of cloudProjects) {
      if (!cp?.id) continue
      nextOrder.push(cp.id)
      const prev = this.state.projects[cp.id]
      const localFolderName = await this.allocateProjectFolderName(
        this.activeRootDir,
        this.state,
        cp.id,
        cp.name || '未命名项目',
      )
      const shouldSkipArchived = cp.status === 'archived' && !this.state.includeArchived
      this.state.projects[cp.id] = {
        ...(prev || {}),
        projectId: cp.id,
        name: cp.name || prev?.name || '未命名项目',
        description: cp.description ?? prev?.description ?? null,
        cloudStatus: cp.status || 'active',
        localFolderName,
        dshWorkspaceId: prev?.dshWorkspaceId ?? null,
        dshWorkspaceTitle: prev?.dshWorkspaceTitle ?? null,
        status: shouldSkipArchived
          ? 'skipped_archived'
          : (prev?.status === 'skipped_archived' ? 'pending' : (prev?.status || 'pending')),
        directories: prev?.directories || [],
        papersIndexed: Boolean(prev?.papersIndexed),
        manifestLoaded: Boolean(prev?.manifestLoaded),
        lastError: prev?.lastError || null,
        updatedAt: now,
        files: prev?.files || {},
      }
    }
    for (const oldId of this.state.projectsOrder) {
      if (!nextOrder.includes(oldId) && this.state.projects[oldId]) {
        nextOrder.push(oldId)
      }
    }
    this.state.projectsOrder = nextOrder
    this.recomputeOverallStatus(this.state)
    await this.enqueueSaveState()
    return this.buildPublicView()
  }

  /**
   * 支持 HTTP Range 字节级断点续传的受控二进制文件下载器。
   * 每次续传均使用最新换取的签名 URL，写入 .part 分片，完成并校验字节数与 SHA-256 后才原子发布到目标虚拟路径。
   */
  async downloadBinaryWithRangeResume({
    projectDir,
    entryId,
    localRelPath,
    source,
    signal,
    onProgress,
    resolveFinalRelPath = null,
  }) {
    const partDir = await this.ensureSafeDirectory(projectDir, '.jadense/migration-part')
    const safeKey = sanitizeMigrationSegment(entryId, 'entry')
    const partFile = inside(projectDir, join(partDir, `${safeKey}.part`))
    const partMetaFile = inside(projectDir, join(partDir, `${safeKey}.part.json`))

    const expectedBytes = source.bytes != null && Number.isFinite(Number(source.bytes))
      ? Number(source.bytes)
      : null
    const expectedSha256 = typeof source.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(source.sha256)
      ? source.sha256.toLowerCase()
      : null
    const sourcePdfHint =
      isPdfMimeType(source.mimeType) ||
      String(source.filename || '').trim().toLowerCase().endsWith('.pdf')

    let offset = 0
    const existingPartStat = await stat(partFile).catch(() => null)
    const existingPartMeta = await readFile(partMetaFile, 'utf8')
      .then(txt => JSON.parse(txt), () => null)

    if (
      existingPartStat?.isFile() &&
      existingPartMeta &&
      existingPartMeta.sourceVersion === source.sourceVersion
    ) {
      if (expectedBytes != null && existingPartStat.size === expectedBytes) {
        // 分片在上一轮已完整落盘但尚未 rename：直接校验后发布，免重下
        const verified = await streamSha256AndSize(partFile)
        if (!expectedSha256 || verified.sha256 === expectedSha256) {
          const detectedPdf = Boolean(verified.isPdfHeader || sourcePdfHint)
          const finalRelPath = resolveFinalRelPath ? resolveFinalRelPath({ detectedPdf }) : localRelPath
          await this.promotePartToFinal(projectDir, partFile, partMetaFile, finalRelPath)
          onProgress?.(verified.size, { deltaBytes: 0, resumedFromOffset: existingPartStat.size })
          return {
            bytes: verified.size,
            sha256: verified.sha256,
            resumedFromOffset: existingPartStat.size,
            localRelPath: finalRelPath,
            detectedPdf,
          }
        }
      }
      if (existingPartStat.size > 0 && (expectedBytes == null || existingPartStat.size < expectedBytes)) {
        offset = existingPartStat.size
      } else if (existingPartStat.size > 0) {
        await rm(partFile, { force: true }).catch(() => {})
      }
    } else if (existingPartStat) {
      await rm(partFile, { force: true }).catch(() => {})
    }

    await atomicWriteJson(partMetaFile, {
      entryId,
      sourceVersion: source.sourceVersion ?? null,
      expectedBytes,
      expectedSha256,
      updatedAt: new Date().toISOString(),
    })

    const doRequest = async rangeStart => {
      const headers = rangeStart > 0 ? { Range: `bytes=${rangeStart}-` } : undefined
      return this.account.request(source.url, {
        method: 'GET',
        ...(headers ? { headers } : {}),
        redirect: 'error',
        credentials: 'omit',
        signal,
      })
    }

    const resumedFromOffset = offset
    let response = await doRequest(offset)
    if (offset > 0 && response.status === 416) {
      await rm(partFile, { force: true }).catch(() => {})
      offset = 0
      response = await doRequest(0)
    }

    let appendMode = false
    if (offset > 0 && response.status === 206) {
      const rangeStart = parseContentRangeStart(response.headers?.get?.('content-range') || '')
      if (rangeStart === offset) {
        appendMode = true
      } else {
        // 上游返回的起始偏移不匹配时，废弃本次响应并从 0 安全重拉
        try { await response.body?.cancel?.() } catch {}
        await rm(partFile, { force: true }).catch(() => {})
        offset = 0
        response = await doRequest(0)
      }
    } else if (response.status === 200) {
      // 上游对象存储不支持或忽略 Range 返回完整 200 时，重置为从头覆盖写入
      offset = 0
      appendMode = false
    }

    if (!response.ok || !response.body) {
      throw new Error(`文件下载失败（HTTP ${response.status}）。`)
    }

    const responsePdfHint =
      isPdfMimeType(response.headers?.get?.('content-type') || '') ||
      contentDispositionIndicatesPdf(response.headers?.get?.('content-disposition') || '')

    const effectiveResumeOffset = appendMode ? resumedFromOffset : 0
    let currentBytes = offset
    let lastReportedBytes = offset
    onProgress?.(currentBytes, { deltaBytes: 0, resumedFromOffset: effectiveResumeOffset })

    const outStream = createWriteStream(partFile, { flags: appendMode ? 'a' : 'w' })
    const webBody = Readable.fromWeb(response.body)
    let lastReportTime = 0
    let trailingTimer = null
    const flushProgress = () => {
      if (trailingTimer) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      lastReportTime = Date.now()
      const deltaBytes = Math.max(0, currentBytes - lastReportedBytes)
      lastReportedBytes = currentBytes
      onProgress?.(currentBytes, { deltaBytes, resumedFromOffset: effectiveResumeOffset })
    }
    webBody.on('data', chunk => {
      currentBytes += chunk.length
      const now = Date.now()
      if (now - lastReportTime >= 150) {
        flushProgress()
      } else if (!trailingTimer) {
        trailingTimer = setTimeout(flushProgress, 150)
      }
    })

    try {
      await pipeline(webBody, outStream, { signal })
    } finally {
      if (trailingTimer) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      if (!outStream.closed) {
        await new Promise(resolveStream => {
          outStream.once('close', resolveStream)
          outStream.destroy()
        })
      }
    }
    const tailDelta = Math.max(0, currentBytes - lastReportedBytes)
    lastReportedBytes = currentBytes
    onProgress?.(currentBytes, { deltaBytes: tailDelta, resumedFromOffset: effectiveResumeOffset })

    const verified = await streamSha256AndSize(partFile)
    if (expectedBytes != null && verified.size !== expectedBytes) {
      throw new Error(`下载文件字节数校验不符（期望 ${expectedBytes}，实际 ${verified.size}）。`)
    }
    if (expectedSha256 && verified.sha256 !== expectedSha256) {
      await rm(partFile, { force: true }).catch(() => {})
      await rm(partMetaFile, { force: true }).catch(() => {})
      throw new Error('下载文件 SHA-256 完整性校验未通过，已清理损坏分片，可重试下载。')
    }

    const detectedPdf = Boolean(verified.isPdfHeader || sourcePdfHint || responsePdfHint)
    const finalRelPath = resolveFinalRelPath ? resolveFinalRelPath({ detectedPdf }) : localRelPath
    await this.promotePartToFinal(projectDir, partFile, partMetaFile, finalRelPath)
    return {
      bytes: verified.size,
      sha256: verified.sha256,
      resumedFromOffset: appendMode ? resumedFromOffset : 0,
      localRelPath: finalRelPath,
      detectedPdf,
    }
  }

  async promotePartToFinal(projectDir, partFile, partMetaFile, localRelPath) {
    const parts = localRelPath.split('/').filter(Boolean)
    const dirRel = parts.slice(0, -1).join('/')
    const fileName = parts.at(-1)
    const targetDir = await this.ensureSafeDirectory(projectDir, dirRel)
    const finalPath = inside(projectDir, join(targetDir, fileName))
    const existingLstat = await lstat(finalPath).catch(err => (err.code === 'ENOENT' ? null : Promise.reject(err)))
    if (existingLstat?.isSymbolicLink()) {
      throw new Error(`拒绝覆盖符号链接目标：${localRelPath}`)
    }
    await rename(partFile, finalPath)
    await rm(partMetaFile, { force: true }).catch(() => {})
    return finalPath
  }

  async writeInlineVirtualFile(projectDir, localRelPath, content) {
    const parts = localRelPath.split('/').filter(Boolean)
    const dirRel = parts.slice(0, -1).join('/')
    const fileName = parts.at(-1)
    const targetDir = await this.ensureSafeDirectory(projectDir, dirRel)
    const finalPath = inside(projectDir, join(targetDir, fileName))
    const existingLstat = await lstat(finalPath).catch(err => (err.code === 'ENOENT' ? null : Promise.reject(err)))
    if (existingLstat?.isSymbolicLink()) {
      throw new Error(`拒绝覆盖符号链接目标：${localRelPath}`)
    }
    await atomicWriteText(finalPath, content)
    const buf = Buffer.from(content, 'utf8')
    return {
      bytes: buf.byteLength,
      sha256: createHash('sha256').update(buf).digest('hex'),
    }
  }

  /** 在文件传输前原样落盘数据库的 JSON 快照，保留高精度数值和全部候选审核记录。 */
  async backupProjectMemory(projectDir, proj, entries, { content, sha256 }, signal, assertSameAccount) {
    if (typeof content !== 'string' || createHash('sha256').update(content).digest('hex') !== sha256) {
      throw new Error('记忆文件校验失败。')
    }
    let snapshot
    try {
      snapshot = JSON.parse(content)
    } catch {
      throw new Error('记忆文件不是有效的 JSON。')
    }
    if (snapshot?.projectId !== proj.projectId || typeof snapshot.memoryReviewMode !== 'string' ||
        !Array.isArray(snapshot.memories) || !Array.isArray(snapshot.candidates)) {
      throw new Error('云端未返回该项目的完整记忆快照。')
    }

    // 云端允许自定义同名目录和文件。备份让出这些路径，也避开本地已有的非备份文件。
    const occupied = new Set(entries.map(entry => String(entry?.path || '').replace(/\\/g, '/')
      .split('/').filter(Boolean).map(part => sanitizeMigrationSegment(part).toLowerCase()).slice(0, 2).join('/')))
    const dir = await this.ensureSafeDirectory(projectDir, '.jadense')
    let fileName = proj.memoryBackup?.fileName
    if (!fileName || occupied.has(`.jadense/${fileName}`)) {
      for (let suffix = 1; ; suffix++) {
        fileName = suffix === 1 ? 'project-memory.json' : `project-memory-${suffix}.json`
        if (occupied.has(`.jadense/${fileName}`)) continue
        const exists = await lstat(join(dir, fileName)).catch(err => {
          if (err.code !== 'ENOENT') throw err
          return null
        })
        if (!exists) break
      }
    }
    signal.throwIfAborted()
    assertSameAccount()
    await this.writeInlineVirtualFile(projectDir, `.jadense/${fileName}`, content)
    return { fileName, sha256 }
  }

  /**
   * 将项目中 paper/ 分区的文献（含已下载 PDF 原件与无 PDF 纯题录）原位登记至本地文献库（.jadense/papers/）。
   */
  async syncProjectPapersToLocalLibrary(projectDir, projState, manifestPapers = [], signal) {
    if (!this.paperStore || !Array.isArray(manifestPapers) || manifestPapers.length === 0) {
      projState.papersIndexed = true
      return
    }
    for (const paper of manifestPapers) {
      signal?.throwIfAborted()
      const sourceRec = paper.sourceEntryId ? projState.files?.[paper.sourceEntryId] : null
      let absPdfPath = null
      let inPlaceRelPath = null
      if (paper.hasPdf && sourceRec?.localRelPath && sourceRec.status === 'completed') {
        const candidateAbs = join(projectDir, ...sourceRec.localRelPath.split('/'))
        const existsFile = await stat(candidateAbs).then(s => s.isFile(), () => false)
        if (existsFile) {
          absPdfPath = candidateAbs
          inPlaceRelPath = sourceRec.localRelPath
        }
      }

      // 若云端收藏无 PDF 原件且虚拟目录未单独生成 metadata .md 条目，在 paper/ 下补写可读题录说明
      if (!paper.hasPdf && !paper.metadataEntryId) {
        const fallbackMdName = `${sanitizeMigrationSegment(paper.title || 'paper', 'paper')}.md`
        const paperDir = await this.ensureSafeDirectory(projectDir, 'paper')
        const fallbackMdPath = inside(projectDir, join(paperDir, fallbackMdName))
        const alreadyExists = await stat(fallbackMdPath).then(() => true, () => false)
        if (!alreadyExists) {
          await atomicWriteText(fallbackMdPath, buildFallbackPaperMarkdown(paper))
        }
      }

      await this.paperStore.upsertPaper({
        scope: 'project',
        projectPath: projectDir,
        candidate: {
          title: paper.title,
          authors: paper.authors?.length ? paper.authors : ['未知作者'],
          year: paper.year,
          venue: paper.venue || '',
          abstract: paper.abstract || '',
          doi: paper.doi || '',
          arxiv: paper.arxiv || '',
          identifiers: paper.identifiers || {},
          sourceUrl: paper.sourceUrl || '',
          tags: paper.tags || [],
          notes: paper.notes || '',
        },
        pdfSourcePath: absPdfPath,
        pdfFilename: paper.originalFilename || (inPlaceRelPath ? basename(inPlaceRelPath) : null),
        inPlaceRelPath,
      })
    }
      projState.papersIndexed = !manifestPapers.some(p => {
        if (!p.hasPdf || !p.sourceEntryId) return false
        const rec = projState.files?.[p.sourceEntryId]
        return rec && rec.status !== 'completed' && rec.status !== 'skipped_no_pdf'
      })
    this.ctx?.emit?.('system-prompt/change')
  }

  /**
   * 执行后台项目迁移主循环（支持全量开始、断点续传、仅重试失败项及指定单项目重试）。
   */
  async executeMigrationLoop(
    { onlyProjectId = null, onlyProjectIds = null, retryFailedOnly = false, skipCompletedProjects = false } = {},
    controller,
    runRef,
  ) {
    const signal = controller.signal
    const initialConnVersion = this.account?.connectionVersion
    const initialUserId = this.account?.session?.user?.id
    const selectedSet = Array.isArray(onlyProjectIds) && onlyProjectIds.length > 0
      ? new Set(onlyProjectIds)
      : null

    const assertSameAccount = () => {
      if (
        this.account?.connectionVersion !== initialConnVersion ||
        this.account?.session?.user?.id !== initialUserId
      ) {
        throw Object.assign(new Error('账号连接已变更，迁移已自动暂停并保存当前进度。'), { code: 'CONNECTION_CHANGED' })
      }
    }

    try {
      runRef.phase = 'syncing_catalog'
      await this.refreshCloudCatalog(signal)
      await this.reconcileStateWithDisk(this.activeRootDir, this.state)

      const targetProjectIds = this.state.projectsOrder.filter(id => {
        if (onlyProjectId && id !== onlyProjectId) return false
        if (selectedSet && !selectedSet.has(id)) return false
        const p = this.state.projects[id]
        if (!p) return false
        if (p.cloudStatus === 'archived' && !this.state.includeArchived && !onlyProjectId && !selectedSet) {
          p.status = 'skipped_archived'
          return false
        }
        if (retryFailedOnly && p.status !== 'partial_failed' && !p.lastError) {
          return false
        }
        if (skipCompletedProjects && !onlyProjectId && !selectedSet && p.status === 'completed') {
          return false
        }
        return true
      })

      runRef.targetProjectCount = targetProjectIds.length

      for (let projIdx = 0; projIdx < targetProjectIds.length; projIdx++) {
        const projectId = targetProjectIds[projIdx]
        signal.throwIfAborted()
        assertSameAccount()

        const projState = this.state.projects[projectId]
        projState.status = 'running'
        projState.lastError = null
        projState.updatedAt = new Date().toISOString()
        runRef.phase = 'preparing_workspace'
        runRef.activeProjectIndex = projIdx + 1
        runRef.activeProjectId = projectId
        runRef.activeProjectName = projState.name
        runRef.currentItem = { projectId, projectName: projState.name, filePath: null }
        await this.enqueueSaveState()

        try {
          // 1. 在总目录下创建当前项目独立文件夹，并自动创建为原生 DSH 项目
          if (!projState.localFolderName) {
            projState.localFolderName = await this.allocateProjectFolderName(
              this.activeRootDir,
              this.state,
              projectId,
              projState.name,
            )
          }
          const projectDir = await this.ensureSafeDirectory(this.activeRootDir, projState.localFolderName)
          const wsResult = await this.ensureDshWorkspace(projectDir, projState.name)
          if (wsResult.id) {
            projState.dshWorkspaceId = wsResult.id
            projState.dshWorkspaceTitle = wsResult.title
          }

          // 独立读取记忆和文件清单，任一侧暂不可用时仍然保存另一侧可取得的数据。
          runRef.phase = 'backing_up_memory'
          const [memoryResult, manifestResult] = await Promise.allSettled([
            this.fetchCloudJson({ action: 'memory-backup', projectId }, signal, [...MIGRATION_SCOPES, 'project-memory:read']),
            this.fetchCloudJson({ action: 'manifest', projectId }, signal),
          ])
          signal.throwIfAborted()
          assertSameAccount()
          const manifest = manifestResult.status === 'fulfilled' ? manifestResult.value : null
          const cloudDirs = Array.isArray(manifest?.directories) ? manifest.directories : []
          const cloudFiles = Array.isArray(manifest?.files) ? manifest.files : []
          const manifestPapers = Array.isArray(manifest?.papers) ? manifest.papers : []
          if (manifestResult.status === 'rejected') projState.manifestLoaded = false
          try {
            if (memoryResult.status === 'rejected') throw memoryResult.reason
            projState.memoryBackup = await this.backupProjectMemory(
              projectDir, projState, [...cloudDirs, ...cloudFiles], memoryResult.value, signal, assertSameAccount,
            )
            projState.memoryBackupError = null
          } catch (err) {
            signal.throwIfAborted()
            assertSameAccount()
            if (err?.name === 'AbortError' || err?.code === 'CONNECTION_CHANGED') throw err
            projState.memoryBackupError = `项目记忆备份失败：${err.message || '请重试'}`
          }
          await this.enqueueSaveState(projState)
          if (manifestResult.status === 'rejected') throw manifestResult.reason

          // 3. 按虚拟文件空间预先构建全部目录（含空嵌套目录）
          const dirPaths = cloudDirs.map(d => String(d?.path || '').replace(/\/+$/, '')).filter(Boolean)
          projState.directories = dirPaths
          for (const dirRel of dirPaths) {
            signal.throwIfAborted()
            await this.ensureSafeDirectory(projectDir, dirRel)
          }

          // 4. 合并文件状态表（保留已完成且版本一致的文件检查点，避免重复下载）
          const paperBySourceEntryId = new Map()
          for (const paper of manifestPapers) {
            if (paper?.sourceEntryId) {
              paperBySourceEntryId.set(paper.sourceEntryId, paper)
            }
          }

          const seenEntryIds = new Set()
          for (const entry of cloudFiles) {
            if (!entry?.id) continue
            seenEntryIds.add(entry.id)
            const prevFile = projState.files[entry.id]
            const paperInfo = paperBySourceEntryId.get(entry.id) || null
            const requiredExt = inferEntryRequiredExt(entry, paperInfo)
            let localRelPath = this.allocateEntryLocalRelPath(projState, entry, requiredExt)
            const sameVersion = prevFile && prevFile.sourceVersion === (entry.sourceVersion ?? null)

            let nextStatus = 'pending'
            let transferredBytes = 0
            if (entry.sourceKind === 'favorite_item' && entry.representation !== 'metadata' && !entry.available) {
              nextStatus = 'skipped_no_pdf'
            } else if (prevFile?.status === 'completed' && sameVersion) {
              const absLocal = join(projectDir, ...localRelPath.split('/'))
              const st = await stat(absLocal).catch(() => null)
              if (st?.isFile() && (entry.sizeBytes == null || st.size === Number(entry.sizeBytes))) {
                nextStatus = 'completed'
                transferredBytes = st.size
              } else if (prevFile.localRelPath && prevFile.localRelPath !== localRelPath) {
                // 历史无后缀 PDF：优先认领用户已手动补齐 .pdf 后缀的文件；若仍为旧无后缀文件则原地补齐 .pdf 避免重下
                const renamedMatch = await this.findMatchingLocalPdfCandidate(projectDir, projState, prevFile, {
                  extraCandidates: [localRelPath],
                  expectedBytesOverride: entry.sizeBytes != null ? Number(entry.sizeBytes) : prevFile.expectedBytes,
                })
                if (renamedMatch) {
                  const prevRelPath = prevFile.localRelPath
                  localRelPath = renamedMatch.relPath
                  nextStatus = 'completed'
                  transferredBytes = renamedMatch.size
                  await this.relinkPaperInStore(projectDir, prevRelPath, localRelPath)
                } else {
                  const prevAbs = inside(projectDir, join(projectDir, ...prevFile.localRelPath.split('/')))
                  const prevLstat = await lstat(prevAbs).catch(() => null)
                  const targetExists = await lstat(absLocal).then(() => true, () => false)
                  const expectedSize = entry.sizeBytes != null ? Number(entry.sizeBytes) : prevFile.expectedBytes
                  if (
                    !targetExists &&
                    prevLstat?.isFile() &&
                    !prevLstat.isSymbolicLink() &&
                    (expectedSize == null || prevLstat.size === Number(expectedSize))
                  ) {
                    const targetParts = localRelPath.split('/').filter(Boolean)
                    await this.ensureSafeDirectory(projectDir, targetParts.slice(0, -1).join('/'))
                    await rename(prevAbs, absLocal)
                    nextStatus = 'completed'
                    transferredBytes = prevLstat.size
                    await this.relinkPaperInStore(projectDir, prevFile.localRelPath, localRelPath)
                  }
                }
              }
            } else if (sameVersion && prevFile?.transferredBytes > 0) {
              transferredBytes = prevFile.transferredBytes
            }

            const resolvedMimeType =
              requiredExt === '.pdf' && isGenericBinaryMime(entry.mimeType)
                ? 'application/pdf'
                : isPdfMimeType(prevFile?.mimeType) && isGenericBinaryMime(entry.mimeType)
                  ? prevFile.mimeType
                  : (entry.mimeType || prevFile?.mimeType || 'application/octet-stream')

            projState.files[entry.id] = {
              entryId: entry.id,
              cloudPath: entry.path,
              localRelPath,
              zone: entry.zone || 'upload',
              sourceKind: entry.sourceKind,
              representation: entry.representation || 'source',
              sourceId: entry.sourceId,
              sourceVersion: entry.sourceVersion ?? null,
              mimeType: resolvedMimeType,
              expectedBytes: entry.sizeBytes != null ? Number(entry.sizeBytes) : (prevFile?.expectedBytes ?? null),
              expectedSha256: prevFile?.expectedSha256 ?? null,
              transferredBytes,
              status: nextStatus,
              lastError: nextStatus === 'completed' ? null : (prevFile?.lastError ?? null),
              updatedAt: new Date().toISOString(),
            }
          }
          // 移除云端已删除且本地尚未完成的旧条目记录（已完成本地文件原位保留不删除）
          for (const [eid, rec] of Object.entries(projState.files)) {
            if (!seenEntryIds.has(eid) && rec.status !== 'completed') {
              delete projState.files[eid]
            }
          }
          projState.manifestLoaded = true
          await this.enqueueSaveState(projState)

          // 5. 并发受控执行待迁移文件传输（支持逐文件保存状态与 HTTP Range 分片续传）
          const pendingRecords = Object.values(projState.files).filter(
            f => f.status === 'pending' || f.status === 'failed',
          )

          let cursor = 0
          const workerCount = Math.min(this.fileConcurrency, Math.max(1, pendingRecords.length))
          const runWorker = async () => {
            while (cursor < pendingRecords.length) {
              signal.throwIfAborted()
              assertSameAccount()
              const fileRec = pendingRecords[cursor++]
              if (!fileRec) break

              fileRec.status = 'downloading'
              fileRec.lastError = null
              fileRec.updatedAt = new Date().toISOString()
              const activeTrack = {
                entryId: fileRec.entryId,
                projectId,
                projectName: projState.name,
                path: fileRec.localRelPath,
                zone: fileRec.zone || 'upload',
                transferredBytes: Number(fileRec.transferredBytes) || 0,
                expectedBytes: fileRec.expectedBytes != null ? Number(fileRec.expectedBytes) : null,
                resumedFromOffset: 0,
                countedResume: false,
                startedAtMs: Date.now(),
              }
              runRef.activeTransfers?.set(fileRec.entryId, activeTrack)
              runRef.currentItem = {
                projectId,
                projectName: projState.name,
                filePath: fileRec.localRelPath,
              }

              try {
                const source = await this.fetchCloudJson(
                  { action: 'file-source', projectId, entryId: fileRec.entryId },
                  signal,
                )
                if (source.kind === 'unavailable') {
                  fileRec.status = 'skipped_no_pdf'
                  fileRec.lastError = null
                } else if (source.kind === 'inline') {
                  const written = await this.writeInlineVirtualFile(
                    projectDir,
                    fileRec.localRelPath,
                    String(source.content ?? ''),
                  )
                  fileRec.expectedBytes = written.bytes
                  fileRec.expectedSha256 = written.sha256
                  fileRec.transferredBytes = written.bytes
                  fileRec.sourceVersion = source.sourceVersion ?? fileRec.sourceVersion
                  fileRec.status = 'completed'
                  fileRec.lastError = null
                  recordRunBytes(runRef, written.bytes)
                } else if (source.kind === 'signed_url' && source.url) {
                  const sourceIndicatesPdf =
                    isPdfMimeType(source.mimeType) ||
                    String(source.filename || '').trim().toLowerCase().endsWith('.pdf')
                  if (sourceIndicatesPdf && !fileRec.localRelPath.toLowerCase().endsWith('.pdf')) {
                    const nextRel = this.allocateEntryLocalRelPath(
                      projState,
                      { id: fileRec.entryId, path: fileRec.cloudPath, name: source.filename || basename(fileRec.cloudPath) },
                      '.pdf',
                    )
                    fileRec.localRelPath = nextRel
                    activeTrack.path = nextRel
                    fileRec.mimeType = 'application/pdf'
                  }
                  if (source.bytes != null) {
                    fileRec.expectedBytes = Number(source.bytes)
                    activeTrack.expectedBytes = Number(source.bytes)
                  }
                  if (source.sha256) fileRec.expectedSha256 = source.sha256
                  fileRec.sourceVersion = source.sourceVersion ?? fileRec.sourceVersion

                  // 若本地已存在与云端 SHA-256 及字节数完全一致的 .pdf 文件（如旧状态回退为 pending 后用户已手动补后缀），直接认领免重下
                  const existingVerifiedPdf = source.sha256
                    ? await this.findMatchingLocalPdfCandidate(projectDir, projState, fileRec, {
                        requireSha256: true,
                        extraCandidates: fileRec.localRelPath.toLowerCase().endsWith('.pdf') ? [fileRec.localRelPath] : [],
                        expectedBytesOverride: source.bytes ?? fileRec.expectedBytes,
                        expectedSha256Override: source.sha256,
                      })
                    : null

                  if (existingVerifiedPdf) {
                    const prevRelPath = fileRec.localRelPath
                    fileRec.localRelPath = existingVerifiedPdf.relPath
                    activeTrack.path = existingVerifiedPdf.relPath
                    fileRec.transferredBytes = existingVerifiedPdf.size
                    fileRec.expectedBytes = existingVerifiedPdf.size
                    fileRec.expectedSha256 = existingVerifiedPdf.sha256
                    if (existingVerifiedPdf.isPdfHeader && isGenericBinaryMime(fileRec.mimeType)) {
                      fileRec.mimeType = 'application/pdf'
                    }
                    fileRec.status = 'completed'
                    fileRec.lastError = null
                    const safePartKey = sanitizeMigrationSegment(fileRec.entryId, 'entry')
                    await rm(join(projectDir, PART_SUBDIR_REL, `${safePartKey}.part`), { force: true }).catch(() => {})
                    await rm(join(projectDir, PART_SUBDIR_REL, `${safePartKey}.part.json`), { force: true }).catch(() => {})
                    await this.relinkPaperInStore(projectDir, prevRelPath, existingVerifiedPdf.relPath)
                  } else {
                    const dl = await this.downloadBinaryWithRangeResume({
                      projectDir,
                      entryId: fileRec.entryId,
                      localRelPath: fileRec.localRelPath,
                      source,
                      signal,
                      resolveFinalRelPath: ({ detectedPdf }) => {
                        if (detectedPdf && !fileRec.localRelPath.toLowerCase().endsWith('.pdf')) {
                          const nextRel = this.allocateEntryLocalRelPath(
                            projState,
                            { id: fileRec.entryId, path: fileRec.cloudPath, name: source.filename || basename(fileRec.cloudPath) },
                            '.pdf',
                          )
                          fileRec.localRelPath = nextRel
                          activeTrack.path = nextRel
                          fileRec.mimeType = 'application/pdf'
                        }
                        return fileRec.localRelPath
                      },
                      onProgress: (bytesNow, meta) => {
                        fileRec.transferredBytes = bytesNow
                        activeTrack.transferredBytes = bytesNow
                        if (meta?.resumedFromOffset > 0 && !activeTrack.countedResume) {
                          activeTrack.resumedFromOffset = meta.resumedFromOffset
                          activeTrack.countedResume = true
                          runRef.resumedFilesCount = (runRef.resumedFilesCount || 0) + 1
                        }
                        if (meta?.deltaBytes > 0) {
                          recordRunBytes(runRef, meta.deltaBytes)
                        }
                      },
                    })
                    fileRec.transferredBytes = dl.bytes
                    fileRec.expectedBytes = dl.bytes
                    fileRec.expectedSha256 = dl.sha256
                    if (dl.detectedPdf && isGenericBinaryMime(fileRec.mimeType)) {
                      fileRec.mimeType = 'application/pdf'
                    }
                    fileRec.status = 'completed'
                    fileRec.lastError = null
                  }
                } else {
                  throw new Error('未知云端文件源响应格式。')
                }
              } catch (fileErr) {
                if (signal.aborted || fileErr?.name === 'AbortError' || fileErr?.code === 'CONNECTION_CHANGED') {
                  fileRec.status = 'pending'
                  throw fileErr
                }
                fileRec.status = 'failed'
                fileRec.lastError = fileErr?.message || '文件传输失败'
              } finally {
                runRef.activeTransfers?.delete(fileRec.entryId)
                const nextActive = runRef.activeTransfers?.values().next().value
                runRef.currentItem = nextActive
                  ? { projectId: nextActive.projectId, projectName: nextActive.projectName, filePath: nextActive.path }
                  : { projectId, projectName: projState.name, filePath: null }
                fileRec.updatedAt = new Date().toISOString()
                await this.enqueueSaveState(projState)
              }
            }
          }

          if (pendingRecords.length > 0) {
            runRef.phase = 'transferring_files'
            await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
          }

          // 6. 将 paper/ 分区文献原位登记进本地结构化文献库（.jadense/papers/）
          runRef.phase = 'indexing_papers'
          runRef.currentItem = { projectId, projectName: projState.name, filePath: null }
          await this.syncProjectPapersToLocalLibrary(projectDir, projState, manifestPapers, signal)

          this.recomputeProjectStatus(projState, {
            dirExists: true,
            registrySupported: Boolean(getSvc(this.ctx, 'workspaceRegistry')),
          })
          projState.updatedAt = new Date().toISOString()
          await this.enqueueSaveState(projState)
        } catch (projErr) {
          if (signal.aborted || projErr?.name === 'AbortError' || projErr?.code === 'CONNECTION_CHANGED') {
            projState.status = 'paused'
            projState.updatedAt = new Date().toISOString()
            await this.enqueueSaveState(projState)
            throw projErr
          }
          projState.status = 'partial_failed'
          projState.lastError = projErr?.message || '项目迁移未完成'
          projState.updatedAt = new Date().toISOString()
          await this.enqueueSaveState(projState)
        }
      }
    } catch (err) {
      if (signal.aborted || runRef.pauseRequested || err?.name === 'AbortError' || err?.code === 'CONNECTION_CHANGED') {
        if (this.state) {
          this.state.status = 'paused'
          this.state.lastError = err?.code === 'CONNECTION_CHANGED' ? err.message : null
        }
      } else if (this.state) {
        this.state.status = 'partial_failed'
        this.state.lastError = err?.message || '迁移过程中发生错误'
      }
    } finally {
      if (this.activeRun === runRef) {
        this.activeRun = null
      }
      if (this.state) {
        this.recomputeOverallStatus(this.state)
        await this.enqueueSaveState()
      }
    }
  }

  buildPublicView(extra = {}) {
    const picker = this.pickerCapability()
    if (!this.activeRootDir || !this.state) {
      return {
        rootDir: null,
        stateFilePath: null,
        canPickNative: picker?.kind === 'native',
        canBrowseHost: picker?.kind === 'browse',
        includeArchived: Boolean(this.profileState?.includeArchived),
        recentRoots: this.profileState?.recentRoots || [],
        running: false,
        status: 'idle',
        lastError: null,
        updatedAt: null,
        currentItem: null,
        summary: {
          totalProjects: 0,
          completedProjects: 0,
          failedProjects: 0,
          skippedArchivedProjects: 0,
          totalFiles: 0,
          completedFiles: 0,
          failedFiles: 0,
          transferredBytes: 0,
          expectedBytes: 0,
        },
        projects: [],
        ...extra,
      }
    }

    let totalProjects = 0
    let completedProjects = 0
    let failedProjects = 0
    let skippedArchivedProjects = 0
    let totalFiles = 0
    let completedFiles = 0
    let failedFiles = 0
    let transferredBytes = 0
    let expectedBytes = 0

    const projects = this.state.projectsOrder
      .map(id => this.state.projects[id])
      .filter(Boolean)
      .map(p => {
        if (p.status === 'skipped_archived') {
          skippedArchivedProjects++
        } else {
          totalProjects++
          if (p.status === 'completed') completedProjects++
          if (p.status === 'partial_failed') failedProjects++
        }

        const fileRows = Object.values(p.files || {})
        let pTotalFiles = 0
        let pCompletedFiles = 0
        let pFailedFiles = 0
        let pInFlightFiles = 0
        let pTransferred = 0
        let pExpected = 0
        const zoneCounts = {}
        const failedItems = []

        for (const f of fileRows) {
          if (f.status === 'skipped_no_pdf') continue
          pTotalFiles++
          const zoneKey = f.zone || 'upload'
          zoneCounts[zoneKey] = (zoneCounts[zoneKey] || 0) + 1
          if (f.status === 'completed') pCompletedFiles++
          if (f.status === 'downloading') pInFlightFiles++
          if (f.status === 'failed') {
            pFailedFiles++
            failedItems.push({
              entryId: f.entryId,
              path: f.localRelPath || f.cloudPath,
              error: f.lastError || '传输失败',
            })
          }
          const tBytes = Number(f.transferredBytes) || 0
          const eBytes = f.expectedBytes != null ? Math.max(tBytes, Number(f.expectedBytes) || 0) : tBytes
          pTransferred += tBytes
          pExpected += eBytes
        }

        if (p.status !== 'skipped_archived') {
          totalFiles += pTotalFiles
          completedFiles += pCompletedFiles
          failedFiles += pFailedFiles
          transferredBytes += pTransferred
          expectedBytes += pExpected
        }

        return {
          projectId: p.projectId,
          name: p.name,
          description: p.description,
          cloudStatus: p.cloudStatus,
          localFolderName: p.localFolderName,
          localProjectPath: p.localFolderName ? join(this.activeRootDir, p.localFolderName) : null,
          dshWorkspaceId: p.dshWorkspaceId,
          dshWorkspaceTitle: p.dshWorkspaceTitle,
          status: p.status,
          manifestLoaded: Boolean(p.manifestLoaded),
          papersIndexed: Boolean(p.papersIndexed),
          memoryBackupPath: p.memoryBackup?.sha256 ? `.jadense/${p.memoryBackup.fileName}` : null,
          lastError: p.lastError,
          updatedAt: p.updatedAt,
          dirCount: Array.isArray(p.directories) ? p.directories.length : 0,
          zoneCounts,
          inFlightCount: pInFlightFiles,
          hasPartialCheckpoint: p.status !== 'completed' && (pCompletedFiles > 0 || pTransferred > 0),
          totalFiles: pTotalFiles,
          completedFiles: pCompletedFiles,
          failedFiles: pFailedFiles,
          transferredBytes: pTransferred,
          expectedBytes: pExpected,
          failedItems: failedItems.slice(0, 20),
        }
      })

    const run = this.activeRun
    let runtime = null
    if (run) {
      const nowMs = Date.now()
      const elapsedMs = Math.max(0, nowMs - (run.startedAtMs || nowMs))
      const speedBytesPerSec = computeSmoothedSpeed(run, nowMs)
      const remainingBytes = Math.max(0, expectedBytes - transferredBytes)
      const etaSeconds = speedBytesPerSec > 0 && remainingBytes > 0
        ? Math.max(1, Math.ceil(remainingBytes / speedBytesPerSec))
        : null
      const activeTransfers = [...(run.activeTransfers?.values() || [])].map(item => {
        const exp = item.expectedBytes != null && item.expectedBytes > 0 ? item.expectedBytes : null
        const pct = exp ? Math.min(100, Math.round((item.transferredBytes / exp) * 100)) : null
        return {
          entryId: item.entryId,
          projectId: item.projectId,
          projectName: item.projectName,
          path: item.path,
          zone: item.zone,
          transferredBytes: item.transferredBytes,
          expectedBytes: exp,
          resumedFromOffset: item.resumedFromOffset || 0,
          percent: pct,
        }
      })
      runtime = {
        startedAt: run.startedAt,
        elapsedMs,
        phase: run.phase || 'transferring_files',
        phaseLabel: PHASE_LABELS[run.phase] || PHASE_LABELS.transferring_files,
        activeProjectIndex: run.activeProjectIndex || 0,
        targetProjectCount: run.targetProjectCount || totalProjects,
        activeProjectId: run.activeProjectId || null,
        activeProjectName: run.activeProjectName || null,
        sessionDeltaBytes: run.sessionDeltaBytes || 0,
        speedBytesPerSec,
        etaSeconds,
        resumedFilesCount: run.resumedFilesCount || 0,
        activeTransfers,
      }
    }

    return {
      rootDir: this.activeRootDir,
      stateFilePath: this.rootStateFilePath(this.activeRootDir),
      canPickNative: picker?.kind === 'native',
      canBrowseHost: picker?.kind === 'browse',
      includeArchived: Boolean(this.state.includeArchived),
      recentRoots: this.profileState?.recentRoots || [],
      running: Boolean(this.activeRun),
      status: this.activeRun ? 'running' : this.state.status,
      lastError: this.state.lastError,
      updatedAt: this.state.updatedAt,
      currentItem: this.activeRun?.currentItem || null,
      runtime,
      summary: {
        totalProjects,
        completedProjects,
        failedProjects,
        skippedArchivedProjects,
        totalFiles,
        completedFiles,
        failedFiles,
        transferredBytes,
        expectedBytes,
      },
      projects,
      ...extra,
    }
  }

  /**
   * 统一处理来自客户端的 projectMigration RPC 请求；严格拒绝模型工具侧（exec）直接调用。
   */
  async handle(input = {}, _session = null, signal = undefined, exec = null) {
    if (exec) {
      throw new Error('为保护本地目录安全，云端项目迁移仅允许由用户在界面中发起。')
    }
    await this.ensureProfileState()
    const action = input.action || 'getState'

    if (action === 'getState') {
      await this.ensureActiveStateLoaded()
      return this.buildPublicView()
    }

    if (action === 'pickRoot') {
      if (this.activeRun) throw new Error('正在执行迁移，请先暂停后再切换总目录。')
      const picker = this.pickerCapability()
      if (picker?.kind !== 'native') {
        throw new Error('当前宿主不支持系统原生文件夹窗口，请使用目录浏览或直接填写本地路径。')
      }
      const picked = await picker.pick(signal ?? new AbortController().signal)
      if (!picked) return null
      const realRoot = await this.validateAndPrepareRootDir(picked)
      await this.loadStateFromRoot(realRoot, { fallbackEmpty: true })
      await this.enqueueSaveState()
      if (this.account?.session) {
        await this.refreshCloudCatalog(signal).catch(() => {})
      }
      return this.buildPublicView()
    }

    if (action === 'browseDirs') {
      const picker = this.pickerCapability()
      if (picker?.kind === 'browse') {
        return picker.list(input.path || undefined, signal ?? new AbortController().signal)
      }
      const startPath = input.path && isAbsolute(input.path)
        ? await realpath(input.path)
        : (this.activeRootDir || this.dshHome)
      const entries = (await readdir(startPath, { withFileTypes: true }))
        .filter(d => d.isDirectory())
        .map(d => ({
          name: d.name,
          path: join(startPath, d.name),
          hidden: d.name.startsWith('.'),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      return {
        path: startPath,
        home: this.dshHome,
        crumbs: buildPathCrumbs(startPath),
        entries,
        truncated: false,
      }
    }

    if (action === 'createDir') {
      if (!input.path || !isAbsolute(input.path) || !input.name) {
        throw new Error('请提供父目录路径与新建文件夹名称。')
      }
      const parentReal = await realpath(input.path)
      const safeName = sanitizeMigrationSegment(input.name, '')
      if (!safeName) throw new Error('无效的文件夹名称。')
      const createdPath = inside(parentReal, join(parentReal, safeName))
      await mkdir(createdPath, { recursive: true })
      return { path: await realpath(createdPath) }
    }

    if (action === 'setRoot') {
      if (this.activeRun) throw new Error('正在执行迁移，请先暂停后再修改总目录。')
      const realRoot = await this.validateAndPrepareRootDir(input.rootDir)
      await this.loadStateFromRoot(realRoot, { fallbackEmpty: true })
      if (typeof input.includeArchived === 'boolean') {
        this.state.includeArchived = input.includeArchived
      }
      await this.enqueueSaveState()
      if (input.previewCloud !== false && this.account?.session) {
        await this.refreshCloudCatalog(signal).catch(err => {
          this.state.lastError = err.message
        })
      }
      return this.buildPublicView()
    }

    if (action === 'setOptions') {
      if (this.activeRun) throw new Error('请先暂停迁移后再修改迁移范围设置。')
      await this.ensureActiveStateLoaded()
      if (typeof input.includeArchived === 'boolean') {
        const prof = await this.ensureProfileState()
        prof.includeArchived = input.includeArchived
        await this.saveProfileState()
        if (this.state) {
          this.state.includeArchived = input.includeArchived
          for (const p of Object.values(this.state.projects)) {
            if (p.cloudStatus === 'archived') {
              p.status = input.includeArchived ? 'pending' : 'skipped_archived'
              if (input.includeArchived) this.recomputeProjectStatus(p)
            }
          }
          this.recomputeOverallStatus(this.state)
          await this.enqueueSaveState()
        }
      }
      return this.buildPublicView()
    }

    if (action === 'previewCloud') {
      if (this.activeRun) return this.buildPublicView()
      await this.ensureActiveStateLoaded()
      return this.refreshCloudCatalog(signal)
    }

    if (action === 'loadState') {
      if (this.activeRun) throw new Error('正在执行迁移，请先暂停后再读取状态。')
      if (input.stateFilePath && isAbsolute(input.stateFilePath)) {
        const rawText = await readFile(await realpath(input.stateFilePath), 'utf8')
        const parsed = JSON.parse(rawText)
        const targetRoot = await this.validateAndPrepareRootDir(input.rootDir || parsed?.rootDir || this.activeRootDir)
        const normalized = normalizeRootState(parsed, targetRoot)
        await this.reconcileStateWithDisk(targetRoot, normalized)
        this.activeRootDir = targetRoot
        this.state = normalized
        await this.enqueueSaveState()
        return this.buildPublicView({ loadedFrom: input.stateFilePath })
      }
      const targetRoot = await this.validateAndPrepareRootDir(input.rootDir || this.activeRootDir)
      await this.loadStateFromRoot(targetRoot, { fallbackEmpty: false })
      await this.enqueueSaveState()
      return this.buildPublicView({ loadedFrom: this.rootStateFilePath(targetRoot) })
    }

    if (action === 'importState') {
      if (this.activeRun) throw new Error('正在执行迁移，请先暂停后再导入状态。')
      const parsed = typeof input.jsonText === 'string'
        ? JSON.parse(input.jsonText)
        : input.stateObject
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('提供的迁移状态内容无效。')
      }
      const targetRoot = await this.validateAndPrepareRootDir(input.rootDir || parsed.rootDir || this.activeRootDir)
      const normalized = normalizeRootState(parsed, targetRoot)
      await this.reconcileStateWithDisk(targetRoot, normalized)
      this.activeRootDir = targetRoot
      this.state = normalized
      await this.enqueueSaveState()
      return this.buildPublicView()
    }

    if (action === 'saveState') {
      await this.ensureActiveStateLoaded()
      if (!this.activeRootDir || !this.state) {
        throw new Error('当前没有可保存的迁移状态，请先选择总目录。')
      }
      await this.enqueueSaveState()
      if (input.exportPath && isAbsolute(input.exportPath)) {
        await atomicWriteJson(resolve(input.exportPath), this.state)
      }
      return this.buildPublicView({
        savedStatePath: input.exportPath ? resolve(input.exportPath) : this.rootStateFilePath(this.activeRootDir),
        stateJson: input.includeJson ? JSON.stringify(this.state, null, 2) : undefined,
      })
    }

    if (action === 'start' || action === 'resume' || action === 'retryFailed') {
      if (this.activeRun) {
        return this.buildPublicView()
      }
      if (input.rootDir) {
        const realRoot = await this.validateAndPrepareRootDir(input.rootDir)
        if (!this.activeRootDir || resolve(this.activeRootDir).toLowerCase() !== resolve(realRoot).toLowerCase()) {
          await this.loadStateFromRoot(realRoot, { fallbackEmpty: true })
        }
      } else {
        await this.ensureActiveStateLoaded()
      }
      if (!this.activeRootDir || !this.state) {
        throw new Error('请先选择本地迁移总目录。')
      }
      if (typeof input.includeArchived === 'boolean') {
        this.state.includeArchived = input.includeArchived
      }
      await this.account.ensureSession(MIGRATION_SCOPES)

      const controller = new AbortController()
      const startedAtMs = Date.now()
      const runRef = {
        controller,
        pauseRequested: false,
        startedAtMs,
        startedAt: new Date(startedAtMs).toISOString(),
        phase: 'syncing_catalog',
        activeProjectIndex: 0,
        targetProjectCount: 0,
        activeProjectId: null,
        activeProjectName: null,
        sessionDeltaBytes: 0,
        resumedFilesCount: 0,
        speedSamples: [{ t: startedAtMs, bytes: 0 }],
        activeTransfers: new Map(),
        currentItem: null,
        promise: null,
      }
      this.activeRun = runRef
      this.state.status = 'running'
      this.state.lastError = null
      const onlyProjectIds = Array.isArray(input.projectIds)
        ? input.projectIds.filter(id => typeof id === 'string' && id.trim())
        : null
      runRef.promise = this.executeMigrationLoop(
        {
          onlyProjectId: input.projectId || null,
          onlyProjectIds: onlyProjectIds?.length ? onlyProjectIds : null,
          retryFailedOnly: action === 'retryFailed',
          skipCompletedProjects: action === 'resume',
        },
        controller,
        runRef,
      )
      if (input.wait === true) {
        await runRef.promise
      }
      return this.buildPublicView()
    }

    if (action === 'pause') {
      if (this.activeRun) {
        const current = this.activeRun
        current.pauseRequested = true
        current.controller.abort()
        if (input.wait !== false) {
          await current.promise.catch(() => {})
        }
      } else if (this.state) {
        await this.enqueueSaveState()
      }
      return this.buildPublicView()
    }

    throw new Error('未知项目迁移操作。')
  }
}
