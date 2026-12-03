// Host 服务将侧栏、主视图与 Agent 的相同操作路由到同一个用户账号与本地科研工作区，模型输入不能指定账号或越界目录。
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { downloadSource, locations, installSkill, localFiles, paperDirectory, paperRoots, transfer } from './files.js'
import { LiteratureService } from './literature-service.js'
import { SCHOLAR_ALL_SOURCE_IDS } from './scholar-catalog.js'
import { queryScholar } from './scholar.js'
import { ScholarService } from './scholar-service.js'
import { getSvc, ResearchModeCoordinator, resolveSessionWorkspace } from './research-mode.js'
import { PaperLibraryStore } from './paper-store.js'
import { PaperAuditEngine } from './paper-audit.js'
import { DOCX_TYPOGRAPHY_PRESETS, SUPPORTED_CITATION_STYLES } from './paper-docx-exporter.js'
import { PaperHarnessService } from './paper-harness-service.js'
import { PaperManuscriptStore, VALID_EXEMPLAR_DIMENSIONS } from './paper-manuscript-store.js'
import { PlotfigService } from './plotfig-service.js'
import { PLOTFIG_TEMPLATES } from './plotfig-templates.js'
import { ProjectMigrationService } from './project-migration.js'
import { attachSlidePreview, renderSlideToolResult } from './slides-vision.js'
import { SlidesService } from './slides-service.js'
import { SLIDES_SCENARIOS } from './slides-theme.js'
import { pluginDataRoot } from './storage.js'

export const sidebarMethods = [
  'locations',
  'skills',
  'install',
  'local',
  'cloud',
  'favorites',
  'paperDestinations',
  'lab',
  'searchKeys',
  'saveSearchKey',
  'scholarConfig',
  'saveScholarConfig',
  'scholarBrowserEnv',
  'literatureConfig',
  'saveLiteratureConfig',
  'paperHarnessConfig',
  'savePaperHarnessConfig',
  'mode',
  'papers',
  'paperManuscript',
  'paperAudit',
  'plotfig',
  'projectMigration',
]

/** 等待宿主观察到刚提交的目录，用其解析和去重后的调用名及能力补充回执。 */
async function skillReceipt(registry, result, session, agent, signal) {
  if (!result.installed || !registry) return result
  const timeout = AbortSignal.timeout(1500)
  const lookupSignal = signal ? AbortSignal.any([timeout, signal]) : timeout
  const lookup = { cwd: session?.header?.cwd || session?.cwd, scope: agent, signal: lookupSignal }
  const file = join(result.path, 'SKILL.md')
  try {
    while (!lookupSignal.aborted) {
      const skills = await registry.list(lookup)
      const entry = skills.find((item) => item.path && relative(file, item.path) === '')
      // 同路径更新可能改名或调整可调用性。get 会回读当前文件并使改名前的缓存失效。
      const skill = entry && await registry.get(entry.name, lookup)
      if (skill?.path && relative(file, skill.path) === '')
        return { ...result, name: skill.name, ...skill.invocation }
      await delay(150, undefined, { signal: lookupSignal })
    }
  } catch {
    // 文件已原子提交；可选的发现信息延迟或不可用时仍应显示安装结果。
  }
  return result
}

export class Services {
  constructor(ctx, account, home, dataRoot = null) {
    const resolvedHome = home || process.env.DSH_HOME || join(homedir(), '.dsh')
    const resolvedDataRoot = dataRoot || pluginDataRoot(resolvedHome)
    Object.assign(this, { ctx, account, home: resolvedHome, dataRoot: resolvedDataRoot })
    this.paperPicks = new WeakMap()
    this.paperDefaults = new WeakMap()
    this.modeCoordinator = new ResearchModeCoordinator(
      ctx,
      resolvedDataRoot,
      resolvedHome,
      (session, workspace) => this.paperStore.summarizeForPrompt(session, workspace),
    )
    this.scholar = new ScholarService({
      ctx,
      dataRoot: resolvedDataRoot,
    })
    this.paperStore = new PaperLibraryStore({
      ctx,
      modeCoordinator: this.modeCoordinator,
      queryScholarFn: (qInput) => queryScholar(qInput, this.ctx?.credentials, undefined),
      doiFetchFn: (url, init) => (this.account?.request ? this.account.request(url, init) : fetch(url, init)),
    })
    this.literature = new LiteratureService({
      ctx,
      dataRoot: resolvedDataRoot,
      paperStore: this.paperStore,
      modeCoordinator: this.modeCoordinator,
    })
    this.plotfig = new PlotfigService({
      ctx,
      account,
      dshHome: resolvedHome,
      dataRoot: resolvedDataRoot,
      authorizeWorkspacePath: (rawPath, session) => this.authorizeWorkspacePath(rawPath, session),
      fetchFn: (url, init) => (this.account?.request ? this.account.request(url, init) : fetch(url, init)),
    })
    this.slides = new SlidesService({ ctx, dshHome: resolvedHome, dataRoot: resolvedDataRoot, plotfig: this.plotfig })
    this.projectMigration = new ProjectMigrationService({
      ctx,
      account: this.account,
      dshHome: resolvedHome,
      dataRoot: resolvedDataRoot,
      paperStore: this.paperStore,
    })
    this.paperManuscript = new PaperManuscriptStore({
      ctx,
      dshHome: resolvedHome,
      paperStore: this.paperStore,
      resolveAgentPath: (rawPath, session) => this.resolveAgentImportPath(rawPath, session),
    })
    this.paperHarness = new PaperHarnessService({
      ctx,
      dataRoot: resolvedDataRoot,
      dshHome: resolvedHome,
      manuscriptStore: this.paperManuscript,
      authorizeWorkspacePath: (rawPath, session) => this.authorizeWorkspacePath(rawPath, session),
    })
    this.paperAudit = new PaperAuditEngine({
      paperStore: this.paperStore,
      manuscriptStore: this.paperManuscript,
      resolveAgentPath: (rawPath, session) => this.resolveAgentImportPath(rawPath, session),
      getEffectiveConfig: session => this.paperHarness.resolveEffectiveForSession(session),
      fetchFn: (url, init) => (this.account?.request ? this.account.request(url, init) : fetch(url, init)),
      queryScholarFn: (qInput, sig) => this.scholar.executeTool(qInput, sig),
    })
    this.paperHarness.attachStores({
      manuscriptStore: this.paperManuscript,
      auditEngine: this.paperAudit,
    })
  }

  installHarness() {
    this.modeCoordinator.installPromptHooks()
    this.plotfig.installPromptHooks()
    this.slides.installPromptHooks()
    this.scholar.installPromptHooks()
    this.literature.installPromptHooks()
    this.paperHarness.installPromptHooks()
    void this.modeCoordinator.installResearchPreset()
  }

  paperRootOptions(session) {
    const { roots, owner } = paperRoots(this.ctx, session)
    const picked = this.paperPicks.get(session)
    if (picked) roots.push(picked)
    return { roots, owner }
  }
  paperDefault(roots, owner) {
    const saved = this.paperDefaults.get(owner)
    // 其他会话没有原生选择器的授权；已移除的项目也不能作为恢复目标。
    return saved && roots.some(root => root.id === saved.target && root.path === saved.rootPath)
      ? saved : { target: 'project', directory: 'papers' }
  }
  // 原生对话框产出的绝对路径只在 Host 保存。一旦重新选择或关闭会话，旧的选择不再授权写入。
  async paperDestinations(input, session, signal) {
    const { roots, owner } = this.paperRootOptions(session)
    const picker = this.ctx.get?.('directoryPicker')?.capability()
    if (input.action === 'pick') {
      if (picker?.kind !== 'native') throw new Error('此 Host 支持选择项目内的目录。')
      const selected = await picker.pick(signal ?? new AbortController().signal)
      if (!selected) return null
      const path = await realpath(selected)
      const picked = { id: 'picked:' + randomUUID(), label: '所选本地目录', path }
      this.paperPicks.set(session, picked)
      return picked
    }
    if (input.action !== 'browse') {
      const preference = this.paperDefault(roots, owner)
      return { roots, canPick: picker?.kind === 'native', defaultTarget: preference.target, defaultDirectory: preference.directory }
    }
    const root = this.paperRoot(roots, input.target)
    const current = await paperDirectory(root.path, input.directory ?? '')
    const children = (await localFiles(current)).filter(entry => entry.directory)
    return { children: children.map(entry => entry.name) }
  }
  paperRoot(roots, target = 'project') {
    const selected = roots.find(root => root.id === target)
    // cwd 与项目相同时在选择菜单中去重；旧客户端仍可显式指定 cwd。
    if (selected || target === 'cwd') return selected ?? roots[0]
    throw new Error('保存位置已不可用，请重新选择目录。')
  }
  async publicJson(path, signal) {
    const timeout = AbortSignal.timeout(30000)
    const response = await this.account.request(this.account.origin + path, {
      redirect: 'error',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    if (!response.ok) throw new Error('技能目录暂不可用（HTTP ' + response.status + '）。')
    return response.json()
  }

  async handleMode(input = {}, session, signal) {
    const action = input.action || 'get'
    if (action === 'get') {
      const state = await this.modeCoordinator.resolveSessionState(session)
      const picker = this.ctx?.get?.('directoryPicker')?.capability?.()
      return { ...state, canPickDirectory: picker?.kind === 'native' }
    }
    if (action === 'setSession') {
      if (!session?.id) throw new Error('请先打开一个 DSH 会话。')
      await this.modeCoordinator.setSessionMode(session.id, input.mode)
      return this.modeCoordinator.resolveSessionState(session)
    }
    if (action === 'pickLibrary') {
      const picker = this.ctx?.get?.('directoryPicker')?.capability?.()
      if (picker?.kind !== 'native') throw new Error('当前宿主不支持系统目录选择器，请手动填写路径。')
      const selected = await picker.pick(signal ?? new AbortController().signal)
      if (!selected) return null
      const updated = await this.modeCoordinator.setGlobalConfig({ libraryPath: await realpath(selected) })
      return updated
    }
    if (action === 'setConfig' || action === 'setDefault') {
      return this.modeCoordinator.setGlobalConfig({
        defaultMode: input.defaultMode,
        libraryPath: input.libraryPath,
      })
    }
    throw new Error('未知科研模式操作。')
  }

  /**
   * 校验客户端显式传入的文献库工作区路径必须属于当前已登记的原生 DSH 工作区、活动会话目录或全局文献库，拒绝越界主机目录。
   */
  async authorizeWorkspacePath(rawPath, session = null) {
    if (!rawPath || typeof rawPath !== 'string' || !isAbsolute(rawPath)) {
      throw new Error('无效的工作区路径。')
    }
    const targetReal = await realpath(rawPath)
    const targetNorm = resolve(targetReal).toLowerCase()

    const globalRoot = await realpath(await this.modeCoordinator.getGlobalLibraryRoot()).catch(() => null)
    if (globalRoot && resolve(globalRoot).toLowerCase() === targetNorm) return targetReal

    const workspaces = getSvc(this.ctx, 'workspaceRegistry')?.list?.() ?? []
    for (const ws of workspaces) {
      if (!ws?.path || !isAbsolute(ws.path)) continue
      const wsReal = await realpath(ws.path).catch(() => null)
      if (wsReal && resolve(wsReal).toLowerCase() === targetNorm) return targetReal
    }

    if (session) {
      const ws = await resolveSessionWorkspace(this.ctx, session)
      if (ws?.path && resolve(ws.path).toLowerCase() === targetNorm) return targetReal
      const rawCwd = session?.header?.cwd || session?.cwd
      if (rawCwd && isAbsolute(rawCwd)) {
        const cwdReal = await realpath(rawCwd).catch(() => null)
        if (cwdReal && resolve(cwdReal).toLowerCase() === targetNorm) return targetReal
      }
    }

    throw new Error('所选文献库目录未在当前 DSH 工作区或会话中授权。')
  }

  /**
   * 校验 Agent 导入/补充文件时提供的本地路径必须位于当前工作区、会话目录或全局文献库目录内。
   */
  async resolveAgentImportPath(rawPath, session = null) {
    if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new Error('请提供有效的本地文件路径。')
    }
    const allowedRoots = []
    let baseDir = null
    if (session) {
      const roots = await locations(this.ctx, session).catch(() => null)
      if (roots?.project) {
        allowedRoots.push(roots.project)
        baseDir = roots.project
      }
      if (roots?.cwd && !allowedRoots.includes(roots.cwd)) {
        allowedRoots.push(roots.cwd)
        if (!baseDir) baseDir = roots.cwd
      }
    }
    const globalDir = await this.modeCoordinator.getGlobalLibraryRoot().catch(() => null)
    const globalRoot = globalDir ? await realpath(globalDir).catch(() => null) : null
    if (globalRoot && !allowedRoots.includes(globalRoot)) {
      allowedRoots.push(globalRoot)
      if (!baseDir) baseDir = globalRoot
    }
    if (!allowedRoots.length || !baseDir) {
      throw new Error('请先在 DSH 会话中打开工作目录或配置全局文献库路径。')
    }
    const candidatePath = isAbsolute(rawPath) ? rawPath : resolve(baseDir, rawPath)
    const realCandidate = await realpath(candidatePath)
    const inAllowed = allowedRoots.some(root => {
      const rel = relative(root, realCandidate)
      return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
    })
    if (!inAllowed) {
      throw new Error('Agent 只能导入当前工作区或全局文献库目录内的本地文件。')
    }
    const info = await stat(realCandidate)
    if (!info.isFile()) {
      throw new Error('指定路径不是普通文件。')
    }
    return realCandidate
  }

  /**
   * 当「文献管理」关闭对 Agent 自动开放且当前会话未显式解锁时，拦截 Agent 对全局文献库的访问并返回明确引导。
   */
  async checkGlobalLiteratureGate(action, input, session, exec) {
    if (!exec) return null
    const scope = input.scope || 'auto'
    const isCopyAction = [
      'copyScope',
      'copy_to_project',
      'copyToProject',
      'copy_to_global',
      'copyToGlobal',
    ].includes(action)

    let touchesGlobal = scope === 'global'
    if (isCopyAction) {
      const defaultFrom = (action === 'copy_to_global' || action === 'copyToGlobal') ? 'project' : 'global'
      const defaultTo = (action === 'copy_to_global' || action === 'copyToGlobal') ? 'global' : 'project'
      const fromScope = input.fromScope || defaultFrom
      const toScope = input.toScope || defaultTo
      touchesGlobal = fromScope === 'global' || toScope === 'global'
    } else if (scope === 'auto') {
      const target = await this.paperStore.resolveLibraryTarget('auto', session, null)
      if (target.scope === 'global') {
        touchesGlobal = true
      } else if ((action === 'read' || action === 'get') && input.id) {
        // 项目库未命中时，read / get 在 auto 模式下会回退查询全局库；提前校验全局访问策略
        const inProject = await this.paperStore.findPaper(target.root, input.id)
        if (!inProject) {
          const globalTarget = await this.paperStore.resolveLibraryTarget('global', session, null)
          const inGlobal = await this.paperStore.findPaper(globalTarget.root, input.id)
          if (inGlobal) touchesGlobal = true
        }
      }
    }

    if (!touchesGlobal) return null
    const access = await this.literature.checkGlobalAccess(session)
    return access.allowed ? null : access
  }

  async handlePapers(input = {}, session, signal, exec) {
    const action = input.action || 'list'
    // 模型调用时不允许指定任意 projectPath 逃逸当前会话作用域；客户端传入时须通过 DSH 工作区边界核验
    const projectPath = exec || !input.projectPath
      ? null
      : await this.authorizeWorkspacePath(input.projectPath, session)
    const scope = input.scope || 'auto'

    const blocked = await this.checkGlobalLiteratureGate(action, input, session, exec)
    if (blocked) return blocked

    if (action === 'scopes') {
      return this.paperStore.listScopes(session)
    }
    if (action === 'settings') {
      const libraryDir = await this.modeCoordinator.getGlobalLibraryRoot()
      return { libraryDir }
    }
    if (action === 'setLibraryDir') {
      const updated = await this.modeCoordinator.setGlobalConfig({ libraryPath: input.libraryDir || input.libraryPath || '' })
      return { libraryDir: updated.libraryPath }
    }
    if (action === 'pickDirectory') {
      const picker = this.ctx?.get?.('directoryPicker')?.capability?.()
      if (picker?.kind !== 'native') throw new Error('当前宿主不支持系统目录选择器，请手动输入目录路径。')
      const selected = await picker.pick(signal ?? new AbortController().signal)
      return selected ? { path: await realpath(selected) } : null
    }
    if (action === 'list' || action === 'search') {
      return this.paperStore.listPapers({
        scope,
        session,
        projectPath,
        query: input.query || '',
        collection: input.collection || '',
        collectionId: input.collectionId || '',
        includeSubcollections: input.includeSubcollections !== false,
        unfiledOnly: Boolean(input.unfiledOnly),
        tag: input.tag || '',
        status: input.status || '',
        starredOnly: Boolean(input.starredOnly),
        onlyWithPdf: Boolean(input.onlyWithPdf),
        onlyMissingPdf: Boolean(input.onlyMissingPdf),
        offset: input.offset ?? 0,
        limit: input.limit !== undefined ? input.limit : (exec ? 50 : null),
        maxAbstractChars: exec && input.includeFullAbstract !== true ? 600 : null,
      })
    }
    if (action === 'listCollections' || action === 'list_collections') {
      return this.paperStore.listCollections({ scope, session, projectPath })
    }
    if (action === 'createCollection' || action === 'create_collection') {
      const out = await this.paperStore.createCollection({
        scope,
        session,
        projectPath,
        name: input.name,
        parentId: input.parentId || null,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'renameCollection' || action === 'rename_collection') {
      const out = await this.paperStore.renameCollection({
        scope,
        session,
        projectPath,
        id: input.id,
        name: input.name,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'moveCollection' || action === 'move_collection') {
      const out = await this.paperStore.moveCollection({
        scope,
        session,
        projectPath,
        id: input.id,
        parentId: input.parentId || null,
        order: input.order,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'deleteCollection' || action === 'delete_collection') {
      const out = await this.paperStore.deleteCollection({
        scope,
        session,
        projectPath,
        id: input.id,
      })
      this.ctx?.emit?.('system-prompt/change')
      return {
        ...out,
        note: '已移除收藏夹目录结构并解绑归类，所有文献条目与本地 PDF 原件均完整保留。',
      }
    }
    if (action === 'setPaperCollections' || action === 'set_paper_collections') {
      const out = await this.paperStore.setPaperCollections({
        scope,
        session,
        projectPath,
        id: input.id || null,
        paperIds: Array.isArray(input.paperIds) ? input.paperIds : null,
        collectionIds: Array.isArray(input.collectionIds) ? input.collectionIds : [],
        mode: input.mode || 'replace',
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'recognize') {
      const out = input.id
        ? await this.paperStore.recognizePaper({ scope, session, projectPath, id: input.id })
        : await this.paperStore.recognizeMissingPapers({ scope, session, projectPath })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'get') {
      const bundle = await this.paperStore.getReaderBundle({
        scope,
        session,
        projectPath,
        id: input.id,
        includeFulltext: !exec && Boolean(input.includeFulltext),
      })
      if (!exec) return bundle
      return {
        scope: bundle.scope,
        root: bundle.root,
        label: bundle.label,
        paper: bundle.paper,
        notes: bundle.notes,
        annotationCount: Array.isArray(bundle.annotations) ? bundle.annotations.length : 0,
        outlineSummary: bundle.outline
          ? {
              pageCount: bundle.outline.pageCount || bundle.paper?.file?.pageCount || 0,
              missingTextPages: bundle.outline.missingTextPages || [],
              sections: bundle.outline.sections || [],
            }
          : null,
      }
    }
    if (action === 'import' || action === 'upsert') {
      let pdfSourcePath = null
      let pdfBytes = null
      let pdfFilename = input.pdfFilename || null
      if (input.pdfBase64 && !exec) {
        pdfBytes = Buffer.from(String(input.pdfBase64), 'base64')
      } else if (input.pdfPath) {
        pdfSourcePath = exec
          ? await this.resolveAgentImportPath(input.pdfPath, session)
          : await realpath(input.pdfPath)
      } else if (input.pdfUrl) {
        const downloaded = await this.literature.downloadPdfFromUrl(input.pdfUrl, signal)
        pdfBytes = downloaded.bytes
        if (!pdfFilename) pdfFilename = downloaded.filename
      }
      const out = await this.paperStore.upsertPaper({
        scope,
        session,
        projectPath,
        candidate: input.candidate || input,
        pdfSourcePath,
        pdfBytes,
        pdfFilename,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'importFile' || action === 'import_file') {
      const rawPaths = [
        ...(input.filePath ? [input.filePath] : []),
        ...(Array.isArray(input.filePaths) ? input.filePaths : []),
      ].map(p => String(p || '').trim()).filter(Boolean)
      if (rawPaths.length === 0) {
        throw new Error('请提供要导入的文件路径（filePath 或 filePaths）。')
      }
      const limitedPaths = rawPaths.slice(0, 50)
      const target = await this.paperStore.resolveLibraryTarget(scope, session, projectPath)
      const extraColIds = [
        ...(Array.isArray(input.collectionIds) ? input.collectionIds : []),
        ...(input.collectionId ? [input.collectionId] : []),
      ].map(String).filter(Boolean)
      const extraTags = Array.isArray(input.tags) ? input.tags.map(String).filter(Boolean) : []
      const items = []
      const fileResults = []
      const errors = []
      let deduplicatedCount = 0

      for (const rawFile of limitedPaths) {
        try {
          const absFile = exec
            ? await this.resolveAgentImportPath(rawFile, session)
            : await realpath(rawFile)
          const ext = extname(absFile).toLowerCase()
          const fileName = basename(absFile)
          if (ext === '.pdf') {
            const res = await this.paperStore.upsertPaper({
              scope: target.scope,
              session,
              projectPath: target.scope === 'project' ? target.root : null,
              pdfSourcePath: absFile,
              pdfFilename: fileName,
              candidate: {
                ...(extraColIds.length ? { collectionIds: extraColIds } : {}),
                ...(input.collection ? { collection: input.collection } : {}),
                ...(Array.isArray(input.collections) ? { collections: input.collections } : {}),
                ...(extraTags.length ? { tags: extraTags } : {}),
                ...(input.notes ? { notes: input.notes } : {}),
              },
            })
            if (res.deduplicated) deduplicatedCount++
            items.push(res.paper)
            fileResults.push({ file: rawFile, format: 'pdf', importedCount: 1, deduplicated: Boolean(res.deduplicated) })
          } else if (['.bib', '.bibtex', '.ris', '.json', '.csljson', '.csv', '.tsv', '.txt', '.md'].includes(ext)) {
            const formatMap = {
              '.bib': 'bibtex',
              '.bibtex': 'bibtex',
              '.ris': 'ris',
              '.json': 'csl-json',
              '.csljson': 'csl-json',
              '.csv': 'csv',
              '.tsv': 'tsv',
              '.txt': 'auto',
              '.md': 'auto',
            }
            const rawText = await readFile(absFile, 'utf8')
            const bibRes = await this.paperStore.importBibliography({
              scope: target.scope,
              session,
              projectPath: target.scope === 'project' ? target.root : null,
              text: rawText,
              format: input.format || formatMap[ext] || 'auto',
              collection: input.collection || '',
              collectionId: input.collectionId || '',
              collectionIds: extraColIds,
              tags: extraTags,
              reportPartial: true,
            })
            deduplicatedCount += bibRes.deduplicatedCount || 0
            items.push(...(bibRes.items || []))
            fileResults.push({
              file: rawFile,
              format: formatMap[ext] || 'auto',
              importedCount: bibRes.importedCount,
              failedCount: bibRes.failedCount || 0,
            })
            if (bibRes.errors?.length) {
              for (const errRow of bibRes.errors) errors.push({ file: rawFile, ...errRow })
            }
          } else {
            errors.push({ file: rawFile, error: `暂不支持导入该文件格式（${ext || '无扩展名'}），支持 .pdf / .bib / .ris / .json / .csv / .tsv / .txt / .md。` })
          }
        } catch (err) {
          errors.push({ file: rawFile, error: err?.message || String(err) })
        }
      }
      this.ctx?.emit?.('system-prompt/change')
      return {
        scope: target.scope,
        root: target.root,
        fileCount: limitedPaths.length,
        truncated: rawPaths.length > limitedPaths.length,
        importedCount: items.length,
        deduplicatedCount,
        failedCount: errors.length,
        fileResults,
        items,
        errors,
      }
    }
    if (action === 'importData' || action === 'import_data' || action === 'import_bibliography') {
      if (Array.isArray(input.entries) && input.entries.length > 0) {
        const prepared = []
        const preloadErrors = []
        for (let i = 0; i < Math.min(input.entries.length, 200); i++) {
          const entry = input.entries[i]
          if (!entry || typeof entry !== 'object') {
            preloadErrors.push({ index: i, error: '无效的条目对象。' })
            continue
          }
          const clone = { ...entry }
          try {
            if (entry.pdfPath) {
              clone._resolvedPdfPath = exec
                ? await this.resolveAgentImportPath(entry.pdfPath, session)
                : await realpath(entry.pdfPath)
            } else if (entry.pdfUrl) {
              const dl = await this.literature.downloadPdfFromUrl(entry.pdfUrl, signal)
              clone._resolvedPdfBytes = dl.bytes
              clone._resolvedPdfFilename = entry.pdfFilename || dl.filename
            }
            prepared.push(clone)
          } catch (err) {
            preloadErrors.push({ index: i, title: entry.title || entry.doi || '', error: err?.message || String(err) })
          }
        }
        const out = prepared.length > 0
          ? await this.paperStore.importStructuredEntries({
              scope,
              session,
              projectPath,
              entries: prepared,
              collection: input.collection || '',
              collectionId: input.collectionId || '',
              collectionIds: Array.isArray(input.collectionIds) ? input.collectionIds : [],
              tags: Array.isArray(input.tags) ? input.tags : [],
            })
          : {
              scope,
              root: null,
              importedCount: 0,
              deduplicatedCount: 0,
              failedCount: 0,
              truncated: false,
              items: [],
              errors: [],
            }
        this.ctx?.emit?.('system-prompt/change')
        const mergedErrors = [...preloadErrors, ...(out.errors || [])]
        return {
          ...out,
          failedCount: mergedErrors.length,
          errors: mergedErrors,
        }
      }
      if (typeof input.text === 'string' && input.text.trim()) {
        const out = await this.paperStore.importBibliography({
          scope,
          session,
          projectPath,
          text: input.text,
          format: input.format || 'auto',
          collection: input.collection || '',
          collectionId: input.collectionId || '',
          collectionIds: Array.isArray(input.collectionIds) ? input.collectionIds : [],
          tags: Array.isArray(input.tags) ? input.tags : [],
          reportPartial: true,
        })
        this.ctx?.emit?.('system-prompt/change')
        return out
      }
      throw new Error('请提供 text（BibTeX / RIS / CSL-JSON / CSV / DOI 清单）或 entries（结构化文献条目数组）。')
    }
    if (action === 'attachPdf' || action === 'attach_pdf') {
      let pdfSourcePath = null
      let pdfBytes = null
      let pdfFilename = input.pdfFilename || null
      if (input.pdfBase64 && !exec) {
        pdfBytes = Buffer.from(String(input.pdfBase64), 'base64')
      } else if (input.pdfPath) {
        pdfSourcePath = exec
          ? await this.resolveAgentImportPath(input.pdfPath, session)
          : await realpath(input.pdfPath)
      } else if (input.pdfUrl) {
        const downloaded = await this.literature.downloadPdfFromUrl(input.pdfUrl, signal)
        pdfBytes = downloaded.bytes
        if (!pdfFilename) pdfFilename = downloaded.filename
      } else {
        throw new Error('请提供 pdfPath 或公开 pdfUrl 以为文献条目补充 PDF 原件。')
      }
      const out = await this.paperStore.attachPdfToPaper({
        scope,
        session,
        projectPath,
        id: input.id || input.paperId,
        pdfSourcePath,
        pdfBytes,
        pdfFilename,
        replaceExisting: Boolean(input.replaceExisting),
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'copyToProject' || action === 'copy_to_project' || action === 'copyToGlobal' || action === 'copy_to_global') {
      const toGlobal = action === 'copyToGlobal' || action === 'copy_to_global'
      const fromProjectPath = exec || !input.fromProjectPath
        ? null
        : await this.authorizeWorkspacePath(input.fromProjectPath, session)
      const toProjectPath = exec || !input.toProjectPath
        ? null
        : await this.authorizeWorkspacePath(input.toProjectPath, session)
      const out = await this.paperStore.copyResourcesToProject({
        fromScope: input.fromScope || (toGlobal ? 'project' : 'global'),
        toScope: input.toScope || (toGlobal ? 'global' : 'project'),
        session,
        projectPath,
        fromProjectPath,
        toProjectPath,
        id: input.id || '',
        paperIds: Array.isArray(input.paperIds) ? input.paperIds : null,
        collectionId: input.collectionId || '',
        collection: input.collection || '',
        includeSubcollections: input.includeSubcollections !== false,
        preserveCollections: input.preserveCollections,
        targetCollectionIds: Array.isArray(input.targetCollectionIds) ? input.targetCollectionIds : [],
        targetDir: input.targetDir || '',
        exportBibFile: input.exportBibFile || '',
        copyMode: input.copyMode || 'library',
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'resolveLocalPdf') {
      // 从 DSH 原生文件树打开任意本地 PDF 为学术阅读器条目：校验文件位于当前会话或项目目录内并原位纳管
      const roots = await locations(this.ctx, session)
      const allowedRoots = [roots.project, roots.cwd].filter(Boolean)
      const realPdf = await realpath(input.absolutePath)
      const matchedRoot = allowedRoots.find(r => {
        const rel = relative(r, realPdf)
        return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
      })
      if (!matchedRoot) {
        throw new Error('该 PDF 不在当前会话授权目录内。')
      }
      const ws = await resolveSessionWorkspace(this.ctx, session)
      const rootUsed = ws?.path || matchedRoot
      const relInRoot = relative(rootUsed, realPdf).split(sep).join('/')
      const out = await this.paperStore.upsertPaper({
        scope: 'project',
        session,
        projectPath: rootUsed,
        pdfSourcePath: realPdf,
        inPlaceRelPath: relInRoot,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'importBib') {
      const out = await this.paperStore.importBibliography({
        scope,
        session,
        projectPath,
        text: input.text,
        format: input.format || 'auto',
        collection: input.collection || '',
        collectionId: input.collectionId || '',
        reportPartial: input.reportPartial === true,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'scan') {
      const out = await this.paperStore.scanExistingPdfs({ scope, session, projectPath })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'update') {
      const out = await this.paperStore.updatePaper({
        scope,
        session,
        projectPath,
        id: input.id,
        patch: input.patch || input,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'remove') {
      if (exec) throw new Error('为保护科研资产，请由用户在文献库界面执行删除。')
      const out = await this.paperStore.removePaper({
        scope,
        session,
        projectPath,
        id: input.id,
        deletePdf: Boolean(input.deletePdf),
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'copyScope') {
      const fromProjectPath = exec || !input.fromProjectPath
        ? null
        : await this.authorizeWorkspacePath(input.fromProjectPath, session)
      const toProjectPath = exec || !input.toProjectPath
        ? null
        : await this.authorizeWorkspacePath(input.toProjectPath, session)
      const out = await this.paperStore.copyPaperBetweenScopes({
        fromScope: input.fromScope || 'global',
        toScope: input.toScope || 'project',
        session,
        projectPath,
        fromProjectPath,
        toProjectPath,
        targetCollectionIds: Array.isArray(input.targetCollectionIds) ? input.targetCollectionIds : [],
        id: input.id,
      })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'export' || action === 'export_citations') {
      return this.paperStore.exportCitations({
        scope,
        session,
        projectPath,
        ids: input.ids || null,
        collectionId: input.collectionId || '',
        collection: input.collection || '',
        includeSubcollections: input.includeSubcollections !== false,
        unfiledOnly: Boolean(input.unfiledOnly),
        format: input.format || 'bibtex',
      })
    }
    if (action === 'saveAnnotation') {
      return this.paperStore.saveAnnotation({
        scope,
        session,
        projectPath,
        paperId: input.paperId || input.id,
        annotation: input.annotation || input,
      })
    }
    if (action === 'deleteAnnotation') {
      return this.paperStore.deleteAnnotation({
        scope,
        session,
        projectPath,
        paperId: input.paperId || input.id,
        annotationId: input.annotationId,
      })
    }
    if (action === 'resolveCitation') {
      return this.paperStore.resolveCitation({
        scope,
        session,
        projectPath,
        paperId: input.paperId || input.id,
        blockId: input.blockId || '',
        annotationId: input.annotationId || '',
        page: input.page,
        quoteHint: input.quoteHint || input.quote || '',
      })
    }
    if (action === 'read') {
      return this.paperStore.readStructured({
        scope,
        session,
        projectPath,
        id: input.id,
        mode: input.mode || 'overview',
        startPage: input.startPage,
        endPage: input.endPage,
        sectionQuery: input.sectionQuery,
        searchQuery: input.searchQuery,
      })
    }
    throw new Error('未知文献库操作。')
  }

  async run(method, input = {}, session, signal, exec) {
    if (method === 'mode') return this.handleMode(input, session, signal)
    if (method === 'papers') return this.handlePapers(input, session, signal, exec)
    if (method === 'plotfig') return this.plotfig.handle(input, session, signal, exec)
    if (method === 'projectMigration') return this.projectMigration.handle(input, session, signal, exec)

    if (method === 'scholarConfig') return this.scholar.getConfig()
    if (method === 'saveScholarConfig') return this.scholar.saveConfig(input)
    if (method === 'scholarBrowserEnv') return this.scholar.checkBrowserEnv()
    if (method === 'literatureConfig') return this.literature.getConfig()
    if (method === 'saveLiteratureConfig') return this.literature.saveConfig(input)
    if (method === 'paperHarnessConfig') return this.paperHarness.getConfig(input, session)
    if (method === 'savePaperHarnessConfig') return this.paperHarness.saveConfig(input, session)
    if (method === 'paperManuscript') return this.paperManuscript.handle(input, session, signal, exec)
    if (method === 'paperAudit') return this.paperAudit.handle(input, session, signal, exec)
    if (method === 'searchKeys') return this.scholar.readConfiguredKeys()
    if (method === 'saveSearchKey') return this.scholar.saveSearchKey(input.ref, input.value)
    if (method === 'queryScholar') return this.scholar.executeTool(input, signal)
    if (method === 'paperDestinations') return this.paperDestinations(input, session, signal)
    if (method === 'skills') {
      const p = new URLSearchParams({
        kind: 'skill',
        q: input.query || '',
        offset: String(input.offset || 0),
      })
      if (input.category) p.set('category', input.category)
      if (input.view === 'home') p.set('view', 'home')
      return this.publicJson('/api/extension/dsh/service/skill-catalog?' + p, signal)
    }
    if (method === 'favorites') {
      const action = input.action || 'list'
      if (action === 'importToLibrary') {
        const scope = input.scope || 'auto'
        const paperMeta = input.paper || {}
        let pdfBytes = null
        let pdfFilename = null
        if (paperMeta.canDownload && paperMeta.id) {
          const dlQuery = new URLSearchParams({ action: 'download', id: paperMeta.id })
          const source = await (
            await this.account.authorizedFetch('/api/extension/dsh/service/favorites?' + dlQuery, { signal }, 'favorites:read')
          ).json()
          if (source?.url && source?.expiresAt) {
            const resp = await this.account.request(source.url, { signal, redirect: 'error' })
            if (resp.ok) {
              pdfBytes = Buffer.from(await resp.arrayBuffer())
              pdfFilename = source.filename || null
            }
          }
        }
        const out = await this.paperStore.upsertPaper({
          scope,
          session,
          candidate: {
            title: paperMeta.title,
            authors: paperMeta.authors,
            year: paperMeta.year,
            venue: paperMeta.venueName || paperMeta.venue || '',
            abstract: paperMeta.abstract || '',
            doi: paperMeta.doi || '',
            sourceUrl: paperMeta.sourceUrl || '',
          },
          pdfBytes,
          pdfFilename,
        })
        this.ctx?.emit?.('system-prompt/change')
        return out
      }
      const query = new URLSearchParams({ action })
      if (action === 'list') {
        if (input.folderId) query.set('folderId', input.folderId)
        if (input.query) query.set('q', input.query)
        if (input.offset) query.set('offset', String(input.offset))
      }
      if (action === 'download') query.set('id', input.id)
      const source = await (
        await this.account.authorizedFetch('/api/extension/dsh/service/favorites?' + query, { signal }, 'favorites:read')
      ).json()
      if (action !== 'download') return source
      if (!source.url || !source.expiresAt) throw new Error('此论文没有托管原件。')
      const { roots, owner } = this.paperRootOptions(session)
      const preference = this.paperDefault(roots, owner)
      const root = this.paperRoot(roots, input.target ?? preference.target)
      const directory = input.directory ?? (root.id === preference.target ? preference.directory : 'papers')
      const anchor = await realpath(root.path)
      if (root.id.startsWith('picked:') && relative(root.path, anchor))
        throw new Error('所选本地目录已变更，请重新选择。')
      const dir = await paperDirectory(anchor, directory, true)
      const result = await downloadSource(this.account, dir, source, signal, async () => {
        if (relative(anchor, await realpath(root.path)) || relative(dir, await paperDirectory(anchor, directory)))
          throw new Error('保存目录已变更，请重新选择。')
      })
      this.paperDefaults.set(owner, { target: root.id, rootPath: root.path, directory: relative(anchor, dir) })
      return result
    }
    if (method === 'lab') {
      const action = input.action || 'list'
      const verbs = { list: 'GET', read: 'GET', create: 'POST', update: 'POST', delete: 'DELETE' }
      if (!Object.hasOwn(verbs, action)) throw new Error('未知实验资源操作。')
      const query = new URLSearchParams()
      if (['read', 'update', 'delete'].includes(action)) {
        if (!input.id) throw new Error('请提供资源 ID。')
        query.set('id', input.id)
      }
      if (input.query) query.set('q', input.query)
      if (action === 'delete' && input.baseVersion) query.set('baseVersion', input.baseVersion)
      const response = await this.account.authorizedFetch(
        '/api/extension/dsh/service/lab?' + query,
        {
          method: verbs[action],
          signal,
          ...(verbs[action] === 'POST'
            ? {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ content: input.content, baseVersion: input.baseVersion }),
              }
            : {}),
        },
        verbs[action] === 'GET' ? 'lab:read' : 'lab:write',
      )
      return response.json()
    }
    if (method === 'install') {
      const source = input.source === 'cdn' ? 'cdn' : 'github'
      const p = new URLSearchParams({ source, versionId: input.versionId })
      const endpoint = '/api/extension/dsh/service/skill-install?' + p
      const descriptor = source === 'cdn'
        ? await (await this.account.authorizedFetch(endpoint, { signal }, 'skills:read')).json()
        : await this.publicJson(endpoint, signal)
      const global = input.target === 'global'
      const anchor = global ? this.home : (await locations(this.ctx, session)).skillProject
      const base = await realpath(anchor)
      let root = base
      for (const segment of global ? ['skills'] : ['.dsh', 'skills']) {
        const dir = join(root, segment)
        await mkdir(dir).catch((e) => {
          if (e.code !== 'EEXIST') throw e
        })
        root = await realpath(dir)
        const rel = relative(base, root)
        if (!rel || rel === '..' || rel.startsWith('..' + sep) || /^[A-Za-z]:/.test(rel))
          throw new Error('技能目录超出安装范围。')
      }
      const result = await installSkill({
        source,
        root,
        descriptor,
        confirm: !exec && input.confirm === true,
        approveOverwrite: exec && (async (path) => {
          const approval = this.ctx.get('approval')
          if (!approval || !exec.agent) return false
          const outcome = await approval.request({
            agent: exec.agent, callId: exec.callId, toolName: 'jadense_install_skill',
            reason: '替换已有技能 ' + path + '（版本 ' + input.versionId + '）', signal,
          })
          return outcome === 'allowed-once'
        }),
        request: this.account.request,
        signal,
      })
      return skillReceipt(this.ctx.get?.('skills'), result, session, exec?.agent, signal)
    }
    if (method === 'cloud' && input.action === 'list') return transfer(this.account, input, {}, signal)
    const roots = await locations(this.ctx, session)
    if (method === 'locations') return roots
    if (method === 'local')
      return localFiles(input.target === 'project' ? roots.project : roots.cwd, input.path)
    if (method === 'cloud') return transfer(this.account, input, roots, signal)
    throw new Error('未知操作。')
  }
}

export function registerTools(ctx, services) {
  const s = { type: 'string' }
  const specs = [
    [
      'jadense_search_skills',
      '按当前科研任务搜索攻玉技能库的公开 GitHub 技能。可用中文或英文关键词；返回包与最新可安装版本 latestVersionId。仅查询或推荐时请使用此工具。',
      { query: s, category: s, offset: { type: 'integer' } },
      ['query'],
      'skills',
    ],
    [
      'jadense_install_skill',
      '用户要求安装时，若消息已给出 versionId 可直接调用，否则先用检索结果的 latestVersionId；默认从 GitHub 安装到当前项目。用户指定会员 CDN 时传入 source="cdn"，指定全局安装时传入 target="global"。同名替换由宿主确认。',
      { versionId: s, target: { type: 'string', enum: ['project', 'global'] }, source: { type: 'string', enum: ['github', 'cdn'] } },
      ['versionId'],
      'install',
    ],
    [
      'queryScholar',
      '使用当前 DSH Host 从用户本机直连多源学术数据库检索文献（支持 OpenAlex、arXiv、Crossref、PubMed、Semantic Scholar、Europe PMC、bioRxiv、medRxiv、DBLP、OpenReview、HAL、DataCite、DOAJ、OpenAIRE、INSPIRE-HEP、NASA NTRS、PLOS、ClinicalTrials.gov、Zenodo 及配置本机 Token 后的 Google Scholar、CORE、Springer Nature、Scopus），也支持查看已开启文献源（action="sources"）、规划中国知网/Web of Science 本机浏览器检索式（action="prepare_browser_query"）及检测本机 browser-use 浏览器环境（action="check_browser_env"）。',
      {
        action: {
          type: 'string',
          enum: ['search', 'sources', 'check_browser_env', 'prepare_browser_query'],
          description: '默认 search 执行本机多源 API 检索；sources 查看已开启来源与令牌状态；prepare_browser_query 构造 CNKI/WoS 规范检索式与入口；check_browser_env 检测本机 browser-use 浏览器环境。',
        },
        query: s,
        queries: { type: 'array', items: s, description: '最多 4 条互补检索词，自动并发检索并按 DOI/标题去重排序。' },
        providers: {
          type: 'array',
          items: {
            type: 'string',
            enum: SCHOLAR_ALL_SOURCE_IDS,
          },
        },
        source: { type: 'string', enum: ['cnki', 'wos'], description: 'prepare_browser_query 专用：目标本机浏览器来源。' },
        searchExpression: { type: 'string', description: 'prepare_browser_query 可选专业检索式（如 WoS 的 TS=(...)）。' },
        searchField: { type: 'string', description: 'prepare_browser_query 字段标签：CNKI 为 TKA/SU/TI/KY/AB/AU，WoS 为 TS/TI/AB/AK/AU/SO/DO/UT。' },
        limit: { type: 'integer' },
        yearFrom: { type: 'integer' },
        yearTo: { type: 'integer' },
        dateRange: {
          type: 'object',
          properties: { from: s, to: s },
        },
        enrich: { type: 'boolean' },
      },
      [],
      'queryScholar',
    ],
    [
      'jadense_cloud_files',
      '浏览个人云盘，或在当前 DSH 工作目录和云端目录之间传输文件。上传的 path 是相对路径，下载使用文件 id。',
      {
        action: { type: 'string', enum: ['list', 'upload', 'download'] },
        query: s,
        id: s,
        folderId: s,
        path: s,
        target: { type: 'string', enum: ['cwd', 'project'] },
      },
      ['action'],
      'cloud',
    ],
    [
      'jadense_lab_resources',
      '查询和编辑个人实验资源。read 返回可编辑的 content 和 version。create 使用 JSON frontmatter（name、resourceType 等）和 Markdown 说明，update 提交完整 content 与读取时的 baseVersion。delete 软删除指定 id，可传入读取时的 baseVersion 检查并发修改。',
      {
        action: { type: 'string', enum: ['list', 'read', 'create', 'update', 'delete'] },
        id: s,
        query: s,
        content: s,
        baseVersion: s,
      },
      ['action'],
      'lab',
    ],
    [
      'jadense_paper_library',
      '管理本地结构化文献库（全局个人文献库 scope="global" 或当前工作区文献库 scope="project"）。支持：① 条目与树形收藏夹全组织（list/search/get/list_collections/create_collection/rename_collection/move_collection/delete_collection/set_paper_collections，删收藏夹仅解绑目录绝不删论文与 PDF，严禁删论文条目）；② 多格式导入生成文献（import 单篇/PDF/公开 pdfUrl、import_file 导入工作区或全局库 .pdf/.bib/.ris/.json/.csv/.tsv/.txt、import_data 导入题录文本或结构化 entries 数组、scan 扫描存量 PDF、recognize 重识别补全）；③ 为已有条目补充 PDF 原件（attach_pdf，支持本地 pdfPath 或公开 pdfUrl，默认不覆写已有原件）；④ 将全局文献或整棵收藏夹复制到当前项目（copy_to_project，含 papers/ 原件、笔记、批注、可选镜像收藏夹树及可选拷贝到 targetDir 并导出 .bib，亦支持 copy_to_global）与导出引用（export_citations）。注：若用户在「工具管理 → 文献管理」关闭了对 Agent 自动开放，访问全局库需先由用户输入 @文献管理 或 /jds-library 解锁本会话。',
      {
        action: {
          type: 'string',
          enum: [
            'list',
            'search',
            'get',
            'list_collections',
            'create_collection',
            'rename_collection',
            'move_collection',
            'delete_collection',
            'set_paper_collections',
            'import',
            'import_file',
            'import_data',
            'attach_pdf',
            'copy_to_project',
            'copy_to_global',
            'scan',
            'recognize',
            'update',
            'export_citations',
          ],
        },
        scope: { type: 'string', enum: ['auto', 'project', 'global'] },
        id: s,
        paperIds: { type: 'array', items: s, description: '批量操作的论文 ID 列表（用于 set_paper_collections、copy_to_project、copy_to_global）。' },
        name: s,
        parentId: s,
        order: { type: 'integer', description: 'move_collection 可选排序序号。' },
        mode: { type: 'string', enum: ['replace', 'add', 'remove'], description: 'set_paper_collections 归类模式：replace 覆盖、add 追加、remove 移除。' },
        query: s,
        status: { type: 'string', enum: ['unread', 'reading', 'read', 'core'] },
        starredOnly: { type: 'boolean' },
        onlyWithPdf: { type: 'boolean' },
        onlyMissingPdf: { type: 'boolean', description: '仅筛选缺少本地 PDF 原件的纯题录条目，便于批量补充 PDF。' },
        unfiledOnly: { type: 'boolean' },
        includeSubcollections: { type: 'boolean', description: '按收藏夹查询或复制时是否递归包含子收藏夹（默认 true）。' },
        preserveCollections: { type: 'boolean', description: 'copy_to_project / copy_to_global 时是否在目标库幂等镜像源收藏夹结构。' },
        offset: { type: 'integer', description: 'list/search 分页起点（默认 0）。' },
        limit: { type: 'integer', description: 'list/search 每页条数（默认 50，上限 200）。' },
        tag: s,
        collection: s,
        collectionId: s,
        collections: { type: 'array', items: s },
        collectionIds: { type: 'array', items: s },
        targetCollectionIds: { type: 'array', items: s, description: '复制到目标库时指定归入的目标收藏夹 ID 列表。' },
        targetDir: { type: 'string', description: 'copy_to_project 可选：额外将 PDF（及可选 .bib）拷贝至当前项目内的相对子目录（如 refs 或 docs/papers）。' },
        exportBibFile: { type: 'string', description: 'copy_to_project 可选：同时在项目目录或 targetDir 下生成的 BibTeX 文件名（如 references.bib）。' },
        copyMode: { type: 'string', enum: ['library', 'files_only'], description: 'copy_to_project 模式：library（默认，同步到项目文献库并可选拷贝到 targetDir）或 files_only（仅拷贝文件到 targetDir）。' },
        title: s,
        authors: { type: 'array', items: s },
        year: { type: 'integer' },
        venue: s,
        doi: s,
        arxiv: s,
        abstract: s,
        sourceUrl: s,
        pdfPath: { type: 'string', description: '当前工作区或全局文献库内的本地 PDF 路径（用于 import、attach_pdf）。' },
        pdfUrl: { type: 'string', description: '公开可访问的 OA PDF 下载链接（仅公网 http/https，用于 import、attach_pdf）。' },
        pdfFilename: s,
        replaceExisting: { type: 'boolean', description: 'attach_pdf 专用：目标条目已有本地 PDF 时，仅显式传 true 才替换关联（原磁盘文件保留）。' },
        filePath: { type: 'string', description: 'import_file 专用：待导入单个本地文件路径（.pdf/.bib/.ris/.json/.csv/.tsv/.txt/.md）。' },
        filePaths: { type: 'array', items: s, description: 'import_file 专用：待批量导入的本地文件路径数组（最多 50 个）。' },
        text: { type: 'string', description: 'import_data 专用：BibTeX / RIS / CSL-JSON / CSV / TSV / DOI 清单原始文本。' },
        entries: { type: 'array', items: { type: 'object' }, description: 'import_data 专用：批量结构化文献对象数组（每项支持 title/authors/year/venue/doi/arxiv/abstract/pdfPath/pdfUrl/tags/notes/collectionIds）。' },
        starred: { type: 'boolean' },
        readingStatus: { type: 'string', enum: ['unread', 'reading', 'read', 'core'] },
        tags: { type: 'array', items: s },
        notes: s,
        format: { type: 'string', enum: ['auto', 'bibtex', 'ris', 'csl-json', 'csv', 'tsv', 'identifiers', 'markdown'] },
      },
      ['action'],
      'papers',
    ],
    [
      'jadense_paper_read',
      '分层结构化读取本地文献库中的论文。先用 mode="overview" 读取题录、章节页码大纲与解析状态；再用 mode="pages"（指定 startPage/endPage）、mode="section"（指定 sectionQuery）或 mode="search"（指定 searchQuery）按页精确读取正文，或用 mode="annotations" 查看用户高亮批注与笔记。返回逐段证据块（blocks）与可点击溯源链接 citeUrl（jadense-cite://<paperId>/<blockId>?p=<page>），回答引用原文论断时请直接使用该 citeUrl 输出 Markdown 链接以支持点击直达 PDF 原文位置。',
      {
        id: s,
        scope: { type: 'string', enum: ['auto', 'project', 'global'] },
        mode: { type: 'string', enum: ['overview', 'pages', 'section', 'search', 'annotations'] },
        startPage: { type: 'integer' },
        endPage: { type: 'integer' },
        sectionQuery: s,
        searchQuery: s,
      },
      ['id'],
      'paperRead',
    ],
    [
      'jadense_plotfig_canvas',
      '在当前对话中免费创建和编辑已挂载的科研插图。list 列出插图。list_models 查看当前可用图像生成模型列表与默认模型（用户显式指定某个模型时应先核验）。inspect 按组、名称或图层类型查找并分页，传 layerIds 查看指定层的尺寸、成品 pt 和工作区来源。list_fonts 查询字体与字形，set_typography 对整图或指定层排版。compose_artboard 建画板，update_layers 通过 patch 改指定属性、append 追加或 replace 替换全部层。写操作返回版本、层数和变更回执。import_asset 插入工作区 SVG 或位图，传原 layerId 可原位重绘。preview 生成整图预览。',
      {
        action: {
          type: 'string', enum: ['list', 'list_models', 'inspect', 'list_fonts', 'set_typography', 'compose_artboard', 'update_layers', 'import_asset', 'preview'],
          description: 'list_models 返回当前默认模型与全部可用图像模型（零凭据）；preview 按 figureId 合成已保存的最新整图，返回可交给 read_image 的 PNG file_path。',
        },
        figureId: s,
        query: { type: 'string', description: 'inspect 按层 ID、名称、文字、面板角色或组名查找。list_fonts 按字族名搜索。' },
        groupId: { type: 'string', description: 'inspect 只查看这个分组。' },
        kind: { type: 'string', description: 'inspect 图层类型：text、image、shape 或 connector。' },
        offset: { type: 'integer', description: 'inspect 或 list_fonts 的分页起点。下一页传回包的 nextOffset。' },
        limit: { type: 'integer', description: '每页数量。inspect 默认为 20 层，上限 100；list_fonts 默认为 32 个字族。' },
        layerIds: { type: 'array', items: s, description: 'inspect 读取这些层的属性、成品字号和来源。set_typography 仅修改这些层，省略时整图排版。' },
        includeGeometry: { type: 'boolean', description: 'inspect 同时指定 layerIds 时，返回这些层的完整 pathCommands。' },
        printWidthMm: { type: 'number', description: '整幅插图最终印刷宽度（毫米），保存后可复用。' },
        fontFamily: { type: 'string', description: 'set_typography 的具体字族名称或旧字体预设。' },
        fontWeight: { type: 'number', description: '字重，如 400 常规、700 加粗。' },
        italic: { type: 'boolean', description: '是否使用斜体。' },
        fontSizePt: { type: 'number', description: 'set_typography 的成品字号（印刷 pt）。栏宽未知时返回 needsPrintWidth。' },
        filePath: { type: 'string', description: 'import_asset 的输出图片路径，相对于当前工作区。' },
        layerId: { type: 'string', description: 'import_asset 原位替换的图片子层 ID，首次插入时省略。' },
        scriptPath: { type: 'string', description: '工作区绘图脚本路径，供下次重绘。同一路径的成图可沿用原来源，改用其他输出文件时请重新提供脚本和数据路径。' },
        dataPaths: { type: 'array', items: s, description: '可选的工作区输入数据路径，如 CSV 或高度矩阵。' },
        name: { type: 'string', description: '新子层的名称，例如 B 面板。' },
        x: { type: 'number', description: '新子层在画板中的横坐标。' },
        y: { type: 'number', description: '新子层在画板中的纵坐标。' },
        artboardId: s,
        templateId: { type: 'string', enum: PLOTFIG_TEMPLATES.map(t => t.id) },
        sampleEdition: { type: 'string', description: '论文样例版本：zh 中文，en 英文。' },
        paletteId: { type: 'string', enum: ['nature-jade', 'science-navy', 'cell-coral'] },
        title: s,
        width: { type: 'number' },
        height: { type: 'number' },
        background: s,
        mergeMode: { type: 'string', enum: ['patch', 'append', 'replace'] },
        layers: { type: 'array', items: { type: 'object' }, description: '同一面板或数据系列的图元可共用 groupId（稳定 ID）和 groupName（可读名称）。' },
        removeLayerIds: { type: 'array', items: s },
      },
      ['action'],
      'plotfigCanvas',
    ],
    [
      'jadense_plotfig_generate',
      '调用当前默认图像模型（或用户显式指定且经 list_models 核验可用的模型）生成科研插图（自动挂载到当前对话）或透明背景配图子层。攻玉账号模型支持文生图，参考图需选择支持编辑的 BYOK 模型。严禁在报错后自动重试以防重复扣费；重绘已有插图时传入 versionOf="<figureId>" 原位生成多版本链，向已有插图补充局部素材时可设 transparentBg=true 并指定 figureId（或 artboardId）直接挂载为该图的子图层。versionOf / figureId 只能指向当前对话已挂载的插图；目标插图正被占用时会在任何付费请求之前返回 PLOTFIG_FIGURE_BUSY。',
      {
        prompt: s,
        title: s,
        modelKey: { type: 'string', description: '可选；省略时自动使用「设置 → 工具管理 → 科研绘图」中的默认图像模型。用户显式指定模型时，请先用 jadense_plotfig_canvas(action="list_models") 确认可用后再传入。' },
        stylePreset: { type: 'string', enum: ['flat-2d', 'soft-3d', 'line-art', 'render-3d', 'apparatus', 'watercolor'], description: '可选风格预设；通常无需指定，在 prompt 中结合学术语境精准描述风格并避免低质 AI 模板感即可。' },
        aspectRatio: { type: 'string', enum: ['16:9', '4:3', '1:1', '3:4'], description: '画幅比例，由 AI 根据图件构图与期刊栏位自主决策或遵循用户显式要求（16:9 / 4:3 / 1:1 / 3:4）。' },
        transparentBg: { type: 'boolean' },
        referenceAssets: { type: 'array', items: s },
        referencePaths: { type: 'array', items: s },
        versionOf: s,
        figureId: s,
        artboardId: s,
        x: { type: 'integer' },
        y: { type: 'integer' },
        width: { type: 'integer' },
        height: { type: 'integer' },
      },
      ['prompt'],
      'plotfigGenerate',
    ],
    [
      'jadense_slides_deck',
      '科研 PPT 智能体工作流。先 inspect_source 读样页与原生版式，用 preview_source 看实际图片并核对背景和对象，再 plan_design 保存视觉和逐页方案。upsert_slide 按方案页 id 制作，preview 用于看样张与整稿；validate 检查内容与结构，export 交付工作区 PPTX 或 PDF。只读原稿不创建演示工程。',
      {
        action: {
          type: 'string',
          enum: ['list', 'inspect', 'inspect_source', 'preview_source', 'ingest_source', 'plan_design', 'upsert_slide', 'reorder_slides', 'remove_slide', 'attach_plotfig', 'import_image', 'preview', 'validate', 'export'],
        },
        deckId: s,
        title: s,
        scenario: { type: 'string', enum: Object.keys(SLIDES_SCENARIOS) },
        durationMin: { type: 'number' },
        kind: { type: 'string', enum: ['slides', 'layouts', 'masters'], description: 'inspect_source 或 preview_source 的对象类型；默认 slides。' },
        startIndex: { type: 'integer', description: 'inspect_source 的起始序号从 1 开始。成稿接触表 preview 从 0 开始。' },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, description: '每次读取条数，默认目录 20 条，详情 1 条。' },
        detail: { type: 'boolean', description: '返回指定原稿对象、文字、位置与图片引用。' },
        brandHex: { type: 'string', description: '可选的学校/机构主色 hex（如 #004B8D），自动经 OKLCH/WCAG/APCA 安全衍生。' },
        aspect: { type: 'string', enum: ['16:9', '4:3'] },
        index: { type: 'integer', minimum: 1, description: 'preview_source 的原稿项序号。' },
        designPlan: {
          type: 'object',
          properties: {
            brief: { type: 'string', description: '观众、目的及适用约束。' },
            visualDirection: { type: 'string', description: '整稿的视觉层级、背景留白、字体配色和证据展示策略。' },
            sourceViews: {
              type: 'array', description: '使用原件时列出实际查看的画面及具体观察。',
              items: { type: 'object', properties: { kind: { type: 'string', enum: ['slides', 'layouts', 'masters'] }, index: { type: 'integer', minimum: 1 }, observation: s }, required: ['kind', 'index', 'observation'] },
            },
            pages: { type: 'array', items: {
              type: 'object', properties: {
                id: s, message: s, composition: s,
                templateSource: { type: 'object', properties: { slideIndex: { type: 'integer', minimum: 1 }, layoutPath: s }, description: '指定一个样页或一个原生版式。' },
              }, required: ['id', 'message', 'composition'],
            } },
          },
          required: ['brief', 'visualDirection', 'pages'],
        },
        slide: { type: 'object', description: '带方案页 id 提交页面内容，自动沿用方案的 templateSource。templateSource 取 {slideIndex: 原稿页码，从 1 开始} 或 {layoutPath: inspect_source 返回的原生版式路径}。选样页用 keepShapeIds 指定要沿用的原页对象编号，用 slotFills 按 shapeId 填写文本框，使用原生版式时用 title、body、bullets 或 elements 编排。' },
        slideId: s,
        slideIndex: { type: 'integer', description: 'preview_source 与 templateSource 使用从 1 开始的原稿页码；输出稿 inspect/preview 使用从 0 开始的索引。' },
        slideIds: { type: 'array', items: s },
        expectedRevision: { type: 'integer' },
        evidenceLedger: { type: 'array', items: { type: 'object' } },
        openLedger: { type: 'array', items: { type: 'object' } },
        filePath: s,
        figureId: s,
        caption: s,
        contactSheet: { type: 'boolean' },
        slideIndices: { type: 'array', items: { type: 'integer' } },
        showSafeRect: { type: 'boolean' },
        sourceTexts: { type: 'array', items: s },
        format: { type: 'string', enum: ['pptx', 'pdf'] },
        filename: s,
        saveToWorkspace: { type: 'boolean' },
        outputPath: s,
      },
      ['action'],
      'slidesDeck',
    ],
    [
      'jadense_paper_manuscript',
      '管理当前课题论文全流程台账、写作范式库与纯本地合规 Word（.docx）导出：get_state 读取课题术语账本、主张—证据表、返修台账与精读卡快照；upsert_terms 锁定术语账本；upsert_claims 维护主张—证据映射表；upsert_revisions 维护唯一审稿返修台账（缺新实验数据时自动锁定 AUTHOR_INPUT_NEEDED）；save_card 保存结构化精读卡并可选同步文献库笔记；save_exemplar / query_exemplars 登记或按写作维度检索项目及全局写作范式库（含 Do-Not-Copy 原句禁区）；ingest_manuscript 解析本地 .md/.tex/.docx/.bib 结构；export_docx 零 Python 将 Markdown+.bib 编译为含原生可双击编辑 OMML 公式、三线表、4 套引文样式（GB/T 7714 / Nature / IEEE / APA）及可选高校 .docx 母版注入的合规 Word 文档。',
      {
        action: {
          type: 'string',
          enum: [
            'get_state',
            'upsert_terms',
            'upsert_claims',
            'upsert_revisions',
            'save_card',
            'save_exemplar',
            'query_exemplars',
            'ingest_manuscript',
            'export_docx',
          ],
        },
        scope: { type: 'string', enum: ['project', 'global'], description: 'save_exemplar 目标库范围（默认 project 当前课题，global 为跨课题个人范式库）。' },
        replaceAll: { type: 'boolean', description: '是否在更新台账时整表替换（默认 false 原地增量合并）。' },
        terms: { type: 'array', items: { type: 'object' }, description: 'upsert_terms 条目数组：{ canonical, firstUse, variants, category, decision }。' },
        claims: { type: 'array', items: { type: 'object' }, description: 'upsert_claims 条目数组：{ id, section, claim, evidenceTier, sourceAnchor, modalityBound }。' },
        decisionType: { type: 'string', enum: ['major', 'minor', 'resubmit', 'conference-rebuttal', 'unknown'] },
        items: { type: 'array', items: { type: 'object' }, description: 'upsert_revisions 条目数组：{ id, reviewer, severity, commentSummary, strategy, manuscriptLocation, quotedRevision, needsNewData, authorDataProvided, requiredDataSpec, status }。' },
        cardId: s,
        paperId: s,
        title: s,
        mode: { type: 'string', enum: ['card', 'bilingual', 'xray'] },
        locatorState: { type: 'string', enum: ['page-grounded', 'structure-grounded', 'source-limited'] },
        markdown: { type: 'string', description: 'save_card 的精读卡内容，或 export_docx 待编译的学术 Markdown 正文。' },
        syncToLibraryNotes: { type: 'boolean' },
        exemplar: { type: 'object', description: 'save_exemplar 范式对象：{ id, title, dimension, section, venue, sourceAnchor, patternSummary, sentenceSkeletons, doNotCopyPhrases, tags, setAsDefault }。' },
        dimension: { type: 'string', enum: VALID_EXEMPLAR_DIMENSIONS },
        section: s,
        query: s,
        limit: { type: 'integer' },
        filePath: { type: 'string', description: 'ingest_manuscript 的本地文件路径（.md/.tex/.docx/.bib）。' },
        manuscriptPath: { type: 'string', description: 'export_docx 的输入 Markdown 相对或绝对路径。' },
        bibPath: { type: 'string', description: 'export_docx 的参考文献 .bib 文件路径。' },
        bibText: { type: 'string', description: 'export_docx 可选直接传入的 BibTeX 文本。' },
        outputPath: { type: 'string', description: 'export_docx 输出的 .docx 路径（必须位于当前工作区内且不可写入 papers/ 目录）。' },
        preset: { type: 'string', enum: Object.keys(DOCX_TYPOGRAPHY_PRESETS) },
        citationStyle: { type: 'string', enum: SUPPORTED_CITATION_STYLES },
        baseTemplatePath: { type: 'string', description: '可选高校或机构 .docx 母版路径（无损保留封面与前置页并注入编译后正文）。' },
        keepUntilText: { type: 'string', description: '使用 baseTemplatePath 时，保留母版前置内容直至包含该文字的节点为止。' },
        dryRun: { type: 'boolean', description: '仅运行导出前 Blocker / Warning 门禁检查而不写磁盘文件。' },
        forceDraft: { type: 'boolean' },
      },
      ['action'],
      'paperManuscript',
    ],
    [
      'jadense_paper_audit',
      '100% 纯 Node 确定性论文核查与合规审计引擎：consistency_sweep 在掩码保护公式、代码块与引用键且保留精确 1-based 行号的前提下，执行 12 轴机械清扫（术语账本与自称词变体、缩略语未展开即用或重复定义、精确十进制小数位冲突、严格区分大小写的同量异单位混用如 35 mm vs 3.5 cm、伪重复与统计汇报风险、中英 7 类防御性句式与标点密度非破坏性定位）；verify_references 执行正文引用键与题录双向核对及多源 DOI 真伪/张冠李戴/漏作者/卷期页交叉验证并输出修正版 BibTeX（当工具管理关闭公网核验时自动纯本地运行）；check_submission 执行截稿前字数/图表上限、未决占位符、必需合规声明、双盲匿名泄漏及返修回复信与最新净稿三方同步预检。',
      {
        action: {
          type: 'string',
          enum: ['consistency_sweep', 'verify_references', 'check_submission'],
        },
        filePath: { type: 'string', description: '待检查的手稿文件路径（支持 .md / .tex / .docx / .txt）。' },
        filePaths: { type: 'array', items: s, description: 'consistency_sweep 可选多文件扫描路径数组。' },
        text: { type: 'string', description: 'consistency_sweep 可选直接传入的手稿正文。' },
        manuscriptPath: s,
        manuscriptText: s,
        bibPath: { type: 'string', description: '参考文献 .bib / .ris 文件路径。' },
        bibText: { type: 'string', description: '参考文献原始文本。' },
        responseLetterPath: { type: 'string', description: 'check_submission 返修模式下回复信文件路径，用于核验引文摘录与净稿三方同步。' },
        responseLetterText: s,
        terminologyLedger: { type: 'array', items: { type: 'object' } },
        includeDefaultTermGroups: { type: 'boolean' },
        includeProseQuality: { type: 'boolean' },
        offlineOnly: { type: 'boolean', description: '强制仅使用本地文献库核验而不发公网请求。' },
        doubleBlind: { type: 'boolean', description: 'check_submission 是否启用双盲匿名泄漏检查（默认 true）。' },
        authorHints: { type: 'array', items: s, description: '可选作者姓名或机构简称数组，用于强化双盲匿名残留排查。' },
        limits: {
          type: 'object',
          properties: {
            maxWords: { type: 'integer' },
            maxFigures: { type: 'integer' },
          },
        },
      },
      ['action'],
      'paperAudit',
    ],
  ]
  for (const [name, description, properties, required, method] of specs) {
    const dispose = ctx.tools.register({
      name,
      description,
      parameters: { type: 'object', properties, required },
      output: {
        schema: { type: 'object' },
        render: method === 'slidesDeck' ? renderSlideToolResult : (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: (args, exec) => {
        // 仅传递安装位置和来源选项。下载地址、覆盖授权和会话身份均由宿主决定。
        let input = { ...args, requestId: exec?.callId }
        if (method === 'install') input = { versionId: args.versionId, target: args.target, source: args.source }
        if (method === 'skills') input = { query: args.query, category: args.category, offset: args.offset }
        if (method === 'paperRead') {
          return services.run('papers', { ...args, action: 'read', requestId: exec?.callId }, exec?.agent?.session, exec?.signal, exec)
        }
        if (method === 'plotfigCanvas') {
          return services.run('plotfig', { ...args, action: args.action || 'inspect', requestId: exec?.callId }, exec?.agent?.session, exec?.signal, exec)
        }
        if (method === 'plotfigGenerate') {
          return services.run('plotfig', { ...args, action: 'generate', requestId: exec?.callId }, exec?.agent?.session, exec?.signal, exec)
        }
        if (method === 'slidesDeck') {
          const result = services.slides.handle(args, exec?.agent?.session, exec?.signal, exec)
          return ['preview_source', 'preview'].includes(args.action) ? result.then(value => attachSlidePreview(ctx, exec, value)) : result
        }
        return services.run(method, input, exec?.agent?.session, exec?.signal, exec)
      },
    })
    ctx.effect(() => dispose)
  }
}
