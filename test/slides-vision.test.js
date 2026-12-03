import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSolidPng } from '../src/plotfig-pixels.js'
import { attachSlidePreview, renderSlideToolResult } from '../src/slides-vision.js'

const exec = {
  signal: new AbortController().signal,
  agent: {
    session: { requestHeader: () => ({ config: { provider: 'routed-provider', model: 'routed-vision' } }) },
    options: { provider: 'old-provider', model: 'old-model' },
  },
}

async function fixture(t, inputModalities) {
  const dir = await mkdtemp(join(tmpdir(), 'slides-vision-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'preview.png')
  const png = Buffer.from(createSolidPng(4, 3, 125, 65, 30))
  await writeFile(path, png)
  const ref = { attachmentId: 'a'.repeat(64), mediaType: 'image/png', bytes: png.length, width: 4, height: 3, name: 'preview.png' }
  const calls = []
  const services = {
    llm: { async resolveModelInfo(provider, model, signal) {
      calls.push({ provider, model, signal })
      return { inputModalities }
    } },
    attachments: {
      imageLimits: { mediaTypes: ['image/png'], maxImageBytes: 10_000, maxMessageImageBytes: 20_000 },
      async saveImage(request) { calls.push(request); return ref },
    },
  }
  const result = { file_path: path, kind: 'layouts', index: 2, warnings: ['部分字体近似。'] }
  return { ctx: { get: key => services[key] }, services, result, png, ref, calls }
}

test('视觉路由先提交 PNG，再将已提交的附件作为可回放的原生 image block 交给模型', async t => {
  const { ctx, result, png, ref, calls } = await fixture(t, ['text', 'image'])
  const delivered = await attachSlidePreview(ctx, exec, result)
  assert.deepEqual(calls, [
    { provider: 'routed-provider', model: 'routed-vision', signal: exec.signal },
    { data: png, mediaType: 'image/png', name: 'preview.png' },
  ])
  assert.equal(delivered.imageAttached, true)
  assert.deepEqual(delivered.image, ref)
  assert.deepEqual(delivered.warnings, result.warnings)
  for (const action of ['preview_source', 'preview']) {
    const [summary, image] = renderSlideToolResult({ action }, JSON.parse(JSON.stringify(delivered)))
    assert.deepEqual(image, { type: 'image', attachment: ref })
    assert.equal(JSON.parse(summary.text).file_path, result.file_path)
    assert.equal(JSON.parse(summary.text).image, undefined)
  }
  assert.deepEqual(renderSlideToolResult({ action: 'inspect_source' }, delivered), [{ type: 'text', text: JSON.stringify(delivered) }])
})

test('纯文本或未知视觉能力仅返回路径并说明原因，保留原稿预览反馈', async t => {
  for (const modalities of [['text'], undefined]) {
    const { ctx, result, calls } = await fixture(t, modalities)
    const fallback = await attachSlidePreview(ctx, exec, result)
    assert.equal(fallback.imageAttached, false)
    assert.match(fallback.next, /未声明支持图像输入/)
    assert.equal(fallback.file_path, result.file_path)
    assert.deepEqual(fallback.warnings, result.warnings)
    assert.equal(calls.length, 1)
    assert.deepEqual(renderSlideToolResult({ action: 'preview_source' }, fallback), [{ type: 'text', text: JSON.stringify(fallback) }])
  }
})

test('遵守消息与单图容量、媒体格式及取消信号，保存异常时返回可用预览路径', async t => {
  const { ctx, services, result, png, calls } = await fixture(t, ['image'])
  services.attachments.imageLimits.maxMessageImageBytes = png.length - 1
  const tooLarge = await attachSlidePreview(ctx, exec, result)
  assert.equal(tooLarge.imageAttached, false)
  assert.match(tooLarge.next, /超出/)
  assert.equal(calls.length, 1)
  services.attachments.imageLimits.mediaTypes = []
  assert.match((await attachSlidePreview(ctx, exec, result)).next, /未启用 PNG/)
  assert.equal(calls.length, 1)
  services.attachments.imageLimits.mediaTypes = ['image/png']
  services.attachments.imageLimits.maxMessageImageBytes = 1024
  services.attachments.saveImage = async () => { throw Error('failed') }
  const failed = await attachSlidePreview(ctx, exec, result)
  assert.equal(failed.file_path, result.file_path)
  assert.equal(failed.imageAttached, false)
  await assert.rejects(attachSlidePreview(ctx, { ...exec, signal: AbortSignal.abort() }, result), { name: 'AbortError' })
})
