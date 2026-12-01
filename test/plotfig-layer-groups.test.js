// 旧画板从模板标识和原始层名还原分组，移动、改序、删除和用户创建的新层均按原快照显示。
import assert from 'node:assert/strict'
import test from 'node:test'
import { getFigureLayerGroups } from '../src/plotfig-layer-groups.js'
import { buildTemplateArtboard } from '../src/plotfig-samples.js'
import { PLOTFIG_TEMPLATES } from '../src/plotfig-templates.js'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'

test('八种中英文样例的分组覆盖每个原生图层，旧快照保留层序和矢量内容', () => {
  for (const template of PLOTFIG_TEMPLATES.filter(t => t.category)) for (const edition of ['zh', 'en']) {
    const board = buildTemplateArtboard(template.id, 'nature-jade', 'fig-old', undefined, edition)
    const legacy = { ...board, layers: board.layers.map(({ groupId, groupName, ...layer }) => layer) }
    const index = item => getFigureLayerGroups(item).map(g => [g.id, g.name, g.layers.map(l => l.id)])
    assert.ok(board.layers.every(layer => layer.groupId && layer.groupName))
    assert.deepEqual(index(legacy), index(board))
    assert.equal(serializeItemToEditableSvg(legacy), serializeItemToEditableSvg(board))
  }
  const board = buildTemplateArtboard('closed-loop', 'nature-jade', 'fig-edited')
  const original = board.layers.find(layer => layer.name === '准直光源正面')
  const { groupId, groupName, ...moved } = original
  moved.x += 10
  const custom = { ...moved, id: 'custom-shape', name: '附加光源' }
  const edited = { ...board, layers: [custom, moved] }
  const [fallback, section] = getFigureLayerGroups(edited)
  assert.equal(fallback.id, 'kind:shape')
  assert.equal(section.name, 'A · 光学平台')
  assert.equal(section.layers[0], moved)
  assert.deepEqual(edited.layers, [custom, moved])
})
