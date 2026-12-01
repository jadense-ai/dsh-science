// 官方 DSH 中的一轮投稿排版。模型回应使用本地夹具，脚本、工具、浏览器字形和 SVG 下载均走正常入口。
import assert from 'node:assert/strict'
import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const publicationPrompt = '这张图按 183 mm 双栏排版，英文用 Arial，坐标轴和标注 7 pt，面板字母 8 pt 加粗。'
export const publicationReply = '已按 183 mm 双栏排版，面板字母为 8 pt 粗体，标注与子图刻度为 7 pt。'
export const publicationLayers = [
  { kind: 'text', id: 'panel-b', text: 'b', publicationRole: 'panel', x: 50, y: 24, width: 32, height: 30, fontFamily: 'serif' },
  { kind: 'text', id: 'slope', text: 'Signal rise', x: 115, y: 65, width: 140, height: 45, italic: true,
    pathCommands: [['M', 0, 0.9], ['Q', 0.5, 0.05, 1, 0.55]] },
  { kind: 'connector', id: 'span', label: 'Samples', x1: 250, y1: 470, x2: 790, y2: 470, arrowEnd: false, strokeWidth: 1 },
]

let previewPath

export function publicationSteps(result, shell, imported) {
  const { figureId, layerId } = imported
  const call = (action, args = {}) => ['jadense_plotfig_canvas', { action, figureId, ...args }]
  return [
    () => call('inspect'),
    () => call('list_fonts', { query: 'Arial' }),
    () => {
      assert.ok(result(1).fonts.find(f => f.fontFamily === 'Arial')?.faces.some(f => f.fontWeight === 700 && !f.italic))
      return call('set_typography', { printWidthMm: 183, fontFamily: 'Arial', fontSizePt: 7, fontWeight: 400 })
    },
    () => {
      assert.deepEqual(result(2).changedLayerIds, ['panel-b', 'slope', 'span'])
      const panels = result(0).figure.layers.filter(l => l.publicationRole === 'panel')
      return call('set_typography', { layerIds: panels.map(l => l.id), fontSizePt: 8, fontWeight: 700 })
    },
    () => {
      assert.deepEqual(result(3).changedLayerIds, ['panel-b'])
      const task = result(2).imageLayers.find(layer => layer.layerId === layerId)
      assert.equal(task.action, 'redraw_script')
      assert.equal(task.source.scriptPath, 'draw.mjs')
      const size = 7 * 25.4 / 72 * 64 / task.printSize.sourceHeightMm
      return shell(`node -e "const fs=require('node:fs');const p='draw.mjs';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('Times New Roman','Arial').replace('const tickSize = 5','const tickSize = ${size}'))"`, 'Apply Arial and calculate final 7 pt ticks')
    },
    () => shell('node draw.mjs band band.csv band.svg', 'Redraw at the placed scale'),
    () => call('import_asset', { layerId, filePath: 'band.svg' }),
    () => {
      assert.equal(result(6).layerId, layerId)
      return call('inspect', { layerIds: publicationLayers.map(layer => layer.id) })
    },
    () => {
      const { printWidthMm, layers } = result(7).figure
      assert.equal(printWidthMm, 183)
      for (const layer of layers.filter(l => l.fontSizePt)) {
        assert.equal(layer.fontName, 'Arial')
        assert.ok(Math.abs(layer.fontSizePt - (layer.id === 'panel-b' ? 8 : 7)) < 1e-8)
      }
      return call('preview')
    },
    () => {
      previewPath = result(8).file_path
      return ['read_image', { file_path: previewPath }]
    },
  ]
}

/** 复核编辑台实际使用的系统字形、原生文本及子图刻度的物理字号，保存本次下载与离线预览。 */
export async function verifyPublication(page, editor, composer, screenshots, layerId, layout, before) {
  await composer.fill(publicationPrompt)
  await composer.press('Enter')
  await page.getByText(publicationReply, { exact: true }).first().waitFor({ timeout: 90_000 })
  const panel = '[data-plotfig-layer="panel-b"] .jds-pf-text-content'
  await page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).fontFamily === 'Arial', panel)
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('DOM.enable')
  await devtools.send('CSS.enable')
  const { root } = await devtools.send('DOM.getDocument')
  const { nodeId } = await devtools.send('DOM.querySelector', { nodeId: root.nodeId, selector: panel })
  const { fonts } = await devtools.send('CSS.getPlatformFontsForNode', { nodeId })
  assert.ok(fonts.some(f => f.familyName === 'Arial' && /bold/i.test(f.postScriptName) && f.glyphCount > 0), JSON.stringify(fonts))
  await devtools.detach()
  assert.deepEqual(await layout(), before)
  await editor.getByRole('button', { name: '导出此图', exact: true }).click()
  const [download] = await Promise.all([page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /导出当前图真矢量分层 SVG/ }).click()])
  const svg = await readFile(await download.path(), 'utf8')
  const measured = await page.evaluate(({ svg, layerId }) => {
    const parse = xml => new DOMParser().parseFromString(xml, 'image/svg+xml')
    const doc = parse(svg)
    const root = doc.documentElement
    const unitPt = parseFloat(root.getAttribute('width')) * 72 / 25.4 / root.viewBox.baseVal.width
    const labels = ['panel-b', 'slope', 'span'].map(id => {
      const text = doc.getElementById(id).querySelector('text')
      return [text.getAttribute('font-family'), Number(text.getAttribute('font-size')) * unitPt,
        text.getAttribute('font-weight'), text.getAttribute('font-style')]
    })
    const image = doc.getElementById(layerId).querySelector('image')
    const nested = parse(atob(image.getAttribute('href').split(',')[1]))
    const ticks = nested.querySelector('g[font-family]')
    return { width: root.getAttribute('width'), labels, family: ticks.getAttribute('font-family'),
      ticks: ticks.textContent, tickPt: Number(ticks.getAttribute('font-size')) * Number(image.getAttribute('height')) / nested.documentElement.viewBox.baseVal.height * unitPt }
  }, { svg, layerId })
  assert.equal(measured.width, '183mm')
  assert.equal(measured.family, 'Arial')
  assert.equal(measured.ticks, '01201020')
  assert.ok(Math.abs(measured.tickPt - 7) < 1e-7)
  for (const [i, [family, pt, weight, style]] of measured.labels.entries()) {
    assert.equal(family, 'Arial')
    assert.ok(Math.abs(pt - (i ? 7 : 8)) < 1e-7)
    assert.equal(weight, i ? '400' : '700')
    assert.equal(style, i === 1 ? 'italic' : 'normal')
  }
  await download.saveAs(join(screenshots, 'typography-183mm.svg'))
  await copyFile(previewPath, join(screenshots, 'typography-preview.png'))
  await editor.screenshot({ path: join(screenshots, 'typography-editor.png'), animations: 'disabled' })
  const bundled = await page.evaluate(async () => {
    const family = 'Noto Sans S Chinese'
    const faces = await document.fonts.load('700 18px "' + family + '"', '印刷')
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="48"><text x="4" y="35" font-family="' + family + '">Signal</text></svg>'
    const canvasId = new URL(document.querySelector('[data-plotfig-layer] img').src).searchParams.get('canvasId')
    const response = await fetch('/api/jadenseResearch/plotfig', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rpcId: crypto.randomUUID(), payload: { action: 'uploadAsset', canvasId, placeOnCanvas: false, dataUrl: 'data:image/svg+xml;base64,' + btoa(svg) } }) })
    const { asset } = (await response.json()).result.value
    const url = '/api/jadensePlotfig/asset?assetId=' + asset.id + '&canvasId=' + canvasId
    const [raw, rendered] = await Promise.all([fetch(url), fetch(url + '&renderFonts=1')])
    const markup = await rendered.text()
    return { fontLoaded: faces.some(f => f.status === 'loaded'), sourceIntact: await raw.text() === svg,
      embedsFaces: (markup.match(/data:font\/otf;base64,/g) || []).length, text: new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('text')?.textContent }
  })
  assert.deepEqual(bundled, { fontLoaded: true, sourceIntact: true, embedsFaces: 2, text: 'Signal' })
  await editor.locator('[data-plotfig-layer="panel-b"]').click()
  const size = editor.getByRole('spinbutton', { name: '印刷字号（pt）' })
  if (!(await size.isVisible())) await editor.getByRole('button', { name: '图层与微调', exact: true }).click()
  assert.equal(await size.inputValue(), '8')
  assert.equal(await editor.getByRole('combobox', { name: '字体族' }).inputValue(), 'Arial')
  await size.fill('9')
  await size.press('Tab')
  await page.waitForFunction(selector => Math.abs(parseFloat(getComputedStyle(document.querySelector(selector)).fontSize) * 183 * 72 / 25.4 / 1120 - 9) < 0.001, panel)
  await size.fill('8')
  await size.press('Tab')
  await editor.locator('.jds-pf-save-pill').filter({ hasText: '已保存' }).waitFor()
  await editor.screenshot({ path: join(screenshots, 'typography-inspector.png'), animations: 'disabled' })
}
