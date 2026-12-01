// 论文「结构化数据 + 原件」双层本地存储引擎：
// 支持全局个人文献库（$DSH_HOME/jadense/library）与本地科研项目文献库（<project>/papers + .jadense/papers），
// 维护五层结构（meta.json / outline.json / fulltext.md / annotations.jsonl / notes.md）与可读总索引 INDEX.md，
// 集成多源题录富化（Crossref / OpenAlex / arXiv / doi.org CSL-JSON 内容协商 + 高置信度标题交叉核验）与已有条目重识别。
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, link, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  cleanScholarlyAbstract,
  cleanScholarlyTitle,
  exportBibliography,
  extractDoisFromText,
  formatShortPaperTitle,
  generateCiteKey,
  isPlaceholderCiteKey,
  normalizeArxivId,
  normalizeAuthorNames,
  normalizeDoi,
  parseBibliographyText,
  parseCslJson,
} from './bibtex.js'
import { buildCitationUrl, mergeNormalizedRects } from './citation-protocol.js'
import { extractPdfStructure } from './pdf-parser.js'
import { countWorkspacePapers, getSvc, resolveSessionWorkspace } from './research-mode.js'

const READING_STATUSES = new Set(['unread', 'reading', 'read', 'core'])
const ANNOTATION_COLORS = new Set(['jade', 'amber', 'blue', 'rose'])

function inside(root, target) {
  const rel = relative(root, target)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
    throw new Error('论文文件路径超出允许的本地库目录边界。')
  }
  return target
}

function toPosix(relPath) {
  return String(relPath || '').split(sep).join('/')
}

function sanitizeFilename(raw, fallback = 'paper.pdf') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 140)
  if (!cleaned || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(cleaned)) return fallback
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`
}

async function atomicWriteText(filePath, content) {
  await mkdir(dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(temp, content, 'utf8')
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}

async function atomicWriteJson(filePath, data) {
  await atomicWriteText(filePath, JSON.stringify(data, null, 2) + '\n')
}

async function computeFileDigest(filePath) {
  const bytes = await readFile(filePath)
  return {
    bytes,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}

/**
 * 按攻玉学术领域模型优先级计算稳定去重键：cnki -> arxiv -> doi -> pmid -> sha256；纯手工条目允许为空。
 */
export function computeIdentityKey(identifiers = {}, fileSha256 = '') {
  const cnki = String(identifiers.cnki || '').trim().toUpperCase()
  if (cnki) return `cnki:${cnki}`
  const arxiv = normalizeArxivId(identifiers.arxiv)
  if (arxiv) return `arxiv:${arxiv}`
  const doi = normalizeDoi(identifiers.doi)
  if (doi) return `doi:${doi}`
  const pmid = String(identifiers.pmid || '').trim()
  if (pmid) return `pmid:${pmid}`
  const sha = String(fileSha256 || identifiers.pdfSha256 || '').trim().toLowerCase()
  if (sha) return `sha256:${sha}`
  return null
}

export function stripPageAnchors(markdown = '') {
  return String(markdown || '')
    .replace(/<!--\s*jadense:page\s+\d+\s*-->\s*/gi, '')
    .replace(/^\s*##\s*第\s*\d+\s*页\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function buildPageMarkdown(pages = []) {
  return pages
    .map(p => [
      `<!-- jadense:page ${p.page} -->`,
      `## 第 ${p.page} 页`,
      '',
      p.text?.trim() ? p.text.trim() : '*(本页未检测到可提取文字层，可能为扫描图或纯图表页)*',
      '',
    ].join('\n'))
    .join('\n')
}

function parsePagesFromMarkdown(markdown = '') {
  const map = new Map()
  const regex = /<!--\s*jadense:page\s+(\d+)\s*-->([\s\S]*?)(?=<!--\s*jadense:page\s+\d+\s*-->|$)/g
  let m
  while ((m = regex.exec(markdown)) !== null) {
    const page = Number(m[1])
    const body = m[2].replace(/^\s*##\s*第\s*\d+\s*页\s*/m, '').trim()
    map.set(page, body)
  }
  return map
}

function extractScholarYear(hit) {
  if (!hit || typeof hit !== 'object') return null
  const candidates = [
    hit.year,
    hit.sourceMetadata?.publicationYear,
    typeof hit.publishedDate === 'string' ? hit.publishedDate.slice(0, 4) : null,
  ]
  for (const raw of candidates) {
    const num = Number(raw)
    if (Number.isInteger(num) && num >= 1800 && num <= 2100) return num
  }
  return null
}

function normalizeScholarCandidate(hit) {
  if (!hit || typeof hit !== 'object') return null
  const title = cleanScholarlyTitle(hit.title || '')
  const authors = normalizeAuthorNames(hit.authors)
  const year = extractScholarYear(hit)
  const venue = String(hit.venue || hit.journal || '').trim()
  const abstract = cleanScholarlyAbstract(hit.abstract || '')
  const doi = normalizeDoi(hit.doi || '')
  const arxiv = normalizeArxivId(
    hit.arxivId
    || hit.arxiv
    || (hit.externalSource === 'arxiv' ? hit.externalId : '')
    || hit.sourceMetadata?.arxivId
    || hit.url
    || '',
  )
  const sourceUrl = String(hit.url || (doi ? `https://doi.org/${doi}` : '')).trim()
  return { title, authors, year, venue, abstract, doi, arxiv, sourceUrl }
}

// 未识别的题录以占位文本或原文件名显示，后续合并原件或补全元数据时允许替换。
function hasPlaceholderTitle(paper) {
  if (!paper?.title || paper.title === '未命名论文' || paper.title === '未命名文献') return true
  const filename = paper.file?.filename
  return Boolean(filename && paper.title === basename(filename, extname(filename)))
}

function mergeNormalizedHits(hits = []) {
  const out = { title: '', authors: [], year: null, venue: '', abstract: '', doi: '', arxiv: '', sourceUrl: '' }
  for (const raw of hits) {
    const h = normalizeScholarCandidate(raw)
    if (!h) continue
    if (!out.title && h.title) out.title = h.title
    if (h.authors.length > out.authors.length) out.authors = h.authors
    if (!out.year && h.year) out.year = h.year
    if (!out.venue && h.venue && h.venue.toLowerCase() !== 'arxiv') out.venue = h.venue
    else if (!out.venue && h.venue) out.venue = h.venue
    if (h.abstract.length > out.abstract.length) out.abstract = h.abstract
    if (!out.doi && h.doi) out.doi = h.doi
    if (!out.arxiv && h.arxiv) out.arxiv = h.arxiv
    if (!out.sourceUrl && h.sourceUrl) out.sourceUrl = h.sourceUrl
  }
  return out
}

function tokenizeTitleForMatch(title) {
  const s = String(title || '').toLowerCase()
  const latinWords = s.match(/[a-z0-9]{2,}/g) || []
  const cjkChars = s.match(/[\u4e00-\u9fa5]/g) || []
  const cjkBigrams = []
  for (let i = 0; i < cjkChars.length - 1; i++) {
    cjkBigrams.push(cjkChars[i] + cjkChars[i + 1])
  }
  return [...latinWords, ...(cjkBigrams.length ? cjkBigrams : cjkChars)]
}

function computeTitleSimilarity(a, b) {
  const ta = tokenizeTitleForMatch(a)
  const tb = tokenizeTitleForMatch(b)
  if (!ta.length || !tb.length) return 0
  const setA = new Set(ta)
  const setB = new Set(tb)
  let overlap = 0
  for (const tok of setA) {
    if (setB.has(tok)) overlap++
  }
  return (2 * overlap) / (setA.size + setB.size)
}

function extractFamilyToken(authorName) {
  const s = String(authorName || '').trim()
  if (!s) return ''
  if (/[\u4e00-\u9fa5]/.test(s)) return s.replace(/\s+/g, '')
  const parts = s.split(/\s+/).filter(Boolean)
  return (parts[parts.length - 1] || '').toLowerCase().replace(/[^a-z]/g, '')
}

export class PaperLibraryStore {
  constructor({ ctx = null, modeCoordinator, queryScholarFn, doiFetchFn } = {}) {
    this.ctx = ctx
    this.modeCoordinator = modeCoordinator
    this.queryScholarFn = queryScholarFn
    this.doiFetchFn = doiFetchFn || null
  }

  /**
   * 列出当前宿主可用的全部文献库范围：全局个人文献库 + 所有已打开的原生 DSH 工作区。
   */
  async listScopes(session = null) {
    const globalDir = await this.modeCoordinator.getGlobalLibraryRoot()
    await mkdir(globalDir, { recursive: true })
    const globalRoot = await realpath(globalDir)
    const scopes = [{ id: 'global', scope: 'global', label: '全局个人文献库', path: globalRoot }]
    const seenPaths = new Set([resolve(globalRoot).toLowerCase()])

    const currentWs = session ? await resolveSessionWorkspace(this.ctx, session) : null
    const rawWorkspaces = getSvc(this.ctx, 'workspaceRegistry')?.list?.() ?? []
    const candidates = [
      ...(currentWs ? [currentWs] : []),
      ...rawWorkspaces,
    ]

    for (const ws of candidates) {
      if (!ws?.path || !isAbsolute(ws.path)) continue
      const wsReal = await realpath(ws.path).catch(() => null)
      if (!wsReal) continue
      const norm = resolve(wsReal).toLowerCase()
      if (seenPaths.has(norm)) continue
      seenPaths.add(norm)
      const title = ws.title || basename(wsReal)
      const paperCount = await countWorkspacePapers(wsReal)
      scopes.push({
        id: `project:${wsReal}`,
        scope: 'project',
        label: `工作区：${title}`,
        title,
        path: wsReal,
        paperCount,
      })
    }

    return {
      scopes,
      currentWorkspacePath: currentWs?.path || (scopes[1]?.path ?? null),
      currentWorkspaceHasLibrary: currentWs ? (await countWorkspacePapers(currentWs.path)) > 0 : false,
    }
  }

  /**
   * 解析目标文献库的物理根目录与论文原件子目录。
   * scope 支持 'global' | 'project' | 'auto'（当工作区已含本地文献时 auto 自动锁定当前工作区，否则回退全局库）。
   */
  async resolveLibraryTarget(scope = 'auto', session = null, explicitProjectPath = null) {
    if (scope === 'global') {
      const globalRoot = await this.modeCoordinator.getGlobalLibraryRoot()
      await mkdir(globalRoot, { recursive: true })
      const root = await realpath(globalRoot)
      return { scope: 'global', root, papersDir: 'papers', label: '全局个人文献库' }
    }

    if (explicitProjectPath && isAbsolute(explicitProjectPath)) {
      await mkdir(explicitProjectPath, { recursive: true })
      const root = await realpath(explicitProjectPath)
      const workspaces = getSvc(this.ctx, 'workspaceRegistry')?.list?.() ?? []
      const matched = workspaces.find(w => w?.path && resolve(w.path).toLowerCase() === resolve(root).toLowerCase())
      const title = matched?.title || basename(root)
      return {
        scope: 'project',
        root,
        papersDir: 'papers',
        label: `工作区文献库（${title}）`,
      }
    }

    const ws = session ? await resolveSessionWorkspace(this.ctx, session) : null
    if (ws?.path) {
      const hasPapers = ws.hasLibraryDir && (await countWorkspacePapers(ws.path)) > 0
      if (scope === 'project' || (scope === 'auto' && hasPapers)) {
        return {
          scope: 'project',
          root: ws.path,
          papersDir: 'papers',
          label: `工作区文献库（${ws.title || basename(ws.path)}）`,
        }
      }
    }

    if (scope === 'project') {
      const rawCwd = session?.header?.cwd || session?.cwd
      if (rawCwd && isAbsolute(rawCwd)) {
        const cwd = await realpath(rawCwd)
        return { scope: 'project', root: cwd, papersDir: 'papers', label: `工作区文献库（${basename(cwd)}）` }
      }
    }

    const globalRoot = await this.modeCoordinator.getGlobalLibraryRoot()
    await mkdir(globalRoot, { recursive: true })
    const root = await realpath(globalRoot)
    return { scope: 'global', root, papersDir: 'papers', label: '全局个人文献库' }
  }

  paperMetaDir(root, paperId) {
    if (!paperId || !/^[a-zA-Z0-9_-]+$/.test(paperId)) {
      throw new Error('无效的论文条目 ID。')
    }
    return inside(root, join(root, '.jadense', 'papers', paperId))
  }

  async readAllMetas(root) {
    const base = join(root, '.jadense', 'papers')
    const dirs = await readdir(base, { withFileTypes: true }).catch(() => [])
    const items = []
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      try {
        const metaPath = join(base, d.name, 'meta.json')
        const raw = JSON.parse(await readFile(metaPath, 'utf8'))
        if (raw && typeof raw === 'object' && raw.id) {
          items.push(await this.hydrateFileState(root, raw))
        }
      } catch {
        // 忽略单个损坏目录，不阻断整个文献库读取
      }
    }
    items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    return items
  }

  async hydrateFileState(root, meta) {
    // 读取自愈：自动解包早期可能落盘的 PaperAuthor 对象、剔除 "[object Object]"、清洗残留 JATS 标签，并将旧 core 状态无损映射为星标
    const normalizedAuthors = normalizeAuthorNames(meta.authors)
    const normalizedTitle = cleanScholarlyTitle(meta.title || '') || meta.title || '未命名文献'
    const normalizedAbstract = meta.abstract ? cleanScholarlyAbstract(meta.abstract) : ''
    const normalizedStarred = Boolean(meta.starred || meta.readingStatus === 'core')
    const normalizedVenue = String(meta.venue || '').trim()
      || (meta.identifiers?.arxiv || /^10\.48550\/arxiv\./i.test(meta.identifiers?.doi || '') ? 'arXiv' : '')

    const base = {
      ...meta,
      title: normalizedTitle,
      authors: normalizedAuthors,
      venue: normalizedVenue,
      abstract: normalizedAbstract,
      starred: normalizedStarred,
    }

    if (!meta.file?.relPath) {
      return { ...base, fileState: 'metadata_only', canReadPdf: false }
    }
    try {
      const candidate = inside(root, resolve(root, meta.file.relPath))
      const real = inside(root, await realpath(candidate))
      const info = await stat(real)
      if (!info.isFile()) return { ...base, fileState: 'missing_file', canReadPdf: false }
      return { ...base, fileState: 'available', canReadPdf: true }
    } catch {
      return { ...base, fileState: 'missing_file', canReadPdf: false }
    }
  }

  /**
   * Zotero 10 风格公开源富化：
   * 1. 若有 DOI / arXiv，优先通过 queryScholarFn（Crossref + OpenAlex / arXiv）精确匹配合并；
   * 2. 若 DOI 为 DataCite / mEDRA 等非 Crossref 机构且仍缺作者/标题，通过 doi.org CSL-JSON 内容协商兜底；
   * 3. 若无标识符但有清晰本地标题，执行高置信度标题检索（词元重合 >= 0.88 + 年份/作者交叉核验）。
   */
  async resolveExternalMetadata({
    doi = '',
    arxiv = '',
    detectedTitle = '',
    detectedAuthors = [],
    detectedYear = null,
    firstPageText = '',
  } = {}) {
    let enriched = { title: '', authors: [], year: null, venue: '', abstract: '', doi: '', arxiv: '', sourceUrl: '' }

    if ((doi || arxiv) && typeof this.queryScholarFn === 'function') {
      try {
        const q = doi || arxiv
        const providers = arxiv && !doi ? ['arxiv', 'openalex'] : ['crossref', 'openalex']
        const res = await this.queryScholarFn({ query: q, providers, limit: 5 })
        const matchingHits = (res?.items || []).filter(it => {
          const itDoi = normalizeDoi(it.doi || '')
          const itArxiv = normalizeArxivId(
            it.arxivId
            || it.arxiv
            || (it.externalSource === 'arxiv' ? it.externalId : '')
            || it.sourceMetadata?.arxivId
            || it.url
            || '',
          )
          return (doi && itDoi === doi) || (arxiv && itArxiv === arxiv)
        })
        if (matchingHits.length > 0) {
          enriched = mergeNormalizedHits(matchingHits)
        }
      } catch {
        // 网络不可达或限流时不阻断本地入库
      }
    }

    // DataCite / JALC / mEDRA 等机构注册的 DOI 通过 doi.org 标准 CSL-JSON 内容协商兜底
    if (doi && (!enriched.title || !enriched.authors.length) && typeof this.doiFetchFn === 'function') {
      try {
        const safeDoiPath = encodeURIComponent(doi).replace(/%2F/gi, '/')
        const resp = await this.doiFetchFn(`https://doi.org/${safeDoiPath}`, {
          headers: { Accept: 'application/vnd.citationstyles.csl+json' },
          signal: AbortSignal.timeout(6000),
        })
        if (resp?.ok) {
          const cslText = typeof resp.text === 'function'
            ? await resp.text()
            : JSON.stringify(await resp.json())
          const parsed = parseCslJson(cslText)[0]
          if (parsed && parsed.title && parsed.title !== '未命名文献') {
            enriched = {
              title: enriched.title || parsed.title,
              authors: enriched.authors.length ? enriched.authors : parsed.authors,
              year: enriched.year || parsed.year,
              venue: enriched.venue || parsed.venue,
              abstract: enriched.abstract || parsed.abstract,
              doi: enriched.doi || parsed.identifiers?.doi || doi,
              arxiv: enriched.arxiv || parsed.identifiers?.arxiv || arxiv,
              sourceUrl: enriched.sourceUrl || parsed.sourceUrl,
            }
          }
        }
      } catch {
        // 内容协商超时或离线时安全忽略
      }
    }

    // 无 DOI/arXiv 时的高置信度标题匹配与反向核验
    const titleTokens = tokenizeTitleForMatch(detectedTitle)
    if (!doi && !arxiv && titleTokens.length >= 4 && typeof this.queryScholarFn === 'function') {
      try {
        const res = await this.queryScholarFn({ query: detectedTitle, providers: ['openalex', 'crossref'], limit: 5 })
        const lowerHead = String(firstPageText || '').toLowerCase()
        const localFamilies = new Set(normalizeAuthorNames(detectedAuthors).map(extractFamilyToken).filter(Boolean))

        for (const rawHit of res?.items || []) {
          const cand = normalizeScholarCandidate(rawHit)
          if (!cand || !cand.title || !cand.authors.length) continue
          const sim = computeTitleSimilarity(detectedTitle, cand.title)
          if (sim < 0.88) continue
          const yearOk = !detectedYear || !cand.year || Math.abs(detectedYear - cand.year) <= 1
          if (!yearOk) continue

          const candFamilies = cand.authors.map(extractFamilyToken).filter(f => f.length >= 2)
          const authorVerified = localFamilies.size > 0
            ? candFamilies.some(f => localFamilies.has(f))
            : (lowerHead.length >= 40 ? candFamilies.some(f => lowerHead.includes(f.toLowerCase())) : sim >= 0.94)

          if (authorVerified) {
            enriched = cand
            break
          }
        }
      } catch {
        // 离线或检索异常时保留本地版面提取结果
      }
    }

    return enriched
  }

  async refreshIndexMarkdown(root, label = '本地文献库') {
    const items = await this.readAllMetas(root)
    const lines = [
      `# ${label}索引`,
      '',
      `> 共收录 ${items.length} 篇文献（自动维护，请使用文献库界面或 \`jadense_paper_library\` 工具管理）`,
      '',
      '| CiteKey | 标题 | 作者 · 年份 | 星标 | 原件与页数 | 标识符 | 标签 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    ]
    for (const item of items) {
      const authors = item.authors?.length
        ? (item.authors.length > 2 ? `${item.authors[0]} 等` : item.authors.join(', '))
        : '未知作者'
      const year = item.year || '-'
      const starCell = item.starred ? '★' : '-'
      const fileCell = item.canReadPdf
        ? `PDF${item.file?.pageCount ? ` · ${item.file.pageCount}页` : ''}`
        : '仅题录'
      const idCell = item.identifiers?.doi
        ? `DOI:${item.identifiers.doi}`
        : (item.identifiers?.arxiv ? `arXiv:${item.identifiers.arxiv}` : '-')
      const tags = (item.tags || []).join(', ') || '-'
      const safeTitle = String(item.title || '').replace(/\|/g, '\\|')
      lines.push(`| \`${item.citeKey || item.id}\` | ${safeTitle} | ${authors} · ${year} | ${starCell} | ${fileCell} | ${idCell} | ${tags} |`)
    }
    lines.push('')
    await atomicWriteText(join(root, '.jadense', 'INDEX.md'), lines.join('\n'))
  }

  /**
   * 列表与多条件检索论文条目。
   */
  async listPapers({
    scope = 'auto',
    session = null,
    projectPath = null,
    query = '',
    collection = '',
    tag = '',
    status = '',
    starredOnly = false,
    onlyWithPdf = false,
  } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const all = await this.readAllMetas(target.root)
    const collectionsSet = new Set()
    const tagsSet = new Set()
    for (const item of all) {
      for (const c of item.collections || []) if (c) collectionsSet.add(c)
      for (const t of item.tags || []) if (t) tagsSet.add(t)
    }

    const q = String(query || '').trim().toLowerCase()
    const filtered = all.filter(item => {
      if (collection && !(item.collections || []).includes(collection)) return false
      if (tag && !(item.tags || []).includes(tag)) return false
      if (starredOnly && !item.starred) return false
      if (status) {
        if (status === 'core') {
          if (!item.starred && item.readingStatus !== 'core') return false
        } else if (item.readingStatus !== status) {
          return false
        }
      }
      if (onlyWithPdf && !item.canReadPdf) return false
      if (!q) return true
      const hay = [
        item.citeKey,
        item.title,
        ...(item.authors || []),
        item.venue,
        item.abstract,
        item.identifiers?.doi,
        item.identifiers?.arxiv,
        ...(item.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })

    return {
      scope: target.scope,
      root: target.root,
      label: target.label,
      total: all.length,
      starredCount: all.filter(i => i.starred).length,
      pdfCount: all.filter(i => i.canReadPdf).length,
      items: filtered,
      collections: [...collectionsSet].sort(),
      tags: [...tagsSet].sort(),
    }
  }

  async findPaper(root, idOrCiteKey) {
    if (!idOrCiteKey) return null
    const all = await this.readAllMetas(root)
    const key = String(idOrCiteKey).trim()
    const direct = all.find(p => p.id === key || p.citeKey === key || p.citeKey?.toLowerCase() === key.toLowerCase())
    if (direct) return direct
    // 支持按《论文标题》或《论文标题省略…》直接匹配，使对话引用无需暴露内部 citeKey
    const cleanedTitleKey = key
      .replace(/^[《「"']+|[》」"']+$/g, '')
      .replace(/(?:…|\.{2,})$/, '')
      .trim()
      .toLowerCase()
    if (cleanedTitleKey.length >= 4) {
      return all.find(p => {
        const t = String(p.title || '').trim().toLowerCase()
        return t === cleanedTitleKey || t.startsWith(cleanedTitleKey)
      }) || null
    }
    return null
  }

  /**
   * 创建或按去重键合并更新论文条目，支持纯题录与携带本地 PDF 字节/路径入库。
   */
  async upsertPaper({
    scope = 'auto',
    session = null,
    projectPath = null,
    candidate = {},
    pdfSourcePath = null,
    pdfBytes = null,
    pdfFilename = null,
    inPlaceRelPath = null,
  } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const root = target.root
    const all = await this.readAllMetas(root)
    const now = new Date().toISOString()

    let fileDigest = null
    let extracted = null
    let savedRelPath = inPlaceRelPath || null
    const effectiveFilename = pdfFilename || (pdfSourcePath ? basename(pdfSourcePath) : '')

    if (pdfSourcePath) {
      const realSrc = await realpath(pdfSourcePath)
      const srcStat = await stat(realSrc)
      if (!srcStat.isFile()) throw new Error('指定的 PDF 路径不是有效文件。')
      fileDigest = await computeFileDigest(realSrc)
      extracted = await extractPdfStructure(fileDigest.bytes, { filename: effectiveFilename }).catch(() => null)
    } else if (pdfBytes) {
      const buf = Buffer.isBuffer(pdfBytes) ? pdfBytes : Buffer.from(pdfBytes)
      fileDigest = {
        bytes: buf,
        size: buf.byteLength,
        sha256: createHash('sha256').update(buf).digest('hex'),
      }
      extracted = await extractPdfStructure(buf, { filename: effectiveFilename }).catch(() => null)
    }

    const candidateAuthors = normalizeAuthorNames(candidate.authors)
    const candidateTitle = cleanScholarlyTitle(candidate.title || '')

    let doi = normalizeDoi(candidate.doi || candidate.identifiers?.doi || extracted?.detectedDoi)
    let arxiv = normalizeArxivId(candidate.arxiv || candidate.identifiers?.arxiv || candidate.sourceUrl || extracted?.detectedArxiv)

    // 当缺少完整手工题录且存在 PDF 或标识符时，执行多源公开题录补全与交叉核验
    let enriched = { title: '', authors: [], year: null, venue: '', abstract: '', doi: '', arxiv: '', sourceUrl: '' }
    if (!candidateTitle || !candidateAuthors.length) {
      enriched = await this.resolveExternalMetadata({
        doi,
        arxiv,
        detectedTitle: candidateTitle || extracted?.detectedTitle || '',
        detectedAuthors: candidateAuthors.length ? candidateAuthors : (extracted?.detectedAuthors || []),
        detectedYear: candidate.year || extracted?.detectedYear || null,
        firstPageText: extracted?.pages?.slice(0, 2).map(p => p.text).join('\n') || '',
      })
      if (!doi && enriched.doi) doi = enriched.doi
      if (!arxiv && enriched.arxiv) arxiv = enriched.arxiv
    }

    const identifiers = {
      ...(candidate.identifiers && typeof candidate.identifiers === 'object' ? candidate.identifiers : {}),
      ...(doi ? { doi } : {}),
      ...(arxiv ? { arxiv } : {}),
      ...(fileDigest?.sha256 ? { pdfSha256: fileDigest.sha256 } : {}),
    }

    const identityKey = computeIdentityKey(identifiers, fileDigest?.sha256)
    const existing = (candidate.id && all.find(p => p.id === candidate.id))
      || (identityKey && all.find(p => p.identityKey === identityKey))
      || (fileDigest?.sha256 && all.find(p => p.file?.sha256 === fileDigest.sha256))

    const paperId = existing?.id || `p_${randomUUID().replace(/-/g, '').slice(0, 12)}`
    const takenCiteKeys = new Set(all.filter(p => p.id !== paperId).map(p => p.citeKey).filter(Boolean))

    const existingAuthors = normalizeAuthorNames(existing?.authors)
    const mergedAuthors = candidateAuthors.length
      ? candidateAuthors
      : (existingAuthors.length >= (enriched.authors?.length || 0) && existingAuthors.length > 0
          ? existingAuthors
          : (enriched.authors?.length ? enriched.authors : (existingAuthors.length ? existingAuthors : normalizeAuthorNames(extracted?.detectedAuthors))))

    const rawYear = candidate.year ?? existing?.year ?? enriched.year ?? extracted?.detectedYear ?? null
    const mergedYear = rawYear && Number.isFinite(Number(rawYear)) ? Number(rawYear) : null

    const fallbackTitle = effectiveFilename
      ? basename(effectiveFilename, extname(effectiveFilename))
      : existing?.title || '未命名论文'

    const existingTitle = hasPlaceholderTitle(existing) ? '' : existing.title
    const mergedTitle = candidateTitle || existingTitle || enriched.title || extracted?.detectedTitle || fallbackTitle

    const existingKeyReusable = existing?.citeKey && !(isPlaceholderCiteKey(existing.citeKey) && mergedAuthors.length > 0)
    const citeKey = (candidate.citeKey && !takenCiteKeys.has(candidate.citeKey) ? candidate.citeKey : null)
      || (existingKeyReusable ? existing.citeKey : null)
      || generateCiteKey({ authors: mergedAuthors, year: mergedYear, title: mergedTitle }, takenCiteKeys)

    if (fileDigest && !savedRelPath) {
      const papersFolder = inside(root, join(root, target.papersDir))
      await mkdir(papersFolder, { recursive: true })
      const realPapersFolder = inside(root, await realpath(papersFolder))
      const preferredName = sanitizeFilename(
        pdfFilename || (pdfSourcePath ? basename(pdfSourcePath) : `${citeKey}.pdf`),
        `${citeKey}.pdf`,
      )

      let finalDest = null
      const stem = basename(preferredName, '.pdf')
      for (let n = 0; ; n++) {
        const tryName = n === 0 ? `${stem}.pdf` : `${stem} (${n}).pdf`
        const dest = inside(root, join(realPapersFolder, tryName))
        const destExists = await lstat(dest).then(() => true, () => false)
        if (!destExists) {
          if (pdfSourcePath) {
            const realSrc = await realpath(pdfSourcePath)
            await link(realSrc, dest).catch(async () => {
              const tmpDest = `${dest}.tmp-${randomUUID()}`
              await copyFile(realSrc, tmpDest)
              await rename(tmpDest, dest)
            })
          } else {
            const tmpDest = `${dest}.tmp-${randomUUID()}`
            await writeFile(tmpDest, fileDigest.bytes)
            await rename(tmpDest, dest)
          }
          finalDest = dest
          break
        }
        const existingBytes = await computeFileDigest(dest).catch(() => null)
        if (existingBytes?.sha256 === fileDigest.sha256) {
          finalDest = dest
          break
        }
      }
      savedRelPath = toPosix(relative(root, finalDest))
    }

    const mergedCollections = [...new Set([...(existing?.collections || []), ...(candidate.collections || [])].map(String).filter(Boolean))]
    const mergedTags = [...new Set([...(existing?.tags || []), ...(candidate.tags || [])].map(String).filter(Boolean))]
    const readingStatus = READING_STATUSES.has(candidate.readingStatus)
      ? candidate.readingStatus
      : (existing?.readingStatus || 'unread')
    const starred = candidate.starred !== undefined
      ? Boolean(candidate.starred)
      : Boolean(existing?.starred || readingStatus === 'core')

    const fileRecord = fileDigest
      ? {
          relPath: savedRelPath,
          filename: basename(savedRelPath),
          sha256: fileDigest.sha256,
          bytes: fileDigest.size,
          pageCount: extracted?.pageCount || existing?.file?.pageCount || null,
          parseStatus: extracted ? (extracted.missingTextPages.length > 0 ? 'partial_ocr_needed' : 'parsed') : 'none',
          missingTextPages: extracted?.missingTextPages || [],
        }
      : (existing?.file || null)

    const mergedVenue = String(
      candidate.venue ?? (existing?.venue || enriched.venue || extracted?.detectedVenue || ''),
    ).trim()
    const mergedAbstract = cleanScholarlyAbstract(
      candidate.abstract ?? (existing?.abstract || enriched.abstract || extracted?.detectedAbstract || ''),
    )
    const doiUrl = doi ? `https://doi.org/${doi}` : ''
    const existingSourceUrl = existing?.sourceUrl === doiUrl ? '' : existing?.sourceUrl

    const meta = {
      ...(existing ? Object.fromEntries(Object.entries(existing).filter(([k]) => !['canReadPdf', 'fileState'].includes(k))) : {}),
      ...(candidate.extraFields ? { extraFields: { ...(existing?.extraFields || {}), ...candidate.extraFields } } : {}),
      version: 1,
      id: paperId,
      citeKey,
      title: mergedTitle,
      authors: mergedAuthors,
      year: mergedYear,
      venue: mergedVenue,
      abstract: mergedAbstract,
      sourceUrl: String(candidate.sourceUrl ?? (existingSourceUrl || enriched.sourceUrl || doiUrl)).trim(),
      identifiers: {
        ...(existing?.identifiers || {}),
        ...identifiers,
      },
      identityKey: computeIdentityKey(identifiers, fileDigest?.sha256 || existing?.file?.sha256) || existing?.identityKey || null,
      collections: mergedCollections,
      tags: mergedTags,
      readingStatus,
      starred,
      roleInProject: String(candidate.roleInProject ?? existing?.roleInProject ?? '').trim(),
      file: fileRecord,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }

    const paperDir = this.paperMetaDir(root, paperId)
    await mkdir(paperDir, { recursive: true })
    await atomicWriteJson(join(paperDir, 'meta.json'), meta)

    if (extracted && fileDigest) {
      await this.persistExtractedStructure(paperDir, fileDigest.sha256, extracted)
    }

    const notesPath = join(paperDir, 'notes.md')
    const hasNotes = await lstat(notesPath).then(() => true, () => false)
    if (!hasNotes && candidate.notes) {
      await atomicWriteText(notesPath, String(candidate.notes))
    }

    await this.refreshIndexMarkdown(root, target.label)
    const hydrated = await this.hydrateFileState(root, meta)
    return {
      paper: hydrated,
      deduplicated: Boolean(existing),
      scope: target.scope,
      root,
    }
  }

  async persistExtractedStructure(paperDir, sha256, extracted) {
    const outline = {
      version: 4,
      pdfSha256: sha256,
      pageCount: extracted.pageCount,
      missingTextPages: extracted.missingTextPages,
      docHeader: {
        titlePageNumber: extracted.titlePageNumber || 1,
        title: extracted.detectedTitle || '',
        authors: Array.isArray(extracted.detectedAuthors) ? extracted.detectedAuthors : [],
        affiliations: Array.isArray(extracted.detectedAffiliations) ? extracted.detectedAffiliations : [],
        venue: extracted.detectedVenue || '',
        year: extracted.detectedYear || null,
        abstract: extracted.detectedAbstract || '',
      },
      sections: extracted.sections,
      blocks: Array.isArray(extracted.blocks) ? extracted.blocks : [],
      crops: Array.isArray(extracted.crops) ? extracted.crops : [],
      references: extracted.references && typeof extracted.references === 'object' ? extracted.references : {},
      pages: extracted.pages.map(p => ({
        page: p.page,
        charCount: p.charCount,
        preview: p.text.slice(0, 180).replace(/\s+/g, ' ').trim(),
      })),
    }
    await atomicWriteJson(join(paperDir, 'outline.json'), outline)
    await atomicWriteText(join(paperDir, 'fulltext.md'), buildPageMarkdown(extracted.pages))
    return outline
  }

  /**
   * 重新识别单篇已有论文条目（重解析本地 PDF 版面 + 重新请求公开学术源补全作者、年份、期刊、摘要并升级占位 citeKey）。
   */
  async recognizePaper({ scope = 'auto', session = null, projectPath = null, id } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const existing = await this.findPaper(target.root, id)
    if (!existing) throw new Error(`未在${target.label}中找到论文：${id}`)

    const all = await this.readAllMetas(target.root)
    const paperDir = this.paperMetaDir(target.root, existing.id)
    let extracted = null
    let digest = null

    if (existing.canReadPdf && existing.file?.relPath) {
      const pdfFile = inside(target.root, resolve(target.root, existing.file.relPath))
      const realPdf = inside(target.root, await realpath(pdfFile))
      digest = await computeFileDigest(realPdf)
      extracted = await extractPdfStructure(digest.bytes, { filename: existing.file.filename || basename(realPdf) }).catch(() => null)
      if (extracted) {
        await this.persistExtractedStructure(paperDir, digest.sha256, extracted)
      }
    }

    let doi = normalizeDoi(existing.identifiers?.doi || extracted?.detectedDoi || '')
    let arxiv = normalizeArxivId(existing.identifiers?.arxiv || extracted?.detectedArxiv || existing.sourceUrl || '')

    const enriched = await this.resolveExternalMetadata({
      doi,
      arxiv,
      detectedTitle: extracted?.detectedTitle || existing.title || '',
      detectedAuthors: extracted?.detectedAuthors?.length ? extracted.detectedAuthors : (existing.authors || []),
      detectedYear: extracted?.detectedYear || existing.year || null,
      firstPageText: extracted?.pages?.slice(0, 2).map(p => p.text).join('\n') || '',
    })

    if (!doi && enriched.doi) doi = enriched.doi
    if (!arxiv && enriched.arxiv) arxiv = enriched.arxiv

    const nextAuthors = enriched.authors?.length
      ? enriched.authors
      : (extracted?.detectedAuthors?.length ? normalizeAuthorNames(extracted.detectedAuthors) : normalizeAuthorNames(existing.authors))

    const nextTitle = enriched.title
      || (hasPlaceholderTitle(existing) && extracted?.detectedTitle ? extracted.detectedTitle : existing.title)

    const nextYear = enriched.year || existing.year || extracted?.detectedYear || null
    const nextVenue = enriched.venue || existing.venue || extracted?.detectedVenue || ''
    const nextAbstract = cleanScholarlyAbstract(enriched.abstract || existing.abstract || extracted?.detectedAbstract || '')
    const identifiers = {
      ...(existing.identifiers || {}),
      ...(doi ? { doi } : {}),
      ...(arxiv ? { arxiv } : {}),
      ...(digest?.sha256 ? { pdfSha256: digest.sha256 } : {}),
    }

    const takenCiteKeys = new Set(all.filter(p => p.id !== existing.id).map(p => p.citeKey).filter(Boolean))
    const nextCiteKey = (isPlaceholderCiteKey(existing.citeKey) && nextAuthors.length > 0)
      ? generateCiteKey({ authors: nextAuthors, year: nextYear, title: nextTitle }, takenCiteKeys)
      : existing.citeKey

    const nextMeta = {
      ...Object.fromEntries(Object.entries(existing).filter(([k]) => !['canReadPdf', 'fileState'].includes(k))),
      citeKey: nextCiteKey,
      title: nextTitle,
      authors: nextAuthors,
      year: nextYear,
      venue: nextVenue,
      abstract: nextAbstract,
      sourceUrl: enriched.sourceUrl || existing.sourceUrl || (doi ? `https://doi.org/${doi}` : ''),
      identifiers,
      identityKey: computeIdentityKey(identifiers, digest?.sha256 || existing.file?.sha256),
      ...(extracted && digest ? {
        file: {
          ...(existing.file || {}),
          sha256: digest.sha256,
          bytes: digest.size,
          pageCount: extracted.pageCount,
          parseStatus: extracted.missingTextPages.length > 0 ? 'partial_ocr_needed' : 'parsed',
          missingTextPages: extracted.missingTextPages,
        },
      } : {}),
      updatedAt: new Date().toISOString(),
    }

    await atomicWriteJson(join(paperDir, 'meta.json'), nextMeta)
    await this.refreshIndexMarkdown(target.root, target.label)
    const hydrated = await this.hydrateFileState(target.root, nextMeta)
    return { paper: hydrated, updated: true }
  }

  /**
   * 批量对当前文献库中缺失作者或缺失年份/摘要的条目重新执行识别补全。
   */
  async recognizeMissingPapers({ scope = 'auto', session = null, projectPath = null } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const all = await this.readAllMetas(target.root)
    const candidates = all.filter(p => !p.authors?.length || !p.year || isPlaceholderCiteKey(p.citeKey))
    let updatedCount = 0
    const items = []
    for (const item of candidates) {
      try {
        const res = await this.recognizePaper({
          scope: target.scope,
          session,
          projectPath: target.scope === 'project' ? target.root : null,
          id: item.id,
        })
        if (res?.paper?.authors?.length > (item.authors?.length || 0) || res?.paper?.year !== item.year) {
          updatedCount++
        }
        items.push(res.paper)
      } catch {
        // 单篇失败不阻断其余条目批量补全
      }
    }
    return { checkedCount: candidates.length, updatedCount, items }
  }

  /**
   * 更新单篇论文题录、星标、分组、标签或精读笔记。
   */
  async updatePaper({ scope = 'auto', session = null, projectPath = null, id, patch = {} } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const existing = await this.findPaper(target.root, id)
    if (!existing) throw new Error(`未在${target.label}中找到论文：${id}`)
    const paperDir = this.paperMetaDir(target.root, existing.id)
    const now = new Date().toISOString()

    if (typeof patch.notes === 'string') {
      await atomicWriteText(join(paperDir, 'notes.md'), patch.notes)
    }
    if (typeof patch.fulltext === 'string') {
      await atomicWriteText(join(paperDir, 'fulltext.md'), patch.fulltext)
    }

    const doi = patch.doi !== undefined ? normalizeDoi(patch.doi) : existing.identifiers?.doi
    const arxiv = patch.arxiv !== undefined ? normalizeArxivId(patch.arxiv) : existing.identifiers?.arxiv
    const identifiers = {
      ...(existing.identifiers || {}),
      ...(patch.identifiers && typeof patch.identifiers === 'object' ? patch.identifiers : {}),
      ...(doi !== undefined ? (doi ? { doi } : {}) : {}),
      ...(arxiv !== undefined ? (arxiv ? { arxiv } : {}) : {}),
    }
    if (patch.doi === '') delete identifiers.doi
    if (patch.arxiv === '') delete identifiers.arxiv

    const nextReadingStatus = patch.readingStatus && READING_STATUSES.has(patch.readingStatus)
      ? patch.readingStatus
      : existing.readingStatus
    const nextStarred = patch.starred !== undefined
      ? Boolean(patch.starred)
      : (patch.readingStatus === 'core' ? true : Boolean(existing.starred))

    const nextMeta = {
      ...Object.fromEntries(Object.entries(existing).filter(([k]) => !['canReadPdf', 'fileState'].includes(k))),
      ...(patch.citeKey ? { citeKey: String(patch.citeKey).trim() } : {}),
      ...(patch.title !== undefined ? { title: cleanScholarlyTitle(String(patch.title)) || existing.title } : {}),
      ...(patch.authors !== undefined ? { authors: normalizeAuthorNames(patch.authors) } : {}),
      ...(patch.year !== undefined ? { year: patch.year ? Number(patch.year) : null } : {}),
      ...(patch.venue !== undefined ? { venue: String(patch.venue).trim() } : {}),
      ...(patch.abstract !== undefined ? { abstract: cleanScholarlyAbstract(String(patch.abstract)) } : {}),
      ...(patch.sourceUrl !== undefined ? { sourceUrl: String(patch.sourceUrl).trim() } : {}),
      ...(Array.isArray(patch.collections) ? { collections: [...new Set(patch.collections.map(String).filter(Boolean))] } : {}),
      ...(Array.isArray(patch.tags) ? { tags: [...new Set(patch.tags.map(String).filter(Boolean))] } : {}),
      ...(nextReadingStatus ? { readingStatus: nextReadingStatus } : {}),
      starred: nextStarred,
      ...(patch.roleInProject !== undefined ? { roleInProject: String(patch.roleInProject).trim() } : {}),
      identifiers,
      identityKey: computeIdentityKey(identifiers, existing.file?.sha256),
      updatedAt: now,
    }

    await atomicWriteJson(join(paperDir, 'meta.json'), nextMeta)
    await this.refreshIndexMarkdown(target.root, target.label)
    return this.hydrateFileState(target.root, nextMeta)
  }

  /**
   * 删除论文索引条目；默认保留 papers/ 下的原始 PDF 文件，仅当 deletePdf=true 时一并清理原件。
   */
  async removePaper({ scope = 'auto', session = null, projectPath = null, id, deletePdf = false } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const existing = await this.findPaper(target.root, id)
    if (!existing) return { removed: false }
    const paperDir = this.paperMetaDir(target.root, existing.id)
    await rm(paperDir, { recursive: true, force: true })
    if (deletePdf && existing.file?.relPath) {
      const pdfTarget = inside(target.root, resolve(target.root, existing.file.relPath))
      const realPdf = await realpath(pdfTarget).catch(() => null)
      if (realPdf && !relative(target.root, realPdf).startsWith('..')) {
        await rm(realPdf, { force: true }).catch(() => {})
      }
    }
    await this.refreshIndexMarkdown(target.root, target.label)
    return { removed: true, id: existing.id }
  }

  /**
   * 无损扫描目录中的现有 PDF 文件并纳管为结构化论文条目（不移动、不重命名原文件）。
   */
  async scanExistingPdfs({ scope = 'auto', session = null, projectPath = null } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const folder = inside(target.root, join(target.root, target.papersDir))
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    const existing = await this.readAllMetas(target.root)
    const knownPaths = new Set(existing.map(p => p.file?.relPath).filter(Boolean))
    const imported = []

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.pdf')) continue
      const fullPath = inside(target.root, join(folder, entry.name))
      const relPath = toPosix(relative(target.root, fullPath))
      if (knownPaths.has(relPath)) continue
      const res = await this.upsertPaper({
        scope: target.scope,
        session,
        projectPath: target.scope === 'project' ? target.root : null,
        pdfSourcePath: fullPath,
        pdfFilename: entry.name,
        inPlaceRelPath: relPath,
      })
      imported.push(res.paper)
    }
    return { scanned: entries.filter(e => e.isFile() && e.name.toLowerCase().endsWith('.pdf')).length, importedCount: imported.length, items: imported }
  }

  /**
   * 批量导入 BibTeX / RIS / CSL-JSON 文本。文件导入可按条报告写入结果，粘贴导入沿用直接报错。
   */
  async importBibliography({ scope = 'auto', session = null, projectPath = null, text, format = 'auto', collection = '', reportPartial = false } = {}) {
    const parsed = parseBibliographyText(text, format)
    const results = []
    let failedCount = 0
    let firstError = ''
    for (const item of parsed) {
      const candidate = collection
        ? { ...item, collections: [...(item.collections || []), collection] }
        : item
      try {
        const res = await this.upsertPaper({ scope, session, projectPath, candidate })
        results.push(res.paper)
      } catch (error) {
        if (!reportPartial) throw error
        failedCount++
        if (!firstError) firstError = error?.message || String(error)
      }
    }
    return { importedCount: results.length, items: results, ...(reportPartial ? { failedCount, firstError } : {}) }
  }

  /**
   * 将全局文献库中的论文引入指定科研项目（同盘硬链接原件，跨盘复制原件，同步题录与精读笔记）。
   */
  async copyPaperBetweenScopes({ fromScope = 'global', toScope = 'project', session = null, projectPath = null, id } = {}) {
    const srcTarget = await this.resolveLibraryTarget(fromScope, session, projectPath)
    const dstTarget = await this.resolveLibraryTarget(toScope, session, projectPath)
    if (resolve(srcTarget.root).toLowerCase() === resolve(dstTarget.root).toLowerCase()) {
      const same = await this.findPaper(srcTarget.root, id)
      return { paper: same, copied: false }
    }
    const srcPaper = await this.findPaper(srcTarget.root, id)
    if (!srcPaper) throw new Error('源文献库中不存在该论文。')
    const srcDir = this.paperMetaDir(srcTarget.root, srcPaper.id)
    const notes = await readFile(join(srcDir, 'notes.md'), 'utf8').catch(() => '')
    const pdfPath = srcPaper.canReadPdf && srcPaper.file?.relPath
      ? inside(srcTarget.root, resolve(srcTarget.root, srcPaper.file.relPath))
      : null

    const result = await this.upsertPaper({
      scope: dstTarget.scope,
      session,
      projectPath: dstTarget.scope === 'project' ? dstTarget.root : null,
      candidate: {
        ...srcPaper,
        id: undefined,
        notes,
      },
      pdfSourcePath: pdfPath,
      pdfFilename: srcPaper.file?.filename || null,
    })

    const srcAnn = await this.readAnnotations(srcTarget.root, srcPaper.id)
    if (srcAnn.length) {
      const dstDir = this.paperMetaDir(dstTarget.root, result.paper.id)
      const dstAnn = await this.readAnnotations(dstTarget.root, result.paper.id)
      const seen = new Set(dstAnn.map(a => a.id))
      const merged = [...dstAnn, ...srcAnn.filter(a => !seen.has(a.id))]
      await atomicWriteText(join(dstDir, 'annotations.jsonl'), merged.map(a => JSON.stringify(a)).join('\n') + '\n')
    }
    return { paper: result.paper, copied: true, destination: dstTarget.label }
  }

  // ==================== 阅读批注（annotations.jsonl）与笔记 ====================

  async readAnnotations(root, paperId) {
    const paperDir = this.paperMetaDir(root, paperId)
    try {
      const raw = await readFile(join(paperDir, 'annotations.jsonl'), 'utf8')
      return raw
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean)
        .map(l => {
          try { return JSON.parse(l) } catch { return null }
        })
        .filter(row => row && row.id)
    } catch (error) {
      if (error.code === 'ENOENT') return []
      return []
    }
  }

  async saveAnnotation({ scope = 'auto', session = null, projectPath = null, paperId, annotation = {} } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const paper = await this.findPaper(target.root, paperId)
    if (!paper) throw new Error('未找到目标论文条目。')
    const list = await this.readAnnotations(target.root, paper.id)
    const now = new Date().toISOString()
    const color = ANNOTATION_COLORS.has(annotation.color) ? annotation.color : 'jade'
    const page = Math.max(1, Number(annotation.page) || 1)
    const kind = annotation.kind === 'page-note' ? 'page-note' : 'highlight'
    const normalizedRects = Array.isArray(annotation.rects)
      ? mergeNormalizedRects(annotation.rects, Infinity)
      : undefined
    const idx = annotation.id ? list.findIndex(a => a.id === annotation.id) : -1

    let record
    if (idx >= 0) {
      record = {
        ...list[idx],
        ...(annotation.quote !== undefined ? { quote: String(annotation.quote) } : {}),
        ...(annotation.comment !== undefined ? { comment: String(annotation.comment) } : {}),
        ...(annotation.kind !== undefined ? { kind } : {}),
        ...(annotation.blockId ? { blockId: String(annotation.blockId) } : {}),
        color,
        page,
        ...(normalizedRects !== undefined ? { rects: normalizedRects } : {}),
        updatedAt: now,
      }
      list[idx] = record
    } else {
      record = {
        id: `ann_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        kind,
        page,
        quote: String(annotation.quote || '').trim(),
        comment: String(annotation.comment || '').trim(),
        ...(annotation.blockId ? { blockId: String(annotation.blockId) } : {}),
        color,
        rects: normalizedRects || [],
        createdAt: now,
        updatedAt: now,
      }
      list.push(record)
    }
    list.sort((a, b) => (a.page - b.page) || String(a.createdAt).localeCompare(String(b.createdAt)))
    const paperDir = this.paperMetaDir(target.root, paper.id)
    await atomicWriteText(join(paperDir, 'annotations.jsonl'), list.map(a => JSON.stringify(a)).join('\n') + (list.length ? '\n' : ''))
    return { annotation: record, annotations: list }
  }

  async deleteAnnotation({ scope = 'auto', session = null, projectPath = null, paperId, annotationId } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const paper = await this.findPaper(target.root, paperId)
    if (!paper) throw new Error('未找到目标论文条目。')
    const list = await this.readAnnotations(target.root, paper.id)
    const next = list.filter(a => a.id !== annotationId)
    const paperDir = this.paperMetaDir(target.root, paper.id)
    await atomicWriteText(join(paperDir, 'annotations.jsonl'), next.map(a => JSON.stringify(a)).join('\n') + (next.length ? '\n' : ''))
    return { removed: next.length !== list.length, annotations: next }
  }

  // ==================== 按需解析与分层结构化读取（Agent & Reader 共用） ====================

  async ensureParsed(root, paper) {
    const paperDir = this.paperMetaDir(root, paper.id)
    const outlinePath = join(paperDir, 'outline.json')
    const fulltextPath = join(paperDir, 'fulltext.md')

    let outline = await readFile(outlinePath, 'utf8').then(JSON.parse).catch(() => null)
    let fulltext = await readFile(fulltextPath, 'utf8').catch(() => '')

    if (
      paper.canReadPdf
      && paper.file?.relPath
      && (
        !outline
        || !fulltext
        || !Array.isArray(outline.blocks)
        || Number(outline.version || 1) < 4
        || !Array.isArray(outline.crops)
        || (paper.file.sha256 && outline.pdfSha256 !== paper.file.sha256)
      )
    ) {
      const pdfFile = inside(root, resolve(root, paper.file.relPath))
      const realPdf = inside(root, await realpath(pdfFile))
      const digest = await computeFileDigest(realPdf)
      const extracted = await extractPdfStructure(digest.bytes, { filename: paper.file.filename || basename(realPdf) })
      outline = await this.persistExtractedStructure(paperDir, digest.sha256, extracted)
      fulltext = await readFile(fulltextPath, 'utf8').catch(() => '')

      const metaPath = join(paperDir, 'meta.json')
      const rawMeta = await readFile(metaPath, 'utf8').then(JSON.parse).catch(() => null)
      if (rawMeta) {
        rawMeta.file = {
          ...(rawMeta.file || {}),
          sha256: digest.sha256,
          bytes: digest.size,
          pageCount: extracted.pageCount,
          parseStatus: extracted.missingTextPages.length > 0 ? 'partial_ocr_needed' : 'parsed',
          missingTextPages: extracted.missingTextPages,
        }
        await atomicWriteJson(metaPath, rawMeta)
      }
    }
    return { outline, fulltext }
  }

  /**
   * 获取阅读器或详情面板完整快照（元数据 + 大纲 + 笔记 + 批注 + 可选解析正文）。
   */
  async getReaderBundle({ scope = 'auto', session = null, projectPath = null, id, includeFulltext = false } = {}) {
    let target = await this.resolveLibraryTarget(scope, session, projectPath)
    let paper = await this.findPaper(target.root, id)
    if (!paper && scope === 'auto' && target.scope !== 'global') {
      const globalTarget = await this.resolveLibraryTarget('global', session, null)
      const globalPaper = await this.findPaper(globalTarget.root, id)
      if (globalPaper) {
        target = globalTarget
        paper = globalPaper
      }
    }
    if (!paper) throw new Error(`未找到论文条目：${id}`)
    const paperDir = this.paperMetaDir(target.root, paper.id)
    const notes = await readFile(join(paperDir, 'notes.md'), 'utf8').catch(() => '')
    const annotations = await this.readAnnotations(target.root, paper.id)
    const { outline, fulltext } = await this.ensureParsed(target.root, paper).catch(() => ({ outline: null, fulltext: '' }))
    const refreshed = await this.findPaper(target.root, paper.id) || paper

    return {
      scope: target.scope,
      root: target.root,
      label: target.label,
      paper: refreshed,
      outline,
      notes,
      annotations,
      ...(includeFulltext ? { fulltext } : {}),
    }
  }

  /**
   * 读取经路径边界授权的本地 PDF 原始字节供前端学术阅读器渲染。
   */
  async readPdfBytes({ scope = 'auto', session = null, projectPath = null, id } = {}) {
    let target = await this.resolveLibraryTarget(scope, session, projectPath)
    let paper = await this.findPaper(target.root, id)
    if (!paper && scope === 'auto' && target.scope !== 'global') {
      const globalTarget = await this.resolveLibraryTarget('global', session, null)
      const globalPaper = await this.findPaper(globalTarget.root, id)
      if (globalPaper) {
        target = globalTarget
        paper = globalPaper
      }
    }
    if (!paper || !paper.canReadPdf || !paper.file?.relPath) {
      throw new Error('该论文条目暂无可读取的本地 PDF 原件。')
    }
    const candidate = inside(target.root, resolve(target.root, paper.file.relPath))
    const realPdf = inside(target.root, await realpath(candidate))
    const bytes = await readFile(realPdf)
    return {
      bytes,
      filename: paper.file.filename || basename(realPdf),
      sha256: paper.file.sha256 || null,
    }
  }

  /**
   * Agent 分层结构化阅读接口：overview | pages | section | search | annotations。
   */
  async readStructured({
    scope = 'auto',
    session = null,
    projectPath = null,
    id,
    mode = 'overview',
    startPage = 1,
    endPage = null,
    sectionQuery = '',
    searchQuery = '',
  } = {}) {
    const bundle = await this.getReaderBundle({ scope, session, projectPath, id, includeFulltext: true })
    const { paper, outline, fulltext, notes, annotations } = bundle
    const citeKey = paper.citeKey || paper.id
    const pageMap = parsePagesFromMarkdown(fulltext)
    const totalPages = outline?.pageCount || paper.file?.pageCount || pageMap.size || 0

    const allBlocks = Array.isArray(outline?.blocks) ? outline.blocks : []
    const shortTitle = formatShortPaperTitle(paper.title, 26)

    if (mode === 'annotations') {
      return {
        id: paper.id,
        citeKey,
        title: paper.title,
        notes: notes || '',
        annotations: annotations.map(a => ({
          id: a.id,
          citation: `[${citeKey}, p.${a.page}]`,
          citeUrl: buildCitationUrl({ paperId: paper.id, annotationId: a.id, page: a.page }),
          page: a.page,
          quote: a.quote,
          comment: a.comment,
          color: a.color,
        })),
      }
    }

    if (mode === 'overview') {
      const sampleBlockId = allBlocks[0]?.id || 'p1b1'
      const sampleCiteUrl = buildCitationUrl({ paperId: paper.id, blockId: sampleBlockId, page: allBlocks[0]?.page || 1 })
      return {
        id: paper.id,
        citeKey,
        title: paper.title,
        authors: paper.authors,
        year: paper.year,
        venue: paper.venue,
        identifiers: paper.identifiers,
        starred: Boolean(paper.starred),
        readingStatus: paper.readingStatus,
        tags: paper.tags,
        fileState: paper.fileState,
        pageCount: totalPages,
        missingTextPages: outline?.missingTextPages || [],
        abstract: paper.abstract,
        sections: outline?.sections || [],
        annotationCount: annotations.length,
        notesPreview: notes ? notes.slice(0, 800) : '',
        citeUrlExample: sampleCiteUrl,
        guidance: paper.canReadPdf
          ? `若需核实具体实验方法、公式或数据，请继续调用 jadense_paper_read（id="${paper.id}", mode="pages" 或 "section" 或 "search"）按页读取正文，并在回答中使用返回的真实 citeUrl 输出可点击溯源链接，如 [《${shortTitle}》 p.1](${sampleCiteUrl})。`
          : '此条目当前仅有题录元数据，无本地 PDF 全文；请仅依据摘要作答并明确说明未核阅全文。',
      }
    }

    if (!paper.canReadPdf || pageMap.size === 0) {
      return {
        id: paper.id,
        citeKey,
        title: paper.title,
        fileState: paper.fileState,
        error: '该论文暂无本地可提取全文（可能为纯题录条目或全部为无文字扫描图）。',
        missingTextPages: outline?.missingTextPages || [],
      }
    }

    if (mode === 'search') {
      const q = String(searchQuery || sectionQuery || '').trim().toLowerCase()
      if (!q) throw new Error('search 模式需要提供 searchQuery 关键词。')
      const matches = []
      if (allBlocks.length > 0) {
        for (const blk of allBlocks) {
          if (String(blk.text || '').toLowerCase().includes(q)) {
            matches.push({
              page: blk.page,
              blockId: blk.id,
              citation: `[${citeKey}, p.${blk.page}]`,
              citeUrl: buildCitationUrl({ paperId: paper.id, blockId: blk.id, page: blk.page }),
              excerpt: blk.text,
            })
            if (matches.length >= 15) break
          }
        }
      }
      if (matches.length === 0) {
        for (const [page, text] of pageMap.entries()) {
          const lower = text.toLowerCase()
          let pos = 0
          while ((pos = lower.indexOf(q, pos)) !== -1 && matches.length < 15) {
            const from = Math.max(0, pos - 160)
            const to = Math.min(text.length, pos + q.length + 240)
            matches.push({
              page,
              citation: `[${citeKey}, p.${page}]`,
              citeUrl: buildCitationUrl({ paperId: paper.id, page }),
              excerpt: text.slice(from, to).trim(),
            })
            pos += q.length + 80
          }
          if (matches.length >= 15) break
        }
      }
      return {
        id: paper.id,
        citeKey,
        title: paper.title,
        query: q,
        matchCount: matches.length,
        matches,
        missingTextPages: outline?.missingTextPages || [],
      }
    }

    let fromPage = Math.max(1, Number(startPage) || 1)
    let toPage = endPage ? Math.min(totalPages, Number(endPage)) : Math.min(totalPages, fromPage + 4)

    if (mode === 'section' && sectionQuery) {
      const sq = String(sectionQuery).trim().toLowerCase()
      const sec = (outline?.sections || []).find(s => String(s.title || '').toLowerCase().includes(sq))
      if (sec) {
        fromPage = sec.startPage
        toPage = Math.min(sec.endPage || sec.startPage + 3, sec.startPage + 5)
      } else {
        for (const [p, text] of pageMap.entries()) {
          if (text.toLowerCase().includes(sq)) {
            fromPage = p
            toPage = Math.min(totalPages, p + 3)
            break
          }
        }
      }
    }

    const cappedTo = Math.min(totalPages, Math.max(fromPage, Math.min(toPage, fromPage + 7)))
    const missingSet = new Set(outline?.missingTextPages || [])
    const missingInRange = []
    const pagesOut = []
    for (let p = fromPage; p <= cappedTo; p++) {
      if (missingSet.has(p)) missingInRange.push(p)
      const pageBlocks = allBlocks
        .filter(b => Number(b.page) === p)
        .map(b => ({
          id: b.id,
          citeUrl: buildCitationUrl({ paperId: paper.id, blockId: b.id, page: p }),
          text: b.text,
        }))
      pagesOut.push({
        page: p,
        citation: `[${citeKey}, p.${p}]`,
        citeUrl: buildCitationUrl({ paperId: paper.id, page: p }),
        missingTextLayer: missingSet.has(p),
        text: pageMap.get(p) || '',
        blocks: pageBlocks,
      })
    }

    return {
      id: paper.id,
      citeKey,
      title: paper.title,
      pageRange: [fromPage, cappedTo],
      totalPages,
      hasMorePages: cappedTo < totalPages,
      nextStartPage: cappedTo < totalPages ? cappedTo + 1 : null,
      missingTextPagesInRange: missingInRange,
      pages: pagesOut,
    }
  }

  /**
   * 对话证据溯源定位解析器（jadense-cite:// -> 本地权威题录 + 原文段落 + 归一化页内坐标）。
   * 按 批注 ID -> 段落块 ID -> 引文文本模糊匹配 -> 页码兜底 四级解析，未知或已移除文献安全返回 found: false。
   */
  async resolveCitation({
    scope = 'auto',
    session = null,
    projectPath = null,
    paperId,
    blockId = '',
    annotationId = '',
    page = null,
    quoteHint = '',
  } = {}) {
    if (!paperId) {
      return { found: false, reason: 'missing_paper_id', message: '缺少文献标识。' }
    }

    let target = await this.resolveLibraryTarget(scope, session, projectPath)
    let paper = await this.findPaper(target.root, paperId)

    // 当前作用域未命中时，自动在全局库与当前宿主已授权的其余工作区文献库间回退检索
    if (!paper && scope === 'auto') {
      const globalTarget = await this.resolveLibraryTarget('global', session, null)
      if (resolve(globalTarget.root).toLowerCase() !== resolve(target.root).toLowerCase()) {
        const globalHit = await this.findPaper(globalTarget.root, paperId)
        if (globalHit) {
          target = globalTarget
          paper = globalHit
        }
      }
      if (!paper) {
        const scopesInfo = await this.listScopes(session).catch(() => ({ scopes: [] }))
        for (const sc of scopesInfo.scopes || []) {
          if (sc.scope !== 'project' || !sc.path) continue
          if (resolve(sc.path).toLowerCase() === resolve(target.root).toLowerCase()) continue
          const wsHit = await this.findPaper(sc.path, paperId)
          if (wsHit) {
            target = { scope: 'project', root: sc.path, papersDir: 'papers', label: sc.label }
            paper = wsHit
            break
          }
        }
      }
    }

    if (!paper) {
      return {
        found: false,
        reason: 'paper_not_found',
        paperId,
        message: '未在本地文献库中找到该引用对应的论文，可能已被移除或来自其他设备。',
      }
    }

    const annotations = await this.readAnnotations(target.root, paper.id)
    const { outline } = await this.ensureParsed(target.root, paper).catch(() => ({ outline: null }))
    const totalPages = Math.max(1, outline?.pageCount || paper.file?.pageCount || 1)
    const paperSummary = {
      id: paper.id,
      title: paper.title,
      shortTitle: formatShortPaperTitle(paper.title, 28),
      authors: paper.authors || [],
      year: paper.year || null,
      venue: paper.venue || '',
      canReadPdf: Boolean(paper.canReadPdf),
      pageCount: totalPages,
    }
    const baseOut = {
      found: true,
      scope: target.scope,
      projectPath: target.scope === 'project' ? target.root : null,
      paper: paperSummary,
    }

    // 1. 优先精确匹配批注 ID
    const effAnnId = annotationId || (String(blockId).startsWith('ann_') ? blockId : '')
    if (effAnnId) {
      const ann = annotations.find(a => a.id === effAnnId)
      if (ann) {
        return {
          ...baseOut,
          matchKind: ann.rects?.length ? 'annotation' : 'page',
          annotationId: ann.id,
          blockId: ann.blockId || '',
          page: Math.min(totalPages, Math.max(1, Number(ann.page) || 1)),
          quote: ann.quote || ann.comment || '',
          comment: ann.comment || '',
          rects: Array.isArray(ann.rects) ? ann.rects : [],
        }
      }
    }

    // 2. 精确匹配段落块 ID（如 p1b2）
    const blocks = Array.isArray(outline?.blocks) ? outline.blocks : []
    const cleanBlockId = String(blockId || '').trim().toLowerCase()
    if (cleanBlockId) {
      const blk = blocks.find(b => String(b.id || '').toLowerCase() === cleanBlockId)
      if (blk) {
        return {
          ...baseOut,
          matchKind: blk.rects?.length ? 'block' : 'page',
          blockId: blk.id,
          page: Math.min(totalPages, Math.max(1, Number(blk.page) || 1)),
          quote: blk.text || '',
          comment: '',
          rects: Array.isArray(blk.rects) ? blk.rects : [],
        }
      }
    }

    // 3. 若附带引文摘录提示（或 blockId 未命中），在目标页或全文段落块中执行高置信度子串/词元匹配
    const cleanQuote = String(quoteHint || '').replace(/\s+/g, ' ').trim()
    if (cleanQuote.length >= 6 && blocks.length > 0) {
      const needle = cleanQuote.toLowerCase().slice(0, 96)
      const preferredPage = Number(page) >= 1 ? Number(page) : null
      const pool = preferredPage
        ? [...blocks.filter(b => b.page === preferredPage), ...blocks.filter(b => b.page !== preferredPage)]
        : blocks
      const substringHit = pool.find(b => {
        const hay = String(b.text || '').toLowerCase()
        return hay.includes(needle) || (hay.length >= 16 && needle.includes(hay.slice(0, 48)))
      })
      if (substringHit) {
        return {
          ...baseOut,
          matchKind: substringHit.rects?.length ? 'quote' : 'page',
          blockId: substringHit.id,
          page: Math.min(totalPages, Math.max(1, Number(substringHit.page) || 1)),
          quote: substringHit.text,
          comment: '',
          rects: Array.isArray(substringHit.rects) ? substringHit.rects : [],
        }
      }
    }

    // 4. 页码级定位兜底
    const fallbackPage = Math.min(totalPages, Math.max(1, Number(page) || 1))
    const pageEntry = (outline?.pages || []).find(p => Number(p.page) === fallbackPage)
    const firstBlockOnPage = blocks.find(b => Number(b.page) === fallbackPage)
    return {
      ...baseOut,
      matchKind: 'page',
      blockId: '',
      page: fallbackPage,
      quote: cleanQuote || firstBlockOnPage?.text || pageEntry?.preview || paper.abstract?.slice(0, 220) || '',
      comment: '',
      rects: [],
    }
  }

  /**
   * 导出选定或全部文献的标准引用文本。
   */
  async exportCitations({ scope = 'auto', session = null, projectPath = null, ids = null, format = 'bibtex' } = {}) {
    const target = await this.resolveLibraryTarget(scope, session, projectPath)
    const all = await this.readAllMetas(target.root)
    const selected = Array.isArray(ids) && ids.length
      ? all.filter(p => ids.includes(p.id) || ids.includes(p.citeKey))
      : all
    return {
      format,
      count: selected.length,
      content: exportBibliography(selected, format),
    }
  }

  /**
   * 为当前会话构建轻量文献上下文摘要（供 ResearchModeCoordinator 注入 systemPrompt）。
   */
  async summarizeForPrompt(session, workspace) {
    const useWorkspace = Boolean(workspace?.path && workspace?.hasLibraryDir)
    const target = useWorkspace
      ? { scope: 'project', root: workspace.path }
      : { scope: 'global', root: await this.modeCoordinator.getGlobalLibraryRoot() }
    const all = await this.readAllMetas(target.root).catch(() => [])
    if (all.length === 0) {
      return ''
    }
    const pdfCount = all.filter(p => p.canReadPdf).length
    const starred = all.filter(p => p.starred).slice(0, 6)
    const sample = (starred.length ? starred : all.slice(0, 5))
      .map(p => {
        const firstAuth = p.authors?.[0] ? `${p.authors[0]}${p.authors.length > 1 ? ' 等' : ''}, ` : ''
        return `《${formatShortPaperTitle(p.title, 36)}》(${firstAuth}${p.year || 'n.d.'}, id=${p.id})${p.canReadPdf ? '' : ' [仅题录]'}`
      })
      .join('；')
    return `- 本地文献库概览（${useWorkspace ? `当前工作区：${workspace.title || basename(workspace.path)}` : '全局库'}）：共 ${all.length} 篇（${pdfCount} 篇含本地 PDF 原件）。代表条目：${sample}`
  }
}
