// Host 服务将侧栏、主视图与 Agent 的相同操作路由到同一个用户账号与本地科研工作区，模型输入不能指定账号或越界目录。
import { join, relative, resolve, sep, isAbsolute } from 'node:path'
import { mkdir, realpath } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { downloadSource, locations, installSkill, localFiles, paperDirectory, paperRoots, transfer } from './files.js'
import { SEARCH_KEYS, queryScholar } from './scholar.js'
import { getSvc, ResearchModeCoordinator, resolveSessionWorkspace } from './research-mode.js'
import { PaperLibraryStore } from './paper-store.js'
import { PlotfigService } from './plotfig-service.js'
import { PLOTFIG_TEMPLATES } from './plotfig-templates.js'
import { ProjectMigrationService } from './project-migration.js'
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
  'mode',
  'papers',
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
    this.paperStore = new PaperLibraryStore({
      ctx,
      modeCoordinator: this.modeCoordinator,
      queryScholarFn: (qInput) => queryScholar(qInput, this.ctx?.credentials, undefined),
      doiFetchFn: (url, init) => (this.account?.request ? this.account.request(url, init) : fetch(url, init)),
    })
    this.plotfig = new PlotfigService({
      ctx,
      account,
      dshHome: resolvedHome,
      dataRoot: resolvedDataRoot,
      authorizeWorkspacePath: (rawPath, session) => this.authorizeWorkspacePath(rawPath, session),
      fetchFn: (url, init) => (this.account?.request ? this.account.request(url, init) : fetch(url, init)),
    })
    this.projectMigration = new ProjectMigrationService({
      ctx,
      account: this.account,
      dshHome: resolvedHome,
      dataRoot: resolvedDataRoot,
      paperStore: this.paperStore,
    })
  }

  installHarness() {
    this.modeCoordinator.installPromptHooks()
    this.plotfig.installPromptHooks()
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

  async handlePapers(input = {}, session, signal, exec) {
    const action = input.action || 'list'
    // 模型调用时不允许指定任意 projectPath 逃逸当前会话作用域；客户端传入时须通过 DSH 工作区边界核验
    const projectPath = exec || !input.projectPath
      ? null
      : await this.authorizeWorkspacePath(input.projectPath, session)
    const scope = input.scope || 'auto'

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
        tag: input.tag || '',
        status: input.status || '',
        starredOnly: Boolean(input.starredOnly),
        onlyWithPdf: Boolean(input.onlyWithPdf),
      })
    }
    if (action === 'recognize') {
      const out = input.id
        ? await this.paperStore.recognizePaper({ scope, session, projectPath, id: input.id })
        : await this.paperStore.recognizeMissingPapers({ scope, session, projectPath })
      this.ctx?.emit?.('system-prompt/change')
      return out
    }
    if (action === 'get') {
      return this.paperStore.getReaderBundle({
        scope,
        session,
        projectPath,
        id: input.id,
        includeFulltext: Boolean(input.includeFulltext),
      })
    }
    if (action === 'import' || action === 'upsert') {
      let pdfSourcePath = null
      let pdfBytes = null
      if (input.pdfBase64 && !exec) {
        pdfBytes = Buffer.from(String(input.pdfBase64), 'base64')
      } else if (input.pdfPath) {
        if (exec) {
          // Agent 传入路径必须位于当前会话工作目录或项目根目录内
          const roots = await locations(this.ctx, session)
          const allowedRoot = roots.project || roots.cwd
          const candidatePath = resolve(allowedRoot, input.pdfPath)
          const realCandidate = await realpath(candidatePath)
          const rel = relative(allowedRoot, realCandidate)
          if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
            throw new Error('Agent 只能导入当前工作区内的本地 PDF 文件。')
          }
          pdfSourcePath = realCandidate
        } else {
          pdfSourcePath = await realpath(input.pdfPath)
        }
      }
      const out = await this.paperStore.upsertPaper({
        scope,
        session,
        projectPath,
        candidate: input.candidate || input,
        pdfSourcePath,
        pdfBytes,
        pdfFilename: input.pdfFilename || null,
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
      const out = await this.paperStore.copyPaperBetweenScopes({
        fromScope: input.fromScope || 'global',
        toScope: input.toScope || 'project',
        session,
        projectPath,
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

    if (method === 'searchKeys') {
      return Object.fromEntries(
        await Promise.all(
          Object.values(SEARCH_KEYS).map(async (ref) => [
            ref,
            !!(await this.ctx.credentials.resolve(ref))?.value,
          ]),
        ),
      )
    }
    if (method === 'saveSearchKey') {
      if (!Object.values(SEARCH_KEYS).includes(input.ref)) throw new Error('未知检索源。')
      if (input.value?.trim()) await this.ctx.credentials.set(input.ref, input.value.trim())
      else await this.ctx.credentials.unset(input.ref)
      return this.run('searchKeys')
    }
    if (method === 'queryScholar') return queryScholar(input, this.ctx.credentials, signal)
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
      '使用当前 DSH Host 检索学术文献，返回文献元数据及各来源诊断。',
      {
        query: s,
        providers: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['arxiv', 'openalex', 'crossref', 'pubmed', 'semantic_scholar', 'google_scholar'],
          },
        },
        limit: { type: 'integer' },
        yearFrom: { type: 'integer' },
        yearTo: { type: 'integer' },
        enrich: { type: 'boolean' },
      },
      ['query'],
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
      '管理本地结构化文献库（当前工作区文献库或全局个人文献库）。支持列出/搜索题录（list/search）、导入新论文或工作区 PDF（import）、扫描 papers 目录纳管现有 PDF（scan）、重新识别补全题录（recognize）、更新星标/标签/精读笔记（update）以及导出标准 BibTeX/CSL-JSON/Markdown 引用（export_citations）。',
      {
        action: { type: 'string', enum: ['list', 'search', 'import', 'scan', 'recognize', 'update', 'export_citations'] },
        scope: { type: 'string', enum: ['auto', 'project', 'global'] },
        id: s,
        query: s,
        status: { type: 'string', enum: ['unread', 'reading', 'read', 'core'] },
        starredOnly: { type: 'boolean' },
        onlyWithPdf: { type: 'boolean' },
        tag: s,
        collection: s,
        title: s,
        authors: { type: 'array', items: s },
        year: { type: 'integer' },
        venue: s,
        doi: s,
        arxiv: s,
        abstract: s,
        sourceUrl: s,
        pdfPath: s,
        starred: { type: 'boolean' },
        readingStatus: { type: 'string', enum: ['unread', 'reading', 'read', 'core'] },
        tags: { type: 'array', items: s },
        notes: s,
        format: { type: 'string', enum: ['bibtex', 'csl-json', 'markdown'] },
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
      '在当前对话中免费创建和编辑已挂载的科研插图。list 列出插图。inspect 按组、名称或图层类型查找并分页，传 layerIds 查看指定层的尺寸、成品 pt 和工作区来源。list_fonts 查询字体与字形，set_typography 对整图或指定层排版。compose_artboard 建画板，update_layers 通过 patch 改指定属性、append 追加或 replace 替换全部层。写操作返回版本、层数和变更回执。import_asset 插入工作区 SVG 或位图，传原 layerId 可原位重绘。preview 生成整图预览。',
      {
        action: {
          type: 'string', enum: ['list', 'inspect', 'list_fonts', 'set_typography', 'compose_artboard', 'update_layers', 'import_asset', 'preview'],
          description: 'preview 按 figureId 合成已保存的最新整图，返回可交给 read_image 的 PNG file_path。',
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
      '调用当前选择的攻玉账号模型或 BYOK 绘图模型生成科研插图（自动挂载到当前对话）或透明背景配图子层。攻玉账号模型支持文生图，参考图需选择支持编辑的 BYOK 模型。严禁在报错后自动重试以防重复扣费；重绘已有插图时传入 versionOf="<figureId>" 原位生成多版本链，向已有插图补充局部素材时可设 transparentBg=true 并指定 figureId（或 artboardId）直接挂载为该图的子图层。versionOf / figureId 只能指向当前对话已挂载的插图；目标插图正被占用时会在任何付费请求之前返回 PLOTFIG_FIGURE_BUSY。',
      {
        prompt: s,
        title: s,
        modelKey: s,
        stylePreset: { type: 'string', enum: ['flat-2d', 'soft-3d', 'line-art', 'render-3d', 'apparatus', 'watercolor'] },
        aspectRatio: { type: 'string', enum: ['16:9', '4:3', '1:1', '3:4'] },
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
  ]
  for (const [name, description, properties, required, method] of specs) {
    const dispose = ctx.tools.register({
      name,
      description,
      parameters: { type: 'object', properties, required },
      output: {
        schema: { type: 'object' },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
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
        return services.run(method, input, exec?.agent?.session, exec?.signal, exec)
      },
    })
    ctx.effect(() => dispose)
  }
}
