// 在宿主工具公开的文本输出边界验证密集矢量图的读取预算和局部修改回执。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { registerTools } from '../src/services.js'

async function canvasTool(t) {
  const root = await mkdtemp(join(tmpdir(), 'jds-inspect-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'layers', cwd: root }
  const registered = new Map()
  registerTools({ tools: { register: tool => { registered.set(tool.name, tool); return () => {} } }, effect() {} },
    { run: (_method, ...args) => service.handle(...args) })
  const tool = registered.get('jadense_plotfig_canvas')
  let seq = 0
  const call = async (args, current = session) => {
    const value = await tool.execute(args, { agent: { session: current }, callId: 'layers-' + ++seq })
    const rendered = tool.output.render(args, value)[0].text
    return { result: JSON.parse(rendered), bytes: Buffer.byteLength(rendered) }
  }
  return { call, service, session }
}

test('高密度样例的默认检视有界，按页、分组及目标 ID 可无损定位真实几何', async t => {
  const { call, service, session } = await canvasTool(t)
  for (const templateId of ['closed-loop', 'transport-section']) {
    const { result: created, bytes: createBytes } = await call({ action: 'compose_artboard', templateId })
    const { figureId } = created
    assert.ok(createBytes < 8192)
    assert.equal(created.artboard.layers, undefined)
    assert.equal(created.changes.added, created.artboard.layerCount)
    assert.equal(created.changes.addedLayerIds.length, 20)
    const inspect = args => call({ action: 'inspect', figureId, ...args })
    const { result, bytes } = await inspect({})
    const overview = result.figure
    assert.ok(bytes <= 8192, templateId + ': ' + bytes)
    assert.ok(overview.layerCount >= 190)
    assert.equal(overview.layers.length, 20)
    assert.equal(overview.nextOffset, 20)
    assert.equal(JSON.stringify(overview).includes('pathCommands"'), false)
    const group = overview.groups[0]
    const { result: within } = await inspect({ groupId: group.id, limit: 2 })
    assert.ok(within.figure.layers.every(layer => layer.groupId === group.id))
    const { result: pageTwo } = await inspect({ offset: overview.nextOffset })
    assert.ok(!pageTwo.figure.layers.some(layer => overview.layers.some(first => first.id === layer.id)))
    const persisted = (await service.handle({ action: 'getCanvas' }, session)).canvas.items.find(it => it.id === figureId)
    const original = persisted.layers.find(l => l.pathCommands?.length > 100)
    const { result: filtered } = await inspect({ kind: original.kind, query: original.name, limit: 1 })
    assert.equal(filtered.figure.layers[0].kind, original.kind)
    const ids = { layerIds: [original.id] }
    const { result: detail } = await inspect(ids)
    assert.equal(detail.figure.layers[0].pathCommands, undefined)
    assert.equal(detail.figure.layers[0].pathCommandCount, original.pathCommands.length)
    const { result: exact } = await inspect({ ...ids, includeGeometry: true })
    assert.deepEqual(exact.figure.layers[0].pathCommands, original.pathCommands)
    const { result: edit, bytes: editBytes } = await call({ action: 'update_layers', figureId,
      layers: [{ id: original.id, groupId: 'signals', groupName: '探测信号' }] })
    assert.ok(editBytes < 8192)
    assert.equal(edit.artboard.layerCount, overview.layerCount)
    assert.deepEqual(edit.changes, { added: 0, changed: 1, removed: 0, addedLayerIds: [],
      changedLayerIds: [original.id], removedLayerIds: [] })
    const { result: moved } = await inspect({ groupId: 'signals' })
    assert.deepEqual(moved.figure.layers.map(layer => layer.id), [original.id])
    await assert.rejects(() => call({ action: 'inspect', figureId, ...ids, includeGeometry: true }, { id: 'other' }), /当前对话/)
  }
})

test('从闭环样例的摘要定位单个标注后编辑、导出与预览，其余 329 个图元逐一保留', async t => {
  const { call, service, session } = await canvasTool(t)
  const { result: { figureId } } = await call({ action: 'compose_artboard', templateId: 'closed-loop' })
  const stored = async () => (await service.handle({ action: 'getCanvas' }, session)).canvas.items.find(it => it.id === figureId)
  const before = await stored()
  const { result: overview } = await call({ action: 'inspect', figureId })
  assert.equal(overview.figure.layerCount, 330)
  const group = overview.figure.groups.find(g => g.name.includes('最佳相对功率'))
  assert.ok(group)
  const { result: selected } = await call({ action: 'inspect', figureId, groupId: group.id, query: '历次最佳', kind: 'text' })
  assert.equal(selected.figure.matchedLayerCount, 1)
  const label = selected.figure.layers[0]
  assert.equal(label.text, '历次最佳相对功率')
  const replacement = '累计最佳相对光功率'
  const { result: receipt } = await call({ action: 'update_layers', figureId, layers: [{ id: label.id, text: replacement }] })
  assert.deepEqual(receipt.changes.changedLayerIds, [label.id])
  const after = await stored()
  assert.deepEqual(after.layers, before.layers.map(l => l.id === label.id ? { ...l, text: replacement } : l))
  const beforeSvg = serializeItemToEditableSvg(before)
  const afterSvg = serializeItemToEditableSvg(after)
  assert.ok(afterSvg.includes('>' + replacement + '</tspan>'))
  assert.equal(afterSvg.replace('>' + replacement + '</tspan>', '>' + label.text + '</tspan>') === beforeSvg, true)
  const { result: preview } = await call({ action: 'preview', figureId })
  assert.equal(preview.itemRevision, receipt.artboard.itemRevision)
  const image = decodePngRgba(await readFile(preview.file_path))
  assert.deepEqual([image.width, image.height], [after.width, after.height])
})
