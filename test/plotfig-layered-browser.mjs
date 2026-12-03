import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const createPrompt = 'Draw a layered detector schematic and a separate reference panel.'
const redrawPrompt = 'Change the detector label to Detector B and increase its size to 22 in the original drawing.'
const quotePrompt = 'Read the quoted drawing and check the label against the original SVG.'
const backgroundPrompt = 'Deliver a new diagram after I leave the conversation.'
const backgroundReady = Promise.withResolvers()
const backgroundRelease = Promise.withResolvers()
const diagramScript = await readFile(new URL('./fixtures/plotfig-detector.mjs', import.meta.url), 'utf8')
const contentText = content => Array.isArray(content)
  ? content.filter(block => block.type === 'text').map(block => block.text).join('\n') : String(content || '')

function sendCompletion(payload, res, delta) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ id: 'chatcmpl-layered', model: payload.model, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n')
}

/** 把用户实际引用的路径交给原生文件读取工具，同时独立读取原稿。 */
function replyToCitation(payload, res, promptText, results, read) {
  const path = promptText.match(/figures\/editable\/[^\s)>"\]]+\.svg/)?.[0]
  assert.ok(path, '引用到提问框后，模型收到的用户消息应带有工作区 SVG 路径')
  if (results.length < 2) {
    const [name, args] = read(results.length === 0 ? path : 'Detector.svg')
    sendCompletion(payload, res, { tool_calls: [{ index: 0, id: 'cite_' + results.length, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] })
    return
  }
  assert.equal(results.length, 2)
  const [snapshot, original] = results.map(result => contentText(result.content))
  assert.match(snapshot, /Detector C</)
  assert.doesNotMatch(snapshot, /Detector B</)
  assert.match(original, /Detector B</)
  assert.doesNotMatch(original, /Detector C</)
  sendCompletion(payload, res, { role: 'assistant', content: 'The editable drawing contains Detector C. The original still contains Detector B.' })
}

/** 原生 read / write / shell 的参数只取自真实会话消息或脚本输出。 */
export function replyToLayeredFigure(payload, res) {
  const start = payload.messages.findLastIndex(m => m.role === 'user' &&
    [createPrompt, redrawPrompt, quotePrompt, backgroundPrompt].some(prompt => contentText(m.content).includes(prompt)))
  if (start < 0) return false
  const promptText = contentText(payload.messages[start].content)
  const background = promptText.includes(backgroundPrompt)
  const redraw = promptText.includes(redrawPrompt)
  const results = payload.messages.slice(start + 1).filter(m => m.role === 'tool')
  const has = name => payload.tools.some(tool => tool.function.name === name)
  assert.ok(!has('jadense_plotfig_canvas'), '原生文件绘图不向模型提供画布工具')
  const read = path => has('read') ? ['read', { file_path: path }]
    : ['str_replace_editor', { command: 'view', path }]
  if (promptText.includes(quotePrompt)) {
    replyToCitation(payload, res, promptText, results, read)
    return true
  }
  const calls = []
  if (background) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="60"><rect width="180" height="60" fill="white"/><text x="8" y="40" font-size="20">Offline delivery</text></svg>'
    calls.push(has('write') ? ['write', { file_path: 'Background.svg', content: svg }]
      : ['str_replace_editor', { command: 'create', path: 'Background.svg', file_text: svg }])
  } else if (redraw) {
    calls.push(read('draw.mjs'))
  } else {
    const prompt = payload.messages.map(m => contentText(m.content)).join('\n')
    const directory = /^绘图指南目录：([^\r\n]+)$/m.exec(prompt)?.[1].trim()
    assert.ok(directory, '已开启绘图的会话应向原生文件读取工具提供指南目录')
    calls.push(read(directory + '/references/system-schematic.md'))
    calls.push(has('write') ? ['write', { file_path: 'draw.mjs', content: diagramScript }]
      : ['str_replace_editor', { command: 'create', path: 'draw.mjs', file_text: diagramScript }])
  }
  if (!background) calls.push([has('pwsh') ? 'pwsh' : 'bash', { command: 'node draw.mjs ' + (redraw ? 'B' : 'A'),
    description: redraw ? 'Redraw the detector' : 'Draw the detector and reference' }])
  const step = results.length
  let delta
  if (step && !background) assert.match(contentText(results[0].content), redraw ? /FIGURE_PATH/ : /系统、原理与装置示意图/)
  if (step < calls.length) {
    const [name, args] = calls[step]
    assert.ok(has(name), name)
    delta = { tool_calls: [{ index: 0, id: (background ? 'background_' : redraw ? 'redraw_' : 'layered_') + step, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] }
  } else if (background) {
    assert.equal(step, 1)
    delta = { role: 'assistant', content: '[Background 源稿](Background.svg)' }
    backgroundReady.resolve()
  } else {
    assert.equal(step, calls.length)
    const output = contentText(results.at(-1).content)
    const path = /FIGURE_PATH=([^\r\n"\\]*?\/Detector\.svg)/.exec(output)?.[1]
    assert.ok(path, '脚本应返回当前工作区中的实际 SVG 路径：' + output.slice(-400))
    const preview = `![Detector ${redraw ? 'B' : 'A'}](<${path}>)`
    delta = { role: 'assistant', content: redraw ? preview :
      preview + '\n\n[Detector 源稿](Detector.svg) · [Reference 源稿](Reference.svg)' }
  }
  if (background && !delta.tool_calls) backgroundRelease.promise.then(() => sendCompletion(payload, res, delta))
  else sendCompletion(payload, res, delta)
  return true
}

export async function verifyLayeredFigure(page, composer, screenshots) {
  await composer.fill('/jds-figure ' + createPrompt)
  await composer.press('Enter')
  const preview = page.getByRole('img', { name: 'Detector A', exact: true })
  await preview.waitFor({ timeout: 60000 })
  assert.deepEqual(await preview.evaluate(async image => {
    await image.decode()
    return [image.naturalWidth, image.naturalHeight]
  }), [240, 120])
  const nav = page.getByRole('navigation', { name: '本轮科研插图' })
  const primary = nav.getByRole('link', { name: /Detector/i })
  const reference = nav.getByRole('link', { name: /Reference/i })
  await reference.waitFor()
  await primary.waitFor()
  assert.equal(await nav.getByRole('link').count(), 2, '同一 SVG 的预览和源稿应产生一个编辑入口')
  const href = await primary.getAttribute('href')
  await page.screenshot({ path: join(screenshots, 'figure-delivery.png'), animations: 'disabled' })
  await reference.click()
  const editor = page.getByRole('region', { name: '科研绘图侧边面板' }).first()
  const stage = editor.locator('[data-plotfig-item]')
  await stage.getByText('Reference panel', { exact: true }).waitFor()
  const refId = await stage.getAttribute('data-plotfig-item')
  await primary.click()
  await stage.getByText('Detector A', { exact: true }).waitFor()
  const id = await stage.getAttribute('data-plotfig-item')
  assert.notEqual(id, refId)
  await composer.fill(redrawPrompt)
  await composer.press('Enter')
  await page.getByRole('img', { name: 'Detector B', exact: true }).waitFor({ timeout: 60000 })
  const updatedLink = nav.last().getByRole('link', { name: /Detector/i })
  await updatedLink.waitFor()
  assert.equal(await updatedLink.getAttribute('href'), href, '同一路径的 AI 续改应继续指向原插图')
  await updatedLink.click()
  const updatedText = stage.getByText('Detector B', { exact: true })
  await updatedText.waitFor()
  assert.equal(await updatedText.evaluate(el => getComputedStyle(el).fontSize), '22px')
  assert.equal(await stage.getAttribute('data-plotfig-item'), id)
  await updatedText.dblclick()
  const input = stage.locator('textarea.jds-pf-inline-textarea')
  await input.fill('Detector C')
  await input.press('Escape')
  await stage.getByText('Detector C', { exact: true }).waitFor()
  await editor.locator('.jds-pf-save-pill').filter({ hasText: '已保存' }).waitFor()
  await editor.getByRole('button', { name: '导出此图', exact: true }).click()
  const [download] = await Promise.all([page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /导出当前图真矢量分层 SVG/ }).click()])
  const edited = await readFile(await download.path(), 'utf8')
  assert.match(edited, /Detector C/)
  assert.doesNotMatch(edited, /Detector [AB]|<image\b/)
  await editor.screenshot({ path: join(screenshots, 'figure-layer-edit.png'), animations: 'disabled' })
  await composer.fill(quotePrompt)
  const prepared = page.waitForResponse(response => response.url().endsWith('/api/jadenseResearch/plotfig') &&
    response.request().method() === 'POST' && response.request().postDataJSON()?.payload?.action === 'prepareEditingSource')
  await editor.getByRole('button', { name: '引用当前插图' }).click()
  const source = (await (await prepared).json()).result
  assert.ok(source.ok)
  assert.equal(source.value.snapshot, true)
  assert.notEqual(source.value.filePath, 'Detector.svg')
  await page.getByText('已将当前 SVG 源稿引用插入提问框。', { exact: true }).waitFor()
  await composer.press('Enter')
  await page.getByText('The editable drawing contains Detector C. The original still contains Detector B.', { exact: true })
    .waitFor({ timeout: 45000 })
  await verifyBackgroundDelivery(page, composer, id)
}

/** 在消息发出前卸载整个客户端，仅通过文件读取验证后台落盘，再打开对话核对同一绑定。 */
async function verifyBackgroundDelivery(page, composer, previousId) {
  const root = join(process.env.DSH_HOME, 'jadense', 'plotfig')
  const readJson = async path => JSON.parse(await readFile(path, 'utf8'))
  const previous = await readJson(join(root, 'figures', previousId, 'figure.json'))
  const manifest = join(root, 'canvases', previous.origin.canvasId, 'canvas.json')
  const known = new Set((await readJson(manifest)).figureRefs.map(ref => ref.figureId))
  const returnUrl = page.url()
  await composer.fill(backgroundPrompt)
  await composer.press('Enter')
  const timeout = AbortSignal.timeout(45000)
  try {
    await Promise.race([backgroundReady.promise, new Promise((_, reject) =>
      timeout.addEventListener('abort', () => reject(new Error('等待后台图件的最终回复超时')), { once: true }))])
    await page.goto('about:blank')
  } finally {
    backgroundRelease.resolve()
  }
  let addedId
  for (let i = 0; i < 100 && !addedId; i++) {
    const state = await readJson(manifest)
    for (const { figureId } of state.figureRefs.filter(ref => !known.has(ref.figureId))) {
      const fig = await readJson(join(root, 'figures', figureId, 'figure.json'))
      if (fig.items.some(item => item.source?.outputPath === 'Background.svg' && item.layers.some(l => l.text === 'Offline delivery'))) {
        assert.ok(Object.values(state.svgFigureLinks).filter(value => value === figureId).length >= 2,
          '重新挂载客户端前，成图源稿和具体消息均已绑定资产')
        addedId = figureId
      }
    }
    if (!addedId) await delay(150)
  }
  assert.ok(addedId, '未打开会话时，宿主应处理最终回复并将分层插图及消息绑定写入磁盘')
  await page.goto(returnUrl)
  const link = page.getByRole('navigation', { name: '本轮科研插图' }).getByRole('link', { name: /Background/i })
  await link.waitFor({ timeout: 30000 })
  await link.click()
  await page.locator('[data-plotfig-item="' + addedId + '"]').getByText('Offline delivery', { exact: true }).waitFor()
}
