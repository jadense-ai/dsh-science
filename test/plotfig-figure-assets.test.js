// 验证插图资产与会话画布解耦（v2 存储迁移、跨对话挂载、Agent 挂载授权）与插图级全局锁
// （AI 独占锁付费前拒绝、围栏令牌另存、人工 423、在场租约仅提示）。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSolidPng } from '../src/plotfig-pixels.js'
import { assetUrl } from '../src/plotfig-export.js'
import { resolveConnectorPoints } from '../src/plotfig-geometry.js'
import { removeFigureLayers } from '../src/plotfig-layer-removal.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { PlotfigStore } from '../src/plotfig-store.js'

function createMemoryCredentials() {
  const map = new Map()
  return {
    async resolve(ref) {
      return map.has(ref) ? { value: map.get(ref) } : null
    },
    async set(ref, value) {
      map.set(ref, value)
    },
    async unset(ref) {
      map.delete(ref)
    },
  }
}

function assetIdOf(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16)
}

test('删除所选节点只解除对应连线端点绑定，保留位置、另一端与图层顺序', () => {
  const node = { id: 'A', kind: 'shape', x: 80, y: 100, width: 50, height: 25 }
  const other = { ...node, id: 'B', x: 280 }
  const edge = { id: 'edge', kind: 'connector', fromLayerId: 'A', toLayerId: 'B', x1: 0, y1: 0, x2: 0, y2: 0 }
  const figure = { kind: 'artboard', layers: [other, edge, node] }
  const updated = removeFigureLayers(figure, new Set([node.id]))
  assert.deepEqual(updated.layers.map(l => l.id), ['B', 'edge'])
  assert.equal(updated.layers[1].fromLayerId, undefined)
  assert.equal(updated.layers[1].toLayerId, 'B')
  assert.deepEqual(resolveConnectorPoints(updated.layers[1], updated.layers), resolveConnectorPoints(edge, figure.layers))
  assert.equal(figure.layers[1].fromLayerId, 'A')
})

test('单层位图可保存为空画板，跨会话读取、统计与恢复均沿用原尺寸与身份', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jds-empty-artboard-'))
  try {
    const service = new PlotfigService({ ctx: { emit() {} }, dshHome: root, dataRoot: root })
    const session = { id: 'layers', cwd: root }
    const call = (action, input = {}) => service.handle({ action, ...input }, session)
    const png = createSolidPng(124, 80, 60, 90, 160, 255)
    const uploaded = await call('uploadAsset', { dataUrl: 'data:image/png;base64,' + png.toString('base64') })
    const original = uploaded.canvas.items[0]
    const otherCanvas = 'session-review'
    await call('attachFigure', { canvasId: otherCanvas, figureId: original.id })
    const empty = removeFigureLayers(original, new Set([original.layers[0].id]))
    await call('saveFigure', { figureId: original.id, item: empty })
    const result = (await call('getCanvas', { canvasId: otherCanvas })).canvas
    const item = result.items[0]
    assert.deepEqual([item.kind, item.id, item.width, item.height, item.layers], ['artboard', original.id, original.width, original.height, []])
    assert.ok(!item.assetId && !item.originalAssetId)
    assert.deepEqual(Object.keys(result.assets), [])
    assert.equal((await call('listRecords')).records[0].layerBreakdown.total, 0)
    assert.equal((await service.handle({ action: 'list' }, session, undefined, { callId: 'list' })).figures[0].layerCount, 0)
    const restored = await call('saveFigure', { figureId: original.id, item: original })
    assert.deepEqual(restored.item.layers, original.layers)
    assert.ok(restored.canvas.assets[original.assetId])
    const later = []
    for (const title of ['第二幅', '第三幅']) {
      const copy = await call('duplicateRecord', { canvasId: uploaded.canvas.id, itemId: original.id })
      await call('updateRecord', { itemId: copy.item.id, title })
      await call('attachFigure', { canvasId: otherCanvas, figureId: copy.item.id })
      later.push(copy.item.id)
    }
    for (const canvasId of [uploaded.canvas.id, otherCanvas]) await call('setActiveFigure', { canvasId, figureId: original.id })
    await call('deleteRecord', { canvasId: uploaded.canvas.id, itemId: original.id })
    for (const canvasId of [uploaded.canvas.id, otherCanvas]) {
      const afterDelete = (await call('getCanvas', { canvasId })).canvas
      assert.deepEqual(afterDelete.items.map(it => it.id), later)
      assert.equal(afterDelete.activeFigureId, later[0], '各画布重开时选择相邻页签')
      assert.ok(afterDelete.assets[original.assetId], '副本共享的图片池文件继续可用')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

async function writeLegacyCanvas(dshHome, canvasId, manifest, assetFiles = []) {
  const dir = join(dshHome, 'jadense', 'plotfig', 'canvases', canvasId)
  await mkdir(join(dir, 'assets'), { recursive: true })
  for (const { filename, bytes } of assetFiles) await writeFile(join(dir, 'assets', filename), bytes)
  await writeFile(join(dir, 'canvas.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest), 'utf8')
}

test('v1 → v2 迁移：版本链成为插图资产、资产入池、ID 冲突重命名、损坏画布局部跳过且重复执行幂等', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jds-plotfig-migrate-'))
  try {
    const dshHome = join(root, 'dsh-home')
    const pngA = createSolidPng(12, 10, 20, 120, 110, 255)
    const pngB = createSolidPng(8, 8, 200, 40, 40, 255)
    const idA = assetIdOf(pngA)
    const idB = assetIdOf(pngB)
    const assetDesc = (id, w, h) => ({ id, ext: 'png', mime: 'image/png', filename: `${id}.png`, width: w, height: h })

    await writeLegacyCanvas(
      dshHome,
      'session-sA',
      {
        version: 1,
        sessionId: 'sA',
        title: '对话科研画布',
        revision: 7,
        activeFigureId: 'fig-a2',
        futureField: 'keep',
        assets: { [idA]: assetDesc(idA, 12, 10), [idB]: assetDesc(idB, 8, 8) },
        items: [
          { id: 'fig-a1', kind: 'image', title: '催化剂', assetId: idA, superseded: true, createdAt: '2026-11-01T00:00:00.000Z' },
          { id: 'fig-a2', kind: 'image', title: '催化剂', assetId: idA, versionOf: 'fig-a1', createdAt: '2026-11-02T00:00:00.000Z' },
          {
            id: 'ab-b1',
            kind: 'artboard',
            title: '机理图',
            layers: [{ id: 'lyr-1', kind: 'image', assetId: idB, x: 0, y: 0, width: 8, height: 8 }],
          },
        ],
      },
      [
        { filename: `${idA}.png`, bytes: pngA },
        { filename: `${idB}.png`, bytes: pngB },
      ],
    )
    await writeLegacyCanvas(dshHome, 'board-z', {
      version: 1,
      title: '独立画布 Z',
      items: [{ id: 'ab-b1', kind: 'artboard', title: '同名画板', layers: [] }],
    })
    await writeLegacyCanvas(dshHome, 'session-broken', '{ not json')

    const store = new PlotfigStore(dshHome)
    const lib = await store.listRecords('sA')
    const schema = JSON.parse(await readFile(join(dshHome, 'jadense', 'plotfig', 'schema.json'), 'utf8'))
    assert.equal(schema.version, 2)
    assert.deepEqual(schema.failed.map(f => f.canvasId), ['session-broken'], '损坏画布只局部跳过并记录')

    assert.equal(lib.counts.total, 3, '版本链合并为 1 条，另含两个独立画板资产')
    const catalyst = lib.records.find(r => r.figureId === 'fig-a1')
    assert.equal(catalyst.itemId, 'fig-a2')
    assert.equal(catalyst.versionCount, 2)
    assert.equal(catalyst.isCurrentSession, true)
    assert.equal(catalyst.origin.sessionId, 'sA')
    const boardRecord = lib.records.find(r => r.canvasId === 'board-z')
    const sessionBoard = lib.records.find(r => r.canvasId === 'session-sA' && r.kind === 'artboard')
    assert.notEqual(boardRecord.figureId, sessionBoard.figureId, '跨画布同名根 ID 冲突时为后迁移的版本链重新分配资产 ID')
    assert.ok([boardRecord.figureId, sessionBoard.figureId].includes('ab-b1'), '先迁移者保留原 ID')
    assert.equal(boardRecord.itemId, boardRecord.figureId, '插图资产 ID 始终与版本链根图项 ID 一致')
    assert.equal(sessionBoard.itemId, sessionBoard.figureId)

    const sessionDoc = JSON.parse(await readFile(store.manifestPath('session-sA'), 'utf8'))
    assert.equal(Array.isArray(sessionDoc.items), false)
    assert.equal(sessionDoc.figureRefs.length, 2)
    assert.equal(sessionDoc.futureField, 'keep', '画布文档保留未知附加字段')
    assert.ok(await stat(join(store.canvasDir('session-sA'), 'canvas.v1.json')).then(() => true))

    const pooled = await store.readAssetBytes(null, idA, 'fig-a1')
    assert.equal(Buffer.compare(pooled.bytes, pngA), 0, '资产已进入全局池并可脱离原画布读取')
    assert.equal(assetUrl(null, idA, 'fig-a1'), `/api/jadensePlotfig/asset?assetId=${idA}&figureId=fig-a1`, '未关联对话的插图资产仍可生成有效缩略图与导出 URL')

    const view = await store.getCanvasView('session-sA')
    assert.equal(view.activeFigureId, 'fig-a2')
    assert.equal(view.items.length, 3)

    const again = new PlotfigStore(dshHome)
    const lib2 = await again.listRecords('sA')
    assert.equal(lib2.counts.total, 3, '重复启动不重复迁移')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('插图资产跨对话挂载：Agent 仅能操作已挂载插图，AI 独占锁跨会话在付费前拒绝，围栏失效另存，在场租约仅提示', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jds-plotfig-share-'))
  try {
    const ctx = {
      credentials: createMemoryCredentials(),
      workspaceRegistry: { list: () => [{ path: root, sessionIds: ['sess-A', 'sess-B'] }] },
      sessions: { get: id => ({ id, title: id === 'sess-A' ? '原对话 A' : '新对话 B' }) },
      emit() {},
      effect() {},
    }
    const mockPng = createSolidPng(24, 24, 30, 140, 120, 255)
    let upstreamHits = 0
    let gate = null
    const service = new PlotfigService({
      ctx,
      dshHome: join(root, 'dsh-home'),
      dataRoot: join(root, 'data-root'),
      authorizeWorkspacePath: async p => p,
      fetchFn: async (_url, init) => {
        upstreamHits++
        const body = init?.body ? JSON.parse(init.body) : {}
        if (String(body.prompt || '').includes('SLOW') && gate) await gate
        return Response.json({ data: [{ b64_json: mockPng.toString('base64') }] })
      },
    })
    await service.handle({
      action: 'saveProvider',
      provider: {
        id: 'oa',
        name: 'OpenAI',
        protocol: 'openai-images',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-share-0001',
        models: [{ id: 'gpt-image-1', name: 'GPT Image 1' }],
        setAsDefault: true,
      },
    })
    const sessA = { id: 'sess-A', cwd: root }
    const sessB = { id: 'sess-B', cwd: root }
    const agent = callId => ({ callId })
    const waitForLock = async (canvasId, session) => {
      for (let i = 0; i < 50; i++) {
        const st = await service.handle({ action: 'getLocks', canvasId }, session)
        if (st.activeLocks.length > 0) return st
        await new Promise(r => setTimeout(r, 10))
      }
      throw new Error('lock not observed')
    }

    // 1. 对话 A 中由 AI 创建分层画板 F 与位图 G
    const F = await service.handle(
      { action: 'compose_artboard', title: '图F', layers: [{ id: 'txt-f', kind: 'text', text: 'Original F' }] },
      sessA,
      undefined,
      agent('a-f'),
    )
    const G = await service.handle({ action: 'generate', requestId: 'a-g', prompt: 'Surface G', title: '图G' }, sessA, undefined, agent('a-g'))
    assert.equal(upstreamHits, 1)
    const locate = session => service.handle({ action: 'locateFigure', figureId: F.figureId }, session)
    assert.deepEqual(await locate(sessA), { canvasId: 'session-sess-A', itemId: F.figureId })
    assert.deepEqual(await locate(sessB), { canvasId: null, itemId: F.figureId }, '打开未挂载资产定位绘图库，不将资产挂入当前对话')
    await assert.rejects(service.handle({ action: 'locateFigure', figureId: 'unknown-figure' }, sessB), /未找到/)

    // 2. 对话 B 的 AI 不能触碰未挂载插图，且在任何付费请求前拒绝
    await assert.rejects(
      () => service.handle({ action: 'update_layers', figureId: F.figureId, layers: [] }, sessB, undefined, agent('b-1')),
      err => err?.code === 'PLOTFIG_FIGURE_NOT_ATTACHED',
    )
    await assert.rejects(
      () => service.handle({ action: 'generate', requestId: 'b-2', prompt: 'x', versionOf: G.figureId }, sessB, undefined, agent('b-2')),
      err => err?.code === 'PLOTFIG_FIGURE_NOT_ATTACHED',
    )
    await assert.rejects(
      () => service.handle({ action: 'inspect', figureId: F.figureId }, sessB, undefined, agent('b-3')),
      /未关联到本对话/,
    )
    assert.equal(upstreamHits, 1, '未挂载插图的生图请求不得触达上游计费接口')
    await assert.rejects(
      () => service.handle({ action: 'attachFigure', figureId: F.figureId }, sessB, undefined, agent('b-4')),
      /需由用户/,
    )

    // 3. 用户在绘图库选择「在新对话继续」：挂载同一资产到对话 B（幂等，容忍附加字段）
    const att = await service.handle(
      { action: 'attachFigure', sessionId: 'sess-B', figureId: F.figureId, focus: true, uiHint: 'library' },
      sessB,
    )
    assert.equal(att.canvasId, 'session-sess-B')
    assert.equal(att.alreadyAttached, false)
    assert.equal(att.canvas.activeFigureId, F.figureId)
    const attAgain = await service.handle({ action: 'attachFigure', figureId: F.figureId }, sessB)
    assert.equal(attAgain.alreadyAttached, true)

    const libShared = await service.handle({ action: 'listRecords' }, sessB)
    const fRec = libShared.records.find(r => r.figureId === F.figureId)
    assert.equal(fRec.attachments.length, 2)
    assert.equal(fRec.originSessionTitle, '原对话 A')
    assert.equal(fRec.isCurrentSession, true)

    // 4. 对话 B 的 AI 修改共享资产，对话 A 立即看到同一份结果
    await service.handle(
      { action: 'update_layers', figureId: F.figureId, layers: [{ id: 'txt-f', kind: 'text', text: 'Edited in B' }] },
      sessB,
      undefined,
      agent('b-5'),
    )
    const inspectA = await service.handle({ action: 'inspect', figureId: F.figureId }, sessA, undefined, agent('a-ins'))
    assert.equal(inspectA.figure.layers.find(l => l.id === 'txt-f').text, 'Edited in B')

    // 5. 跨会话 AI 独占锁：A 正在重绘 G 时，B 与 A 自身的并行调用都在付费请求前被拒绝
    await service.handle({ action: 'attachFigure', figureId: G.figureId, focus: false }, sessB)
    let releaseGate
    gate = new Promise(r => {
      releaseGate = r
    })
    const slowA = service.handle(
      { action: 'generate', requestId: 'a-slow', prompt: 'SLOW redraw G', versionOf: G.figureId },
      sessA,
      undefined,
      agent('a-slow'),
    )
    await waitForLock('session-sess-A', sessA)
    const hitsDuringLock = upstreamHits

    await assert.rejects(
      () => service.handle({ action: 'generate', requestId: 'b-g', prompt: 'B redraw', versionOf: G.figureId }, sessB, undefined, agent('b-g')),
      err => err?.code === 'PLOTFIG_FIGURE_BUSY' && err?.status === 423 && /原对话 A/.test(err.message),
    )
    await assert.rejects(
      () => service.handle({ action: 'generate', requestId: 'a-par', prompt: 'A parallel', versionOf: G.figureId }, sessA, undefined, agent('a-par')),
      err => err?.code === 'PLOTFIG_FIGURE_BUSY',
    )
    await assert.rejects(
      () => service.handle({ action: 'update_layers', figureId: G.figureId, layers: [] }, sessB, undefined, agent('b-ul')),
      err => err?.code === 'PLOTFIG_FIGURE_BUSY',
    )
    assert.equal(upstreamHits, hitsDuringLock, '被锁拒绝的调用不得产生任何上游付费请求')

    const locksInB = await service.handle({ action: 'getLocks', canvasId: 'session-sess-B' }, sessB)
    assert.equal(locksInB.activeLocks.length, 1, '其他对话持有的锁对挂载同一插图的对话可见')
    assert.equal(locksInB.activeLocks[0].sessionId, 'sess-A')

    const gInB = (await service.handle({ action: 'getCanvas', canvasId: 'session-sess-B' }, sessB)).canvas.items.find(
      it => it.id === G.figureId,
    )
    await assert.rejects(
      () =>
        service.handle(
          { action: 'saveFigure', canvasId: 'session-sess-B', figureId: G.figureId, item: { ...gInB, title: '人工抢改' } },
          sessB,
        ),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED',
    )
    await assert.rejects(
      () => service.handle({ action: 'detachFigure', canvasId: 'session-sess-A', figureId: G.figureId }, sessA),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED',
      '本会话 AI 写入中的插图不能从本会话移除',
    )
    await assert.rejects(
      () => service.handle({ action: 'deleteRecord', figureId: G.figureId, itemId: G.figureId }, sessB),
      err => err?.code === 'PLOTFIG_FIGURE_LOCKED' && /原对话 A/.test(err.message),
    )
    const detachB = await service.handle({ action: 'detachFigure', canvasId: 'session-sess-B', figureId: G.figureId }, sessB)
    assert.equal(detachB.detached, true, '其他会话持锁不影响本会话解除挂载')

    releaseGate()
    const redrawn = await slowA
    assert.equal(redrawn.fenceLost, undefined)
    assert.equal(redrawn.item.versionOf, G.figureId)
    const latest = await service.handle({ action: 'preview', figureId: G.figureId }, sessA, undefined, agent('preview-redrawn'))
    assert.equal(latest.figureId, redrawn.item.id, '旧根 ID 的预览应跟随当前展示版本')

    // 6. 围栏令牌：A 的锁过期并被 B 接管后，A 的付费结果另存为独立新插图而不覆盖 F
    gate = new Promise(r => {
      releaseGate = r
    })
    const slowSub = service.handle(
      { action: 'generate', requestId: 'a-sub', prompt: 'SLOW inset for F', figureId: F.figureId },
      sessA,
      undefined,
      agent('a-sub'),
    )
    await waitForLock('session-sess-A', sessA)
    service.figureLocks.get('a-sub').expiresAt = new Date(0).toISOString()
    const takeover = await service.handle(
      { action: 'update_layers', figureId: F.figureId, layers: [{ id: 'txt-f', kind: 'text', text: 'B took over' }] },
      sessB,
      undefined,
      agent('b-takeover'),
    )
    assert.equal(takeover.artboard.layerCount, 1)
    releaseGate()
    const fenced = await slowSub
    assert.equal(fenced.fenceLost, true)
    assert.notEqual(fenced.figureId, F.figureId)
    const fAfter = (await service.handle({ action: 'inspect', figureId: F.figureId }, sessB, undefined, agent('b-ins'))).figure
    assert.equal(fAfter.layers.length, 1, '过期持锁者的回写不得追加到已被接管的插图')
    assert.equal(fAfter.layers[0].text, 'B took over')

    // 7. 在场租约仅提示：A 的编辑台聚焦 F 时，B 的心跳可见，但不阻断任何保存
    await service.handle(
      { action: 'getLocks', canvasId: 'session-sess-A', presence: { surfaceId: 'surface-a', figureId: F.figureId, dirty: true } },
      sessA,
    )
    const presenceInB = await service.handle(
      { action: 'getLocks', canvasId: 'session-sess-B', presence: { surfaceId: 'surface-b', figureId: F.figureId } },
      sessB,
    )
    assert.equal(presenceInB.presence.length, 1)
    assert.equal(presenceInB.presence[0].sessionTitle, '原对话 A')
    assert.equal(presenceInB.presence[0].dirty, true)
    const fInB = (await service.handle({ action: 'getCanvas', canvasId: 'session-sess-B' }, sessB)).canvas.items.find(
      it => it.id === F.figureId,
    )
    const savedInB = await service.handle(
      {
        action: 'saveFigure',
        canvasId: 'session-sess-B',
        figureId: F.figureId,
        expectedItemRevision: fInB.itemRevision,
        item: { ...fInB, title: '图F（B 精修）' },
      },
      sessB,
    )
    assert.equal(savedInB.item.title, '图F（B 精修）')

    // 8. 绘图库按资产作用域复制与删除：删除后所有挂载对话同步移除
    const dup = await service.handle({ action: 'duplicateRecord', figureId: F.figureId, itemId: F.figureId }, sessB)
    assert.deepEqual(dup.item.forkedFrom, { figureId: F.figureId, itemId: F.figureId })
    const libAfterDup = await service.handle({ action: 'listRecords' }, sessB)
    assert.equal(libAfterDup.records.find(r => r.figureId === dup.figureId).attachments.length, 0, '资产作用域复制产生未关联的新资产')

    await service.handle({ action: 'deleteRecord', figureId: F.figureId, itemId: F.figureId }, sessB)
    const viewA = (await service.handle({ action: 'getCanvas', canvasId: 'session-sess-A' }, sessA)).canvas
    const viewB = (await service.handle({ action: 'getCanvas', canvasId: 'session-sess-B' }, sessB)).canvas
    assert.equal(viewA.items.some(it => it.id === F.figureId), false)
    assert.equal(viewB.items.some(it => it.id === F.figureId), false)
    const shared = await service.handle({ action: 'attachFigure', figureId: G.figureId }, sessB)
    assert.ok(shared.canvas.items.some(it => it.versionOf === G.figureId), '已有重绘版本')
    await service.handle({ action: 'deleteRecord', canvasId: shared.canvas.id, itemId: redrawn.item.id }, sessB)
    for (const sess of [sessA, sessB]) {
      const after = (await service.handle({ action: 'getCanvas', canvasId: 'session-' + sess.id }, sess)).canvas
      assert.ok(after.items.every(it => it.id !== G.figureId && it.versionOf !== G.figureId))
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
