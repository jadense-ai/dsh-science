// 用独立的字体目录、工作区和插图存储验证编辑台排版、旧资产成品测量和离线字形。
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
import { bundledFontFamily, pointsPerUnit } from '../src/plotfig-typography.js'
import { placeWorkspaceArtwork, readWorkspaceArtwork } from '../src/plotfig-workspace-asset.js'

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
  const open = () => new PlotfigService({ ctx: {}, dataRoot: root, dshHome: root, getFonts })
  const service = open()
  const call = (input, current = session, host = service) => host.handle(input, current)
  const { figureId } = await call({ action: 'compose_artboard', width: 1120, height: 360, layers: nativeLayers })
  const inspect = async (host = service, owner = session) => (await call({ action: 'inspect', figureId }, owner, host)).figure
  const stored = async () => (await call({ action: 'getCanvas' })).canvas.items.find(it => it.id === figureId)
  const save = async changes => {
    const current = await stored()
    return call({ action: 'saveFigure', figureId, expectedItemRevision: current.itemRevision, item: changes })
  }
  return { root, open, call, service, session, figureId, save, inspect, stored }
}

test('编辑台列出本机及随包字体；保存的逐层字号和实际栏宽决定印刷尺寸，旧曲线字和连线标签可重开', async t => {
  const fonts = await discoverPlotfigFonts([])
  const w = await workspace(t, async () => fonts)
  const listed = await w.call({ action: 'list_fonts' })
  const bundled = listed.fonts.find(f => f.fontFamily === bundledFontFamily)
  assert.deepEqual(bundled.faces.map(f => [f.fontWeight, f.italic, f.source]), [[400, false, 'bundled'], [700, false, 'bundled']])
  assert.equal(JSON.stringify(listed).includes('.otf'), false)
  assert.equal((await w.call({ action: 'list_fonts', query: 'Arial' })).total, 0)
  const board = await w.stored()
  assert.equal((await w.inspect()).layers[0].fontSizePt, null)
  await assert.rejects(w.call({ action: 'set_typography', figureId: w.figureId, fontSizePt: 12 }), /未知科研绘图操作/)
  assert.equal((await w.stored()).itemRevision, board.itemRevision)
  const unit = pointsPerUnit(board.width, 183)
  const layers = board.layers.map((layer, index) => index < 3
    ? { ...layer, fontFamily: bundledFontFamily, fontSize: (index === 0 ? 8 : 7) / unit, italic: index === 1 }
    : layer)
  await w.save({ printWidthMm: 183, layers })
  const reopened = await w.inspect(w.open())
  assert.equal(reopened.printWidthMm, 183)
  for (const [i, pt] of [8, 7, 7].entries()) {
    close(reopened.layers[i].fontSizePt, pt)
    assert.equal(reopened.layers[i].fontName, bundledFontFamily)
  }
  const stored = await w.stored()
  assert.deepEqual(stored.layers, layers)
  assert.equal(Object.hasOwn(stored.layers[0], 'fontSizePt'), false)
  const svg = serializeItemToEditableSvg(stored)
  assert.match(svg, /width="183mm"/)
  for (const layer of reopened.layers.slice(0, 3)) {
    const text = svg.split('id="' + layer.id + '"')[1].match(/<text [^>]+>/)[0]
    close(Number(text.match(/font-size="([^"]+)"/)[1]) * unit, layer.fontSizePt)
    assert.ok(text.includes('font-style="' + (layer.italic ? 'italic' : 'normal') + '"'))
  }
  await w.save({ printWidthMm: 91.5 })
  close((await w.inspect()).layers[1].fontSizePt, 3.5)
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

test('旧 SVG 与 PNG 子图保留真实版位、裁剪和工作区来源；跨工作区仅显示来源状态', async t => {
  const w = await workspace(t)
  await writeFile(join(w.root, 'band.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64"><text x="2" y="20">0.1</text></svg>')
  await writeFile(join(w.root, 'plot.mjs'), '// publication fixture')
  await writeFile(join(w.root, 'data.csv'), 'x,y\n0,1')
  await writeFile(join(w.root, 'scan.png'), createSolidPng(50, 20, 0, 0, 0, 255))
  // Persist the old image-panel representation so the editor reads it without flattening or rebuilding.
  await w.service.store.mutateCanvas('session-publication', async (canvas, helpers) => {
    const board = canvas.items.find(it => it.id === w.figureId)
    board.printWidthMm = 183
    for (const [id, filePath, options] of [
      ['band', 'band.svg', { scriptPath: 'plot.mjs', dataPaths: ['data.csv'], width: 560, height: 210 }],
      ['scan', 'scan.png', { name: '旧版带字面板' }],
    ]) {
      const input = { filePath, ...options }
      const artwork = await readWorkspaceArtwork({}, w.session, input, 10000)
      const asset = await helpers.putAssetInPlace(artwork.bytes)
      placeWorkspaceArtwork(board, input, asset, artwork, null, id)
    }
    Object.assign(board.layers.find(l => l.id === 'band'), { rotation: 75, crop: { x: 0, y: 0, width: 80, height: 40 } })
  })
  const images = (await w.inspect(w.open())).layers.filter(layer => layer.kind === 'image')
  assert.deepEqual(images.map(l => l.id), ['band', 'scan'])
  const { printSize, source } = images[0]
  assert.equal(source.scriptPath, 'plot.mjs')
  close(printSize.widthMm, 91.5)
  close(printSize.sourceWidthMm, 91.5 * 96 / 80)
  close(printSize.sourceHeightMm, 183 * 210 / 1120 * 64 / 40)
  await rm(join(w.root, 'plot.mjs'))
  const detail = (await w.inspect()).layers.find(l => l.id === 'band')
  assert.deepEqual(detail.sourceStatus.missingPaths, ['plot.mjs'])
  const other = { id: 'other', cwd: join(w.root, 'other') }
  await mkdir(other.cwd)
  await w.service.handle({ action: 'attachFigure', figureId: w.figureId }, other)
  const remote = (await w.inspect(w.service, other)).layers.find(l => l.id === 'band')
  assert.equal(remote.sourceStatus.workspace, 'different')
  assert.equal(remote.source, undefined)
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
  const board = await w.stored()
  const layers = board.layers.map(l => l.id === 'panel' ? { ...l, fontSize: 8 / pointsPerUnit(board.width, 183) } : l)
  const receipt = await w.save({ printWidthMm: 183, layers })
  assert.equal(receipt.item.itemRevision, board.itemRevision + 1)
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
  const upload = await w.call({ action: 'uploadAsset', placeOnCanvas: false, dataUrl: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') })
  const { figureId } = await w.call({ action: 'compose_artboard', width: 240, height: 180, background: 'transparent',
    layers: [{ kind: 'image', id: 'ticks', assetId: upload.asset.id, x: 0, y: 0, width: 240, height: 180 }] })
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
