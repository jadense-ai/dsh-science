import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { getFigureLayerGroups } from '../src/plotfig-layer-groups.js'
import { decodePngRgba } from '../src/plotfig-pixels.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { PLOTFIG_HARNESS_POLICY, PLOTFIG_RESOURCE_BASE } from '../src/plotfig-guides.js'

test('图类指南可以用宿主文件工具按目录读取，总则只加载一次', async () => {
  const guides = [...PLOTFIG_HARNESS_POLICY.matchAll(/\(references\/([a-z-]+)\.md\)/g)].map(match => match[1])
  const files = await readdir(join(PLOTFIG_RESOURCE_BASE.path, 'references'))
  assert.ok(guides.includes('curves') && guides.includes('multipanel'))
  assert.deepEqual(guides.map(guide => guide + '.md').sort(), files.sort())
  for (const guide of guides) {
    const content = await readFile(join(PLOTFIG_RESOURCE_BASE.path, 'references', guide + '.md'), 'utf8')
    assert.match(content, /^# /m)
    assert.ok(!PLOTFIG_HARNESS_POLICY.includes(content.trim()))
  }
  assert.doesNotMatch(PLOTFIG_HARNESS_POLICY, /jadense_plotfig_canvas|read_guide|set_typography/)
})

test('在编辑器按旧样例的组名和层名定位单个标注；保存、重开和导出保留其它图元', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-inspect-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const open = () => new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'layers', cwd: root }
  const service = open()
  const call = input => service.handle(input, session)
  for (const templateId of ['closed-loop', 'transport-section']) {
    const { artboard: original, figureId } = await call({ action: 'addTemplate', templateId })
    const groups = getFigureLayerGroups(original)
    assert.ok(original.layers.length >= 190)
    assert.equal(groups.reduce((sum, group) => sum + group.layers.length, 0), original.layers.length)
    const name = templateId === 'closed-loop' ? '最佳相对功率' : null
    const group = name ? groups.find(g => g.name.includes(name)) : groups.find(g => g.layers.some(l => l.kind === 'text'))
    const label = group.layers.find(l => l.kind === 'text' && (!name || l.text.includes('历次最佳')))
    assert.ok(label)
    const replacement = '修订后的图内标注'
    const layers = original.layers.map(l => l.id === label.id ? { ...l, text: replacement } : l)
    const saved = await call({ action: 'saveFigure', figureId, expectedItemRevision: original.itemRevision, item: { layers } })
    const { canvas } = await open().handle({ action: 'getCanvas' }, session)
    const reopened = canvas.items.find(it => it.id === figureId)
    assert.deepEqual(reopened.layers, layers)
    const beforeSvg = serializeItemToEditableSvg(original)
    const afterSvg = serializeItemToEditableSvg(reopened)
    assert.ok(afterSvg.includes(replacement))
    assert.equal(afterSvg.replace(replacement, label.text), beforeSvg)
    const preview = await call({ action: 'preview', figureId })
    assert.equal(preview.itemRevision, saved.item.itemRevision)
    const image = decodePngRgba(await readFile(preview.file_path))
    assert.deepEqual([image.width, image.height], [reopened.width, reopened.height])
  }
})
