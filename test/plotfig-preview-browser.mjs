// 官方 DSH 的隔离烟测使用本地模型与生图响应，核验 read_image 最终送入模型请求的真实整图。
import assert from 'node:assert/strict'
import { decodePngRgba } from '../src/plotfig-pixels.js'

export const previewPrompt = 'Verify the final plotfig preview.'

export async function verifyPlotfigPreview(page, composer, origin) {
  if (origin) await page.evaluate(async origin => {
    const response = await fetch('/api/jadenseResearch/plotfig', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rpcId: crypto.randomUUID(), payload: { action: 'saveProvider', provider: {
        id: 'preview', name: 'Preview fixture', protocol: 'openai-images', baseUrl: origin + '/v1',
        apiKey: 'local-preview-fixture', models: [{ id: 'fixture', name: 'Fixture' }], setAsDefault: true,
      } } }),
    })
    if (!(await response.json()).result?.ok) throw new Error('本地绘图模型配置失败')
  }, origin)
  await page.getByRole('button', { name: '科研绘图', exact: true }).last().click()
  if (!origin) {
    const models = page.getByLabel('选择当前会话绘图模型')
    await models.waitFor()
    assert.equal(await models.inputValue(), 'jadense-account/online-image')
  }
  const toggle = page.getByRole('switch', { name: '在当前对话启用科研绘图' })
  await toggle.click()
  await page.waitForFunction(() => document.querySelector('[aria-label="在当前对话启用科研绘图"]')?.getAttribute('aria-checked') === 'true')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('region', { name: '科研绘图侧边面板' }).count(), 0)
  await composer.fill(previewPrompt)
  await composer.press('Enter')
  await page.getByText('Preview fixture complete.', { exact: true }).first().waitFor({ timeout: 60000 })
}

/** 逐次消费真实工具返回的 figureId、图层 ID 与 file_path，最后验证协议中的图像内容。 */
export function replyToPreview(payload, res, textOnly) {
  const start = payload.messages.findLastIndex(m => m.role === 'user' && JSON.stringify(m.content).includes(previewPrompt))
  if (start < 0) return false
  const turn = payload.messages.slice(start + 1)
  const results = turn.filter(m => m.role === 'tool')
  const result = i => {
    const content = results[i].content
    return JSON.parse(typeof content === 'string' ? content : content.find(b => b.type === 'text').text)
  }
  const canvas = 'jadense_plotfig_canvas'
  const calls = [
    () => [canvas, { action: 'compose_artboard', width: 300, height: 180, title: '流程图', layers: [
      { id: 'box', kind: 'shape', x: 4, y: 4, width: 52, height: 36, fill: '#cc0000' },
      { id: 'label', kind: 'text', x: 60, y: 8, text: '显微镜', fontSize: 20 },
    ] }],
    () => ['jadense_plotfig_generate', { figureId: result(0).figureId, prompt: '显微镜测试素材', transparentBg: true }],
    () => [canvas, { action: 'update_layers', figureId: result(0).figureId,
      layers: [{ id: result(1).item.addedLayerId, x: 100, y: 85, width: 80, height: 30, rotation: 15 }] }],
    () => [canvas, { action: 'preview', figureId: result(0).figureId }],
    () => ['read_image', { file_path: result(3).file_path }],
  ]
  let delta
  const step = results.length
  if (step < calls.length) {
    const [name, args] = calls[step]()
    assert.ok(payload.tools.some(t => t.function.name === name), name)
    delta = { tool_calls: [{ index: 0, id: 'preview_' + step, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }
  } else {
    assert.equal(step, calls.length)
    if (textOnly) assert.match(JSON.stringify(results.at(-1)), /does not declare image input|IMAGE_UNSUPPORTED_MODEL/)
    else {
      const image = turn.flatMap(m => Array.isArray(m.content) ? m.content : []).find(b => b.type === 'image_url')
      assert.ok(image, 'read_image 应向模型发送最终整图')
      const frame = decodePngRgba(Buffer.from(image.image_url.url.split(',')[1], 'base64'))
      assert.deepEqual([frame.width, frame.height], [300, 180])
      const sample = (x, y) => [...frame.data.slice((y * frame.width + x) * 4, (y * frame.width + x) * 4 + 3)]
      assert.deepEqual(sample(26, 20), [204, 0, 0])
      assert.deepEqual(sample(107, 80), [0, 150, 90])
    }
    delta = { role: 'assistant', content: 'Preview fixture complete.' }
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ id: 'chatcmpl-preview', model: payload.model, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n')
  return true
}
