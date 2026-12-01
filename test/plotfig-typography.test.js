// 用独立的字体目录、工作区和插图存储验证模型排版、成品测量和离线字形。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { discoverPlotfigFonts, getPlotfigFonts } from '../src/plotfig-font-catalog.js'
import { serializeDoubleColumnSample, serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { createSolidPng, decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { bundledFontFamily } from '../src/plotfig-typography.js'

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' ≠ ' + expected)
const nativeLayers = [
  { id: 'panel', kind: 'text', text: 'b', fontFamily: 'serif', x: 30, y: 20, fontSize: 24, publicationRole: 'panel' },
  { id: 'arc', kind: 'text', text: 'Energy', x: 230, y: 35, rotation: 18, pathCommands: [['M', 0, 1], ['Q', 0.5, 0, 1, 1]] },
  { id: 'line', kind: 'connector', label: 'Output', x1: 50, y1: 190, x2: 240, y2: 240 },
  { id: 'box', kind: 'shape', x: 94, y: 20 },
]

async function workspace(t, getFonts = getPlotfigFonts) {
  const root = await mkdtemp(join(tmpdir(), 'jds-print-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const session = { id: 'publication', cwd: root }
  let seq = 0
  const open = () => new PlotfigService({ ctx: {}, dataRoot: root, dshHome: root, getFonts })
  const service = open()
  const call = (input, current = session, host = service) => host.handle(input, current, undefined, { callId: 'print-' + ++seq })
  const { figureId } = await call({ action: 'compose_artboard', width: 1120, height: 360, layers: nativeLayers })
  const set = args => call({ action: 'set_typography', figureId, ...args })
  const inspect = async (host = service) => (await call({ action: 'inspect', figureId,
    layerIds: nativeLayers.map(layer => layer.id), includeGeometry: true }, session, host)).figure
  return { root, open, call, service, session, figureId, set, inspect }
}

test('缺少 Arial 的字体环境：保留原字体，报告可用随包字形，普通画板先确认栏宽', async t => {
  const fonts = await discoverPlotfigFonts([])
  const w = await workspace(t, async () => fonts)
  const listed = await w.call({ action: 'list_fonts' })
  const bundled = listed.fonts.find(f => f.fontFamily === bundledFontFamily)
  assert.deepEqual(bundled.faces.map(f => [f.fontWeight, f.italic, f.source]), [[400, false, 'bundled'], [700, false, 'bundled']])
  assert.equal(JSON.stringify(listed).includes('.otf'), false)
  assert.equal((await w.call({ action: 'list_fonts', query: 'Arial' })).total, 0)
  const before = await w.inspect()
  assert.equal(before.printWidthMm, null)
  assert.equal(before.layers[0].fontSizePt, null)
  assert.equal((await w.set({ fontFamily: 'Arial', fontSizePt: 7 })).needsPrintWidth, true)
  assert.equal((await w.inspect()).itemRevision, before.itemRevision)
  const missing = await w.set({ fontFamily: 'Arial', printWidthMm: 183, fontSizePt: 7, italic: true, extra: 123 })
  assert.deepEqual(missing.changedLayerIds, ['panel', 'arc', 'line'])
  assert.deepEqual(missing.missingFonts, [{ fontFamily: 'Arial', alternatives: [bundledFontFamily] }])
  const first = await w.inspect()
  assert.equal(first.layers[0].fontFamily, 'serif')
  assert.equal(first.layers[1].fontFamily, 'sans')
  close(first.layers[0].fontSize, 7 * 25.4 * 1120 / (183 * 72))
  const chosen = await w.set({ fontFamily: bundledFontFamily.toLowerCase(), fontSizePt: 8, fontWeight: 700, italic: false, layerIds: ['panel', 'absent', 'box'] })
  assert.deepEqual(chosen.changedLayerIds, ['panel'])
  assert.deepEqual(chosen.nonTextLayerIds, ['box'])
  assert.deepEqual(chosen.unknownLayerIds, ['absent'])
  const saved = await w.inspect(w.open())
  assert.equal(saved.printWidthMm, 183)
  assert.equal(saved.layers[0].fontName, bundledFontFamily)
  for (const [i, pt] of [8, 7, 7].entries()) close(saved.layers[i].fontSizePt, pt)
  assert.deepEqual(saved.layers.map(l => l.id), before.layers.map(l => l.id))
  assert.deepEqual(saved.layers[1].pathCommands, before.layers[1].pathCommands)
  assert.equal(saved.layers[1].rotation, 18)
  const raw = (await w.service.handle({ action: 'getCanvas' }, w.session)).canvas.items[0]
  assert.equal(Object.hasOwn(raw.layers[0], 'fontSizePt'), false)
  const svg = serializeItemToEditableSvg(raw)
  assert.match(svg, /width="183mm"/)
  for (const layer of saved.layers.slice(0, 3)) {
    const text = svg.split('id="' + layer.id + '"')[1].match(/<text [^>]+>/)[0]
    close(Number(text.match(/font-size="([^"]+)"/)[1]) * 183 * 72 / 25.4 / 1120, layer.fontSizePt)
    assert.ok(text.includes('font-style="' + (layer.italic ? 'italic' : 'normal') + '"'))
  }
  await w.set({ fontSizePt: 12, layerIds: [] })
  assert.equal((await w.inspect()).itemRevision, saved.itemRevision)
  await w.set({ printWidthMm: 91.5 })
  close((await w.inspect()).layers[1].fontSizePt, 3.5)
  const unchanged = await w.call({ action: 'update_layers', figureId: w.figureId, layers: [{ id: 'panel', fontFamily: 'Arial' }] })
  assert.equal((await w.inspect()).layers[0].fontFamily, bundledFontFamily)
  assert.deepEqual(unchanged.missingFonts, missing.missingFonts)
  const restored = await w.call({ action: 'compose_artboard', printWidthMm: 183,
    layers: [{ kind: 'text', id: 'exact', fontFamily: bundledFontFamily.toUpperCase() }] })
  assert.equal((await w.call({ action: 'inspect', figureId: restored.figureId, layerIds: ['exact'] })).figure.layers[0].fontFamily, bundledFontFamily)
})

test('旧样例继承双栏宽度；旧图题裁切与用户新指定的字号同时保留', () => {
  const old = { kind: 'artboard', width: 1120, height: 500, layers: [
    { kind: 'text', id: 'old-title', text: '图题', publicationRole: 'title', x: 20, y: 5 },
    { kind: 'text', id: 'large', text: '标注', fontSize: 28, x: 20, y: 110 },
  ] }
  assert.match(serializeItemToEditableSvg({ ...old, sampleTemplateId: 'closed-loop' }), /width="183mm"/)
  const printed = serializeDoubleColumnSample({ ...old, printWidthMm: 183 })
  assert.match(printed, /<title>图题<\/title>/)
  assert.doesNotMatch(printed, /id="old-title"/)
  assert.match(printed, /font-size="28"/)
})

test('图片重绘清单按真实版位、裁剪和同工作区来源计算，PNG 提示源文件', async t => {
  const w = await workspace(t)
  await writeFile(join(w.root, 'band.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64"><text x="2" y="20">0.1</text></svg>')
  await writeFile(join(w.root, 'plot.mjs'), '// publication fixture')
  await writeFile(join(w.root, 'data.csv'), 'x,y\n0,1')
  await writeFile(join(w.root, 'scan.png'), createSolidPng(50, 20, [0, 0, 0, 255]))
  const insert = input => w.call({ action: 'import_asset', figureId: w.figureId, ...input })
  const band = await insert({ filePath: 'band.svg', scriptPath: 'plot.mjs', dataPaths: ['data.csv'], width: 560, height: 210 })
  const png = await insert({ filePath: 'scan.png', name: '旧版带字面板' })
  await w.call({ action: 'update_layers', figureId: w.figureId, layers: [{ id: band.layerId, rotation: 75, crop: { x: 0, y: 0, width: 80, height: 40 } }] })
  const { imageLayers, changedLayerIds } = await w.set({ printWidthMm: 183, fontSizePt: 7 })
  assert.deepEqual(changedLayerIds, ['panel', 'arc', 'line'])
  assert.deepEqual(imageLayers.map(l => [l.layerId, l.action]), [[band.layerId, 'redraw_script'], [png.layerId, 'source_required']])
  const { printSize, source } = imageLayers[0]
  assert.equal(source.scriptPath, 'plot.mjs')
  close(printSize.widthMm, 91.5)
  close(printSize.sourceWidthMm, 91.5 * 96 / 80)
  close(printSize.sourceHeightMm, 183 * 210 / 1120 * 64 / 40)
  const importedDetail = await w.call({ action: 'inspect', figureId: w.figureId, layerIds: [band.layerId] })
  assert.deepEqual(importedDetail.figure.layers[0].printSize, printSize)
  await rm(join(w.root, 'plot.mjs'))
  const fallback = await w.set({ fontSizePt: 7, layerIds: [band.layerId] })
  assert.equal(fallback.imageLayers[0].action, 'edit_svg')
  await rm(join(w.root, 'band.svg'))
  assert.equal((await w.set({ fontSizePt: 7, layerIds: [band.layerId] })).imageLayers[0].action, 'source_required')
  const other = { id: 'other', cwd: join(w.root, 'other') }
  await mkdir(other.cwd)
  await assert.rejects(w.call({ action: 'set_typography', figureId: w.figureId, printWidthMm: 88 }, other),
    { code: 'PLOTFIG_FIGURE_NOT_ATTACHED' })
  await w.service.handle({ action: 'attachFigure', figureId: w.figureId }, other)
  const remote = await w.call({ action: 'set_typography', figureId: w.figureId, layerIds: [band.layerId], fontSizePt: 7 }, other)
  assert.equal(remote.imageLayers[0].sourceStatus.workspace, 'different')
  assert.equal(remote.imageLayers[0].source, undefined)
  const release = await w.service.acquireFigureLock({ canvasId: 'session-other', figureId: w.figureId, sessionId: other.id })
  try {
    await assert.rejects(w.set({ printWidthMm: 89 }), { code: 'PLOTFIG_FIGURE_BUSY' })
  } finally {
    release()
  }
})

test('Windows 文件查看器短暂占用旧图时仍能原子保存已确认的字号', { skip: process.platform !== 'win32' }, async t => {
  const w = await workspace(t)
  await getPlotfigFonts()
  const reader = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$file = [IO.File]::Open($env:JDS_TEST_PRINT_FIGURE, 'Open', 'Read', 'ReadWrite'); try { [Console]::WriteLine('ready'); Start-Sleep -Milliseconds 180 } finally { $file.Dispose() }"],
  { windowsHide: true, env: { ...process.env, JDS_TEST_PRINT_FIGURE: w.service.store.figurePath(w.figureId) } })
  t.after(() => reader.kill())
  const exit = once(reader, 'exit')
  await Promise.race([once(reader.stdout, 'data'), exit.then(() => { throw new Error('测试读取器提前退出') })])
  const receipt = await w.set({ printWidthMm: 183, fontSizePt: 8, layerIds: ['panel'] })
  assert.deepEqual(receipt.changedLayerIds, ['panel'])
  await exit
  close((await w.inspect(w.open())).layers[0].fontSizePt, 8)
})

test('离线预览对内部 SVG 刻度使用与独立字体文件相同的真实字形', async t => {
  const w = await workspace(t)
  const catalog = await getPlotfigFonts()
  const face = catalog.byName.get('arial')?.faces.find(f => f.fontWeight === 400 && f.italic)
    || catalog.byName.get(bundledFontFamily.toLowerCase()).faces[0]
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><text x="12" y="110" font-size="44" font-family="' +
    face.family + '" font-style="' + (face.italic ? 'italic' : 'normal') + '">0.15 mV</text></svg>'
  await writeFile(join(w.root, 'ticks.svg'), svg)
  const { figureId } = await w.call({ action: 'compose_artboard', width: 240, height: 180, background: 'transparent' })
  await w.call({ action: 'import_asset', figureId, filePath: 'ticks.svg', x: 0, y: 0 })
  const preview = await w.call({ action: 'preview', figureId })
  const actual = decodePngRgba(await readFile(preview.file_path))
  await initWasm(readFile(new URL('../dist/resvg.wasm', import.meta.url)))
  const reference = new Resvg(svg, { font: { fontBuffers: [await readFile(face.path)], defaultFontFamily: face.family } })
  const expected = decodePngRgba(reference.render().asPng())
  assert.ok(expected.data.filter((alpha, index) => index % 4 === 3 && alpha > 100).length > 400)
  // resvg 把字形轮廓序列化时会舍入坐标。按墨迹总量核对全部抗锯齿像素，排除换字体或缺字。
  let difference = 0, ink = 0
  for (let i = 3; i < expected.data.length; i += 4) {
    ink += expected.data[i]
    difference += Math.abs(expected.data[i] - actual.data[i])
  }
  assert.ok(difference / ink < 0.002, '字形覆盖差异 ' + difference / ink)
})
