// 验证树形多级收藏夹模型（paper-collections.js + PaperLibraryStore）：
// 1. 节点规范化、孤儿/环路自愈、6 级深度上限、同级重名拦截与跨父级同名放行；
// 2. 全局库与项目库各自的嵌套收藏夹 CRUD、重命名同步、移动校验、删除仅去分类不删论文/PDF；
// 3. 存量旧版扁平 collections meta.json 无损自动迁移与去重子树计数；
// 4. 26 个项目工作区规模下的 listScopes 并发统计、排序、同名路径消歧与双向跨库流转。
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildCollectionTree,
  buildProjectDisplayMeta,
  canMoveCollection,
  filterCollectionTree,
  MAX_COLLECTION_DEPTH,
  normalizeCollectionNodes,
  UNFILED_COLLECTION_ID,
} from '../src/paper-collections.js'
import { PaperLibraryStore } from '../src/paper-store.js'
import { ResearchModeCoordinator } from '../src/research-mode.js'
import { createSampleAcademicPdf } from './pdf-fixture.js'

test('树形收藏夹纯逻辑：孤儿/环路自愈、子树去重计数、深度上限与同名项目路径消歧', () => {
  // 孤儿节点与互相循环引用自愈为顶层节点，绝不死循环或丢失
  const healed = normalizeCollectionNodes([
    { id: 'c1', name: '循环A', parentId: 'c2', order: 0 },
    { id: 'c2', name: '循环B', parentId: 'c1', order: 1 },
    { id: 'c3', name: '孤儿节点', parentId: 'missing_parent', order: 2 },
  ])
  assert.equal(healed.length, 3)
  assert.ok(healed.every(n => n.parentId === null || healed.some(p => p.id === n.parentId)))

  // 多归属论文在父目录去重计数（同一篇论文同时在两个子收藏夹中，父目录 totalCount 应计 1 而非 2）
  const nodes = [
    { id: 'root1', name: '二维材料', parentId: null, order: 0 },
    { id: 'sub1', name: '激子动力学', parentId: 'root1', order: 0 },
    { id: 'sub2', name: '范德华异质结', parentId: 'root1', order: 1 },
    { id: 'leaf1', name: 'hBN 封装', parentId: 'sub1', order: 0 },
  ]
  const papers = [
    { id: 'p1', collectionIds: ['sub1', 'sub2'] },
    { id: 'p2', collectionIds: ['leaf1'] },
    { id: 'p3', collectionIds: ['root1'] },
    { id: 'p4', collectionIds: [] },
  ]
  const { tree, flatNodes, unfiledCount } = buildCollectionTree(nodes, papers)
  assert.equal(unfiledCount, 1)
  assert.equal(tree.length, 1)
  assert.equal(tree[0].directCount, 1)
  assert.equal(tree[0].totalCount, 3, 'p1 同时在 sub1 和 sub2 时，root1 去重总数应为 3（p1/p2/p3）')
  const leafNode = flatNodes.find(n => n.id === 'leaf1')
  assert.equal(leafNode.depth, 3)
  assert.equal(leafNode.fullPath, '二维材料 / 激子动力学 / hBN 封装')

  // 过滤深层子节点自动展开其祖先链
  const filtered = filterCollectionTree(tree, 'hBN')
  assert.equal(filtered.tree.length, 1)
  assert.equal(filtered.autoExpandIds.has('root1'), true)
  assert.equal(filtered.autoExpandIds.has('sub1'), true)

  // 移动校验：禁止移入自身/后代、禁止超 6 级深度
  assert.equal(canMoveCollection(nodes, 'root1', 'leaf1').ok, false)
  assert.equal(canMoveCollection(nodes, 'sub1', 'sub1').ok, false)
  const deepChain = Array.from({ length: MAX_COLLECTION_DEPTH }, (_, i) => ({
    id: `d${i}`,
    name: `层${i}`,
    parentId: i === 0 ? null : `d${i - 1}`,
    order: 0,
  }))
  deepChain.push({ id: 'extra', name: '附加', parentId: null, order: 1 })
  assert.equal(canMoveCollection(deepChain, 'extra', `d${MAX_COLLECTION_DEPTH - 1}`).ok, false)

  // 20+ 项目存在同名目录时，自动提取最小路径消歧片段
  const meta = buildProjectDisplayMeta([
    { id: 'project:/work/2025-optics/paper', title: 'paper', path: '/work/2025-optics/paper' },
    { id: 'project:/work/2026-review/paper', title: 'paper', path: '/work/2026-review/paper' },
    { id: 'project:/work/unique-proj', title: 'unique-proj', path: '/work/unique-proj' },
  ])
  assert.equal(meta[0].disambiguator, '2025-optics')
  assert.equal(meta[1].disambiguator, '2026-review')
  assert.equal(meta[2].disambiguator, '')
})

test('PaperLibraryStore 树形收藏夹全生命周期、旧版扁平 meta.json 自动迁移与安全删除', async () => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-col-store-')))
  try {
    const dataRoot = join(sandbox, 'data')
    const dshHome = join(sandbox, 'dsh-home')
    await mkdir(dshHome, { recursive: true })
    const coordinator = new ResearchModeCoordinator(null, dataRoot, dshHome)
    const store = new PaperLibraryStore({ modeCoordinator: coordinator })

    // 1. 构造 3 级嵌套收藏夹（允许不同父目录下同名）
    const rootA = (await store.createCollection({ scope: 'global', name: '二维材料' })).collection
    const rootB = (await store.createCollection({ scope: 'global', name: '超快光谱' })).collection
    const childA1 = (await store.createCollection({ scope: 'global', name: '背景综述', parentId: rootA.id })).collection
    const childB1 = (await store.createCollection({ scope: 'global', name: '背景综述', parentId: rootB.id })).collection
    const grandA1 = (await store.createCollection({ scope: 'global', name: 'hBN 封装', parentId: childA1.id })).collection

    assert.equal(childA1.depth, 2)
    assert.equal(childB1.depth, 2)
    assert.equal(grandA1.depth, 3)

    // 同级重名拦截
    await assert.rejects(
      store.createCollection({ scope: 'global', name: '背景综述', parentId: rootA.id }),
      /同级目录下已存在/,
    )

    // 2. 导入论文（PDF 原件 + 纯题录）并测试多归属、递归聚合视图与未分类视图
    const pdfBytes = createSampleAcademicPdf({ title: 'Monolayer Exciton Study', doi: '10.1234/col.2026.01' })
    const p1 = (await store.upsertPaper({
      scope: 'global',
      pdfBytes,
      pdfFilename: 'exciton.pdf',
      candidate: { collectionIds: [grandA1.id] },
    })).paper
    const p2 = (await store.upsertPaper({
      scope: 'global',
      candidate: { title: 'Unfiled Baseline Paper', authors: ['A. Chen'], year: 2025 },
    })).paper

    // 父收藏夹默认递归包含子孙收藏夹的文献，includeSubcollections=false 仅看直属
    const recList = await store.listPapers({ scope: 'global', collectionId: rootA.id })
    assert.deepEqual(recList.items.map(p => p.id), [p1.id])
    assert.equal(recList.unfiledCount, 1)
    assert.equal(recList.viewTotal, 1)
    assert.equal(recList.total, 2)

    const directOnly = await store.listPapers({ scope: 'global', collectionId: rootA.id, includeSubcollections: false })
    assert.equal(directOnly.items.length, 0)

    const unfiledList = await store.listPapers({ scope: 'global', collectionId: UNFILED_COLLECTION_ID })
    assert.deepEqual(unfiledList.items.map(p => p.id), [p2.id])

    // 多归属：将 p1 同时归入 rootB 下子目录
    await store.setPaperCollections({ scope: 'global', id: p1.id, collectionIds: [childB1.id], mode: 'add' })
    const listB = await store.listPapers({ scope: 'global', collectionId: rootB.id })
    assert.deepEqual(listB.items.map(p => p.id), [p1.id])

    // 3. 重命名收藏夹：论文展示名与 INDEX.md 同步刷新，collectionIds 不变
    await store.renameCollection({ scope: 'global', id: grandA1.id, name: 'hBN 全封装体系' })
    const afterRename = await store.listPapers({ scope: 'global', collectionId: grandA1.id })
    assert.ok(afterRename.items[0].collections.includes('hBN 全封装体系'))

    // 4. 移动收藏夹：禁止环路，允许移到其他父级与顶层
    await assert.rejects(
      store.moveCollection({ scope: 'global', id: rootA.id, parentId: grandA1.id }),
      /不能将收藏夹移动到自身或其子收藏夹内/,
    )
    await store.moveCollection({ scope: 'global', id: grandA1.id, parentId: rootB.id })
    const movedList = await store.listPapers({ scope: 'global', collectionId: grandA1.id })
    assert.equal(movedList.collectionNodes.find(n => n.id === grandA1.id).parentId, rootB.id)

    // 5. 导出限定当前收藏夹 vs 整库
    const scopedExport = await store.exportCitations({ scope: 'global', collectionId: rootB.id, format: 'bibtex' })
    const fullExport = await store.exportCitations({ scope: 'global', format: 'bibtex' })
    assert.equal(scopedExport.count, 1)
    assert.equal(fullExport.count, 2)

    // 6. 删除父收藏夹（含子目录）：仅移除目录结构并解绑论文，绝不删除论文条目与 PDF 原件！
    const delRes = await store.deleteCollection({ scope: 'global', id: rootB.id })
    assert.equal(delRes.removedIds.length, 3)
    assert.equal(delRes.affectedPaperCount, 1)
    const afterDelete = await store.listPapers({ scope: 'global' })
    assert.equal(afterDelete.total, 2, '删除收藏夹后文献总数必须保持不变')
    assert.equal(afterDelete.unfiledCount, 2, '解绑后两篇文献安全落入未分类')
    const p1After = afterDelete.items.find(p => p.id === p1.id)
    assert.equal(p1After.canReadPdf, true, 'PDF 原件必须完好无损')
    const globalRoot = await coordinator.getGlobalLibraryRoot()
    assert.equal((await stat(join(globalRoot, p1After.file.relPath))).isFile(), true)

    // 7. 存量旧版扁平 collections meta.json 无损自动迁移
    const legacyPaperDir = join(globalRoot, '.jadense', 'papers', 'p_legacy_001')
    await mkdir(legacyPaperDir, { recursive: true })
    await writeFile(
      join(legacyPaperDir, 'meta.json'),
      JSON.stringify({
        version: 1,
        id: 'p_legacy_001',
        citeKey: 'legacy2024',
        title: 'Legacy Flat Collection Paper',
        authors: ['Z. Wang'],
        year: 2024,
        collections: ['旧版分组名'],
        tags: [],
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      }, null, 2),
      'utf8',
    )
    const migratedList = await store.listPapers({ scope: 'global' })
    const legacyNode = migratedList.collectionNodes.find(n => n.name === '旧版分组名')
    assert.ok(legacyNode, '旧版扁平分组名应自动合成稳定收藏夹节点')
    assert.equal(legacyNode.totalCount, 1)
    // 支持直接重命名旧版自动映射出来的收藏夹并落盘至 collections.json
    await store.renameCollection({ scope: 'global', id: legacyNode.id, name: '升级后分组名' })
    const savedColsJson = JSON.parse(await readFile(join(globalRoot, '.jadense', 'collections.json'), 'utf8'))
    assert.ok(savedColsJson.items.some(item => item.id === legacyNode.id && item.name === '升级后分组名'))
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})

test('26 个项目工作区规模下 listScopes 排序、同名消歧与全局↔项目双向带收藏夹流转', async () => {
  const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'jadense-26-projects-')))
  try {
    const dataRoot = join(sandbox, 'data')
    const dshHome = join(sandbox, 'dsh-home')
    await mkdir(dshHome, { recursive: true })

    const workspaces = []
    // 创建 26 个真实项目目录：1 个当前会话项目 + 10 个含文献项目（含两个同名 paper 项目）+ 15 个空项目
    const sessionWs = join(sandbox, 'active-session-proj')
    await mkdir(sessionWs, { recursive: true })
    workspaces.push({ id: 'ws-session', path: sessionWs, title: '当前课题项目', sessionIds: ['sess-26'] })

    const dupA = join(sandbox, 'group-alpha', 'paper')
    const dupB = join(sandbox, 'group-beta', 'paper')
    await Promise.all([mkdir(dupA, { recursive: true }), mkdir(dupB, { recursive: true })])
    workspaces.push({ id: 'ws-dup-a', path: dupA, title: 'paper', sessionIds: [] })
    workspaces.push({ id: 'ws-dup-b', path: dupB, title: 'paper', sessionIds: [] })

    for (let i = 1; i <= 8; i++) {
      const dir = join(sandbox, `research-proj-${String(i).padStart(2, '0')}`)
      await mkdir(dir, { recursive: true })
      workspaces.push({ id: `ws-pop-${i}`, path: dir, title: `科研课题 ${i}`, sessionIds: [] })
    }
    for (let i = 1; i <= 15; i++) {
      const dir = join(sandbox, `empty-code-${String(i).padStart(2, '0')}`)
      await mkdir(dir, { recursive: true })
      workspaces.push({ id: `ws-empty-${i}`, path: dir, title: `空项目 ${i}`, sessionIds: [] })
    }

    const mockCtx = {
      workspaceRegistry: { list: () => workspaces },
      get(name) { return this[name] },
    }
    const coordinator = new ResearchModeCoordinator(mockCtx, dataRoot, dshHome)
    const store = new PaperLibraryStore({ ctx: mockCtx, modeCoordinator: coordinator })

    // 给前 10 个非空项目写入文献（含子收藏夹）
    for (const ws of workspaces.slice(1, 11)) {
      await store.upsertPaper({
        scope: 'project',
        projectPath: ws.path,
        candidate: { title: `Paper in ${ws.title}`, authors: ['L. Li'], year: 2026 },
      })
    }
    const targetProj = workspaces[5] // 科研课题 3
    const projCol = (await store.createCollection({
      scope: 'project',
      projectPath: targetProj.path,
      name: '核心基线',
    })).collection

    const globalCol = (await store.createCollection({ scope: 'global', name: '跨项目精选' })).collection
    const globalPaper = (await store.upsertPaper({
      scope: 'global',
      candidate: { title: 'Global Foundational Paper', authors: ['M. Zhou'], year: 2026, collectionIds: [globalCol.id] },
    })).paper

    const session = { id: 'sess-26', cwd: sessionWs }
    const scopesInfo = await store.listScopes(session)
    assert.equal(scopesInfo.projects.length, 26)
    assert.equal(scopesInfo.globalScope.paperCount, 1)
    assert.equal(scopesInfo.globalScope.collectionCount, 1)
    assert.equal(scopesInfo.sessionWorkspacePath, sessionWs)
    assert.equal(scopesInfo.projects[0].path, sessionWs, '当前会话项目应置顶')
    assert.equal(scopesInfo.projects[0].isCurrentSessionWorkspace, true)
    // 接下来 10 个应全部是含文献项目，最后 15 个应为空项目
    assert.ok(scopesInfo.projects.slice(1, 11).every(p => p.paperCount === 1))
    assert.ok(scopesInfo.projects.slice(11).every(p => p.paperCount === 0))

    // 同名项目自动路径消歧
    const dupEntries = scopesInfo.projects.filter(p => p.title === 'paper')
    assert.equal(dupEntries.length, 2)
    assert.deepEqual(dupEntries.map(d => d.disambiguator).sort(), ['group-alpha', 'group-beta'])

    // 全局文献库 -> 指定项目 + 指定项目子收藏夹（不泄漏全局 collectionIds）
    const sentToProj = await store.copyPaperBetweenScopes({
      fromScope: 'global',
      toScope: 'project',
      toProjectPath: targetProj.path,
      targetCollectionIds: [projCol.id],
      id: globalPaper.id,
    })
    assert.equal(sentToProj.copied, true)
    assert.deepEqual(sentToProj.paper.collectionIds, [projCol.id])
    const projColList = await store.listPapers({ scope: 'project', projectPath: targetProj.path, collectionId: projCol.id })
    assert.equal(projColList.items.length, 1)
    assert.equal(projColList.items[0].title, 'Global Foundational Paper')

    // 项目文献库 -> 全局文献库 + 指定全局收藏夹
    const projOnlyPaper = (await store.upsertPaper({
      scope: 'project',
      projectPath: targetProj.path,
      candidate: { title: 'Project Local Discovery', authors: ['H. Wu'], year: 2026 },
    })).paper
    const savedToGlobal = await store.copyPaperBetweenScopes({
      fromScope: 'project',
      toScope: 'global',
      fromProjectPath: targetProj.path,
      targetCollectionIds: [globalCol.id],
      id: projOnlyPaper.id,
    })
    assert.equal(savedToGlobal.copied, true)
    assert.deepEqual(savedToGlobal.paper.collectionIds, [globalCol.id])
  } finally {
    await rm(sandbox, { recursive: true, force: true })
  }
})
