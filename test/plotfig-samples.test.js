// 核对图例预览、独立画板、对话插入和模型调用生成同一份可编辑内容，且各次插入彼此隔离。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { serializeDoubleColumnSample, serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { sampleCaptions } from '../src/plotfig-sample-captions.js'
import { diffractionStudy } from '../src/plotfig-diffraction-workflow.js'
import { terrainStudy } from '../src/plotfig-terrain-architecture.js'
import { shapePath } from '../src/plotfig-path.js'
import { scanObservation } from '../src/plotfig-measurement-figure.js'
import { columnStudy } from '../src/plotfig-hydrology-figure.js'
import { alignmentStudy } from '../src/plotfig-optimization-figure.js'
import { buildTemplateArtboard } from '../src/plotfig-samples.js'
import { PlotfigService } from '../src/plotfig-service.js'
import { PLOTFIG_TEMPLATES } from '../src/plotfig-templates.js'

test('论文图例经三个真实创建入口保留图层、图源和独立身份', async t => {
  const root = await mkdtemp(join(tmpdir(), 'jds-samples-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new PlotfigService({ ctx: {}, dshHome: root, dataRoot: root })
  const session = { id: 'sample-session', cwd: root }
  const agent = input => service.handle(input, session, undefined, { callId: 'sample-test' })
  const menu = await agent({ action: 'list' })
  assert.deepEqual(menu, JSON.parse(JSON.stringify(menu)), '宿主要求工具目录可无损地往返 JSON，包括空白画板')
  assert.deepEqual(menu.templates.map(t => t.id), PLOTFIG_TEMPLATES.map(t => t.id))
  assert.ok(menu.templates.every(t => !('layers' in t)))
  const samples = PLOTFIG_TEMPLATES.filter(t => t.category)
  assert.equal(new Set(samples.map(t => t.category)).size, 8)
  for (const sample of samples) for (const edition of ['zh', 'en']) {
    const args = { templateId: sample.id, paletteId: 'science-navy', sampleEdition: edition }
    const { canvas } = await service.handle({ ...args, action: 'createCanvas', forSession: false }, session)
    const { artboard: inserted } = await service.handle({ ...args, action: 'addTemplate' }, session)
    const { figureId } = await agent({ ...args, action: 'compose_artboard' })
    const composed = (await service.handle({ action: 'getCanvas' }, session)).canvas.items.find(it => it.id === figureId)
    const items = [canvas.items[0], inserted, composed]
    const ids = new Set()
    for (const item of items) {
      const preview = buildTemplateArtboard(sample.id, args.paletteId, item.id, undefined, edition)
      assert.equal(serializeItemToEditableSvg(item), serializeItemToEditableSvg(preview))
      assert.deepEqual([item.title, item.width, item.height], [edition === 'en' ? sampleCaptions[sample.id].titleEn : sample.title, sample.width, sample.height])
      assert.equal(item.paletteId, args.paletteId)
      assert.equal(item.sampleEdition, edition)
      assert.equal(item.sampleCaption, sampleCaptions[sample.id][edition])
      assert.ok(item.layers.every(l => l.kind !== 'text' || l.text !== item.title))
      for (const label of item.layers.filter(l => l.kind === 'text')) {
        assert.equal(label.fontFamily, 'journal')
        const points = label.fontSize * 183 * 72 / (25.4 * item.width)
        if (label.publicationRole === 'panel') {
          assert.match(label.text, /^[a-z]$/)
          assert.ok(Math.abs(points - 8) < 1e-8)
        } else assert.ok(points >= 5 - 1e-8 && points <= 7 + 1e-8)
      }
      if (edition === 'en') assert.ok(item.layers.every(l => !/[\u3400-\u9fff]/.test(l.text || l.label || '')))
      if (sample.id === 'thermal-storage-wheel') {
        assert.equal(item.layers.filter(l => l.kind === 'text' && l.pathCommands?.length).length, 15)
        assert.equal(item.layers.filter(l => l.publicationRole).length, 0)
      }
      assert.ok(item.layers.every(l => ['shape', 'text', 'connector'].includes(l.kind)))
      for (const layer of item.layers) {
        assert.ok(!ids.has(layer.id))
        ids.add(layer.id)
        for (const anchor of [layer.fromLayerId, layer.toLayerId].filter(Boolean)) {
          assert.ok(item.layers.some(l => l.id === anchor && l.kind === 'shape'))
        }
      }
    }
    const firstText = inserted.layers.find(l => l.kind === 'text' && l.publicationRole !== 'panel')
    const sibling = composed.layers.find(l => l.kind === 'text' && l.publicationRole !== 'panel')
    await agent({ action: 'update_layers', figureId: inserted.id, layers: [{ id: firstText.id, text: '自定义标记' }] })
    assert.equal((await agent({ action: 'inspect', figureId: composed.id, layerIds: [sibling.id] })).figure.layers[0].text, sibling.text)
    assert.equal((await agent({ action: 'inspect', figureId: inserted.id, layerIds: [firstText.id] })).figure.layers[0].text, '自定义标记')
    if (sample.id === 'transport-section') {
      const original = inserted.layers.find(l => l.shape === 'path' && l.fill)
      await agent({ action: 'update_layers', figureId: inserted.id, layers: [{ id: original.id, fill: '#123456' }] })
      const changed = (await agent({ action: 'inspect', figureId: inserted.id, layerIds: [original.id], includeGeometry: true })).figure.layers[0]
      assert.equal(changed.shape, 'path')
      assert.equal(changed.fill, '#123456')
      assert.equal(shapePath(changed), shapePath(original))
    }
  }
  const blank = buildTemplateArtboard('blank-double-col', 'nature-jade', 'blank')
  assert.deepEqual([blank.width, blank.height, blank.layers.length], [1440, 840, 0])
  assert.equal(buildTemplateArtboard('unknown', 'missing', 'fallback').title,
    PLOTFIG_TEMPLATES.find(t => t.id === 'pipeline-3stage').title)
})

test('自由轮廓随图层 resize，双栏导出保留标题与模拟声明且不改动原画板', () => {
  const sample = buildTemplateArtboard('pipeline-3stage', 'nature-jade', 'paper')
  const layer = { width: 100, height: 25, pathCommands: [['M',0,0], ['Q',.5,0,1,1], ['future',5], ['Z']] }
  assert.equal(shapePath(layer, 3, 8), 'M3 8 Q53 8 103 33 Z')
  assert.equal(shapePath({ ...layer, width: 200 }), 'M0 0 Q100 0 200 25 Z')
  const original = JSON.stringify(sample)
  const printed = serializeDoubleColumnSample(sample)
  assert.match(printed, /width="183mm"/)
  assert.match(printed, /<title>逐行扫描重建薄膜表面<\/title>/)
  assert.match(printed, /<desc>[^<]*模拟数据/)
  assert.doesNotMatch(printed, /<tspan[^>]*>[^<]*(?:模拟数据|校正高度|原始高度|残差场)/)
  assert.doesNotMatch(printed, /<image\b|<tspan[^>]*>逐行扫描重建薄膜表面/)
  assert.equal(JSON.stringify(sample), original)
  sample.layers.push({ kind:'text', text:'追加标记', x:20, y:12, fontSize:14, height:21 })
  assert.ok(serializeDoubleColumnSample(sample).includes('viewBox="0 0 ' + sample.width + ' ' + sample.height + '"'))
})

test('原始扫描、残差、配对差值与闭环候选点来自图内同一批模拟观测', () => {
  const scan = scanObservation()
  assert.equal(scan.truth.length, 37)
  assert.equal(scan.truth[0].length, 49)
  assert.deepEqual(scan.acquisition[1].slice().reverse(), scan.raw[1])
  assert.equal(scan.residual[16][7], scan.corrected[16][7] - scan.truth[16][7])
  assert.ok(scan.after > 0 && scan.after < scan.before)
  const soil = columnStudy()
  assert.equal(soil.totals.length, 12)
  assert.equal(soil.bands.length, 3)
  assert.ok(Math.abs(soil.delta[4][19] - (soil.covered[4][19] - soil.bare[4][19])) < 1e-9)
  const endDifference = soil.totals.reduce((s,p) => s+p.at(-1)[1]-p.at(-1)[0],0) / 12
  assert.ok(Math.abs(soil.delta.flat().reduce((s,v) => s+v,0) / soil.delta.flat().length - endDifference) < 1e-9)
  const run = alignmentStudy(), snap = run.snapshot
  assert.equal(run.points.length, 14)
  assert.deepEqual(run.values.slice(0,3), run.baseline.slice(0,3))
  assert.deepEqual(snap.next, run.points[8])
  assert.equal(snap.points.length, 8)
  for (let i=0;i<=16;i++) for (let j=0;j<=16;j++) {
    const candidate = [-3+i*6/16, 3-j*6/16]
    if (snap.points.some(p => p[0] === candidate[0] && p[1] === candidate[1])) continue
    assert.ok(snap.predict(candidate).ucb <= snap.predict(snap.next).ucb + 1e-10)
  }
})

test('衍射残差、布拉格位置与掩膜合成均可由同一观测复算', () => {
  const d = diffractionStudy()
  for (let i=0; i<d.x.length; i++) assert.equal(d.residual[i], d.observation[i]-d.fit[i])
  assert.equal(d.a, 4.20)
  assert.equal(d.width, .68)
  assert.ok(Math.abs(d.residual.reduce((s,v)=>s+v,0)) < 1e-9)
  assert.ok(d.peaks.every((p,i)=>i === 0 || p>d.peaks[i-1]))
  const t=terrainStudy()
  assert.deepEqual(new Set(t.mask.flat()),new Set([0,1]))
  t.mask.forEach((row,j)=>row.forEach((m,i)=>assert.equal(t.output[j][i],m?t.observed[j][i]:t.predicted[j][i])))
})

test('重排后的面场保持物理宽深比，比例尺对应视野的实际长度', () => {
  const fields = [
    ['pipeline-3stage', ['原始高度边框', '校正高度边框', '残差场边框'], '薄膜 1 微米比例尺', 8, 6, 1],
    ['ablation-compare', ['裸土剖面边框', '覆盖剖面边框', '配对差剖面边框'], '水平 5 cm 比例尺', 36, 30, 5],
  ]
  for (const [id, names, barName, width, depth, scale] of fields) {
    const { layers } = buildTemplateArtboard(id, 'nature-jade', 'scale')
    const bars = layers.filter(l => l.name === barName)
    assert.equal(bars.length, names.length)
    names.forEach((name, i) => {
      const field = layers.find(l => l.name === name)
      assert.ok(Math.abs(field.width / field.height - width / depth) < 1e-8)
      assert.ok(Math.abs((bars[i].x2 - bars[i].x1) / field.width - scale / width) < 1e-8)
    })
  }
})

test('架构图的两条剖线与缺测区间逐列对应三幅图的第 40 行', () => {
  const study = terrainStudy(), row = 39
  const { layers } = buildTemplateArtboard('terrain-architecture', 'nature-jade', 'profile')
  const [low, , high] = layers.filter(l => l.name === 'profile reference')
  const intervals = layers.filter(l => l.name === 'missing interval')
  assert.equal(layers.filter(l => l.name === 'transect row 40').length, 3)
  for (const [name, data] of [['predicted transect', study.predicted], ['composed transect', study.output]]) {
    const curve = layers.find(l => l.name === name)
    assert.equal(curve.pathCommands.length, data[row].length)
    curve.pathCommands.forEach(([, u, v], i) => {
      const x = curve.x + curve.width * u
      const y = curve.y + curve.height * v
      const height = 0.1 + 0.8 * (y - low.y1) / (high.y1 - low.y1)
      assert.ok(Math.abs(height - data[row][i]) < 1e-5)
      assert.equal(intervals.some(p => x >= p.x && x <= p.x + p.width), !study.mask[row][i])
    })
  }
})

test('旧版保存的原图题与作者注记仍按原快照导出双栏', () => {
  const legacy = {kind:'artboard',title:'旧稿',width:1200,height:816,layers:[
    {kind:'text',id:'title',x:30,y:10,width:200,height:35,fontSize:25,text:'旧图题',publicationRole:'title'},
    {kind:'text',id:'note',x:800,y:25,width:220,height:25,fontSize:16,text:'旧稿数据说明',publicationRole:'note'},
    {kind:'text',id:'edit',x:20,y:12,width:130,height:21,fontSize:14,text:'作者标注'},
  ]}
  const printed = serializeDoubleColumnSample(legacy)
  assert.match(printed, /viewBox="0 4 1200 /)
  assert.match(printed, /<title>旧图题<\/title>/)
  assert.match(printed, /<tspan[^>]*>作者标注/)
  assert.match(printed, /<tspan[^>]*>旧稿数据说明/)
})
