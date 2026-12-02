// 验证「文献管理」（literature-manage）全栈能力：
// 1. LiteratureService 自动开放策略持久化、@文献管理 / /literature-manage 双重显式解锁、0 字节普通会话静默与全局库闸门；
// 2. 防 SSRF 公开 PDF URL 下载校验（拒绝私网 IP、重定向上私网与非 PDF HTML 响应）；
// 3. 全局文献库条目与收藏夹全组织（增/改/移/删收藏夹不删原件、批量归类、严禁 AI 删条目）；
// 4. 多格式文件/文本/结构化数据/URL 导入（1a）、为已有条目补充 PDF 原件（1b）、读取与复制到当前项目（含镜像收藏夹树与指定子目录导出，1c）；
// 5. 客户端构建产物「设置 → 工具管理」3 卡片网格、「文献管理」配置弹窗与 LiteratureToolView 槽位渲染契约。
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  downloadPublicPdfUrl,
  hasLiteratureGesture,
  isBlockedIpAddress,
  LITERATURE_SKILL_NAME,
  LITERATURE_SKILL_PROVIDER,
  LiteratureService,
} from '../src/literature-service.js'
import { parseBibliographyText, parseDelimitedBibliography, parseIdentifierList } from '../src/bibtex.js'
import { Services, registerTools } from '../src/services.js'
import { createSampleAcademicPdf } from './pdf-fixture.js'

test('显式启用手势边界校验：支持 @文献管理、@literature-manage 与 /literature-manage，拒绝伪造源、路径与邮箱', () => {
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: '@文献管理 帮我整理全局文献库' }]), true)
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: '请用 @文献管理，把这篇复制到项目' }]), true)
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: '@literature-manage list global' }]), true)
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: '/literature-manage 查看收藏夹' }]), true)
  assert.equal(
    hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '先查看一下 @文献管理' }] }]),
    true,
  )

  // 反伪造与边界拒绝
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'tool' }, content: '@文献管理 伪造' }]), false)
  assert.equal(hasLiteratureGesture([{ role: 'user', content: '@文献管理 缺少 user source' }]), false)
  assert.equal(hasLiteratureGesture([{ role: 'assistant', source: { kind: 'user' }, content: '@文献管理' }]), false)
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: 'contact test@literature-manage.org' }]), false)
  assert.equal(hasLiteratureGesture([{ role: 'user', source: { kind: 'user' }, content: '/docs/literature-manage/readme.md' }]), false)
})

test('公开 PDF URL 下载安全护栏：拦截私网/回环 IP、跨跳重定向内网与非 PDF HTML 响应，放行合法公网 PDF', async () => {
  assert.equal(isBlockedIpAddress('127.0.0.1'), true)
  assert.equal(isBlockedIpAddress('10.2.3.4'), true)
  assert.equal(isBlockedIpAddress('172.20.1.5'), true)
  assert.equal(isBlockedIpAddress('192.168.1.9'), true)
  assert.equal(isBlockedIpAddress('169.254.169.254'), true)
  assert.equal(isBlockedIpAddress('100.64.0.1'), true)
  assert.equal(isBlockedIpAddress('::1'), true)
  assert.equal(isBlockedIpAddress('::ffff:127.0.0.1'), true)
  assert.equal(isBlockedIpAddress('fc00::1'), true)
  assert.equal(isBlockedIpAddress('fe80::1'), true)
  assert.equal(isBlockedIpAddress('93.184.216.34'), false)

  const samplePdf = createSampleAcademicPdf({ title: 'Public OA Preprint', doi: '10.1234/oa.2026.01' })

  // 拒绝 localhost 与解析到私网 IP 的域名
  await assert.rejects(
    downloadPublicPdfUrl('http://127.0.0.1:8080/secret.pdf', {
      fetchFn: async () => { throw new Error('不应发起请求') },
    }),
    /私有网络|本机/,
  )
  await assert.rejects(
    downloadPublicPdfUrl('https://internal.example/paper.pdf', {
      lookupFn: async () => [{ address: '10.0.0.8', family: 4 }],
      fetchFn: async () => { throw new Error('不应发起请求') },
    }),
    /内网或保留 IP/,
  )

  // 重定向至内网地址必须拦截
  await assert.rejects(
    downloadPublicPdfUrl('https://oa.example/redirect', {
      lookupFn: async host => (host === 'oa.example' ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]),
      fetchFn: async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private.pdf' } }),
    }),
    /私有网络|本机/,
  )

  // 返回 HTML 付费墙/登录页而非 %PDF- 必须报错
  await assert.rejects(
    downloadPublicPdfUrl('https://oa.example/paywall.pdf', {
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async () => new Response('<html><body>Please sign in</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    }),
    /不是有效 PDF/,
  )

  // 合法公网 PDF 下载并解析 Content-Disposition 文件名
  const ok = await downloadPublicPdfUrl('https://oa.example/dl/123', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async () => new Response(samplePdf, {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': 'attachment; filename="oa-exciton-2026.pdf"',
      },
    }),
  })
  assert.equal(ok.filename, 'oa-exciton-2026.pdf')
  assert.equal(ok.bytes.byteLength, samplePdf.byteLength)
})

test('多格式题录解析扩展：支持中英文表头 CSV/TSV 与纯文本 DOI/arXiv 清单自动识别', () => {
  const csv = [
    '\uFEFF题名,作者,年份,期刊,DOI,关键词,收藏夹',
    '"二维材料激子调控, 机制综述","林燕; 张华",2025,Nature Physics,10.1038/s41567-025-0001,"激子; 光谱",二维材料',
    'Monolayer Valley Dynamics,"Wang, Wei and Li, Ming",2024,Science,10.1126/science.2024.09,"valley, spin",量子光学',
  ].join('\n')
  const parsedCsv = parseDelimitedBibliography(csv)
  assert.equal(parsedCsv.length, 2)
  assert.equal(parsedCsv[0].title, '二维材料激子调控, 机制综述')
  assert.deepEqual(parsedCsv[0].authors, ['林燕', '张华'])
  assert.equal(parsedCsv[0].year, 2025)
  assert.equal(parsedCsv[0].identifiers.doi, '10.1038/s41567-025-0001')
  assert.deepEqual(parsedCsv[0].collections, ['二维材料'])

  const tsv = 'Title\tAuthors\tYear\tarXiv\nFast Spectroscopy\tA. Lin\t2026\t2601.12345'
  const parsedTsv = parseBibliographyText(tsv, 'auto')
  assert.equal(parsedTsv.length, 1)
  assert.equal(parsedTsv[0].identifiers.arxiv, '2601.12345')

  const idList = parseIdentifierList('1. https://doi.org/10.1234/alpha.2025\n2. arXiv:2502.04321v2\n3. 10.1234/alpha.2025')
  assert.equal(idList.length, 2)
  assert.equal(idList[0].identifiers.doi, '10.1234/alpha.2025')
  assert.equal(idList[1].identifiers.arxiv, '2502.04321')
})

test('LiteratureService 策略开关、技能注册、自动开放闸门与 @文献管理 / /literature-manage 会话显式解锁', async t => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jds-lit-gate-')))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const home = join(sandbox, 'dsh-home')
  const projectDir = join(sandbox, 'project-a')
  await Promise.all([mkdir(home, { recursive: true }), mkdir(projectDir, { recursive: true })])

  const handlers = new Map()
  const tools = new Map()
  let registeredProvider = null
  let invalidateCount = 0

  const ctx = {
    workspaceRegistry: {
      list: () => [{ id: 'ws-a', path: projectDir, title: '课题 A', sessionIds: ['s-locked', 's-mention', 's-slash'] }],
    },
    tools: {
      register(def) {
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    },
    skills: {
      registerProvider(factory) {
        const provider = factory({
          signal: new AbortController().signal,
          invalidate() { invalidateCount++ },
        })
        if (provider.name === LITERATURE_SKILL_PROVIDER) {
          registeredProvider = provider
        }
        return () => {}
      },
    },
    systemPrompt: {
      section() { return () => {} },
      context() { return () => {} },
    },
    on(event, fn) {
      const list = handlers.get(event) || []
      list.push(fn)
      handlers.set(event, list)
      return () => {}
    },
    emit() {},
    effect() {},
    get(name) { return this[name] },
  }

  const services = new Services(ctx, {}, home)
  services.installHarness()
  registerTools(ctx, services)

  // 先通过界面 RPC 向全局库与项目库各写入一篇文献
  const globalPaper = (await services.run('papers', {
    action: 'import',
    scope: 'global',
    candidate: { title: 'Global Master Paper', authors: ['Y. Lin'], year: 2026 },
  })).paper
  const projectPaper = (await services.run('papers', {
    action: 'import',
    scope: 'project',
    projectPath: projectDir,
    candidate: { title: 'Project Local Paper', authors: ['H. Zhang'], year: 2025 },
  })).paper

  // 1. 默认 autoOpen === true：技能 modelInvocable=true, userInvocable=true
  assert.ok(registeredProvider, '应通过 ctx.skills.registerProvider 注册 literature-manage 技能')
  const initialCfg = await services.run('literatureConfig')
  assert.equal(initialCfg.autoOpen, true)
  assert.equal(initialCfg.summary.totalPapers, 1)
  const listedDefault = await registeredProvider.list({})
  assert.equal(listedDefault[0].name, LITERATURE_SKILL_NAME)
  assert.deepEqual(listedDefault[0].invocation, { modelInvocable: true, userInvocable: true })

  // 未显式触发时，普通会话不注入任何 literature systemPrompt 字节
  const plainSession = { id: 's-locked', cwd: projectDir }
  assert.deepEqual(await services.literature.buildPromptBlocks(plainSession), { policy: '', context: '' })

  // autoOpen=true 时 Agent 直接访问全局库放行
  const libTool = tools.get('jadense_paper_library')
  const readTool = tools.get('jadense_paper_read')
  const openRes = await libTool.execute({ action: 'list', scope: 'global' }, { agent: { session: plainSession }, callId: 'c1' })
  assert.equal(openRes.total, 1)

  // 2. 在「工具管理」关闭「对 Agent 自动开放」：持久化、刷新技能缓存并切换为 modelInvocable=false, userInvocable=true
  const savedOff = await services.run('saveLiteratureConfig', { autoOpen: false })
  assert.equal(savedOff.autoOpen, false)
  assert.ok(invalidateCount >= 1, '切换自动开放开关后应通知宿主刷新技能目录缓存')
  const listedOff = await registeredProvider.list({})
  assert.deepEqual(listedOff[0].invocation, { modelInvocable: false, userInvocable: true })

  // 验证配置已落盘
  const savedDisk = JSON.parse(await readFile(join(services.dataRoot, 'literature-config.json'), 'utf8'))
  assert.equal(savedDisk.autoOpen, false)

  // 未解锁会话：Agent 主动调用全局库、复制到项目与回退读全局论文均被拦截返回 LITERATURE_AUTO_OPEN_DISABLED
  const blockedList = await libTool.execute({ action: 'list', scope: 'global' }, { agent: { session: plainSession }, callId: 'c2' })
  assert.equal(blockedList.allowed, false)
  assert.equal(blockedList.code, 'LITERATURE_AUTO_OPEN_DISABLED')
  assert.match(blockedList.message, /@文献管理/)

  const blockedCopy = await libTool.execute(
    { action: 'copy_to_project', id: globalPaper.id },
    { agent: { session: plainSession }, callId: 'c3' },
  )
  assert.equal(blockedCopy.allowed, false)
  assert.equal(blockedCopy.code, 'LITERATURE_AUTO_OPEN_DISABLED')

  const blockedReadGlobal = await readTool.execute(
    { id: globalPaper.id, scope: 'auto', mode: 'overview' },
    { agent: { session: plainSession }, callId: 'c4' },
  )
  assert.equal(blockedReadGlobal.allowed, false)
  assert.equal(blockedReadGlobal.code, 'LITERATURE_AUTO_OPEN_DISABLED')

  // 但读取当前项目自身文献库仍不受影响，界面手动 RPC 也不受影响
  const okProjectList = await libTool.execute({ action: 'list', scope: 'project' }, { agent: { session: plainSession }, callId: 'c5' })
  assert.equal(okProjectList.items[0].id, projectPaper.id)
  const okUiGlobal = await services.run('papers', { action: 'list', scope: 'global' })
  assert.equal(okUiGlobal.total, 1)

  // 3. 在对话中输入 @文献管理 或 /literature-manage：经 agent/pre-step 显式解锁当前会话并装配多轮上下文
  const runPreSteps = async (session, text) => {
    for (const fn of handlers.get('agent/pre-step') || []) {
      await fn(
        { agent: { session }, messages: [{ role: 'user', source: { kind: 'user' }, content: text }] },
        async () => {},
      )
    }
  }

  const mentionSession = { id: 's-mention', cwd: projectDir }
  await runPreSteps(mentionSession, '@文献管理 请列出全局文献库')
  const unlockedList = await libTool.execute({ action: 'list', scope: 'global' }, { agent: { session: mentionSession }, callId: 'c6' })
  assert.equal(unlockedList.total, 1)
  const unlockedRead = await readTool.execute({ id: globalPaper.id, scope: 'global', mode: 'overview' }, { agent: { session: mentionSession }, callId: 'c7' })
  assert.equal(unlockedRead.id, globalPaper.id)
  const mentionBlocks = await services.literature.buildPromptBlocks(mentionSession)
  assert.match(mentionBlocks.policy, /@文献管理/)
  assert.match(mentionBlocks.context, /共 1 篇文献/)

  const slashSession = { id: 's-slash', cwd: projectDir }
  await runPreSteps(slashSession, '/literature-manage 整理收藏夹')
  const slashRes = await libTool.execute({ action: 'list', scope: 'global' }, { agent: { session: slashSession }, callId: 'c8' })
  assert.equal(slashRes.total, 1)

  // 未解锁的 plainSession 仍被隔离拦截
  const stillBlocked = await libTool.execute({ action: 'list', scope: 'global' }, { agent: { session: plainSession }, callId: 'c9' })
  assert.equal(stillBlocked.code, 'LITERATURE_AUTO_OPEN_DISABLED')
})

test('全局文献管理完整工作流：收藏夹 CRUD、多格式/URL 导入、条目补充 PDF、分页读取与整棵收藏夹复制到项目及指定子目录', async t => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jds-lit-workflow-')))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const home = join(sandbox, 'dsh-home')
  const projectDir = join(sandbox, 'workspace-proj')
  const outsideDir = join(sandbox, 'outside-secret')
  await Promise.all([
    mkdir(home, { recursive: true }),
    mkdir(projectDir, { recursive: true }),
    mkdir(outsideDir, { recursive: true }),
  ])

  const tools = new Map()
  const ctx = {
    workspaceRegistry: {
      list: () => [{ id: 'ws-1', path: projectDir, title: '光电子课题', sessionIds: ['s1'] }],
    },
    tools: { register(def) { tools.set(def.name, def); return () => {} } },
    emit() {},
    effect() {},
    get(name) { return this[name] },
  }

  const services = new Services(ctx, {}, home)
  const samplePdfA = createSampleAcademicPdf({ title: 'Exciton Lifetimes in Monolayer WS2', doi: '10.1234/ws2.2026.01', author: 'Y. Lin' })
  const samplePdfB = createSampleAcademicPdf({ title: 'OA Photoluminescence Preprint', doi: '10.1234/ws2.2026.02', author: 'B. Sun' })
  const samplePdfC = createSampleAcademicPdf({ title: 'Updated Full Manuscript PDF', doi: '10.1234/ws2.2026.03', author: 'A. Zhao' })
  const samplePdfD = createSampleAcademicPdf({ title: 'Initial Draft PDF', doi: '10.1234/ws2.2026.04', author: 'A. Zhao' })
  // 注入离线 mock fetch / DNS 以验证公开 PDF URL 导入与补充
  services.literature = new LiteratureService({
    ctx,
    dataRoot: services.dataRoot,
    paperStore: services.paperStore,
    modeCoordinator: services.modeCoordinator,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async url => {
      if (String(url).includes('paper-c.pdf')) {
        return new Response(samplePdfC, { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      if (String(url).includes('paper-b.pdf')) {
        return new Response(samplePdfB, { status: 200, headers: { 'content-type': 'application/pdf' } })
      }
      return new Response(samplePdfA, { status: 200, headers: { 'content-type': 'application/pdf' } })
    },
  })
  registerTools(ctx, services)

  const session = { id: 's1', cwd: projectDir }
  const exec = { agent: { session }, callId: 'agent-flow' }
  const libTool = tools.get('jadense_paper_library')
  const readTool = tools.get('jadense_paper_read')

  // 准备测试文件（工作区内 + 越界目录）
  await writeFile(join(projectDir, 'local-paper.pdf'), samplePdfA)
  await writeFile(join(projectDir, 'draft-v1.pdf'), samplePdfD)
  await writeFile(
    join(projectDir, 'refs.csv'),
    '题名,作者,年份,期刊,DOI\n钙钛矿界面钝化研究,"李明; 王强",2025,Advanced Materials,10.1002/adma.2025.001\n',
    'utf8',
  )
  await writeFile(
    join(projectDir, 'extra.bib'),
    '@article{chen2026cavity, title={Microcavity Polaritons}, author={Chen, Mei}, year={2026}, journal={PRL}}',
    'utf8',
  )
  await writeFile(join(outsideDir, 'secret.pdf'), samplePdfA)

  // 1. 收藏夹树全组织 CRUD（新建 -> 嵌套 -> 重命名 -> 移动）
  const rootCol = (await libTool.execute({ action: 'create_collection', scope: 'global', name: '二维半导体' }, exec)).collection
  const subCol = (await libTool.execute({ action: 'create_collection', scope: 'global', name: '激子物理', parentId: rootCol.id }, exec)).collection
  const otherCol = (await libTool.execute({ action: 'create_collection', scope: 'global', name: '待整理' }, exec)).collection
  const renamed = await libTool.execute({ action: 'rename_collection', scope: 'global', id: subCol.id, name: '激子动力学' }, exec)
  assert.equal(renamed.collection.name, '激子动力学')
  const moved = await libTool.execute({ action: 'move_collection', scope: 'global', id: otherCol.id, parentId: rootCol.id }, exec)
  assert.equal(moved.collection.parentId, rootCol.id)

  // 2. 1a 多格式文件导入 + 公开 PDF URL 导入 + 结构化数据导入 + 越界路径拦截
  const importedFiles = await libTool.execute({
    action: 'import_file',
    scope: 'global',
    filePaths: ['local-paper.pdf', 'refs.csv', 'extra.bib', join(outsideDir, 'secret.pdf')],
    collectionId: subCol.id,
  }, exec)
  assert.equal(importedFiles.importedCount, 3)
  assert.equal(importedFiles.failedCount, 1, '工作区外越界文件应被安全拦截并计入 errors')
  assert.match(importedFiles.errors[0].error, /当前工作区或全局文献库目录内/)

  const importedData = await libTool.execute({
    action: 'import_data',
    scope: 'global',
    collectionId: otherCol.id,
    entries: [
      { title: 'Structured Entry Needs PDF', authors: ['A. Zhao'], year: 2025, tags: ['core-ref'], notes: '重点精读条目' },
      { title: 'URL Imported OA Paper', authors: ['B. Sun'], year: 2026, pdfUrl: 'https://oa.example/paper-b.pdf' },
    ],
  }, exec)
  assert.equal(importedData.importedCount, 2)
  assert.equal(importedData.failedCount, 0)

  // 验证缺失 PDF 筛选与分页
  const missingRes = await libTool.execute({ action: 'list', scope: 'global', onlyMissingPdf: true }, exec)
  assert.equal(missingRes.filteredTotal, 3, 'refs.csv + extra.bib + Structured Entry 应为待补 PDF 条目')
  const page1 = await libTool.execute({ action: 'list', scope: 'global', limit: 2, offset: 0 }, exec)
  assert.equal(page1.items.length, 2)
  assert.equal(page1.hasMore, true)
  assert.equal(page1.nextOffset, 2)

  // 3. 1b 为已有纯题录条目补充 PDF（含不存在拦截、幂等、默认防覆盖与 replaceExisting=true 保留旧磁盘文件）
  const targetEntry = missingRes.items.find(p => p.title === 'Structured Entry Needs PDF')
  assert.ok(targetEntry)

  await assert.rejects(
    libTool.execute({ action: 'attach_pdf', scope: 'global', id: 'nonexistent_id_999', pdfPath: 'local-paper.pdf' }, exec),
    /未在.*找到目标文献条目/,
  )

  const attached = await libTool.execute({
    action: 'attach_pdf',
    scope: 'global',
    id: targetEntry.id,
    pdfPath: 'draft-v1.pdf',
  }, exec)
  assert.equal(attached.attached, true)
  assert.equal(attached.replaced, false)
  assert.equal(attached.paper.id, targetEntry.id)
  assert.equal(attached.paper.title, 'Structured Entry Needs PDF', '补充 PDF 不应覆盖用户已有标题')
  assert.deepEqual(attached.paper.tags, ['core-ref'], '补充 PDF 必须保留原有标签与收藏夹')
  assert.ok(attached.paper.canReadPdf)
  const firstPdfRel = attached.paper.file.relPath

  // 同文件重复补充幂等
  const sameAttach = await libTool.execute({
    action: 'attach_pdf',
    scope: 'global',
    id: targetEntry.id,
    pdfPath: 'draft-v1.pdf',
  }, exec)
  assert.equal(sameAttach.attached, true)
  assert.equal(sameAttach.alreadyAttached, true)

  // 不同 PDF 默认拦截防误覆写
  const blockedReplace = await libTool.execute({
    action: 'attach_pdf',
    scope: 'global',
    id: targetEntry.id,
    pdfUrl: 'https://oa.example/paper-c.pdf',
  }, exec)
  assert.equal(blockedReplace.attached, false)
  assert.equal(blockedReplace.code, 'PDF_ALREADY_EXISTS')

  // 显式 replaceExisting=true 后通过公开 pdfUrl 替换，同时旧 PDF 原件仍在磁盘保留
  const replaced = await libTool.execute({
    action: 'attach_pdf',
    scope: 'global',
    id: targetEntry.id,
    pdfUrl: 'https://oa.example/paper-c.pdf',
    replaceExisting: true,
  }, exec)
  assert.equal(replaced.attached, true)
  assert.equal(replaced.replaced, true)
  assert.notEqual(replaced.paper.file.sha256, attached.paper.file.sha256)
  const globalRoot = await services.modeCoordinator.getGlobalLibraryRoot()
  assert.equal((await stat(join(globalRoot, firstPdfRel))).isFile(), true, '替换关联时不得删除磁盘旧 PDF 原件')

  // 验证笔记在补充 PDF 后仍完整可读，且可结构化读取原文
  const entryDetail = await libTool.execute({ action: 'get', scope: 'global', id: targetEntry.id }, exec)
  assert.equal(entryDetail.notes, '重点精读条目')
  const readPages = await readTool.execute({ id: targetEntry.id, scope: 'global', mode: 'pages', startPage: 1, endPage: 1 }, exec)
  assert.ok(readPages.pages[0].citeUrl.startsWith(`jadense-cite://${targetEntry.id}`))

  // 4. 批量归类与安全删除收藏夹（仅解绑，不删文献/PDF）；同时验证 AI 仍严禁删除文献条目
  const batchCol = (await libTool.execute({ action: 'create_collection', scope: 'global', name: '临时归类' }, exec)).collection
  const assigned = await libTool.execute({
    action: 'set_paper_collections',
    scope: 'global',
    paperIds: [targetEntry.id],
    collectionIds: [batchCol.id],
    mode: 'add',
  }, exec)
  assert.equal(assigned.updatedCount, 1)

  const deletedCol = await libTool.execute({ action: 'delete_collection', scope: 'global', id: batchCol.id }, exec)
  assert.deepEqual(deletedCol.removedIds, [batchCol.id])
  assert.match(deletedCol.note, /完整保留/)
  const afterColDel = await libTool.execute({ action: 'list', scope: 'global' }, exec)
  assert.equal(afterColDel.total, 5, '删除收藏夹绝不能删除任何文献条目')

  await assert.rejects(
    services.run('papers', { action: 'remove', scope: 'global', id: targetEntry.id }, session, undefined, exec),
    /请由用户在文献库界面执行删除/,
  )

  // 5. 1c 将整棵全局收藏夹（含子收藏夹）复制到当前项目 + 额外拷贝到项目子目录与导出 .bib
  const copied = await libTool.execute({
    action: 'copy_to_project',
    collectionId: rootCol.id,
    includeSubcollections: true,
    preserveCollections: true,
    targetDir: 'refs/global-sync',
    exportBibFile: 'sync-refs.bib',
  }, exec)
  assert.equal(copied.fromScope, 'global')
  assert.equal(copied.toScope, 'project')
  assert.equal(copied.totalSelected, 5)
  assert.equal(copied.copiedCount, 5)
  assert.equal(copied.createdCollections.length, 3, '应自动在项目库镜像根收藏夹与两个子收藏夹')
  assert.equal(copied.exportedFileCount, 3, '3 篇含 PDF 论文应同步拷贝到 refs/global-sync/')
  assert.equal(copied.exportedBibPath, 'refs/global-sync/sync-refs.bib')

  const bibContent = await readFile(join(projectDir, 'refs', 'global-sync', 'sync-refs.bib'), 'utf8')
  assert.match(bibContent, /Structured Entry Needs PDF/)
  assert.match(bibContent, /Microcavity Polaritons/)

  // 验证项目库已有完整收藏夹结构与笔记
  const projCols = await libTool.execute({ action: 'list_collections', scope: 'project' }, exec)
  assert.equal(projCols.collectionNodes.length, 3)
  assert.equal(projCols.total, 5)

  // 再次复制同一收藏夹应幂等：不创建重复收藏夹，条目走去重
  const copiedAgain = await libTool.execute({
    action: 'copy_to_project',
    collectionId: rootCol.id,
    includeSubcollections: true,
    preserveCollections: true,
  }, exec)
  assert.equal(copiedAgain.createdCollections.length, 0)
  assert.equal(copiedAgain.deduplicatedCount, 5)

  // targetDir 越界路径必须拦截
  await assert.rejects(
    libTool.execute({ action: 'copy_to_project', id: targetEntry.id, targetDir: '../outside-secret' }, exec),
    /超出工作目录/,
  )
})

test('客户端构建产物：「工具管理」渲染文献管理卡片与配置弹窗，并注册 jadense_paper_library 工具卡片', async () => {
  const bundlePath = fileURLToPath(new URL('../dist/client.js', import.meta.url))
  const code = await readFile(bundlePath, 'utf8')

  let loadedFactory = null
  const windowStub = {
    __ModuleLoader__: { load(entry) { loadedFactory = entry.factory } },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
  }
  const documentStub = {
    head: { append() {} },
    createElement(tag) { return { tag, textContent: '', remove() {} } },
  }
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: Symbol('Fragment'),
    useCallback: fn => fn,
    useEffect: () => {},
    useId: () => 'id',
    useLayoutEffect: () => {},
    useMemo: fn => fn(),
    useRef: v => ({ current: v }),
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
  }
  const primitivesStub = new Proxy({}, { get: (_t, prop) => prop })

  const context = vm.createContext({
    window: windowStub,
    document: documentStub,
    CustomEvent: class CustomEventStub { constructor(type, init = {}) { this.type = type; this.detail = init.detail } },
    URLSearchParams,
    setTimeout,
    clearTimeout,
  })
  vm.runInContext(code, context)
  const clientModule = loadedFactory(specifier => {
    if (specifier === 'react') return reactStub
    if (specifier.startsWith('@deepseek-ai/')) return primitivesStub
    throw new Error('Unexpected external require: ' + specifier)
  })

  const registeredSlots = []
  const slots = {
    inject(_name, fn) { fn(); return () => {} },
    register(spec, component) { registeredSlots.push({ spec, component }); return () => {} },
  }
  clientModule.apply({
    slots,
    connection: { rpc: { call: async () => ({ ok: true, value: {} }) } },
    effect(fn) { fn() },
    inject() {},
  })

  const expandTree = node => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map(expandTree)
    if (typeof node.type === 'function') return expandTree(node.type(node.props || {}))
    return { ...node, props: { ...(node.props || {}), children: expandTree(node.props?.children) } }
  }
  const findNodes = (node, pred, acc = []) => {
    if (!node || typeof node !== 'object') return acc
    if (Array.isArray(node)) { for (const c of node) findNodes(c, pred, acc); return acc }
    if (pred(node)) acc.push(node)
    if (node.props?.children) findNodes(node.props.children, pred, acc)
    return acc
  }
  const collectText = node => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(collectText).join(' ')
    if (typeof node === 'object' && node.props) return collectText(node.props.children)
    return ''
  }

  // 1. 验证「工具管理」包含「文献管理」卡片与详情弹窗内容
  const toolsSlot = registeredSlots.find(s => s.spec.name === 'settings.section' && s.spec.id === 'jadense-in-dsh:tools')
  assert.ok(toolsSlot)
  const toolsTree = expandTree(toolsSlot.component(toolsSlot.spec.inject()))
  const litCard = findNodes(toolsTree, n => n.props?.['data-tool-card'] === 'literature-manage')[0]
  assert.ok(litCard, '工具管理应渲染「文献管理」工具卡片')
  const cardText = collectText(litCard)
  assert.match(cardText, /文献管理/)
  assert.match(cardText, /literature-manage/)
  assert.match(cardText, /自动开放/)

  const fullText = collectText(toolsTree)
  assert.match(fullText, /对 Agent 自动开放/)
  assert.match(fullText, /@文献管理/)
  assert.match(fullText, /\/literature-manage/)
  assert.match(fullText, /打开全局文献库/)

  // 2. 验证 jadense_paper_library 工具卡片注册与渲染（含拦截态与复制结果态）
  const litViewSlot = registeredSlots.find(s => s.spec.name === 'tool.call.toolview' && s.spec.key === 'jadense_paper_library')
  assert.ok(litViewSlot, '应注册 jadense_paper_library 对话工具卡片')
  const viewProps = litViewSlot.spec.inject('session-1')

  const blockedCard = expandTree(litViewSlot.component({
    ...viewProps,
    phase: 'result',
    block: {
      id: 'b-blocked',
      input: { action: 'list', scope: 'global' },
      content: [{ type: 'text', text: JSON.stringify({ allowed: false, code: 'LITERATURE_AUTO_OPEN_DISABLED', mentionTrigger: '@文献管理' }) }],
    },
  }))
  assert.match(collectText(blockedCard), /需 @文献管理 显式启用/)
  assert.match(collectText(blockedCard), /复制 @文献管理/)

  const copyCard = expandTree(litViewSlot.component({
    ...viewProps,
    phase: 'result',
    block: {
      id: 'b-copy',
      input: { action: 'copy_to_project' },
      content: [{
        type: 'text',
        text: JSON.stringify({
          toScope: 'project',
          destinationRoot: '/tmp/proj',
          copiedCount: 3,
          deduplicatedCount: 0,
          exportedFileCount: 2,
          createdCollections: [{ targetId: 'c1' }],
        }),
      }],
    },
  }))
  assert.match(collectText(copyCard), /已同步 3 篇至当前项目/)
  assert.match(collectText(copyCard), /同步 1 个收藏夹/)
  assert.match(collectText(copyCard), /导出 2 份文件/)
})
