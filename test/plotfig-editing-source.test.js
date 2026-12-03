import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { PlotfigService } from '../src/plotfig-service.js'
import { parseLayeredSvg } from '../src/plotfig-svg-import.js'
import { encodePngRgba } from '../src/plotfig-pixels.js'
import { flushFigureForEditing, prepareFigureForChat, registerFigureFlusher } from '../src/plotfig-continue.js'

const original = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><g id="results"><rect width="80" height="50" fill="#123456"/><text x="10" y="25">Original</text></g></svg>'

async function setup(t) {
  const tmp = await mkdtemp(join(tmpdir(), 'jds-editing-source-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const root = join(tmp, 'paper')
  const session = { id: 'first', cwd: join(root, 'experiment') }
  await mkdir(session.cwd, { recursive: true })
  const open = () => new PlotfigService({
    ctx: { workspaceRegistry: { list: () => [{ path: root, sessionIds: [session.id] }] } },
    dshHome: join(tmp, 'home'), dataRoot: join(tmp, 'settings'),
  })
  const service = open()
  const path = join(session.cwd, 'results.svg')
  await writeFile(path, original)
  const deliver = (filePath, messageId) => service.handle({ action: 'syncWorkspaceSvg', filePath, messageId }, session)
  const { figureId } = await deliver('results.svg', 'first-delivery')
  const canvas = () => service.store.getCanvasView('session-first')
  const prepare = (s = session, host = service) => host.handle({ action: 'prepareEditingSource', figureId }, s)
  const change = async (label, hideRect = false) => {
    const item = (await canvas()).items.find(item => item.id === figureId)
    item.layers.find(layer => layer.kind === 'text').text = label
    if (hideRect) item.layers.find(layer => layer.kind === 'shape').visible = false
    await service.handle({ action: 'saveFigure', figureId, expectedItemRevision: item.itemRevision, item }, session)
  }
  return { tmp, root, path, service, session, figureId, open, prepare, change, canvas, deliver }
}

test('continue uses the native working-directory source, then saves manual and hidden layers in a reusable sibling snapshot', async t => {
  const w = await setup(t)
  assert.equal((await w.prepare()).filePath, 'results.svg')
  await w.change('Edited by hand', true)
  const [a, b] = await Promise.all([w.prepare(), w.prepare()])
  assert.equal(a.snapshot, true)
  assert.match(a.filePath, /^\.\.\/figures\/editable\//)
  assert.deepEqual(b, a)
  assert.deepEqual(await w.prepare(w.session, w.open()), a)
  const snapshot = await readFile(resolve(w.session.cwd, a.filePath), 'utf8')
  assert.match(snapshot, /Edited by hand/)
  assert.match(snapshot, /display="none"/)
  const parsed = await parseLayeredSvg(Buffer.from(snapshot), () => { throw new Error('unexpected opaque asset') })
  assert.equal(parsed.layers.find(layer => layer.kind === 'text').text, 'Edited by hand')
  assert.equal(parsed.layers.find(layer => layer.kind === 'shape').visible, false)
  assert.equal(await readFile(w.path, 'utf8'), original)
  const context = (await w.open().buildPromptBlocks(w.session)).context
  assert.match(context, /当前续改源稿/)
  assert.ok(context.includes(a.filePath))
  assert.ok(!context.includes('"outputPath":"results.svg"'))
  const refreshed = await w.deliver(a.filePath, 'unchanged-snapshot')
  assert.equal(refreshed.status, 'existing')
  await writeFile(resolve(w.session.cwd, a.filePath), snapshot.replace('Edited by hand', 'Edited from source'))
  const changed = await w.deliver(a.filePath, 'new-source-edit')
  assert.equal(changed.status, 'updated')
  assert.equal(changed.figureId, w.figureId)
  assert.equal((await w.canvas()).items[0].layers.find(layer => layer.kind === 'text').text, 'Edited from source')
  assert.equal((await w.prepare()).filePath, a.filePath)
})

test('preparing the same version preserves a diverged working file and concurrent canvas-plus-source edits fork', async t => {
  const w = await setup(t)
  await w.change('First revision')
  const a = await w.prepare()
  const path = resolve(w.session.cwd, a.filePath)
  const prior = await readFile(path, 'utf8')
  await writeFile(path, 'a different user file')
  const b = await w.prepare()
  assert.notEqual(b.filePath, a.filePath)
  assert.equal(await readFile(path, 'utf8'), 'a different user file')
  assert.equal(await readFile(resolve(w.session.cwd, b.filePath), 'utf8'), prior)
  await w.change('Newer manual revision')
  await writeFile(resolve(w.session.cwd, b.filePath), prior.replace('First revision', 'Newer file revision'))
  const fork = await w.deliver(b.filePath, 'two edits')
  assert.equal(fork.status, 'forked')
  assert.deepEqual((await w.canvas()).items.map(item => item.layers.find(layer => layer.kind === 'text').text), ['Newer manual revision', 'Newer file revision'])
})

test('continuing in a different workspace creates a local source and protects roots and attachment scope', async t => {
  const w = await setup(t)
  const second = { id: 'second', cwd: join(w.tmp, 'other') }
  const third = { id: 'third', cwd: join(w.tmp, 'third') }
  await Promise.all([mkdir(second.cwd), mkdir(third.cwd)])
  await assert.rejects(w.prepare(second), /未挂载/)
  await w.service.handle({ action: 'attachFigure', figureId: w.figureId }, second)
  const source = await w.prepare(second)
  assert.match(source.filePath, /^figures\/editable\//)
  assert.equal(source.snapshot, true)
  assert.match(await readFile(join(second.cwd, source.filePath), 'utf8'), /Original/)
  const context = (await w.service.buildPromptBlocks(second)).context
  assert.ok(context.includes(source.filePath))
  assert.ok(!context.includes('experiment'))
  const outside = join(w.tmp, 'outside')
  await mkdir(outside)
  await symlink(outside, join(third.cwd, 'figures'), process.platform === 'win32' ? 'junction' : 'dir')
  await w.service.handle({ action: 'attachFigure', figureId: w.figureId }, third)
  await assert.rejects(w.prepare(third), /超出|越界|工作区|根目录/)
  assert.deepEqual(await readdir(outside), [])
  await assert.rejects(w.service.handle({ action: 'prepareEditingSource', figureId: w.figureId }, w.session, undefined, { callId: 'tool' }), /目标对话/)
})

test('a gallery or editor continuation waits for pending local edits before exposing the readable source', async t => {
  const w = await setup(t)
  let flushed = false
  const unregister = registerFigureFlusher(async id => {
    assert.equal(id, w.figureId)
    await w.change('Pending edit')
    flushed = true
    return true
  })
  t.after(unregister)
  await flushFigureForEditing(w.figureId)
  const { source } = await prepareFigureForChat(async (name, input) => {
    assert.equal(name, 'plotfig')
    assert.ok(flushed)
    return w.service.handle(input, w.session)
  }, w.session.id, w.figureId)
  assert.match(await readFile(resolve(w.session.cwd, source.filePath), 'utf8'), /Pending edit/)
})

test('an older upload without workspace provenance carries its image bytes and user-added labels into the new SVG', async t => {
  const w = await setup(t)
  const bytes = encodePngRgba(4, 4, Buffer.alloc(64, 255))
  const saved = await w.service.handle({
    action: 'uploadAsset', title: 'Microscope scan', dataUrl: 'data:image/png;base64,' + bytes.toString('base64'),
  }, w.session)
  const item = saved.canvas.items.find(item => item.kind === 'image')
  item.layers.push({ id: 'legacy-label', kind: 'text', name: 'Scale label', text: '50 µm', x: 4, y: 4, fontSize: 12 })
  await w.service.handle({ action: 'saveFigure', figureId: item.id, expectedItemRevision: item.itemRevision, item }, w.session)
  const source = await w.service.handle({ action: 'prepareEditingSource', figureId: item.id }, w.session)
  const xml = await readFile(resolve(w.session.cwd, source.filePath), 'utf8')
  assert.ok(xml.includes(bytes.toString('base64')))
  assert.match(xml, /Scale label/)
  assert.match(xml, /50 µm/)
  await writeFile(resolve(w.session.cwd, source.filePath), xml.replace('50 µm', '20 µm'))
  assert.equal((await w.deliver(source.filePath, 'legacy-revised')).figureId, item.id)
  assert.ok((await w.canvas()).items.find(record => record.id === item.id).layers.some(layer => layer.text === '20 µm'))
})
