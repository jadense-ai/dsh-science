import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PlotfigService } from '../src/plotfig-service.js'

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'jds-svg-delivery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'paper')
  await mkdir(cwd)
  const session = { id: 'paper', cwd }
  const open = () => new PlotfigService({ ctx: {}, dshHome: join(dir, 'home'), dataRoot: join(dir, 'settings') })
  const service = open()
  const filePath = '结果.svg'
  const sync = (options = {}, host = service) => host.handle({ action: 'syncWorkspaceSvg', sessionId: session.id, filePath, ...options }, session)
  const draw = color => writeFile(join(cwd, filePath), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
    '<g id="panel"><rect width="50" height="20" fill="' + color + '"/><text y="40">Sample</text></g></svg>')
  return { dir, cwd, session, open, service, filePath, sync, draw, canvas: () => service.store.getCanvasView('session-paper') }
}

test('final SVG deliveries deduplicate, survive restart, and reconcile file and editor edits separately', async t => {
  const w = await setup(t)
  await w.draw('#ff0000')
  assert.equal(await w.sync({messageId:'unrelated',lookupOnly:true}), null)
  const [a, repeated] = await Promise.all([w.sync({messageId:'a'}), w.sync({messageId:'a'})])
  assert.equal(repeated.figureId, a.figureId)
  assert.equal(a.layerCount, 2)
  assert.equal(a.figureUrl, 'dsh-resource://jadense-figure/' + a.figureId)
  assert.equal((await w.canvas()).items.length, 1)

  await w.draw('#00ff00')
  const updated = await w.sync({messageId:'b'}, w.open())
  assert.equal(updated.status, 'updated')
  assert.equal(updated.figureId, a.figureId)
  const original = (await w.canvas()).items[0]
  assert.equal(original.layers[0].fill, '#00ff00')
  const manual = structuredClone(original)
  manual.layers[1].text = 'Manually revised'
  await w.service.handle({action:'saveFigure', figureId:a.figureId, expectedItemRevision:original.itemRevision, item:manual}, w.session)
  const unchanged = await w.sync({messageId:'c'})
  assert.equal(unchanged.status, 'existing')
  assert.equal((await w.canvas()).items[0].layers[1].text, 'Manually revised')

  await w.draw('#0000ff')
  const fork = await w.sync({messageId:'d'})
  assert.equal(fork.status, 'forked')
  assert.notEqual(fork.figureId, a.figureId)
  assert.equal((await w.sync()).figureId, fork.figureId)
  const after = await w.canvas()
  assert.deepEqual(after.items.map(it => it.layers[0].fill), ['#00ff00', '#0000ff'])
  assert.deepEqual(after.items.map(it => it.layers[1].text), ['Manually revised', 'Sample'])
  await rm(join(w.cwd, w.filePath))
  assert.equal((await w.sync({messageId:'a',lookupOnly:true}, w.open())).figureId, a.figureId)
  assert.equal((await w.sync({messageId:'d'}, w.open())).figureId, fork.figureId)
})

test('automatic SVG companion lookup stays inside the real session workspace and never modifies a good figure on failure', async t => {
  const w = await setup(t)
  const companion = {filePath:undefined, previewPath:'结果.png',messageId:'preview'}
  await writeFile(join(w.cwd, '结果.png'), 'linked preview')
  assert.equal(await w.sync(companion), null)
  await w.draw('#eee')
  const result = await w.sync(companion)
  assert.equal(result.filePath, w.filePath)
  assert.equal((await w.sync({messageId:'preview',filePath:join(w.cwd,w.filePath),lookupOnly:true})).figureId, result.figureId)
  const before = await w.canvas()
  const outside = join(w.dir, 'outside')
  await mkdir(outside)
  await writeFile(join(outside,w.filePath), await readFile(join(w.cwd,w.filePath)))
  await symlink(outside, join(w.cwd,'link-out'), process.platform === 'win32' ? 'junction' : 'dir')
  for (const path of ['../outside/' + w.filePath,'link-out/' + w.filePath,join(outside,w.filePath)]) {
    await assert.rejects(w.sync({filePath:path}), /超出当前会话工作区/)
  }
  await assert.rejects(w.service.handle({action:'syncWorkspaceSvg',filePath:w.filePath}, w.session, undefined, {callId:'abc'}), /对话结果/)
  await writeFile(join(w.cwd,w.filePath), '<svg><script/></svg>')
  await assert.rejects(w.sync({messageId:'broken'}), /不支持元素/)
  assert.equal((await w.canvas()).revision, before.revision)
  assert.equal(await w.sync({messageId:'broken',lookupOnly:true}), null)
})

test('Markdown links use the session subdirectory when several project files have the same name', async t => {
  const w = await setup(t)
  const sub = join(w.cwd, 'experiment')
  await mkdir(sub)
  await w.draw('#ff0000')
  await writeFile(join(sub, w.filePath), (await readFile(join(w.cwd, w.filePath), 'utf8')).replace('#ff0000', '#00ff00'))
  const ctx = { workspaceRegistry: { list: () => [{ path: w.cwd, sessionIds: [w.session.id] }] } }
  const session = { ...w.session, cwd: sub }
  const host = new PlotfigService({ ctx, dshHome: join(w.dir, 'nested-home'), dataRoot: w.dir })
  const sync = filePath => host.handle({ action: 'syncWorkspaceSvg', filePath, messageId: 'nested' }, session)
  const fromSub = await sync(w.filePath)
  assert.equal(fromSub.filePath, 'experiment/' + w.filePath)
  assert.equal((await sync(join(sub, w.filePath))).figureId, fromSub.figureId)
  assert.notEqual((await sync('../' + w.filePath)).figureId, fromSub.figureId)
})

test('a previously registered layered SVG is reused, and edits in an open editor are preserved', async t => {
  const w = await setup(t)
  await w.draw('#abcdef')
  const bytes = await readFile(join(w.cwd, w.filePath))
  const upload = await w.service.handle({action:'uploadAsset', title:'结果', dataUrl:'data:image/svg+xml;base64,' + bytes.toString('base64')}, w.session)
  const prior = upload.canvas.items[0]
  assert.equal((await w.sync()).figureId, prior.id)
  await w.draw('#123456')
  assert.equal((await w.sync()).status, 'updated')
  await w.draw('#543210')
  w.service.touchPresence({ figureId:prior.id, surfaceId:'editor', dirty:true, sessionId:w.session.id })
  assert.equal((await w.sync()).status, 'forked')
  assert.equal((await w.canvas()).items[0].layers[0].fill, '#123456')
})

test('delivered redraw scripts must exist in the project and retain their root-relative path across redraws', async t => {
  const w = await setup(t)
  const sub = join(w.cwd, 'experiment')
  await mkdir(sub)
  await w.draw('#abc')
  const host = new PlotfigService({
    ctx: { workspaceRegistry: { list: () => [{ path: w.cwd, sessionIds: [w.session.id] }] } },
    dshHome: join(w.dir, 'source-home'), dataRoot: w.dir,
  })
  const session = { ...w.session, cwd: sub }
  const sync = (messageId, scriptPath) => host.handle({
    action: 'syncWorkspaceSvg', filePath: '../' + w.filePath, messageId, scriptPath,
  }, session)
  const first = await sync('first', 'missing.py')
  const script = async () => (await host.store.getCanvasView(first.canvasId)).items[0].source.scriptPath
  assert.equal(await script(), undefined)
  await mkdir(join(w.dir, 'external'))
  await writeFile(join(w.dir, 'external', 'wrong.py'), '')
  await symlink(join(w.dir, 'external'), join(sub, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')
  await sync('outside', 'outside/wrong.py')
  assert.equal(await script(), undefined)

  await writeFile(join(sub, 'draw.py'), '# Plot the supplied measurements')
  await sync('first', 'draw.py')
  assert.equal(await script(), 'experiment/draw.py', '重复交付同一条消息可补全遗漏的脚本')
  await writeFile(join(sub, 'draw.R'), '# Revised generator')
  await sync('same-content', 'draw.R')
  assert.equal(await script(), 'experiment/draw.R')
  await w.draw('#def')
  assert.equal((await sync('redraw')).status, 'updated')
  assert.equal(await script(), 'experiment/draw.R', '后续未链接脚本时沿用已有来源')
})
