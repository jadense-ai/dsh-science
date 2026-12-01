// 隔离宿主驱动两轮脚本化模型回复。文件写入、脚本执行、插图更新及用户手势走真实宿主入口。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { publicationLayers, publicationPrompt, publicationReply, publicationSteps, verifyPublication } from './plotfig-typography-browser.mjs'

const script = await readFile(new URL('./fixtures/plotfig-workspace-panels.mjs', import.meta.url), 'utf8')
const firstPrompt = 'Plot the measurements with an error band in panel B.'
const redrawPrompt = 'Change the middle measurement and redraw panel B in place.'
const filePath = 'band.svg'
const scriptPath = 'draw.mjs'
const csvPath = 'band.csv'
const csv = 'x,mean,error\n0,10,2\n1,10,2\n2,10,2\n'
const runPlot = 'node draw.mjs band band.csv band.svg'
const canvasTool = 'jadense_plotfig_canvas'
const geometry = layer => [layer.x, layer.y, layer.width, layer.height, layer.rotation]
let firstImport
let savedGeometry

/** 本地模型根据真实工具结果定位并替换原层，同时检查宿主向模型提供的接口。 */
export function replyToWorkspaceFigure(payload, res, typography = false) {
  const prompt = payload.messages.findLast(m => m.role === 'user' && [firstPrompt, redrawPrompt, publicationPrompt].some(p => JSON.stringify(m.content).includes(p)))
  if (!prompt) return false
  const redraw = JSON.stringify(prompt.content).includes(redrawPrompt)
  const publication = JSON.stringify(prompt.content).includes(publicationPrompt)
  const results = payload.messages.slice(payload.messages.indexOf(prompt) + 1).filter(m => m.role === 'tool')
  const tools = payload.tools.map(t => t.function)
  const registered = name => tools.some(t => t.name === name)
  const result = i => {
    const content = results[i].content
    return JSON.parse(typeof content === 'string' ? content : content.find(b => b.type === 'text').text)
  }
  const write = (path, content) => registered('write')
    ? ['write', { file_path: path, content }] : ['str_replace_editor', { command: 'create', path, file_text: content }]
  const shell = (command, description) => [registered('pwsh') ? 'pwsh' : 'bash', { command, description }]
  const steps = publication ? publicationSteps(result, shell, firstImport) : redraw ? [
    () => [canvasTool, { action: 'inspect', figureId: firstImport.figureId, layerIds: [firstImport.layerId] }],
    () => {
      const layer = result(0).figure.layers.find(l => l.id === firstImport.layerId)
      // CSSOM 对小数像素的字符串有限精度，Host 保留用户尺寸的完整浮点值。
      assert.ok(geometry(layer).every((value, index) => Math.abs(value - savedGeometry[index]) < 0.001))
      assert.equal(layer.source.scriptPath, scriptPath)
      assert.deepEqual(layer.source.dataPaths, [csvPath])
      return shell('node -e "const fs=require(\'node:fs\');const p=\'band.csv\';fs.writeFileSync(p,fs.readFileSync(p,\'utf8\').replace(\'1,10,2\',\'1,21,5\'))"', 'Update the middle measurement')
    },
    () => shell(runPlot, 'Redraw the error band'),
    () => [canvasTool, { action: 'import_asset', figureId: firstImport.figureId, layerId: firstImport.layerId, filePath }],
    () => {
      assert.equal(result(3).layerId, firstImport.layerId)
      assert.notEqual(result(3).assetId, firstImport.assetId)
      return [canvasTool, { action: 'preview', figureId: firstImport.figureId }]
    },
    () => ['read_image', { file_path: result(4).file_path }],
  ] : [
    () => write(scriptPath, script),
    () => write(csvPath, csv),
    () => shell(runPlot, 'Plot the measurements and error band'),
    () => [canvasTool, { action: 'compose_artboard', title: 'Measurements', width: typography ? 1120 : 400,
      height: typography ? 500 : 260, layers: typography ? publicationLayers : [] }],
    () => [canvasTool, { action: 'import_asset', figureId: result(3).figureId, filePath, scriptPath,
      dataPaths: [csvPath], name: 'B', ...(typography ? { x: 305, y: 48, width: 450, height: 300 } : { x: 110, y: 85, width: 114, height: 76 }) }],
  ]
  const step = results.length
  let delta
  if (step < steps.length) {
    const [name, args] = steps[step]()
    assert.ok(registered(name), '需要宿主工具 ' + name + '，当前工具为 ' + tools.map(t => t.name).join(', '))
    if (args.action === 'import_asset') assert.ok(tools.find(t => t.name === name).parameters.properties.action.enum.includes('import_asset'))
    delta = { tool_calls: [{ index: 0, id: (publication ? 'print_' : redraw ? 'redraw_' : 'plot_') + step, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] }
  } else {
    assert.equal(step, steps.length)
    if (redraw || publication) {
      assert.ok(payload.messages.slice(payload.messages.indexOf(prompt)).some(m =>
        Array.isArray(m.content) && m.content.some(b => b.type === 'image_url')), '模型收到重绘后的整图')
    } else {
      firstImport = result(4)
      assert.ok(firstImport.layerId && firstImport.figureId && firstImport.assetId, JSON.stringify(firstImport))
    }
    delta = { role: 'assistant', content: publication ? publicationReply : redraw ? 'Updated panel B.' : 'Created panel B.' }
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ id: 'chatcmpl-plotfig', model: payload.model, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n')
  return true
}

async function drag(page, handle, dx, dy) {
  const box = await handle.boundingBox()
  assert.ok(box)
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
}

/** 用户在画布上摆好 B 面板，第二轮对话后直接核对同一图层的形变和下载文件中的新数据。 */
export async function verifyWorkspaceFigure(page, composer, screenshots, typography = false) {
  const trigger = page.locator('.jds-pf-composer-wrap').last().getByRole('button', { name: '科研绘图' })
  await trigger.click()
  const popover = page.getByRole('dialog', { name: '科研绘图快捷配置' })
  const toggle = popover.getByRole('switch', { name: '在当前对话启用科研绘图' })
  await toggle.click()
  await page.waitForFunction(() => document.querySelector('[aria-label="在当前对话启用科研绘图"]')?.getAttribute('aria-checked') === 'true')
  await page.keyboard.press('Escape')
  await composer.fill(firstPrompt)
  await composer.press('Enter')
  await page.getByText('Created panel B.', { exact: true }).first().waitFor({ timeout: 60000 })
  await trigger.click()
  await popover.getByRole('button', { name: /进入侧栏编辑台/ }).click()
  const editor = page.getByRole('region', { name: '科研绘图侧边面板' }).first()
  const layer = editor.locator('[data-plotfig-layer="' + firstImport.layerId + '"]')
  await layer.waitFor()
  const layout = () => layer.evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.top),
    parseFloat(el.style.width), parseFloat(el.style.height), Number(el.style.transform.match(/rotate\(([-.\d]+)deg\)/)?.[1] || 0)])
  const original = await layout()
  await layer.click()
  await drag(page, layer, 14, 9)
  await layer.click()
  await drag(page, editor.locator('.jds-pf-resize-handle.is-se'), 16, 9)
  await drag(page, editor.locator('.jds-pf-rotate-handle'), typography ? 5 : 20, 8)
  savedGeometry = await layout()
  assert.notDeepEqual(savedGeometry.slice(0, 2), original.slice(0, 2), '用户移动了子图')
  assert.ok(savedGeometry[2] > original[2] && savedGeometry[3] > original[3], '用户放大了子图')
  assert.notEqual(savedGeometry[4], original[4], '用户旋转了子图')
  await editor.locator('.jds-pf-save-pill').filter({ hasText: '已保存' }).waitFor()
  await composer.fill(redrawPrompt)
  await composer.press('Enter')
  await page.getByText('Updated panel B.', { exact: true }).first().waitFor({ timeout: 60000 })
  await page.waitForFunction(id => {
    const src = document.querySelector('[data-plotfig-layer="' + id.layerId + '"] img')?.src
    return src && !src.includes(id.assetId)
  }, firstImport)
  assert.deepEqual(await layout(), savedGeometry)
  await editor.getByRole('button', { name: '导出此图', exact: true }).click()
  const [download] = await Promise.all([page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /导出当前图真矢量分层 SVG/ }).click()])
  const svg = await readFile(await download.path(), 'utf8')
  const embedded = svg.match(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/)
  assert.ok(embedded)
  assert.match(Buffer.from(embedded[1], 'base64').toString('utf8'), /<polyline points="8,34 46,12 84,34"/)
  assert.ok(svg.includes('rotate(' + savedGeometry[4] + ' '))
  await editor.screenshot({ path: join(screenshots, 'workspace-figure-redraw.png'), animations: 'disabled' })
  if (typography) await verifyPublication(page, editor, composer, screenshots, firstImport.layerId, layout, savedGeometry)
}
