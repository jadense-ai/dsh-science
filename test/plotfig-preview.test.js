// 对实际发布的离线渲染器做像素断言，验证会话/版本隔离与原生看图工具的文件契约。
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSolidPng, decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'

test('离线预览中的双端箭头沿垂直线方向绘制', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-arrow-preview-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'arrow-preview', cwd: root }
  const call = input => service.handle(input, session, undefined, { callId: 'arrows' })
  const { figureId } = await call({ action: 'compose_artboard', width: 240, height: 180, background: 'transparent',
    layers: [{ kind: 'connector', x1: 120, y1: 140, x2: 120, y2: 40, stroke: '#126b62', strokeWidth: 4, arrowStart: true, arrowEnd: true }] })
  const preview = await call({ action: 'preview', figureId })
  const frame = decodePngRgba(await readFile(preview.file_path))
  const alpha = (x, y) => frame.data[(y * frame.width + x) * 4 + 3]
  for (const y of [58, 122]) assert.ok(alpha(126, y) > 220 && alpha(114, y) > 220)
  assert.equal(alpha(126, 90), 0)
})

test('preview 合成当前修订的可见图层，多图、重复读取和会话隔离', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-preview-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'preview-a', cwd: root }
  const call = (input, owner = session) => service.handle(input, owner, undefined, { callId: 'preview-test' })
  const png = createSolidPng(64, 32, 0, 150, 90, 255)
  const imported = await service.handle({ action: 'uploadAsset', dataUrl: 'data:image/png;base64,' + png.toString('base64') }, session)
  const board = await call({ action: 'compose_artboard', width: 300, height: 180, background: 'transparent', layers: [
    { id: 'base', kind: 'shape', shape: 'rect', x: 6, y: 6, width: 32, height: 32, fill: '#cc0000' },
    { id: 'label', kind: 'text', x: 46, y: 8, text: '流程图', fontSize: 22 },
    { id: 'image', kind: 'image', assetId: imported.asset.id, x: 100, y: 85, width: 120, height: 30 },
    { id: 'hidden', kind: 'shape', visible: false, x: 5, y: 5, width: 200, height: 150, fill: '#0000ff' },
  ] })
  const id = board.figureId
  const preview = () => call({ action: 'preview', figureId: id, file_path: join(root, 'ignored.png') })
  const before = await preview()
  await call({ action: 'update_layers', figureId: id, layers: [{ id: 'image', width: 80, rotation: 15 }] })
  const after = await preview()
  assert.equal(after.itemRevision, before.itemRevision + 1)
  assert.notEqual(after.file_path, before.file_path)
  assert.equal((await preview()).file_path, after.file_path)
  const frame = decodePngRgba(await readFile(after.file_path))
  const pixel = (x, y) => [...frame.data.subarray(4 * (y * frame.width + x), 4 * (y * frame.width + x) + 4)]
  assert.deepEqual([frame.width, frame.height], [300, 180])
  assert.deepEqual(pixel(16, 16), [204, 0, 0, 255])
  assert.deepEqual(pixel(107, 80), [0, 150, 90, 255], '旋转后左上角向上移动')
  assert.equal(pixel(209, 100)[3], 0, '缩小后旧边界透明')
  assert.ok(Array.from({ length: 30 }, (_, y) => Array.from({ length: 68 }, (_, x) => pixel(50 + x, 8 + y)[3]))
    .flat().filter(alpha => alpha > 100).length > 100, '中文文字实际绘入整图')
  const other = await call({ action: 'preview', figureId: imported.canvas.activeFigureId })
  assert.notEqual(other.file_path, after.file_path)
  await assert.rejects(call({ action: 'preview', figureId: id, canvasId: imported.canvas.id }, { ...session, id: 'preview-b' }),
    { code: 'PLOTFIG_FIGURE_NOT_ATTACHED' })
  const foreign = await call({ action: 'compose_artboard', layers: [
    { id: 'foreign', kind: 'image', assetId: imported.asset.id, originalAssetId: imported.asset.id },
  ] }, { ...session, id: 'preview-b' })
  const isolated = await call({ action: 'inspect', figureId: foreign.figureId, layerIds: ['foreign'] }, { ...session, id: 'preview-b' })
  assert.equal(isolated.figure.layers[0].assetId, '')
  await assert.rejects(call({ action: 'preview', figureId: foreign.figureId }, { ...session, id: 'preview-b' }), /素材缺失/)
  assert.equal((await service.buildPromptBlocks(session)).policy, '')
  await service.handle({ action: 'setSessionState', enabled: true }, session)
  assert.match((await service.buildPromptBlocks(session)).policy, /交付前.*preview.*read_image/)
})

test('WebP 素材可离线看图且工作目录链接不能把缓存写到外部', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-webp-preview-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'workspace')
  const outside = join(root, 'outside')
  await Promise.all([mkdir(cwd), mkdir(outside)])
  const service = new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'preview-webp', cwd }
  // 八像素无损 WebP 色块，resvg 需先由随包 WebP 解码器转为 RGBA。
  const uploaded = await service.handle({ action: 'uploadAsset',
    dataUrl: 'data:image/webp;base64,UklGRhwAAABXRUJQVlA4TBAAAAAvB8ABAAfQu2hV/wMR0f8A' }, session)
  const preview = () => service.handle({ action: 'preview', figureId: uploaded.canvas.activeFigureId }, session, undefined, {})
  await symlink(outside, join(cwd, '.jadense'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(preview(), /超出工作目录/)
  assert.deepEqual(await readdir(outside), [])
  await rm(join(cwd, '.jadense'))
  const frame = decodePngRgba(await readFile((await preview()).file_path))
  const center = (Math.floor(frame.height / 2) * frame.width + Math.floor(frame.width / 2)) * 4
  assert.deepEqual([...frame.data.slice(center, center + 4)], [0, 119, 85, 255])
})
