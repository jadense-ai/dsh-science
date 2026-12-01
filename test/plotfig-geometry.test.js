// 通过模型实际入口核对科研图元从模板、显式重建、局部修改到预览和导出的尺寸。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { computeResizeBox } from '../src/plotfig-geometry.js'
import { decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { PLOTFIG_TEMPLATES } from '../src/plotfig-templates.js'

async function canvasTool(t) {
  const root = await mkdtemp(join(tmpdir(), 'jds-figure-geometry-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new PlotfigService({ ctx: {}, dataRoot: root, dshHome: root })
  const session = { id: 'geometry', cwd: root }
  return {
    tool: (input, fromEditor = false) => service.handle(input, session, undefined, fromEditor ? null : { callId: 'geometry' }),
    stored: async figureId => (await service.handle({ action: 'getCanvas' }, session)).canvas.items.find(it => it.id === figureId),
  }
}

test('八幅论文图的显式图层重建与模板生成拥有相同的 SVG 几何和样式', async t => {
  const { tool, stored } = await canvasTool(t)
  // 双方共享图题与图注。此处比较画面本身，不将模板身份附加到新图上。
  const svg = item => serializeItemToEditableSvg(item, {}, { svgTitle: '', svgDescription: '' })
  for (const template of PLOTFIG_TEMPLATES.filter(tpl => tpl.category)) {
    const { figureId } = await tool({ action: 'compose_artboard', templateId: template.id })
    const artboard = await stored(figureId)
    const { width, height, printWidthMm, background, layers } = artboard
    const rebuilt = await tool({ action: 'compose_artboard', width, height, printWidthMm, background, layers })
    assert.equal(svg(await stored(rebuilt.figureId)) === svg(artboard), true, template.id)
  }
})

test('实测挡束器 7×7：重建或只改颜色保留几何，离线渲染仍是同一尺寸', async t => {
  const { tool, stored } = await canvasTool(t)
  const sample = await tool({ action: 'compose_artboard', templateId: 'diffraction-workflow' })
  const stop = (await stored(sample.figureId)).layers.find(layer => layer.name === 'beamstop')
  assert.deepEqual([stop.width, stop.height], [7, 7])
  const { figureId } = await tool({ action: 'compose_artboard', width: 240, height: 180,
    background: 'transparent', layers: [{ ...stop, x: 40, y: 30, strokeWidth: 0 }] })
  const artboard = await stored(figureId)
  assert.deepEqual([artboard.layers[0].width, artboard.layers[0].height], [7, 7])
  const edited = await tool({ action: 'update_layers', figureId: sample.figureId,
    layers: [{ id: stop.id, fill: '#3072c4' }] })
  assert.deepEqual((await stored(edited.figureId)).layers.find(layer => layer.id === stop.id), { ...stop, fill: '#3072c4' })
  const { file_path } = await tool({ action: 'preview', figureId })
  const image = decodePngRgba(await readFile(file_path))
  const opaqueX = Array.from({ length: image.width }, (_, x) => x)
    .filter(x => image.data[4 * (33 * image.width + x) + 3] > 0)
  assert.deepEqual(opaqueX, [40, 41, 42, 43, 44, 45, 46])
})

test('小数图元、字号、图片、细线与零线宽可在已有图层补丁及 SVG 导出中保留', async t => {
  const { tool, stored } = await canvasTool(t)
  const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="4"><rect width="10" height="4"/></svg>').toString('base64')
  const { asset } = await tool({ action: 'uploadAsset', dataUrl }, true)
  const { figureId } = await tool({ action: 'compose_artboard', layers: [
    { id: 'dot', kind: 'shape', shape: 'rect', x: 2, y: 3, width: 0.5, height: 1.75 },
    { id: 'tag', kind: 'text', x: 1, y: 2, width: 1.5, height: 4.25, fontSize: 3.5, bgFill: '#fff' },
    { id: 'thin', kind: 'connector', strokeWidth: 0.3 },
    { id: 'off', kind: 'connector', strokeWidth: 0 },
    { id: 'img', kind: 'image', assetId: asset.id, width: 3.25, height: 0.75 },
  ] })
  const artboard = await stored(figureId)
  await tool({ action: 'update_layers', figureId, layers: [
    { id: 'dot', name: '细点' }, { id: 'dot', opacity: 0.5 }, { id: 'tag', text: 'μ' },
    { id: 'thin', label: 'x' }, { id: 'off', visible: true }, { id: 'img', x: 5 },
  ] })
  const updated = await stored(figureId)
  const layers = updated.layers
  assert.deepEqual(layers[0], { ...artboard.layers[0], name: '细点', opacity: 0.5 })
  const svg = serializeItemToEditableSvg(updated, { [asset.id]: dataUrl })
  for (const expected of ['width="0.5" height="1.75"', 'width="1.5" height="4.25"', 'font-size="3.5"',
    'stroke-width="0.3"', 'stroke-width="0"', 'width="3.25" height="0.75"']) assert.ok(svg.includes(expected), expected)
})

test('小图元拖动手柄沿原位置缩放，未拖动的尺寸保留小数，画幅仍使用整像素', () => {
  const box = { x: 1.25, y: 3.5, width: 7, height: 4.75 }
  assert.deepEqual(computeResizeBox(box, 's', 0, 0, false), box)
  assert.deepEqual(computeResizeBox(box, 'w', 0.5, 0, false),
    { x: 1.75, y: 3.5, width: 6.5, height: 4.75 })
  assert.deepEqual(computeResizeBox(box, 's', 0, 4.75, true),
    { x: -2.25, y: 3.5, width: 14, height: 9.5 })
  assert.equal(computeResizeBox({ x: 0, y: 0, width: 100, height: 80 }, 's', 0, -100, false, true).height, 24)
})
