// 攻玉论文全流程 Harness 文稿台账、写作范式库与合规导出编排存储（纯 Node.js）：
// 1. 项目级过程台账统一收纳于 <workspace>/.jadense/paper-harness/（术语账本、主张—证据表、唯一返修台账、精读卡），保持根目录零垃圾文件且原地原子更新；
// 2. 支持全局个人范式库（$DSH_HOME/jadense/paper-harness/exemplars/）与项目范式库双层继承检索，强制记录 Do-Not-Copy 原句禁区；
// 3. 桥接 PaperLibraryStore（精读卡一键同步文献笔记）与纯 Node 原生 OMML Word 编译器（export_docx）。

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { locations } from './files.js'
import { atomicWriteDocxFile, compileMarkdownToDocxBytes } from './paper-docx-exporter.js'
import { resolveSessionWorkspace } from './research-mode.js'
import { ingestLocalFile } from './slides-ingest.js'

async function atomicWriteJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

async function atomicWriteText(filePath, content) {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${randomUUID()}`
  try {
    await writeFile(tmp, String(content || ''), 'utf8')
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

async function readJsonOrDefault(filePath, fallback) {
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : structuredClone(fallback)
  } catch {
    return structuredClone(fallback)
  }
}

function slugifyId(raw, prefix = 'item') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return clean || `${prefix}-${randomUUID().slice(0, 8)}`
}

export const VALID_EXEMPLAR_DIMENSIONS = [
  'motivation',
  'gap_transition',
  'mechanism_walkthrough',
  'experiment_setup',
  'result_interpretation',
  'ablation_synthesis',
  'limitation_framing',
  'abstract_compression',
]

export class PaperManuscriptStore {
  constructor({
    ctx,
    dshHome,
    paperStore = null,
    resolveAgentPath = null,
  }) {
    this.ctx = ctx
    this.dshHome = dshHome
    this.paperStore = paperStore
    this.resolveAgentPath = resolveAgentPath
    this.locks = new Map()
  }

  async withLock(key, fn) {
    const prev = this.locks.get(key) || Promise.resolve()
    let release
    const gate = new Promise(r => {
      release = r
    })
    this.locks.set(key, prev.then(() => gate, () => gate))
    await prev.catch(() => {})
    try {
      return await fn()
    } finally {
      release()
      if (this.locks.get(key) === gate) this.locks.delete(key)
    }
  }

  projectHarnessDir(workspacePath) {
    if (!workspacePath) throw new Error('请先在 DSH 中打开一个课题工作区目录。')
    return join(resolve(workspacePath), '.jadense', 'paper-harness')
  }

  globalExemplarFile() {
    return join(resolve(this.dshHome), 'jadense', 'paper-harness', 'exemplars', 'index.json')
  }

  projectExemplarFile(workspacePath) {
    return join(this.projectHarnessDir(workspacePath), 'exemplars', 'index.json')
  }

  async resolveWorkspaceRoot(session, explicitWorkspacePath = null) {
    if (explicitWorkspacePath && isAbsolute(explicitWorkspacePath)) {
      return resolve(explicitWorkspacePath)
    }
    if (session) {
      const ws = await resolveSessionWorkspace(this.ctx, session).catch(() => null)
      if (ws?.path) return resolve(ws.path)
      const roots = await locations(this.ctx, session).catch(() => null)
      if (roots?.project) return resolve(roots.project)
      if (roots?.cwd) return resolve(roots.cwd)
    }
    throw new Error('当前会话未绑定课题工作目录，请先打开工作区文件夹。')
  }

  /**
   * 校验受控输出路径：必须位于当前工作区内，且严禁写入 papers/ 论文原件目录。
   */
  async resolveSafeWorkspaceOutputPath(rawOutputPath, workspaceRoot) {
    if (!rawOutputPath || typeof rawOutputPath !== 'string' || !rawOutputPath.trim()) {
      throw new Error('请提供有效的输出文件路径（如 outputPath="manuscript.docx"）。')
    }
    const wsReal = await realpath(workspaceRoot).catch(() => resolve(workspaceRoot))
    const candidate = isAbsolute(rawOutputPath)
      ? resolve(rawOutputPath)
      : resolve(wsReal, rawOutputPath)
    const rel = relative(wsReal, candidate)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      throw new Error('安全拦截：导出文件路径必须位于当前课题工作区目录内部。')
    }
    const normRel = rel.split(sep).join('/')
    if (normRel === 'papers' || normRel.startsWith('papers/')) {
      throw new Error('安全拦截：禁止向 papers/ 论文原件保护目录写入生成文档。')
    }
    return candidate
  }

  async getProjectState(workspacePath) {
    const baseDir = this.projectHarnessDir(workspacePath)
    const [termsDoc, claimsDoc, revDoc, cardsIndex, projExemplars] = await Promise.all([
      readJsonOrDefault(join(baseDir, 'terminology-ledger.json'), { version: 1, updatedAt: null, items: [] }),
      readJsonOrDefault(join(baseDir, 'claim-evidence.json'), { version: 1, updatedAt: null, items: [] }),
      readJsonOrDefault(join(baseDir, 'revision-ledger.json'), {
        version: 1,
        decisionType: 'unknown',
        updatedAt: null,
        items: [],
      }),
      readJsonOrDefault(join(baseDir, 'cards', 'index.json'), { version: 1, items: [] }),
      readJsonOrDefault(this.projectExemplarFile(workspacePath), {
        version: 1,
        defaultIds: [],
        items: [],
      }),
    ])
    return {
      workspacePath: resolve(workspacePath),
      terminology: termsDoc.items || [],
      claims: claimsDoc.items || [],
      revisionLedger: {
        decisionType: revDoc.decisionType || 'unknown',
        updatedAt: revDoc.updatedAt,
        items: revDoc.items || [],
      },
      cards: cardsIndex.items || [],
      projectExemplarCount: (projExemplars.items || []).length,
    }
  }

  /**
   * 生成供已激活会话注入的精简台账概览行（无台账时返回空数组，不占用多余上下文）。
   */
  async summarizeForPrompt(workspacePath) {
    const state = await this.getProjectState(workspacePath)
    const lines = []
    if (state.terminology.length > 0) {
      const sample = state.terminology
        .slice(0, 8)
        .map(t => `\`${t.canonical}\`${t.firstUse ? `(${t.firstUse})` : ''}`)
        .join('、')
      lines.push(`- 术语账本（已锁定 ${state.terminology.length} 项）：${sample}${state.terminology.length > 8 ? ' 等' : ''}`)
    }
    if (state.claims.length > 0) {
      const pendingCount = state.claims.filter(c => c.evidenceTier === 'pending_slot').length
      lines.push(`- 主张—证据表：共 ${state.claims.length} 条核心主张${pendingCount > 0 ? `（含 ${pendingCount} 条待补证据槽位）` : ''}`)
    }
    if (state.revisionLedger.items.length > 0) {
      const needInput = state.revisionLedger.items.filter(r => r.status === 'AUTHOR_INPUT_NEEDED').length
      const resolved = state.revisionLedger.items.filter(r => r.status === 'resolved').length
      lines.push(
        `- 返修台账（裁定类型：${state.revisionLedger.decisionType}）：共 ${state.revisionLedger.items.length} 条审稿意见（已完成 ${resolved} 条${needInput > 0 ? `，待作者补充数据 ${needInput} 条` : ''}）`,
      )
    }
    if (state.cards.length > 0 || state.projectExemplarCount > 0) {
      lines.push(`- 已沉淀精读卡 ${state.cards.length} 份 · 项目写作范式卡 ${state.projectExemplarCount} 张`)
    }
    return lines
  }

  async upsertTerminology(workspacePath, { terms = [], replaceAll = false } = {}) {
    if (!Array.isArray(terms) || terms.length === 0) {
      throw new Error('请提供非空的 terms 数组（每项含 canonical、可选 firstUse、variants、decision）。')
    }
    const file = join(this.projectHarnessDir(workspacePath), 'terminology-ledger.json')
    return this.withLock(`terms:${resolve(workspacePath).toLowerCase()}`, async () => {
      const doc = replaceAll
        ? { version: 1, updatedAt: null, items: [] }
        : await readJsonOrDefault(file, { version: 1, updatedAt: null, items: [] })
      const byCanonical = new Map((doc.items || []).map(item => [item.canonical.toLowerCase(), item]))

      for (const raw of terms) {
        const canonical = String(raw?.canonical || raw?.term || '').trim()
        if (!canonical) continue
        const key = canonical.toLowerCase()
        const prev = byCanonical.get(key) || {}
        const variants = Array.isArray(raw.variants)
          ? [...new Set(raw.variants.map(v => String(v || '').trim()).filter(v => v && v !== canonical))]
          : (prev.variants || [])
        byCanonical.set(key, {
          canonical,
          firstUse: raw.firstUse !== undefined ? String(raw.firstUse || '').trim() : (prev.firstUse || ''),
          variants,
          category: String(raw.category || prev.category || 'general').trim(),
          decision: String(raw.decision || prev.decision || 'lock_canonical').trim(),
        })
      }

      const nextDoc = {
        version: 1,
        updatedAt: new Date().toISOString(),
        items: [...byCanonical.values()],
      }
      await atomicWriteJson(file, nextDoc)
      return {
        totalTerms: nextDoc.items.length,
        items: nextDoc.items,
      }
    })
  }

  async upsertClaims(workspacePath, { claims = [], replaceAll = false } = {}) {
    if (!Array.isArray(claims) || claims.length === 0) {
      throw new Error('请提供非空的 claims 数组（每项含 id、claim、evidenceTier、sourceAnchor）。')
    }
    const file = join(this.projectHarnessDir(workspacePath), 'claim-evidence.json')
    const validTiers = new Set(['local_read_pdf', 'experiment_data', 'verified_bib', 'pending_slot'])
    return this.withLock(`claims:${resolve(workspacePath).toLowerCase()}`, async () => {
      const doc = replaceAll
        ? { version: 1, updatedAt: null, items: [] }
        : await readJsonOrDefault(file, { version: 1, updatedAt: null, items: [] })
      const byId = new Map((doc.items || []).map(item => [item.id, item]))

      claims.forEach((raw, idx) => {
        const statement = String(raw?.claim || raw?.statement || '').trim()
        if (!statement) return
        const id = String(raw?.id || `C${byId.size + idx + 1}`).trim()
        const prev = byId.get(id) || {}
        const tier = validTiers.has(raw.evidenceTier)
          ? raw.evidenceTier
          : (prev.evidenceTier || 'pending_slot')
        byId.set(id, {
          id,
          section: String(raw.section || prev.section || '').trim(),
          claim: statement,
          evidenceTier: tier,
          sourceAnchor: String(raw.sourceAnchor || raw.citeUrl || prev.sourceAnchor || '').trim(),
          modalityBound: String(raw.modalityBound || prev.modalityBound || '').trim(),
        })
      })

      const nextDoc = {
        version: 1,
        updatedAt: new Date().toISOString(),
        items: [...byId.values()],
      }
      await atomicWriteJson(file, nextDoc)
      return {
        totalClaims: nextDoc.items.length,
        items: nextDoc.items,
      }
    })
  }

  async upsertRevisionLedger(workspacePath, { decisionType, items = [], replaceAll = false } = {}) {
    const file = join(this.projectHarnessDir(workspacePath), 'revision-ledger.json')
    return this.withLock(`revisions:${resolve(workspacePath).toLowerCase()}`, async () => {
      const doc = replaceAll
        ? { version: 1, decisionType: 'unknown', updatedAt: null, items: [] }
        : await readJsonOrDefault(file, { version: 1, decisionType: 'unknown', updatedAt: null, items: [] })

      if (decisionType && ['major', 'minor', 'resubmit', 'conference-rebuttal', 'unknown'].includes(decisionType)) {
        doc.decisionType = decisionType
      }
      const byId = new Map((doc.items || []).map(it => [it.id, it]))

      items.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return
        const id = String(raw.id || `R1-C${byId.size + idx + 1}`).trim()
        const prev = byId.get(id) || {}
        const needsNewData = raw.needsNewData !== undefined ? Boolean(raw.needsNewData) : Boolean(prev.needsNewData)
        const authorDataProvided = raw.authorDataProvided !== undefined
          ? Boolean(raw.authorDataProvided)
          : Boolean(prev.authorDataProvided)

        let status = String(raw.status || prev.status || 'pending').trim()
        // 硬保护：凡需补新实验数据但作者尚未提供真实数据的条目，强制锁定为 AUTHOR_INPUT_NEEDED，杜绝空头承诺已补完
        if (needsNewData && !authorDataProvided) {
          status = 'AUTHOR_INPUT_NEEDED'
        }

        byId.set(id, {
          id,
          reviewer: String(raw.reviewer || prev.reviewer || id.split('-')[0] || 'Reviewer').trim(),
          severity: String(raw.severity || prev.severity || 'major').trim(),
          commentSummary: String(raw.commentSummary || raw.comment || prev.commentSummary || '').trim(),
          strategy: String(raw.strategy || prev.strategy || '').trim(),
          manuscriptLocation: String(raw.manuscriptLocation || prev.manuscriptLocation || '').trim(),
          quotedRevision: String(raw.quotedRevision || prev.quotedRevision || '').trim(),
          needsNewData,
          authorDataProvided,
          requiredDataSpec: String(raw.requiredDataSpec || prev.requiredDataSpec || '').trim(),
          status,
        })
      })

      const nextDoc = {
        version: 1,
        decisionType: doc.decisionType || 'unknown',
        updatedAt: new Date().toISOString(),
        items: [...byId.values()],
      }
      await atomicWriteJson(file, nextDoc)
      return nextDoc
    })
  }

  async savePaperCard(workspacePath, {
    cardId = '',
    title = '',
    paperId = '',
    mode = 'card',
    locatorState = 'page-grounded',
    markdown = '',
    syncToLibraryNotes = false,
    session = null,
  } = {}) {
    if (!markdown || !String(markdown).trim()) {
      throw new Error('精读卡或导读内容（markdown）不能为空。')
    }
    const validLocators = ['page-grounded', 'structure-grounded', 'source-limited']
    const loc = validLocators.includes(locatorState) ? locatorState : 'page-grounded'
    const id = slugifyId(cardId || paperId || title, 'card')
    const baseDir = join(this.projectHarnessDir(workspacePath), 'cards')
    const mdFile = join(baseDir, `${id}.md`)
    const idxFile = join(baseDir, 'index.json')

    let syncedPaper = false
    await this.withLock(`cards:${resolve(workspacePath).toLowerCase()}`, async () => {
      await atomicWriteText(mdFile, markdown)
      const idxDoc = await readJsonOrDefault(idxFile, { version: 1, items: [] })
      const items = (idxDoc.items || []).filter(it => it.id !== id)
      items.unshift({
        id,
        title: String(title || id).trim(),
        paperId: String(paperId || '').trim() || null,
        mode: mode === 'bilingual' ? 'bilingual' : mode === 'xray' ? 'xray' : 'card',
        locatorState: loc,
        filePath: `.jadense/paper-harness/cards/${id}.md`,
        updatedAt: new Date().toISOString(),
      })
      await atomicWriteJson(idxFile, { version: 1, items })
    })

    if (syncToLibraryNotes && paperId && this.paperStore) {
      try {
        await this.paperStore.updatePaper({
          scope: 'auto',
          session,
          projectPath: resolve(workspacePath),
          id: paperId,
          patch: { notes: String(markdown) },
        })
        syncedPaper = true
      } catch {
        syncedPaper = false
      }
    }

    return {
      id,
      locatorState: loc,
      savedPath: `.jadense/paper-harness/cards/${id}.md`,
      syncedToLibraryNotes: syncedPaper,
    }
  }

  async saveExemplar({
    scope = 'project',
    workspacePath = null,
    exemplar = {},
  } = {}) {
    const targetScope = scope === 'global' ? 'global' : 'project'
    if (targetScope === 'project' && !workspacePath) {
      throw new Error('保存到项目范式库需要当前课题工作区路径，或改传 scope="global" 存入个人全局范式库。')
    }
    const title = String(exemplar.title || exemplar.sourceTitle || '').trim()
    const patternSummary = String(exemplar.patternSummary || exemplar.moves || '').trim()
    if (!title || !patternSummary) {
      throw new Error('登记写作范式卡必须同时提供来源标题（title）与抽象论证结构总结（patternSummary），未完成的空骨架不能登记。')
    }
    const dimension = VALID_EXEMPLAR_DIMENSIONS.includes(exemplar.dimension)
      ? exemplar.dimension
      : 'motivation'
    const doNotCopyPhrases = Array.isArray(exemplar.doNotCopyPhrases)
      ? exemplar.doNotCopyPhrases.map(s => String(s || '').trim()).filter(Boolean)
      : []

    const id = slugifyId(exemplar.id || `${title}-${dimension}`, 'ex')
    const file = targetScope === 'global'
      ? this.globalExemplarFile()
      : this.projectExemplarFile(workspacePath)

    return this.withLock(`exemplars:${file.toLowerCase()}`, async () => {
      const doc = await readJsonOrDefault(file, { version: 1, defaultIds: [], items: [] })
      const others = (doc.items || []).filter(it => it.id !== id)
      const entry = {
        id,
        scope: targetScope,
        title,
        dimension,
        section: String(exemplar.section || '').trim(),
        venue: String(exemplar.venue || '').trim(),
        sourceAnchor: String(exemplar.sourceAnchor || '').trim(),
        patternSummary,
        sentenceSkeletons: Array.isArray(exemplar.sentenceSkeletons)
          ? exemplar.sentenceSkeletons.map(s => String(s || '').trim()).filter(Boolean)
          : [],
        doNotCopyPhrases,
        tags: Array.isArray(exemplar.tags)
          ? exemplar.tags.map(s => String(s || '').trim()).filter(Boolean)
          : [],
        updatedAt: new Date().toISOString(),
      }
      others.unshift(entry)
      const defaultIds = Array.isArray(doc.defaultIds) ? [...doc.defaultIds] : []
      if (exemplar.setAsDefault === true && !defaultIds.includes(id)) {
        defaultIds.push(id)
      }
      await atomicWriteJson(file, {
        version: 1,
        defaultIds,
        items: others,
      })
      return entry
    })
  }

  async queryExemplars({
    workspacePath = null,
    dimension = '',
    section = '',
    query = '',
    limit = 10,
  } = {}) {
    const [globalDoc, projDoc] = await Promise.all([
      readJsonOrDefault(this.globalExemplarFile(), { version: 1, defaultIds: [], items: [] }),
      workspacePath
        ? readJsonOrDefault(this.projectExemplarFile(workspacePath), { version: 1, defaultIds: [], items: [] })
        : Promise.resolve({ version: 1, defaultIds: [], items: [] }),
    ])

    // 项目设定的默认范式优先，若项目未设定默认则继承全局默认范式
    const effectiveDefaultIds = new Set(
      (projDoc.defaultIds?.length ? projDoc.defaultIds : globalDoc.defaultIds) || [],
    )

    const mergedMap = new Map()
    for (const item of globalDoc.items || []) {
      mergedMap.set(`global:${item.id}`, { ...item, scope: 'global', isDefault: effectiveDefaultIds.has(item.id) })
    }
    for (const item of projDoc.items || []) {
      mergedMap.set(`project:${item.id}`, { ...item, scope: 'project', isDefault: effectiveDefaultIds.has(item.id) })
    }

    const qLower = String(query || '').trim().toLowerCase()
    const secLower = String(section || '').trim().toLowerCase()
    const dimLower = String(dimension || '').trim().toLowerCase()

    let list = [...mergedMap.values()].filter(it => {
      if (dimLower && it.dimension.toLowerCase() !== dimLower) return false
      if (secLower && it.section && !it.section.toLowerCase().includes(secLower)) return false
      if (qLower) {
        const hay = [it.title, it.dimension, it.section, it.venue, it.patternSummary, ...(it.tags || [])]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(qLower)) return false
      }
      return true
    })

    // 匹配当前问题时，默认范式与当前课题范式排在前面
    list.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
      if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    })

    const maxItems = Math.max(1, Math.min(50, Number(limit) || 10))
    return {
      total: list.length,
      items: list.slice(0, maxItems),
    }
  }

  async handle(input = {}, session = null, _signal = undefined, exec = null) {
    const action = String(input.action || 'get_state').toLowerCase()

    if (action === 'query_exemplars' || action === 'list_exemplars') {
      const wsPath = await this.resolveWorkspaceRoot(session, input.workspacePath).catch(() => null)
      return this.queryExemplars({
        workspacePath: wsPath,
        dimension: input.dimension || '',
        section: input.section || '',
        query: input.query || '',
        limit: input.limit,
      })
    }

    if (action === 'save_exemplar') {
      const targetScope = input.scope === 'global' ? 'global' : 'project'
      const wsPath = targetScope === 'project'
        ? await this.resolveWorkspaceRoot(session, input.workspacePath)
        : null
      return this.saveExemplar({
        scope: targetScope,
        workspacePath: wsPath,
        exemplar: input.exemplar || input,
      })
    }

    const workspacePath = await this.resolveWorkspaceRoot(session, input.workspacePath)

    if (action === 'get_state') {
      return this.getProjectState(workspacePath)
    }
    if (action === 'upsert_terms') {
      return this.upsertTerminology(workspacePath, {
        terms: input.terms,
        replaceAll: Boolean(input.replaceAll),
      })
    }
    if (action === 'upsert_claims') {
      return this.upsertClaims(workspacePath, {
        claims: input.claims,
        replaceAll: Boolean(input.replaceAll),
      })
    }
    if (action === 'upsert_revisions') {
      return this.upsertRevisionLedger(workspacePath, {
        decisionType: input.decisionType,
        items: input.items,
        replaceAll: Boolean(input.replaceAll),
      })
    }
    if (action === 'save_card') {
      return this.savePaperCard(workspacePath, {
        cardId: input.cardId || input.id || '',
        title: input.title || '',
        paperId: input.paperId || '',
        mode: input.mode || 'card',
        locatorState: input.locatorState || 'page-grounded',
        markdown: input.markdown || input.content || '',
        syncToLibraryNotes: Boolean(input.syncToLibraryNotes),
        session,
      })
    }
    if (action === 'ingest_manuscript' || action === 'inspect_manuscript') {
      if (!input.filePath) throw new Error('请提供工作区内的文稿路径 filePath（支持 .md / .tex / .docx / .bib）。')
      const resolved = exec && this.resolveAgentPath
        ? await this.resolveAgentPath(input.filePath, session)
        : resolve(workspacePath, input.filePath)
      const parsed = await ingestLocalFile(resolved)
      // 去除二进制字节避免撑大 Agent 上下文
      const safeMedia = Array.isArray(parsed.media)
        ? parsed.media.map(({ bytes: _b, ...rest }) => rest)
        : undefined
      return {
        ...parsed,
        ...(safeMedia ? { media: safeMedia } : {}),
      }
    }
    if (action === 'export_docx') {
      let markdown = typeof input.markdown === 'string' ? input.markdown : ''
      let baseDir = workspacePath
      if (!markdown && input.manuscriptPath) {
        const resolvedMs = exec && this.resolveAgentPath
          ? await this.resolveAgentPath(input.manuscriptPath, session)
          : resolve(workspacePath, input.manuscriptPath)
        if (extname(resolvedMs).toLowerCase() === '.docx') {
          const ing = await ingestLocalFile(resolvedMs)
          markdown = ing.fullText || ''
        } else {
          markdown = await readFile(resolvedMs, 'utf8')
        }
        baseDir = dirname(resolvedMs)
      }
      if (!markdown.trim()) {
        throw new Error('请提供 markdown 文本或工作区内的 manuscriptPath（.md）以编译导出 Word 文档。')
      }

      let bibText = typeof input.bibText === 'string' ? input.bibText : ''
      if (!bibText && input.bibPath) {
        const resolvedBib = exec && this.resolveAgentPath
          ? await this.resolveAgentPath(input.bibPath, session)
          : resolve(baseDir, input.bibPath)
        bibText = await readFile(resolvedBib, 'utf8')
      }

      let baseTemplateBytes = null
      let resolvedTemplatePath = ''
      if (input.baseTemplatePath) {
        resolvedTemplatePath = exec && this.resolveAgentPath
          ? await this.resolveAgentPath(input.baseTemplatePath, session)
          : resolve(workspacePath, input.baseTemplatePath)
        const tplStat = await stat(resolvedTemplatePath)
        if (!tplStat.isFile()) throw new Error('指定的 baseTemplatePath 不是有效文件。')
        baseTemplateBytes = await readFile(resolvedTemplatePath)
      }

      const dryRun = Boolean(input.dryRun)
      const rawOut = input.outputPath || (input.manuscriptPath
        ? input.manuscriptPath.replace(/\.[^.]+$/, '.docx')
        : 'manuscript.docx')
      const safeOutputPath = dryRun ? null : await this.resolveSafeWorkspaceOutputPath(rawOut, workspacePath)

      const compiled = await compileMarkdownToDocxBytes({
        markdown,
        bibText,
        presetId: input.preset || '',
        citationStyle: input.citationStyle || '',
        titleOverride: input.title || '',
        baseDir,
        resolveImageBytes: async imgRef => {
          const resolvedImg = exec && this.resolveAgentPath
            ? await this.resolveAgentPath(isAbsolute(imgRef) ? imgRef : join(baseDir, imgRef), session)
            : resolve(baseDir, imgRef)
          return readFile(resolvedImg)
        },
        baseTemplateBytes,
        keepUntilText: input.keepUntilText || '',
        dryRun,
        forceDraft: Boolean(input.forceDraft),
      })

      if (!dryRun && compiled.ok && compiled.bytes && safeOutputPath) {
        await atomicWriteDocxFile(safeOutputPath, compiled.bytes, resolvedTemplatePath)
        return {
          ok: true,
          outputPath: safeOutputPath,
          relativeOutputPath: relative(workspacePath, safeOutputPath).split(sep).join('/'),
          preset: compiled.preset,
          citationStyle: compiled.citationStyle,
          byteLength: compiled.bytes.byteLength,
          stats: compiled.stats,
          gates: compiled.gates,
        }
      }

      return {
        ok: compiled.ok,
        dryRun,
        outputPath: null,
        preset: compiled.preset,
        citationStyle: compiled.citationStyle,
        stats: compiled.stats,
        gates: compiled.gates,
      }
    }

    throw new Error(
      `未知 jadense_paper_manuscript 操作：${action}（支持 get_state / upsert_terms / upsert_claims / upsert_revisions / save_card / save_exemplar / query_exemplars / ingest_manuscript / export_docx）。`,
    )
  }
}
