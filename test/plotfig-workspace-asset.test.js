// 验证工作区代码产图经 Host 插入、重绘、重开和预览的完整链路，以及插图和源文件的访问边界。
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createSolidPng, decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'

const runNode = promisify(execFile)
const scriptPath = 'scripts/draw.mjs'

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'jds-science-panels-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, '试验工作区')
  await mkdir(join(cwd, 'scripts'), { recursive: true })
  await copyFile(new URL('./fixtures/plotfig-workspace-panels.mjs', import.meta.url), join(cwd, scriptPath))
  await copyFile(new URL('../src/plotfig-pixels.js', import.meta.url), join(cwd, 'scripts/plotfig-pixels.mjs'))

  const owner = { id: 'experiment', cwd }
  const open = () => new PlotfigService({ ctx: {}, dshHome: join(root, 'home'), dataRoot: join(root, 'data') })
  const service = open()
  let sequence = 0
  const agent = (input, session = owner, host = service) =>
    host.handle(input, session, undefined, { session, callId: 'panels-' + (++sequence) })
  const { figureId, canvasId } = await agent({
    action: 'compose_artboard', width: 240, height: 180, background: 'transparent',
    layers: [{ kind: 'text', id: 'panel-label', text: 'A', x: 215, y: 120 }],
  })
  return {
    root, cwd, owner, service, open, agent, figureId, canvasId,
    draw: (...args) => runNode(process.execPath, [scriptPath, ...args], { cwd }),
    insert: (params, session, host) => agent({ action: 'import_asset', figureId, ...params }, session, host),
    inspect: async (session, host) => {
      const { figure } = await agent({ action: 'inspect', figureId }, session, host)
      return (await agent({ action: 'inspect', figureId, layerIds: figure.layers.map(layer => layer.id) }, session, host)).figure
    },
    preview: async (host = service) => {
      const { file_path } = await agent({ action: 'preview', figureId }, owner, host)
      return decodePngRgba(await readFile(file_path))
    },
  }
}

function pixel(frame, x, y) {
  const index = (frame.width * y + x) * 4
  return [...frame.data.subarray(index, index + 4)]
}

test('工作区 SVG 一次挂载为可编辑插图，同一调用重放与整图重绘遵守图版本', async t => {
  const w = await workspace(t)
  const filePath = '观测结果.svg'
  const chart = text => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 120">' +
    '<g id="observations"><rect x="10" y="10" width="90" height="20" fill="#128866"/>' +
    '<text x="20" y="65" font-size="14">' + text + '</text></g></svg>'
  await writeFile(join(w.cwd, filePath), chart('Voltage'))
  const args = { action: 'import_svg', filePath, scriptPath, title: '电压', printWidthMm: 85 }
  const deliver = host => host.handle(args, w.owner, undefined, { callId: 'deliver-svg' })
  const [receipt, duplicate] = await Promise.all([deliver(w.service), deliver(w.service)])
  assert.deepEqual(receipt, duplicate)
  assert.equal(receipt.layerCount, 2)
  assert.equal(receipt.nativeLayerCount, 2)
  const { figureId } = receipt
  const inspect = async (session = w.owner, host = w.service) =>
    (await w.agent({ action: 'inspect', figureId }, session, host)).figure
  const first = await inspect()
  assert.equal(first.printWidthMm, 85)
  assert.deepEqual(first.source, { outputPath: filePath, scriptPath })
  const label = first.layers.find(layer => layer.kind === 'text')
  assert.equal(label.text, 'Voltage')
  await w.agent({ action: 'update_layers', figureId, layers: [{ id: label.id, text: 'Current' }] })
  const changed = await inspect()
  assert.equal(changed.layers.find(layer => layer.id === label.id).text, 'Current')
  const replace = expectedItemRevision => w.agent({ action: 'import_svg', figureId, filePath, expectedItemRevision })
  await assert.rejects(replace(first.itemRevision), { code: 'PLOTFIG_CONFLICT' })
  assert.deepEqual(await inspect(), changed)
  await writeFile(join(w.cwd, filePath), chart('Power'))
  const updated = await replace(changed.itemRevision)
  assert.equal(updated.figureId, figureId)
  assert.equal(updated.itemRevision, changed.itemRevision + 1)
  const preview = await w.agent({ action: 'preview', figureId })
  const png = decodePngRgba(await readFile(preview.file_path))
  assert.deepEqual(pixel(png, 30, 15), [0x12, 0x88, 0x66, 255])
  await rm(join(w.cwd, filePath))
  const reopened = w.open()
  const replay = await deliver(reopened)
  assert.equal(replay.figureId, figureId)
  assert.equal(replay.itemRevision, receipt.itemRevision)
  const last = await inspect(w.owner, reopened)
  assert.equal(last.layers.find(layer => layer.kind === 'text').text, 'Power')
  assert.deepEqual(last.sourceStatus.missingPaths, [filePath])
  assert.equal(last.source.scriptPath, scriptPath)
  const other = { id: 'page-layout', cwd: w.root }
  await reopened.handle({ action: 'attachFigure', figureId }, other)
  const remote = await inspect(other, reopened)
  assert.equal(remote.source, undefined)
  assert.equal(remote.sourceStatus.workspace, 'different')
})

test('替换 CSV 误差带原位重绘；保留变换、层级与来源；移除源文件后重开可预览', async t => {
  const w = await workspace(t)
  const dataPath = '误差.csv'
  const filePath = '区间.svg'
  const params = { filePath, scriptPath, dataPaths: [dataPath], name: '观测与误差带' }
  const csv = middle => `x,mean,error\n0,10,2\n1,${middle}\n2,10,2\n`
  await writeFile(join(w.cwd, dataPath), csv('10,2'))
  await w.draw('band', dataPath, filePath)
  const inserted = await w.insert({ ...params, x: 16, y: 8, width: 96, height: 64 })
  assert.equal(inserted.figureId, w.figureId)
  assert.ok(inserted.layerId && inserted.assetId)
  assert.equal(pixel(await w.preview(), 16 + 46, 8 + 37)[3], 255)
  await w.agent({ action: 'update_layers', figureId: w.figureId, layers: [
    { id: inserted.layerId, x: 27, y: 14, width: 144, height: 96, rotation: 15, opacity: 0.75 },
    { id: 'legend', kind: 'text', text: '均值 ± 标准误', x: 10, y: 129 },
  ] })
  const edited = await w.inspect()
  const imageBefore = edited.layers.find(layer => layer.id === inserted.layerId)
  const originalFrame = await w.preview()

  await writeFile(join(w.cwd, dataPath), csv('21,5'))
  await w.draw('band', dataPath, filePath)
  const updated = await w.insert({ filePath, layerId: inserted.layerId })
  assert.equal(updated.figureId, inserted.figureId)
  assert.equal(updated.layerId, inserted.layerId)
  assert.notEqual(updated.assetId, inserted.assetId)
  assert.equal(updated.itemRevision, edited.itemRevision + 1)
  const saved = await w.service.store.readAssetBytes(w.canvasId, updated.assetId)
  assert.equal(saved.mime, 'image/svg+xml')
  assert.match(saved.bytes.toString(), /8,30 46,2 84,30 84,38 46,22 8,38/, '误差上下界随新均值与误差改变')
  assert.match(saved.bytes.toString(), /8,34 46,12 84,34/, '均值曲线保留为 SVG 几何')
  const figure = await w.inspect()
  assert.deepEqual(figure.layers.map(layer => layer.id), edited.layers.map(layer => layer.id))
  const image = figure.layers.find(layer => layer.id === inserted.layerId)
  assert.equal(image.assetId, updated.assetId)
  for (const key of ['name', 'x', 'y', 'width', 'height', 'rotation', 'opacity']) assert.equal(image[key], imageBefore[key], key)
  assert.equal(image.source.outputPath, filePath)
  assert.equal(image.source.scriptPath, scriptPath)
  assert.deepEqual(image.source.dataPaths, [dataPath])
  const revisionFrame = await w.preview()
  assert.notEqual(Buffer.compare(revisionFrame.data, originalFrame.data), 0, '数值变化可在真实合成预览中看到')

  await Promise.all([filePath, dataPath, scriptPath].map(path => rm(join(w.cwd, path))))
  const reopened = w.open()
  const persisted = (await w.inspect(w.owner, reopened)).layers.find(layer => layer.id === image.id)
  assert.deepEqual(persisted.source, image.source)
  assert.deepEqual(new Set(persisted.sourceStatus.missingPaths), new Set([filePath, dataPath, scriptPath]))
  assert.deepEqual((await w.preview(reopened)).data, revisionFrame.data)
  await assert.rejects(w.insert({ ...params, layerId: image.id }, w.owner, reopened))
  assert.equal((await w.inspect(w.owner, reopened)).itemRevision, updated.itemRevision)
})

test('同一矩阵修改同时改变透明轴测 PNG 顶点与 SVG 中行剖线，分别更新原图层', async t => {
  const w = await workspace(t)
  const dataPath = '高程.csv'
  const png = '地形.png'
  const svg = '中行.svg'
  const params = { scriptPath, dataPaths: [dataPath], y: 4, width: 96, height: 64 }
  async function render(center) {
    await writeFile(join(w.cwd, dataPath), `0,0,0\n0,${center},0\n0,0,0\n`)
    await w.draw('terrain', dataPath, png, svg)
  }
  await render(4)
  const terrain = await w.insert({ ...params, filePath: png, x: 4 })
  const profile = await w.insert({ ...params, filePath: svg, x: 108 })
  const first = await w.preview()
  const terrainPixel = (frame, z) => pixel(frame, 4 + 48, 4 + 42 - z)
  const profilePixel = (frame, z) => pixel(frame, 108 + 46, 4 + 50 - 2 * z)
  assert.deepEqual(terrainPixel(first, 4), [18, 110, 94, 255])
  assert.equal(profilePixel(first, 4)[3], 255)
  assert.equal(terrainPixel(first, 14)[3], 0)
  assert.equal(profilePixel(first, 14)[3], 0)
  assert.equal(pixel(first, 5, 5)[3], 0, '透明区域与画板合成后仍然透明')

  await render(14)
  const changedTerrain = await w.insert({ ...params, filePath: png, layerId: terrain.layerId })
  const changedProfile = await w.insert({ ...params, filePath: svg, layerId: profile.layerId })
  assert.equal(changedTerrain.layerId, terrain.layerId)
  assert.equal(changedProfile.layerId, profile.layerId)
  assert.notEqual(changedTerrain.assetId, terrain.assetId)
  assert.notEqual(changedProfile.assetId, profile.assetId)
  const second = await w.preview()
  assert.deepEqual(terrainPixel(second, 14), [18, 110, 94, 255])
  assert.equal(profilePixel(second, 14)[3], 255)
  assert.equal(profilePixel(second, 4)[3], 0)
  const layers = (await w.inspect()).layers
  assert.deepEqual(layers.map(layer => layer.id), ['panel-label', terrain.layerId, profile.layerId])
  for (const layer of layers.slice(1)) assert.deepEqual(layer.source.dataPaths, [dataPath])
})

test('同一宿主调用并发或重启后重投递只追加一次，跨工作区图层编排保留原来源', async t => {
  const w = await workspace(t)
  const filePath = '重复导入.png'
  await writeFile(join(w.cwd, filePath), createSolidPng(10, 10, 17, 51, 73))
  const args = { action: 'import_asset', figureId: w.figureId, filePath, scriptPath }
  const exec = { session: w.owner, callId: 'append-local-result' }
  const importAgain = service => service.handle(args, w.owner, undefined, exec)
  const [first, simultaneous] = await Promise.all([importAgain(w.service), importAgain(w.service)])
  assert.deepEqual(simultaneous, first)
  await rm(join(w.cwd, filePath))
  const reopened = w.open()
  assert.deepEqual(await importAgain(reopened), first)
  assert.deepEqual((await w.inspect(w.owner, reopened)).layers.map(layer => layer.id), ['panel-label', first.layerId])

  const other = { id: 'layout-edit', cwd: join(w.root, '排版工作区') }
  await mkdir(other.cwd)
  await reopened.handle({ action: 'attachFigure', figureId: w.figureId }, other)
  const update = await w.agent({
    action: 'update_layers', figureId: w.figureId,
    layers: [{ id: first.layerId, x: 48, source: { scriptPath: '排版稿.mjs' }, sourceWorkspaceKey: 'untrusted' }],
  }, other, reopened)
  assert.equal(update.artboard.layers, undefined)
  const foreign = (await w.inspect(other, reopened)).layers.find(layer => layer.id === first.layerId)
  assert.equal(foreign.x, 48)
  assert.equal(foreign.source, undefined)
  assert.equal(foreign.sourceWorkspaceKey, undefined)
  assert.equal(foreign.sourceStatus.workspace, 'different')
  const owner = (await w.inspect(w.owner, reopened)).layers.find(layer => layer.id === first.layerId)
  assert.deepEqual(owner.source, { outputPath: filePath, scriptPath })
  assert.deepEqual(owner.sourceStatus.missingPaths, [filePath])

  const otherImage = '另一资产.png'
  await writeFile(join(w.cwd, otherImage), createSolidPng(10, 10, 88, 66, 44))
  const alternate = await w.insert({ filePath: otherImage }, w.owner, reopened)
  const switched = await w.agent({ action: 'update_layers', figureId: w.figureId, layers: [{
    id: first.layerId, assetId: alternate.assetId, source: owner.source, sourceStatus: owner.sourceStatus,
  }] }, w.owner, reopened)
  assert.deepEqual(switched, JSON.parse(JSON.stringify(switched)), '工具结果可以无损通过宿主 JSON 边界')
  const changed = (await w.inspect(w.owner, reopened)).layers.find(layer => layer.id === first.layerId)
  assert.equal(changed.assetId, alternate.assetId)
  assert.ok(!Object.hasOwn(changed, 'source') && !Object.hasOwn(changed, 'sourceStatus'))
})

test('替换动作重投递使用原回执，新调用重读工作区，重启后旧调用不会覆盖新版本', async t => {
  const w = await workspace(t)
  const filePath = '变动结果.png'
  const save = red => writeFile(join(w.cwd, filePath), createSolidPng(5, 5, red, 79, 148))
  await save(12)
  const original = await w.insert({ filePath })
  const args = { action: 'import_asset', figureId: w.figureId, filePath, layerId: original.layerId }
  const replace = (callId, host = w.service) => host.handle(args, w.owner, undefined, { session: w.owner, callId })
  await save(48)
  const [a, duplicate] = await Promise.all([replace('first-repaint'), replace('first-repaint')])
  assert.deepEqual(a, duplicate)
  await save(91)
  assert.deepEqual(await replace('first-repaint'), a)
  const b = await replace('new-repaint')
  assert.notEqual(a.assetId, b.assetId)
  assert.equal(b.itemRevision, a.itemRevision + 1)
  await rm(join(w.cwd, filePath))
  const reopened = w.open()
  const replay = await replace('first-repaint', reopened)
  assert.equal(replay.itemRevision, a.itemRevision)
  assert.equal(replay.assetId, a.assetId)
  const active = await w.inspect(w.owner, reopened)
  assert.equal(active.itemRevision, b.itemRevision)
  assert.equal(active.layers.find(layer => layer.id === original.layerId).assetId, b.assetId)
})

test('插图挂载与工作区实路径限定读取；失败更新与插图占用不改写已有图层', async t => {
  const w = await workspace(t)
  const filePath = '仪器.png'
  const bytes = createSolidPng(36, 24, 20, 98, 110)
  await writeFile(join(w.cwd, filePath), bytes)
  await assert.rejects(w.service.handle({ action: 'import_asset', figureId: w.figureId, filePath }, w.owner))
  const imported = await w.insert({ filePath, scriptPath, dataPaths: ['稍后补充.csv'], futureHint: true })
  const before = await w.inspect()
  const layer = before.layers.find(item => item.id === imported.layerId)
  assert.deepEqual(layer.sourceStatus.missingPaths, ['稍后补充.csv'])
  const otherDir = join(w.root, '另一个项目')
  await mkdir(otherDir)
  await writeFile(join(otherDir, filePath), bytes)
  const other = { id: 'foreign-session', cwd: otherDir }
  await assert.rejects(w.insert({ filePath, canvasId: w.canvasId }, other), { code: 'PLOTFIG_FIGURE_NOT_ATTACHED' })
  await w.service.handle({ action: 'attachFigure', figureId: w.figureId }, other)
  const otherLayer = (await w.inspect(other)).layers.find(item => item.id === imported.layerId)
  assert.equal(otherLayer.sourceStatus.workspace, 'different')
  assert.equal(otherLayer.sourceStatus.hasScript, true)
  assert.equal(otherLayer.source, undefined)
  const unavailable = (await w.inspect({ id: w.owner.id })).layers.find(item => item.id === imported.layerId)
  assert.equal(unavailable.sourceStatus.workspace, 'unavailable')
  assert.equal(unavailable.source, undefined)

  // 输出必须是本会话实际工作区内的图像。普通文件名、带 .. 的路径及目录链接均走实际解析。
  await symlink(otherDir, join(w.cwd, '外链'), process.platform === 'win32' ? 'junction' : 'dir')
  await writeFile(join(w.cwd, '损坏.png'), 'this is not a PNG')
  for (const invalid of [join(otherDir, filePath), '../另一个项目/' + filePath, '外链/' + filePath, '不存在.png', '损坏.png']) {
    await assert.rejects(w.insert({ filePath: invalid, layerId: imported.layerId }), invalid)
  }
  for (const id of ['panel-label', '未知图层']) await assert.rejects(w.insert({ filePath, layerId: id }))
  const release = await w.service.acquireFigureLock({
    canvasId: w.canvasId, figureId: w.figureId, sessionId: w.owner.id, lockId: 'editing-asset', action: 'compose',
  })
  try {
    await assert.rejects(w.insert({ filePath, layerId: imported.layerId }, other), { code: 'PLOTFIG_FIGURE_BUSY' })
  } finally {
    release()
  }
  const after = await w.inspect()
  assert.equal(after.itemRevision, before.itemRevision)
  assert.deepEqual(after.layers, before.layers)
  assert.ok(!JSON.stringify(after).includes(otherDir))
  const appended = await w.insert({ filePath, scriptPath: join(otherDir, 'restricted.mjs'), dataPaths: ['外链/' + filePath] })
  const safe = (await w.inspect()).layers.find(item => item.id === appended.layerId)
  assert.ok(!safe.source.scriptPath)
  assert.deepEqual(safe.source.dataPaths || [], [])
})
