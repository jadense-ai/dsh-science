// 验证云端项目迁移到本地 DSH：虚拟文件空间目录重建、自动创建原生 DSH 项目、原位文献入库、状态读写/自愈与多次 HTTP Range 断点续传。
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, parse, resolve } from 'node:path'
import { PaperLibraryStore } from '../src/paper-store.js'
import { ProjectMigrationService, sanitizeMigrationFileName, sanitizeMigrationSegment } from '../src/project-migration.js'
import { createSampleAcademicPdf } from './pdf-fixture.js'

function createMockWorkspaceRegistry() {
  const items = []
  let seq = 1
  return {
    items,
    list() {
      return [...items]
    },
    async resolveByPath(targetPath) {
      const norm = resolve(targetPath).toLowerCase()
      return items.find(w => resolve(w.path).toLowerCase() === norm)
    },
    async create(targetPath, title) {
      const existing = items.find(w => resolve(w.path).toLowerCase() === resolve(targetPath).toLowerCase())
      if (existing) return existing
      const ws = {
        id: `ws-${seq++}`,
        path: targetPath,
        title: title || 'Workspace',
        async setTitle(nextTitle) {
          this.title = nextTitle
        },
      }
      items.push(ws)
      return ws
    },
  }
}

function memoryResponse(projectId, records = {}) {
  const content = JSON.stringify({ schemaVersion: 1, projectId, memoryReviewMode: 'manual_confirm', memories: [], candidates: [], ...records })
  return Response.json({ content, sha256: createHash('sha256').update(content).digest('hex') })
}

function createFakeAccount(handler, origin = 'https://jadense.example.test', userId = 'user-mig-1') {
  return {
    origin,
    connectionVersion: 1,
    session: {
      kind: 'extension',
      accessToken: 'jdx_ext_mig_test',
      scopes: ['files:read', 'favorites:read', 'lab:read', 'project-memory:read'],
      user: { id: userId, email: 'mig@example.test' },
    },
    async ensureSession(requiredScopes) {
      const scopes = Array.isArray(requiredScopes) ? requiredScopes : [requiredScopes]
      for (const s of scopes.filter(Boolean)) {
        if (!this.session.scopes.includes(s)) {
          throw new Error(`Missing scope: ${s}`)
        }
      }
      return this.session
    },
    async authorizedFetch(path, init = {}, requiredScopes) {
      init.signal?.throwIfAborted?.()
      await this.ensureSession(requiredScopes)
      const u = new URL(path, this.origin)
      const resp = await handler(u, init)
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}))
        throw new Error(body?.error?.message || `HTTP ${resp.status}`)
      }
      return resp
    },
    async request(url, init = {}) {
      init.signal?.throwIfAborted?.()
      return handler(new URL(url), init)
    },
  }
}

test('虚拟文件空间构建、重名项目隔离、自动注册 DSH 项目、原位文献零拷贝入库与安全边界拦截', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-space-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-1')
  const migRoot = join(sandbox, 'MyResearchProjects')
  await mkdir(join(dshHome, 'profiles'), { recursive: true })
  await mkdir(dataRoot, { recursive: true })

  const pdfBytes = Buffer.from(createSampleAcademicPdf({ author: 'Q. Wang, L. Chen' }))
  const pdfSha = createHash('sha256').update(pdfBytes).digest('hex')
  const csvBytes = Buffer.from('wavelength,intensity\n532,0.98\n633,0.41\n', 'utf8')
  const csvSha = createHash('sha256').update(csvBytes).digest('hex')
  const pyBytes = Buffer.from('print("hello research")\n', 'utf8')
  const pySha = createHash('sha256').update(pyBytes).digest('hex')

  const base = 'https://storage.example.test'
  const handler = async u => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({
          projects: [
            { id: 'proj-1', name: '二维光谱:课题?', status: 'active', description: '主课题' },
            { id: 'proj-2', name: '二维光谱:课题?', status: 'paused', description: '同名并行课题' },
            { id: 'proj-archived', name: '历史归档课题', status: 'archived', description: '归档' },
          ],
        })
      }
      if (action === 'memory-backup') return memoryResponse(u.searchParams.get('projectId'))
      if (action === 'manifest') {
        const pid = u.searchParams.get('projectId')
        if (pid === 'proj-1') {
          return Response.json({
            project: { id: 'proj-1', name: '二维光谱:课题?', status: 'active' },
            directories: [
              { path: 'paper', zone: 'paper' },
              { path: 'paper/层状材料', zone: 'paper' },
              { path: 'lab', zone: 'lab' },
              { path: 'upload/光谱采集/2026Q4', zone: 'upload' },
              { path: 'work/scripts', zone: 'work' },
              { path: 'outputs/figures/empty-draft', zone: 'outputs' },
              { path: 'temp/scratch', zone: 'temp' },
            ],
            files: [
              {
                id: 'e-pdf',
                path: 'paper/层状材料/exciton.pdf',
                name: 'exciton.pdf',
                zone: 'paper',
                sourceKind: 'favorite_item',
                representation: 'source',
                sourceId: 'fav-1',
                sourceVersion: 'v1',
                mimeType: 'application/pdf',
                sizeBytes: pdfBytes.length,
                available: true,
              },
              {
                id: 'e-nopdf',
                path: 'paper/理论综述.pdf',
                name: '理论综述.pdf',
                zone: 'paper',
                sourceKind: 'favorite_item',
                representation: 'source',
                sourceId: 'fav-2',
                sourceVersion: 'v1',
                mimeType: 'application/pdf',
                sizeBytes: null,
                available: false,
              },
              {
                id: 'e-lab',
                path: 'lab/飞秒激光器.md',
                name: '飞秒激光器.md',
                zone: 'lab',
                sourceKind: 'lab_resource',
                representation: 'source',
                sourceId: 'lab-1',
                sourceVersion: 'v1',
                mimeType: 'text/markdown',
                sizeBytes: null,
                available: true,
              },
              {
                id: 'e-csv',
                path: 'upload/光谱采集/2026Q4/raw:scan*.csv',
                name: 'raw:scan*.csv',
                zone: 'upload',
                sourceKind: 'asset',
                representation: 'source',
                sourceId: 'asset-1',
                sourceVersion: 'v1',
                mimeType: 'text/csv',
                sizeBytes: csvBytes.length,
                available: true,
              },
              {
                id: 'e-py',
                path: 'work/scripts/fit_peaks.py',
                name: 'fit_peaks.py',
                zone: 'work',
                sourceKind: 'project_object',
                representation: 'source',
                sourceId: 'obj-1',
                sourceVersion: 'v1',
                mimeType: 'text/x-python',
                sizeBytes: pyBytes.length,
                available: true,
              },
            ],
            papers: [
              {
                favoriteItemId: 'fav-1',
                sourceEntryId: 'e-pdf',
                metadataEntryId: null,
                hasPdf: true,
                title: 'Quantum Exciton Dynamics in 2D Heterostructures',
                authors: ['Q. Wang', 'L. Chen'],
                year: 2026,
                venue: 'Physical Review X',
                doi: '10.1103/PhysRevX.16.011001',
                tags: ['2D', 'exciton'],
              },
              {
                favoriteItemId: 'fav-2',
                sourceEntryId: 'e-nopdf',
                metadataEntryId: null,
                hasPdf: false,
                title: 'Many-Body Theory Without Uploaded PDF',
                authors: ['A. Theorist'],
                year: 2024,
                doi: '10.1000/theory.2024',
                notes: '重要理论推导参考',
              },
            ],
          })
        }
        return Response.json({
          project: { id: pid, name: '二维光谱:课题?', status: 'paused' },
          directories: [{ path: 'work', zone: 'work' }],
          files: [],
          papers: [],
        })
      }
      if (action === 'file-source') {
        const eid = u.searchParams.get('entryId')
        if (eid === 'e-pdf') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/pdf`,
            bytes: pdfBytes.length,
            sha256: pdfSha,
            sourceVersion: 'v1',
          })
        }
        if (eid === 'e-nopdf') {
          return Response.json({ kind: 'unavailable', reason: 'missing_pdf', sourceVersion: 'v1' })
        }
        if (eid === 'e-lab') {
          return Response.json({
            kind: 'inline',
            content: '# 飞秒激光器\n\n- 状态: 正常\n- 波长: 800 nm\n',
            mimeType: 'text/markdown',
            sourceVersion: 'v1',
          })
        }
        if (eid === 'e-csv') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/csv`,
            bytes: csvBytes.length,
            sha256: csvSha,
            sourceVersion: 'v1',
          })
        }
        if (eid === 'e-py') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/py`,
            bytes: pyBytes.length,
            sha256: pySha,
            sourceVersion: 'v1',
          })
        }
      }
    }
    if (u.pathname === '/blob/pdf') return new Response(pdfBytes)
    if (u.pathname === '/blob/csv') return new Response(csvBytes)
    if (u.pathname === '/blob/py') return new Response(pyBytes)
    return new Response(null, { status: 404 })
  }

  const registry = createMockWorkspaceRegistry()
  const emittedEvents = []
  const ctx = {
    workspaceRegistry: registry,
    emit(ev) {
      emittedEvents.push(ev)
    },
  }
  const paperStore = new PaperLibraryStore({ dataRoot, dshHome })
  const account = createFakeAccount(handler)
  const service = new ProjectMigrationService({ ctx, account, dshHome, dataRoot, paperStore })

  // 1. 安全护栏校验：拒绝模型工具直接调用（exec != null）、拒绝盘符根目录与 DSH 内部 profiles 目录
  await assert.rejects(
    service.handle({ action: 'getState' }, null, undefined, { session: {} }),
    /仅允许由用户在界面中发起/,
  )
  const driveRoot = parse(sandbox).root
  await assert.rejects(
    service.handle({ action: 'setRoot', rootDir: driveRoot }),
    /不要直接选盘符根目录/,
  )
  await assert.rejects(
    service.handle({ action: 'setRoot', rootDir: join(dshHome, 'profiles', 'web') }),
    /不能选择 DSH 内部运行时目录/,
  )

  // 2. 设置总目录并执行全量迁移（默认跳过 archived）
  const preview = await service.handle({ action: 'setRoot', rootDir: migRoot })
  assert.equal(preview.projects.length, 3)
  assert.equal(preview.summary.skippedArchivedProjects, 1)

  const finished = await service.handle({ action: 'start', wait: true })
  assert.equal(finished.status, 'completed')
  assert.equal(finished.summary.totalProjects, 2)
  assert.equal(finished.summary.completedProjects, 2)
  assert.equal(finished.summary.failedFiles, 0)

  // 3. 核验两个同名云端项目自动去重创建独立目录，并全部自动注册为 DSH Workspace
  assert.equal(registry.items.length, 2)
  const realMigRoot = await realpath(migRoot)
  const p1Folder = sanitizeMigrationSegment('二维光谱:课题?')
  const p1Dir = join(realMigRoot, p1Folder)
  const p2Dir = join(realMigRoot, `${p1Folder} (2)`)
  assert.equal((await stat(p1Dir)).isDirectory(), true)
  assert.equal((await stat(p2Dir)).isDirectory(), true)
  assert.equal(registry.items[0].title, '二维光谱:课题?')
  assert.equal(registry.items[1].title, '二维光谱:课题? (2)')

  // 4. 核验虚拟文件空间（含空嵌套目录与非法字符清洗文件名）完整落地
  assert.equal((await stat(join(p1Dir, 'outputs', 'figures', 'empty-draft'))).isDirectory(), true)
  assert.equal((await stat(join(p1Dir, 'temp', 'scratch'))).isDirectory(), true)
  assert.equal(
    await readFile(join(p1Dir, 'lab', '飞秒激光器.md'), 'utf8'),
    '# 飞秒激光器\n\n- 状态: 正常\n- 波长: 800 nm\n',
  )
  assert.equal(
    await readFile(join(p1Dir, 'upload', '光谱采集', '2026Q4', 'raw_scan_.csv'), 'utf8'),
    csvBytes.toString('utf8'),
  )
  assert.equal(
    await readFile(join(p1Dir, 'work', 'scripts', 'fit_peaks.py'), 'utf8'),
    pyBytes.toString('utf8'),
  )
  assert.equal(
    Buffer.compare(await readFile(join(p1Dir, 'paper', '层状材料', 'exciton.pdf')), pdfBytes),
    0,
  )
  const noPdfMd = await readFile(join(p1Dir, 'paper', 'Many-Body Theory Without Uploaded PDF.md'), 'utf8')
  assert.match(noPdfMd, /10\.1000\/theory\.2024/)
  assert.match(noPdfMd, /重要理论推导参考/)

  // 5. 核验本地文献库原位（inPlaceRelPath）零拷贝登记：不产生重复 papers/*.pdf 副本
  const listed = await paperStore.listPapers({ scope: 'project', projectPath: p1Dir })
  assert.equal(listed.items.length, 2)
  const indexedPdfPaper = listed.items.find(i => i.fileState === 'available')
  assert.ok(indexedPdfPaper)
  assert.equal(indexedPdfPaper.canReadPdf, true)
  assert.equal(indexedPdfPaper.file?.relPath, 'paper/层状材料/exciton.pdf')
  assert.equal(indexedPdfPaper.identifiers?.doi, '10.1103/physrevx.16.011001')
  const duplicatePapersDirExists = await stat(join(p1Dir, 'papers')).then(() => true, () => false)
  assert.equal(duplicatePapersDirExists, false, '原位登记绝不能额外生成 papers/ 目录复制第二份 PDF')
  const metadataOnlyPaper = listed.items.find(i => i.fileState === 'metadata_only')
  assert.ok(metadataOnlyPaper)
  assert.equal(metadataOnlyPaper.identifiers?.doi, '10.1000/theory.2024')
  assert.ok(emittedEvents.includes('system-prompt/change'))
})

test('迁移状态读取、保存、导入快照、未知附加字段容忍与本地文件删改自愈核对', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-state-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-state')
  const migRoot = join(sandbox, 'StateRoot')
  await mkdir(dataRoot, { recursive: true })

  const base = 'https://storage.example.test'
  const handler = async u => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({ projects: [{ id: 'p-state', name: '状态持久化课题', status: 'active' }] })
      }
      if (action === 'memory-backup') return memoryResponse('p-state')
      if (action === 'manifest') {
        return Response.json({
          project: { id: 'p-state', name: '状态持久化课题', status: 'active' },
          directories: [{ path: 'upload', zone: 'upload' }, { path: 'work', zone: 'work' }],
          files: [
            {
              id: 'f-keep',
              path: 'upload/keep.txt',
              name: 'keep.txt',
              zone: 'upload',
              sourceKind: 'asset',
              sourceId: 'a1',
              sourceVersion: 'v1',
              sizeBytes: 11,
              available: true,
            },
            {
              id: 'f-delete',
              path: 'work/reconcile-me.txt',
              name: 'reconcile-me.txt',
              zone: 'work',
              sourceKind: 'project_object',
              sourceId: 'a2',
              sourceVersion: 'v1',
              sizeBytes: 14,
              available: true,
            },
          ],
          papers: [],
        })
      }
      if (action === 'file-source') {
        const eid = u.searchParams.get('entryId')
        return Response.json({
          kind: 'signed_url',
          url: `${base}/dl/${eid}`,
          bytes: eid === 'f-keep' ? 11 : 14,
          sourceVersion: 'v1',
        })
      }
    }
    if (u.pathname === '/dl/f-keep') return new Response('keep-intact')
    if (u.pathname === '/dl/f-delete') return new Response('restore-on-run')
    return new Response(null, { status: 404 })
  }

  const registry = createMockWorkspaceRegistry()
  const ctx = { workspaceRegistry: registry }
  const account = createFakeAccount(handler)
  const svc1 = new ProjectMigrationService({ ctx, account, dshHome, dataRoot, paperStore: null })

  await svc1.handle({ action: 'setRoot', rootDir: migRoot })
  const run1 = await svc1.handle({ action: 'start', wait: true })
  assert.equal(run1.status, 'completed')

  // 1. 显式导出保存状态快照到外部路径
  const backupPath = join(sandbox, 'exported-migration-backup.json')
  const saved = await svc1.handle({ action: 'saveState', exportPath: backupPath, includeJson: true })
  assert.equal(saved.savedStatePath, backupPath)
  assert.ok(saved.stateJson.includes('状态持久化课题'))

  // 2. 模拟插件/宿主重启：新建服务实例应自动从 profileState + 总目录恢复状态
  const svc2 = new ProjectMigrationService({ ctx, account, dshHome, dataRoot, paperStore: null })
  const restored = await svc2.handle({ action: 'getState' })
  assert.equal(restored.status, 'completed')
  assert.equal(restored.projects[0].dshWorkspaceId, 'ws-1')

  // 3. 在外部快照注入未知附加字段，并手动删除磁盘上的 work/reconcile-me.txt，验证导入核对自愈
  const rawBackup = JSON.parse(await readFile(backupPath, 'utf8'))
  rawBackup.futureRootField = { experiment: true }
  rawBackup.projects['p-state'].futureProjectField = 'v99'
  rawBackup.projects['p-state'].files['f-keep'].futureFileTag = 'preserve-me'
  delete rawBackup.projects['p-state'].memoryBackup

  const realMigRoot = await realpath(migRoot)
  const memoryPath = join(realMigRoot, '状态持久化课题', '.jadense', 'project-memory.json')
  await rm(memoryPath)
  await rm(join(realMigRoot, '状态持久化课题', 'work', 'reconcile-me.txt'))

  const imported = await svc2.handle({
    action: 'importState',
    jsonText: JSON.stringify(rawBackup),
  })
  assert.equal(imported.status, 'paused', '缺失本地文件后自愈核对应将状态回退为 paused 待续传')
  assert.equal(imported.summary.completedFiles, 1, '未受损的 keep.txt 必须保持 completed 状态')
  assert.equal(imported.summary.totalFiles, 2)

  // 4. 点击继续断点续传，仅补齐缺失的 reconcile-me.txt 后恢复 completed
  const healed = await svc2.handle({ action: 'resume', wait: true })
  assert.equal(healed.status, 'completed')
  const originalBackup = await readFile(memoryPath, 'utf8')
  assert.deepEqual(JSON.parse(originalBackup).memories, [])
  await writeFile(memoryPath, originalBackup.replace('manual_confirm', 'broken_confirm'))
  assert.equal((await svc2.handle({ action: 'loadState' })).projects[0].status, 'paused')
  assert.equal((await svc2.handle({ action: 'resume', wait: true })).status, 'completed')
  assert.equal(await readFile(memoryPath, 'utf8'), originalBackup)
  assert.equal(
    await readFile(join(realMigRoot, '状态持久化课题', 'work', 'reconcile-me.txt'), 'utf8'),
    'restore-on-run',
  )
  const persistedAfter = JSON.parse(await readFile(join(realMigRoot, '.jadense-migration', 'state.json'), 'utf8'))
  assert.deepEqual(persistedAfter.futureRootField, { experiment: true })
})

test('多次断点续传：大文件跨暂停换新签名 URL 按 HTTP Range 206 续传、已完成文件零重拉及 200 回退校验', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-range-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-range')
  const migRoot = join(sandbox, 'RangeResumeRoot')
  await mkdir(dataRoot, { recursive: true })

  // 构造 256 KB 确定性二进制大文件与 32 KB 不支持 Range 的回退文件
  const largeTotal = 256 * 1024
  const largeBuf = Buffer.alloc(largeTotal)
  for (let i = 0; i < largeTotal; i++) largeBuf[i] = (i * 31 + 17) & 0xff
  const largeSha = createHash('sha256').update(largeBuf).digest('hex')

  const noRangeBuf = Buffer.alloc(32 * 1024, 0x5a)
  const noRangeSha = createHash('sha256').update(noRangeBuf).digest('hex')

  let sigRound = 0
  let smallDownloads = 0
  const rangeCalls = []
  let stallAtByte = 80 * 1024
  let notifyServerStalled = null

  const base = 'https://storage.example.test'
  const handler = async (u, init = {}) => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({ projects: [{ id: 'p-range', name: '断点续传大课题', status: 'active' }] })
      }
      if (action === 'memory-backup') return memoryResponse('p-range')
      if (action === 'manifest') {
        return Response.json({
          project: { id: 'p-range', name: '断点续传大课题', status: 'active' },
          directories: [{ path: 'upload', zone: 'upload' }],
          files: [
            {
              id: 'f-small',
              path: 'upload/readme.txt',
              name: 'readme.txt',
              zone: 'upload',
              sourceKind: 'asset',
              sourceId: 's1',
              sourceVersion: 'v1',
              sizeBytes: 12,
              available: true,
            },
            {
              id: 'f-large',
              path: 'upload/spectrum-cube.bin',
              name: 'spectrum-cube.bin',
              zone: 'upload',
              sourceKind: 'asset',
              sourceId: 's2',
              sourceVersion: 'v1',
              sizeBytes: largeBuf.length,
              available: true,
            },
            {
              id: 'f-norange',
              path: 'upload/legacy-storage.bin',
              name: 'legacy-storage.bin',
              zone: 'upload',
              sourceKind: 'asset',
              sourceId: 's3',
              sourceVersion: 'v1',
              sizeBytes: noRangeBuf.length,
              available: true,
            },
          ],
          papers: [],
        })
      }
      if (action === 'file-source') {
        const eid = u.searchParams.get('entryId')
        if (eid === 'f-small') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/small`,
            bytes: 12,
            sourceVersion: 'v1',
          })
        }
        if (eid === 'f-large') {
          const token = `sig-round-${++sigRound}`
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/large?sig=${token}`,
            bytes: largeBuf.length,
            sha256: largeSha,
            sourceVersion: 'v1',
          })
        }
        if (eid === 'f-norange') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/norange`,
            bytes: noRangeBuf.length,
            sha256: noRangeSha,
            sourceVersion: 'v1',
          })
        }
      }
    }

    if (u.pathname === '/blob/small') {
      smallDownloads++
      return new Response('small-ok-12b')
    }

    if (u.pathname === '/blob/large') {
      const sig = u.searchParams.get('sig')
      const rangeHeader = init.headers?.Range || init.headers?.range || null
      rangeCalls.push({ sig, range: rangeHeader })

      let start = 0
      const headers = { 'Content-Type': 'application/octet-stream' }
      let status = 200
      if (rangeHeader) {
        const m = /^bytes=(\d+)-$/.exec(rangeHeader)
        assert.ok(m, `非法 Range 头: ${rangeHeader}`)
        start = Number(m[1])
        status = 206
        headers['Content-Range'] = `bytes ${start}-${largeBuf.length - 1}/${largeBuf.length}`
        headers['Content-Length'] = String(largeBuf.length - start)
      } else {
        headers['Content-Length'] = String(largeBuf.length)
      }

      const chunkSize = 16 * 1024
      let cursor = start
      const stream = new ReadableStream({
        async pull(controller) {
          if (init.signal?.aborted) {
            controller.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
            return
          }
          if (cursor >= largeBuf.length) {
            controller.close()
            return
          }
          if (stallAtByte != null && cursor >= stallAtByte) {
            notifyServerStalled?.(cursor)
            notifyServerStalled = null
            await new Promise(resolveHold => {
              init.signal?.addEventListener('abort', resolveHold, { once: true })
            })
            controller.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
            return
          }
          const nextEnd = Math.min(largeBuf.length, cursor + chunkSize)
          controller.enqueue(largeBuf.subarray(cursor, nextEnd))
          cursor = nextEnd
        },
      })
      return new Response(stream, { status, headers })
    }

    if (u.pathname === '/blob/norange') {
      return new Response(noRangeBuf, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(noRangeBuf.length),
        },
      })
    }

    return new Response(null, { status: 404 })
  }

  const registry = createMockWorkspaceRegistry()
  const account = createFakeAccount(handler)
  const service = new ProjectMigrationService({
    ctx: { workspaceRegistry: registry },
    account,
    dshHome,
    dataRoot,
    paperStore: null,
    fileConcurrency: 1,
  })

  await service.handle({ action: 'setRoot', rootDir: migRoot })
  const realMigRoot = await realpath(migRoot)
  const projDir = join(realMigRoot, '断点续传大课题')
  const partPath = join(projDir, '.jadense', 'migration-part', 'f-large.part')

  // ==================== 第 1 次启动并在中途暂停 ====================
  const stalledRound1 = new Promise(r => { notifyServerStalled = r })
  await service.handle({ action: 'start' })
  await stalledRound1
  await new Promise(r => setTimeout(r, 50))
  const paused1 = await service.handle({ action: 'pause' })
  assert.equal(paused1.status, 'paused')
  assert.equal(smallDownloads, 1)
  assert.equal(rangeCalls.length, 1)
  assert.deepEqual(rangeCalls[0], { sig: 'sig-round-1', range: null })

  const offset1 = (await stat(partPath)).size
  assert.ok(offset1 > 0 && offset1 <= 80 * 1024, `第 1 次暂停应保留已落盘分片，实际 ${offset1} 字节`)
  const finalLargePath = join(projDir, 'upload', 'spectrum-cube.bin')
  assert.equal(await stat(finalLargePath).then(() => true, () => false), false, '未完成分片不得提前暴露在最终虚拟路径')

  // ==================== 第 2 次断点续传（换 sig-round-2，按 offset1 发送 Range 续传并验证运行时实时通道遥测） ====================
  stallAtByte = offset1 + 96 * 1024
  const stalledRound2 = new Promise(r => { notifyServerStalled = r })
  await service.handle({ action: 'resume' })
  await stalledRound2
  await new Promise(r => setTimeout(r, 50))
  const liveSnapshot = await service.handle({ action: 'getState' })
  assert.equal(liveSnapshot.running, true)
  assert.ok(liveSnapshot.runtime, '运行中应暴露 runtime 实时遥测对象')
  assert.equal(liveSnapshot.runtime.phase, 'transferring_files')
  assert.equal(liveSnapshot.runtime.resumedFilesCount, 1)
  assert.equal(liveSnapshot.runtime.activeTransfers.length, 1)
  assert.equal(liveSnapshot.runtime.activeTransfers[0].path, 'upload/spectrum-cube.bin')
  assert.equal(liveSnapshot.runtime.activeTransfers[0].resumedFromOffset, offset1)
  assert.ok(liveSnapshot.runtime.activeTransfers[0].transferredBytes > offset1)
  const paused2 = await service.handle({ action: 'pause' })
  assert.equal(paused2.status, 'paused')
  assert.equal(smallDownloads, 1, '已完成的 readme.txt 在断点续传时绝不能重复请求')
  assert.equal(rangeCalls.length, 2)
  assert.deepEqual(rangeCalls[1], { sig: 'sig-round-2', range: `bytes=${offset1}-` })
  const offset2 = (await stat(partPath)).size
  assert.ok(offset2 > offset1 && offset2 < largeBuf.length, `第 2 次续传后分片应继续增长: ${offset1} -> ${offset2}`)

  // 预置一个半截的 f-norange.part，同时验证上游返回 200（忽略 Range）时能安全覆盖回退并通过 SHA-256
  await writeFile(join(projDir, '.jadense', 'migration-part', 'f-norange.part'), Buffer.alloc(4096, 0x11))
  await writeFile(
    join(projDir, '.jadense', 'migration-part', 'f-norange.part.json'),
    JSON.stringify({ entryId: 'f-norange', sourceVersion: 'v1', expectedBytes: noRangeBuf.length, expectedSha256: noRangeSha }),
  )

  // ==================== 第 3 次断点续传（换 sig-round-3，按 offset2 完整跑完并做 SHA-256 校验） ====================
  stallAtByte = null
  const completed = await service.handle({ action: 'resume', wait: true })
  assert.equal(completed.status, 'completed')
  assert.equal(completed.summary.completedFiles, 3)
  assert.equal(smallDownloads, 1)
  assert.equal(rangeCalls.length, 3)
  assert.deepEqual(rangeCalls[2], { sig: 'sig-round-3', range: `bytes=${offset2}-` })

  const writtenLarge = await readFile(finalLargePath)
  assert.equal(Buffer.compare(writtenLarge, largeBuf), 0, '三次断点拼接后的大文件内容必须与原始字节逐位一致')
  assert.equal(await stat(partPath).then(() => true, () => false), false, '提升为正式文件后应自动清理 .part 分片')

  const writtenNoRange = await readFile(join(projDir, 'upload', 'legacy-storage.bin'))
  assert.equal(Buffer.compare(writtenNoRange, noRangeBuf), 0)
  assert.equal(completed.projects[0].zoneCounts.upload, 3)

  // 验证 browseDirs 本地回退能返回可点击面包屑层级
  const browsed = await service.handle({ action: 'browseDirs', path: realMigRoot })
  assert.ok(Array.isArray(browsed.crumbs) && browsed.crumbs.length >= 2)
  assert.equal(browsed.crumbs.at(-1).path, realMigRoot)
})

test('记忆原文先行备份，同名文件独立保存，失败保留上次快照并可单独补迁', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-memory-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))
  const root = join(sandbox, 'projects')
  const projectId = 'p-memory'
  const project = { id: projectId, name: '光谱课题', status: 'active' }
  const meta = join(root, project.name, '.jadense')
  const backup = join(meta, 'project-memory-2.json')
  const cloudFile = join(meta, 'project-memory.json')
  const entry = { id: 'entry', path: '.jadense/project-memory.json', sourceKind: 'asset', sourceVersion: 'v1' }
  const records = { memories: [{ status: 'suppressed', body: '原文\n第二行', metadata_json: { extra: true } }],
    candidates: [{ status: 'rejected', before_json: { body: '旧记录' }, source_refs_json: ['session-1'] }] }
  let content = '{"schemaVersion":1,"projectId":"p-memory","memoryReviewMode":"manual_confirm","extra":9007199254740993,' +
    JSON.stringify(records).slice(1)
  let invalidDigest = false
  let manifestUnavailable = false
  let downloads = 0
  const account = createFakeAccount(async url => {
    switch (url.searchParams.get('action')) {
      case 'list': return Response.json({ projects: [project] })
      case 'manifest':
        if (manifestUnavailable) return new Response(null, { status: 503 })
        return Response.json({ project, files: [entry], directories: [], papers: [] })
      case 'memory-backup': return Response.json({
        content, sha256: invalidDigest ? 'bad' : createHash('sha256').update(content).digest('hex'),
      })
      case 'file-source':
        downloads++
        if (downloads === 1) assert.equal(await readFile(backup, 'utf8'), content)
        return Response.json({ kind: 'inline', content: entry.sourceVersion })
      default: throw new Error('Unexpected request')
    }
  })
  const service = new ProjectMigrationService({ ctx: {}, account, dshHome: join(sandbox, 'home'), dataRoot: join(sandbox, 'profile') })
  await service.handle({ action: 'setRoot', rootDir: root })
  assert.equal((await service.handle({ action: 'start', wait: true })).status, 'completed')
  assert.equal(await readFile(cloudFile, 'utf8'), 'v1')
  const previous = content
  content = content.replace('原文', '新原文')
  invalidDigest = true
  entry.sourceVersion = 'v2'
  const failed = await service.handle({ action: 'start', wait: true })
  assert.equal(failed.status, 'partial_failed')
  assert.match(failed.projects[0].lastError, /记忆文件校验失败/)
  assert.equal(await readFile(backup, 'utf8'), previous)
  assert.equal(await readFile(cloudFile, 'utf8'), 'v2')

  invalidDigest = false
  account.session.scopes = account.session.scopes.filter(scope => scope !== 'project-memory:read')
  assert.equal((await service.handle({ action: 'retryFailed', wait: true })).status, 'partial_failed')
  account.session.scopes.push('project-memory:read')
  const retried = await service.handle({ action: 'retryFailed', wait: true })
  assert.equal(retried.status, 'completed')
  assert.equal(retried.projects[0].memoryBackupPath, '.jadense/project-memory-2.json')
  assert.equal(await readFile(backup, 'utf8'), content)
  assert.equal(downloads, 2)
  manifestUnavailable = true
  content = content.replace('新原文', '第三版')
  assert.equal((await service.handle({ action: 'start', wait: true })).status, 'partial_failed')
  assert.equal(await readFile(backup, 'utf8'), content)
  assert.equal((await service.handle({ action: 'loadState' })).status, 'partial_failed')
  manifestUnavailable = false
  assert.equal((await service.handle({ action: 'resume', wait: true })).status, 'completed')
  const saved = JSON.parse((await service.handle({ action: 'saveState', includeJson: true })).stateJson)
  delete saved.projects[projectId].memoryBackup
  await rm(backup)
  const legacy = await service.handle({ action: 'importState', jsonText: JSON.stringify(saved) })
  assert.equal(legacy.projects[0].status, 'paused')
  assert.equal((await service.handle({ action: 'resume', wait: true })).status, 'completed')
  assert.equal(await readFile(backup, 'utf8'), content)
  assert.equal(downloads, 2)
})

test('按需勾选子集项目迁移（projectIds）仅迁移指定项目且保留未勾选项待迁移状态', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-subset-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-subset')
  const migRoot = join(sandbox, 'SubsetRoot')
  await mkdir(dataRoot, { recursive: true })

  const handler = async u => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({
          projects: [
            { id: 'sub-1', name: '子集课题A', status: 'active' },
            { id: 'sub-2', name: '子集课题B', status: 'active' },
          ],
        })
      }
      if (action === 'memory-backup') return memoryResponse(u.searchParams.get('projectId'))
      if (action === 'manifest') {
        const pid = u.searchParams.get('projectId')
        return Response.json({
          project: { id: pid, name: pid === 'sub-1' ? '子集课题A' : '子集课题B', status: 'active' },
          directories: [{ path: 'work', zone: 'work' }],
          files: [],
          papers: [],
        })
      }
    }
    return new Response(null, { status: 404 })
  }

  const registry = createMockWorkspaceRegistry()
  const service = new ProjectMigrationService({
    ctx: { workspaceRegistry: registry },
    account: createFakeAccount(handler),
    dshHome,
    dataRoot,
    paperStore: null,
  })

  await service.handle({ action: 'setRoot', rootDir: migRoot })
  const partialRun = await service.handle({ action: 'start', projectIds: ['sub-2'], wait: true })
  const projA = partialRun.projects.find(p => p.projectId === 'sub-1')
  const projB = partialRun.projects.find(p => p.projectId === 'sub-2')
  assert.equal(projA.status, 'pending')
  assert.equal(projB.status, 'completed')
  assert.equal(registry.items.length, 1)
  assert.equal(registry.items[0].title, '子集课题B')
})

test('PDF 后缀自动补齐（清单/响应/魔数头）与超长文件名截断保留扩展名', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-pdf-ext-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-pdf-ext')
  const migRoot = join(sandbox, 'PdfExtRoot')
  await mkdir(dataRoot, { recursive: true })

  // 验证 sanitizeMigrationFileName 截断超长文件名时严格保留扩展名，且不残留尾部点/空格
  const superLongStem = '2026_Quantum_Exciton_Dynamics_' + 'LongSegment_'.repeat(15)
  const safeLongPdf = sanitizeMigrationFileName(`${superLongStem}.pdf`, 'file', '.pdf')
  assert.ok(safeLongPdf.length <= 140, `期望长度 <= 140，实际 ${safeLongPdf.length}`)
  assert.ok(safeLongPdf.endsWith('.pdf'), `期望保留 .pdf 后缀，实际 ${safeLongPdf}`)
  const safeLongCsv = sanitizeMigrationFileName(`${superLongStem}.csv`, 'file')
  assert.ok(safeLongCsv.length <= 140)
  assert.ok(safeLongCsv.endsWith('.csv'))
  assert.equal(sanitizeMigrationFileName('con', 'file', '.pdf'), '_con.pdf')
  assert.equal(sanitizeMigrationFileName('.pdf', 'file', '.pdf'), 'file.pdf')

  const pdfA = Buffer.from(createSampleAcademicPdf({ author: 'H. Li', doi: '10.1234/jadense.2026.a1' }))
  const pdfB = Buffer.from(createSampleAcademicPdf({ author: 'M. Zhou', doi: '10.1234/jadense.2026.b2' }))
  const pdfC = Buffer.from(createSampleAcademicPdf({ author: 'S. Park', doi: '10.1234/jadense.2026.c3' }))
  const pdfD = Buffer.from(createSampleAcademicPdf({ author: 'K. Tanaka', doi: '10.1234/jadense.2026.d4' }))
  const csvBytes = Buffer.from('a,b\n1,2\n', 'utf8')
  const longPdfName = `${superLongStem}.pdf`
  const longCsvName = `${superLongStem}.csv`

  const base = 'https://storage.example.test'
  const handler = async u => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({ projects: [{ id: 'p-pdf', name: '文献后缀测试课题', status: 'active' }] })
      }
      if (action === 'memory-backup') return memoryResponse('p-pdf')
      if (action === 'manifest') {
        return Response.json({
          project: { id: 'p-pdf', name: '文献后缀测试课题', status: 'active' },
          directories: [
            { path: 'paper/层状材料', zone: 'paper' },
            { path: 'upload', zone: 'upload' },
          ],
          files: [
            {
              id: 'e-fav-noext',
              path: 'paper/层状材料/Quantum Exciton Dynamics',
              name: 'Quantum Exciton Dynamics',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-noext',
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: pdfA.length,
              available: true,
            },
            {
              id: 'e-fav-dot-title',
              path: 'paper/arXiv 2401.12345 Study of C. elegans',
              name: 'arXiv 2401.12345 Study of C. elegans',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-dot',
              sourceVersion: 'v1',
              mimeType: 'application/octet-stream',
              sizeBytes: pdfB.length,
              available: true,
            },
            {
              id: 'e-fav-meta-md',
              path: 'paper/综述笔记.md',
              name: '综述笔记.md',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'metadata',
              sourceId: 'fav-meta',
              sourceVersion: 'v1',
              mimeType: 'text/markdown',
              sizeBytes: null,
              available: true,
            },
            {
              id: 'e-asset-magic-pdf',
              path: 'upload/supplementary_material',
              name: 'supplementary_material',
              zone: 'upload',
              sourceKind: 'asset',
              representation: 'source',
              sourceId: 'asset-magic',
              sourceVersion: 'v1',
              mimeType: 'application/octet-stream',
              sizeBytes: pdfC.length,
              available: true,
            },
            {
              id: 'e-long-pdf',
              path: `paper/${longPdfName}`,
              name: longPdfName,
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-long',
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: pdfD.length,
              available: true,
            },
            {
              id: 'e-long-csv',
              path: `upload/${longCsvName}`,
              name: longCsvName,
              zone: 'upload',
              sourceKind: 'asset',
              representation: 'source',
              sourceId: 'asset-long-csv',
              sourceVersion: 'v1',
              mimeType: 'text/csv',
              sizeBytes: csvBytes.length,
              available: true,
            },
          ],
          papers: [
            {
              favoriteItemId: 'fav-noext',
              sourceEntryId: 'e-fav-noext',
              hasPdf: true,
              title: 'Quantum Exciton Dynamics',
              authors: ['H. Li'],
              year: 2026,
            },
            {
              favoriteItemId: 'fav-dot',
              sourceEntryId: 'e-fav-dot-title',
              hasPdf: true,
              title: 'arXiv 2401.12345 Study of C. elegans',
              authors: ['M. Zhou'],
              year: 2025,
            },
            {
              favoriteItemId: 'fav-long',
              sourceEntryId: 'e-long-pdf',
              hasPdf: true,
              title: 'Super Long Academic Title Paper',
              authors: ['K. Tanaka'],
              year: 2026,
            },
          ],
        })
      }
      if (action === 'file-source') {
        const eid = u.searchParams.get('entryId')
        if (eid === 'e-fav-meta-md') {
          return Response.json({ kind: 'inline', content: '# 综述笔记\n', mimeType: 'text/markdown', sourceVersion: 'v1' })
        }
        const map = {
          'e-fav-noext': pdfA,
          'e-fav-dot-title': pdfB,
          'e-asset-magic-pdf': pdfC,
          'e-long-pdf': pdfD,
          'e-long-csv': csvBytes,
        }
        const buf = map[eid]
        return Response.json({
          kind: 'signed_url',
          url: `${base}/blob/${eid}`,
          bytes: buf.length,
          sha256: createHash('sha256').update(buf).digest('hex'),
          sourceVersion: 'v1',
        })
      }
    }
    if (u.pathname === '/blob/e-fav-noext') return new Response(pdfA)
    if (u.pathname === '/blob/e-fav-dot-title') return new Response(pdfB)
    if (u.pathname === '/blob/e-asset-magic-pdf') {
      return new Response(pdfC, { headers: { 'Content-Type': 'application/octet-stream' } })
    }
    if (u.pathname === '/blob/e-long-pdf') return new Response(pdfD)
    if (u.pathname === '/blob/e-long-csv') return new Response(csvBytes)
    return new Response(null, { status: 404 })
  }

  const registry = createMockWorkspaceRegistry()
  const paperStore = new PaperLibraryStore({ dataRoot, dshHome })
  const service = new ProjectMigrationService({
    ctx: { workspaceRegistry: registry },
    account: createFakeAccount(handler),
    dshHome,
    dataRoot,
    paperStore,
  })

  await service.handle({ action: 'setRoot', rootDir: migRoot })
  const done = await service.handle({ action: 'start', wait: true })
  assert.equal(done.status, 'completed')

  const projDir = join(await realpath(migRoot), '文献后缀测试课题')
  assert.equal(
    Buffer.compare(await readFile(join(projDir, 'paper', '层状材料', 'Quantum Exciton Dynamics.pdf')), pdfA),
    0,
  )
  assert.equal(
    Buffer.compare(await readFile(join(projDir, 'paper', 'arXiv 2401.12345 Study of C. elegans.pdf')), pdfB),
    0,
  )
  assert.equal(
    Buffer.compare(await readFile(join(projDir, 'upload', 'supplementary_material.pdf')), pdfC),
    0,
  )
  assert.equal(
    await stat(join(projDir, 'upload', 'supplementary_material')).then(() => true, () => false),
    false,
    '通过 PDF 魔数头识别的文件应直接发布为 .pdf，不应遗留无后缀文件',
  )
  assert.equal(
    Buffer.compare(await readFile(join(projDir, 'paper', safeLongPdf)), pdfD),
    0,
  )
  assert.equal(
    await readFile(join(projDir, 'upload', safeLongCsv), 'utf8'),
    csvBytes.toString('utf8'),
  )
  assert.equal(await readFile(join(projDir, 'paper', '综述笔记.md'), 'utf8'), '# 综述笔记\n')
  assert.equal(
    await stat(join(projDir, 'paper', '综述笔记.md.pdf')).then(() => true, () => false),
    false,
    'metadata Markdown 条目绝不能误加 .pdf 后缀',
  )

  const listed = await paperStore.listPapers({ scope: 'project', projectPath: projDir })
  assert.equal(listed.items.length, 3)
  for (const item of listed.items) {
    assert.equal(item.fileState, 'available')
    assert.equal(item.canReadPdf, true)
    assert.ok(item.file?.relPath?.endsWith('.pdf'), `文献库原位路径应以 .pdf 结尾，实际 ${item.file?.relPath}`)
  }
})

test('历史无后缀 PDF 手动补齐 .pdf 后缀后，读取状态与断点续传零重下且同步更新文献库索引', async t => {
  const sandbox = await mkdtemp(join(tmpdir(), 'dsh-mig-pdf-rename-resume-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))

  const dshHome = join(sandbox, 'dsh-home')
  const dataRoot = join(dshHome, 'jadense-in-dsh', 'profile-rename')
  const migRoot = join(sandbox, 'RenameRoot')
  await mkdir(dataRoot, { recursive: true })
  await mkdir(migRoot, { recursive: true })
  const realMigRoot = await realpath(migRoot)
  const projDir = join(realMigRoot, '手动补后缀课题')
  await mkdir(join(projDir, 'paper'), { recursive: true })
  await mkdir(join(projDir, 'upload'), { recursive: true })
  await mkdir(join(projDir, '.jadense'), { recursive: true })
  await mkdir(join(realMigRoot, '.jadense-migration'), { recursive: true })

  const pdfShort = Buffer.from(createSampleAcademicPdf({ author: 'A. Alpha' }))
  const pdfShortSha = createHash('sha256').update(pdfShort).digest('hex')
  const pdfDowngraded = Buffer.from(createSampleAcademicPdf({ author: 'B. Beta' }))
  const pdfDowngradedSha = createHash('sha256').update(pdfDowngraded).digest('hex')
  const pdfLong = Buffer.from(createSampleAcademicPdf({ author: 'C. Gamma' }))
  const pdfLongSha = createHash('sha256').update(pdfLong).digest('hex')
  const pdfUnrenamed = Buffer.from(createSampleAcademicPdf({ author: 'D. Delta' }))
  const pdfUnrenamedSha = createHash('sha256').update(pdfUnrenamed).digest('hex')
  const extraTxt = Buffer.from('remaining-file-content', 'utf8')
  const extraTxtSha = createHash('sha256').update(extraTxt).digest('hex')

  const longCloudName = '2026_Legacy_Truncated_Paper_' + 'VeryLongWord_'.repeat(12) + '.pdf'
  // 模拟旧版 sanitizeMigrationSegment 粗暴 .slice(0, 140) 产生的无后缀文件名（140 字符）
  const legacyTruncatedBase = sanitizeMigrationSegment(longCloudName)
  assert.equal(legacyTruncatedBase.endsWith('.pdf'), false, '测试前提：旧版截断产物不含 .pdf 后缀')

  // 1. 先按旧版无后缀路径落盘并入库文献库，再模拟用户手动把其中 3 个 PDF 重命名加上 .pdf 后缀
  const legacyShortPath = join(projDir, 'paper', 'Quantum Exciton')
  await writeFile(legacyShortPath, pdfShort)
  const paperStore = new PaperLibraryStore({ dataRoot, dshHome })
  await paperStore.upsertPaper({
    scope: 'project',
    projectPath: projDir,
    candidate: { title: 'Quantum Exciton', authors: ['A. Alpha'], year: 2026 },
    pdfSourcePath: legacyShortPath,
    pdfFilename: 'Quantum Exciton',
    inPlaceRelPath: 'paper/Quantum Exciton',
  })
  // 用户手动添加 .pdf 后缀
  await rename(legacyShortPath, `${legacyShortPath}.pdf`)
  await writeFile(join(projDir, 'paper', 'Already Downgraded.pdf'), pdfDowngraded)
  await writeFile(join(projDir, 'paper', `${legacyTruncatedBase}.pdf`), pdfLong)
  // 第 4 个 PDF 仍保持旧版无后缀文件在磁盘上，验证续传时原地重命名补齐后缀而不重下
  await writeFile(join(projDir, 'paper', 'Still Extensionless'), pdfUnrenamed)

  const memContent = JSON.stringify({
    schemaVersion: 1,
    projectId: 'p-rename',
    memoryReviewMode: 'manual_confirm',
    memories: [],
    candidates: [],
  })
  const memSha = createHash('sha256').update(memContent).digest('hex')
  await writeFile(join(projDir, '.jadense', 'project-memory.json'), memContent, 'utf8')

  const registry = createMockWorkspaceRegistry()
  const ws = await registry.create(projDir, '手动补后缀课题')

  // 写入旧版 state.json（包含无后缀 localRelPath；其中 e-downgraded 甚至已被旧版核对降级为 pending）
  const legacyState = {
    schemaVersion: 1,
    rootDir: realMigRoot,
    origin: 'https://jadense.example.test',
    userId: 'user-mig-1',
    includeArchived: false,
    status: 'paused',
    projectsOrder: ['p-rename'],
    projects: {
      'p-rename': {
        projectId: 'p-rename',
        name: '手动补后缀课题',
        cloudStatus: 'active',
        localFolderName: '手动补后缀课题',
        dshWorkspaceId: ws.id,
        dshWorkspaceTitle: ws.title,
        status: 'paused',
        directories: ['paper', 'upload'],
        papersIndexed: true,
        manifestLoaded: true,
        memoryBackup: { fileName: 'project-memory.json', sha256: memSha },
        files: {
          'e-short': {
            entryId: 'e-short',
            cloudPath: 'paper/Quantum Exciton',
            localRelPath: 'paper/Quantum Exciton',
            zone: 'paper',
            sourceKind: 'favorite_item',
            representation: 'source',
            sourceId: 'fav-short',
            sourceVersion: 'v1',
            mimeType: 'application/pdf',
            expectedBytes: pdfShort.length,
            expectedSha256: pdfShortSha,
            transferredBytes: pdfShort.length,
            status: 'completed',
          },
          'e-downgraded': {
            entryId: 'e-downgraded',
            cloudPath: 'paper/Already Downgraded',
            localRelPath: 'paper/Already Downgraded',
            zone: 'paper',
            sourceKind: 'favorite_item',
            representation: 'source',
            sourceId: 'fav-down',
            sourceVersion: 'v1',
            mimeType: 'application/octet-stream',
            expectedBytes: pdfDowngraded.length,
            expectedSha256: pdfDowngradedSha,
            transferredBytes: 0,
            status: 'pending',
          },
          'e-long-trunc': {
            entryId: 'e-long-trunc',
            cloudPath: `paper/${longCloudName}`,
            localRelPath: `paper/${legacyTruncatedBase}`,
            zone: 'paper',
            sourceKind: 'favorite_item',
            representation: 'source',
            sourceId: 'fav-long',
            sourceVersion: 'v1',
            mimeType: 'application/pdf',
            expectedBytes: pdfLong.length,
            expectedSha256: pdfLongSha,
            transferredBytes: pdfLong.length,
            status: 'completed',
          },
          'e-unrenamed': {
            entryId: 'e-unrenamed',
            cloudPath: 'paper/Still Extensionless',
            localRelPath: 'paper/Still Extensionless',
            zone: 'paper',
            sourceKind: 'favorite_item',
            representation: 'source',
            sourceId: 'fav-unrenamed',
            sourceVersion: 'v1',
            mimeType: 'application/pdf',
            expectedBytes: pdfUnrenamed.length,
            expectedSha256: pdfUnrenamedSha,
            transferredBytes: pdfUnrenamed.length,
            status: 'completed',
          },
          'e-extra': {
            entryId: 'e-extra',
            cloudPath: 'upload/extra.txt',
            localRelPath: 'upload/extra.txt',
            zone: 'upload',
            sourceKind: 'asset',
            representation: 'source',
            sourceId: 'asset-extra',
            sourceVersion: 'v1',
            mimeType: 'text/plain',
            expectedBytes: extraTxt.length,
            expectedSha256: null,
            transferredBytes: 0,
            status: 'pending',
          },
        },
      },
    },
  }
  await writeFile(join(realMigRoot, '.jadense-migration', 'state.json'), JSON.stringify(legacyState, null, 2), 'utf8')

  const downloadedIds = []
  const base = 'https://storage.example.test'
  const handler = async u => {
    if (u.pathname === '/api/extension/dsh/service/projects') {
      const action = u.searchParams.get('action')
      if (action === 'list') {
        return Response.json({ projects: [{ id: 'p-rename', name: '手动补后缀课题', status: 'active' }] })
      }
      if (action === 'memory-backup') return Response.json({ content: memContent, sha256: memSha })
      if (action === 'manifest') {
        return Response.json({
          project: { id: 'p-rename', name: '手动补后缀课题', status: 'active' },
          directories: [{ path: 'paper', zone: 'paper' }, { path: 'upload', zone: 'upload' }],
          files: [
            {
              id: 'e-short',
              path: 'paper/Quantum Exciton',
              name: 'Quantum Exciton',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-short',
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: pdfShort.length,
              available: true,
            },
            {
              id: 'e-downgraded',
              path: 'paper/Already Downgraded',
              name: 'Already Downgraded',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-down',
              sourceVersion: 'v1',
              mimeType: 'application/octet-stream',
              sizeBytes: pdfDowngraded.length,
              available: true,
            },
            {
              id: 'e-long-trunc',
              path: `paper/${longCloudName}`,
              name: longCloudName,
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-long',
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: pdfLong.length,
              available: true,
            },
            {
              id: 'e-unrenamed',
              path: 'paper/Still Extensionless',
              name: 'Still Extensionless',
              zone: 'paper',
              sourceKind: 'favorite_item',
              representation: 'source',
              sourceId: 'fav-unrenamed',
              sourceVersion: 'v1',
              mimeType: 'application/pdf',
              sizeBytes: pdfUnrenamed.length,
              available: true,
            },
            {
              id: 'e-extra',
              path: 'upload/extra.txt',
              name: 'extra.txt',
              zone: 'upload',
              sourceKind: 'asset',
              representation: 'source',
              sourceId: 'asset-extra',
              sourceVersion: 'v1',
              mimeType: 'text/plain',
              sizeBytes: extraTxt.length,
              available: true,
            },
          ],
          papers: [
            {
              favoriteItemId: 'fav-short',
              sourceEntryId: 'e-short',
              hasPdf: true,
              title: 'Quantum Exciton',
              authors: ['A. Alpha'],
              year: 2026,
            },
          ],
        })
      }
      if (action === 'file-source') {
        const eid = u.searchParams.get('entryId')
        downloadedIds.push(eid)
        if (eid === 'e-extra') {
          return Response.json({
            kind: 'signed_url',
            url: `${base}/blob/extra`,
            bytes: extraTxt.length,
            sha256: extraTxtSha,
            sourceVersion: 'v1',
          })
        }
        throw new Error(`不应重新请求已存在 PDF 的下载源: ${eid}`)
      }
    }
    if (u.pathname === '/blob/extra') return new Response(extraTxt)
    return new Response(null, { status: 404 })
  }

  const service = new ProjectMigrationService({
    ctx: { workspaceRegistry: registry },
    account: createFakeAccount(handler),
    dshHome,
    dataRoot,
    paperStore,
  })

  // 2. 读取状态核对：3 个已手动补后缀的 PDF 应立即被认领为 completed，文献库路径自动同步为 .pdf
  const loaded = await service.handle({ action: 'loadState', rootDir: realMigRoot })
  assert.equal(loaded.summary.completedFiles, 4, '3 个手动补后缀 PDF + 1 个未重命名 PDF 均应保持 completed')
  assert.equal(loaded.summary.totalFiles, 5)
  const papersAfterLoad = await paperStore.listPapers({ scope: 'project', projectPath: projDir })
  assert.equal(papersAfterLoad.items[0].fileState, 'available')
  assert.equal(papersAfterLoad.items[0].canReadPdf, true)
  assert.equal(papersAfterLoad.items[0].file?.relPath, 'paper/Quantum Exciton.pdf')

  // 3. 点击断点续传：仅下载缺失的 upload/extra.txt，绝不重下任何 PDF 或重新生成无后缀文件
  const resumed = await service.handle({ action: 'resume', wait: true })
  assert.equal(resumed.status, 'completed')
  assert.deepEqual(downloadedIds, ['e-extra'])

  // 校验所有 PDF 均以 .pdf 存在于磁盘，且磁盘上没有任何无后缀副本
  assert.equal(await stat(join(projDir, 'paper', 'Quantum Exciton')).then(() => true, () => false), false)
  assert.equal(await stat(join(projDir, 'paper', 'Already Downgraded')).then(() => true, () => false), false)
  assert.equal(await stat(join(projDir, 'paper', legacyTruncatedBase)).then(() => true, () => false), false)
  assert.equal(await stat(join(projDir, 'paper', 'Still Extensionless')).then(() => true, () => false), false)

  assert.equal(Buffer.compare(await readFile(join(projDir, 'paper', 'Quantum Exciton.pdf')), pdfShort), 0)
  assert.equal(Buffer.compare(await readFile(join(projDir, 'paper', 'Already Downgraded.pdf')), pdfDowngraded), 0)
  assert.equal(Buffer.compare(await readFile(join(projDir, 'paper', `${legacyTruncatedBase}.pdf`)), pdfLong), 0)
  assert.equal(Buffer.compare(await readFile(join(projDir, 'paper', 'Still Extensionless.pdf')), pdfUnrenamed), 0)
  assert.equal(await readFile(join(projDir, 'upload', 'extra.txt'), 'utf8'), 'remaining-file-content')

  // 校验状态文件已持久化为 .pdf 路径，且再次 start / resume 零重下
  const savedState = JSON.parse(await readFile(join(realMigRoot, '.jadense-migration', 'state.json'), 'utf8'))
  const savedFiles = savedState.projects['p-rename'].files
  assert.equal(savedFiles['e-short'].localRelPath, 'paper/Quantum Exciton.pdf')
  assert.equal(savedFiles['e-downgraded'].localRelPath, 'paper/Already Downgraded.pdf')
  assert.equal(savedFiles['e-long-trunc'].localRelPath, `paper/${legacyTruncatedBase}.pdf`)
  assert.equal(savedFiles['e-unrenamed'].localRelPath, 'paper/Still Extensionless.pdf')

  const secondRun = await service.handle({ action: 'start', wait: true })
  assert.equal(secondRun.status, 'completed')
  assert.deepEqual(downloadedIds, ['e-extra'], '再次开始迁移不得重复下载已补齐后缀的 PDF')
})
