import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { strFromU8, unzipSync } from '../src/slides-ooxml.js'
import { SlidesService } from '../src/slides-service.js'
import { buildSlideCloneFixture } from './fixtures/slides-fixtures.js'

test('重规划从样页切换为原生版式时，分别审阅旧文字槽和保留对象，重排后才能导出', async t => {
  const home = await mkdtemp(join(tmpdir(), 'slides-design-revision-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const service = new SlidesService({ ctx: {}, dshHome: home, dataRoot: home, getFonts: async () => ({ faces: [] }) })
  const session = { id: 'revision', header: { cwd: home } }
  const call = input => service.handle(input, session)
  const filePath = '原稿.pptx'
  await writeFile(join(home, filePath), buildSlideCloneFixture())
  const sample = { slideIndex: 1 }
  const native = { layoutPath: 'ppt/slideLayouts/slideLayout1.xml' }
  const sampleView = { kind: 'slides', index: 1, observation: '顶栏左侧为校徽，正文位于侧栏右侧。' }
  const nativeView = { kind: 'layouts', index: 1, observation: '原生空白版式留出整张页面供重新排版。' }
  const plan = (view, templateSource) => ({
    brief: '给评委展示实验安排和结论。',
    visualDirection: view.observation,
    sourceViews: [view],
    pages: [
      { id: 'filled', message: '实验持续七天', composition: '突出本轮实验时长', templateSource },
      { id: 'retained', message: '下一轮增加对照', composition: '展示下一轮对照组安排', templateSource },
    ],
  })

  await call({ action: 'preview_source', filePath, kind: 'slides', index: 1 })
  const { deckId } = await call({ action: 'plan_design', filePath, designPlan: plan(sampleView, sample) })
  await call({ action: 'upsert_slide', deckId, slide: { id: 'filled', slotFills: { 30: '填在原稿文字槽的结论' } } })
  await call({ action: 'upsert_slide', deckId, slide: { id: 'retained', keepShapeIds: ['22'] } })
  const inspectPage = async id => (await call({ action: 'inspect', deckId, slideId: id })).slide
  assert.equal((await inspectPage('filled')).slotFills['30'], '填在原稿文字槽的结论')
  assert.deepEqual((await inspectPage('retained')).keepShapeIds, ['22'])

  await call({ action: 'preview_source', deckId, kind: 'layouts', index: 1 })
  await call({ action: 'plan_design', deckId, designPlan: plan(nativeView, native) })
  const needsReview = async () => (await call({ action: 'inspect', deckId })).slides.filter(s => s.needsSourceReview).map(s => s.id)
  assert.deepEqual(await needsReview(), ['filled', 'retained'])
  for (const id of ['filled', 'retained']) {
    const slide = await inspectPage(id)
    assert.deepEqual(slide.templateSource, native)
    assert.equal(slide.slotFills, undefined)
    assert.equal(slide.keepShapeIds, undefined)
  }
  const exportDeck = () => call({ action: 'export', deckId, format: 'pptx' })
  await assert.rejects(exportDeck, /upsert_slide.*filled.*retained/)
  await call({ action: 'upsert_slide', deckId, slide: { id: 'filled', notes: '调整备注。' } })
  assert.deepEqual(await needsReview(), ['filled', 'retained'])
  await call({ action: 'upsert_slide', deckId, slide: { id: 'filled', title: '重排后的实验时长', bullets: ['本轮实验持续七天。'] } })
  assert.deepEqual(await needsReview(), ['retained'])
  await assert.rejects(exportDeck, /upsert_slide.*retained/)
  await call({ action: 'upsert_slide', deckId, slide: { id: 'retained', title: '重排后的对照安排', bullets: ['下一轮设置两个对照组。'] } })
  assert.deepEqual(await needsReview(), [])
  const output = await exportDeck()
  assert.equal(output.validation.ok, true)
  const parts = unzipSync(await readFile(output.filePath))
  const first = strFromU8(parts['ppt/slides/slide1.xml'])
  const second = strFromU8(parts['ppt/slides/slide2.xml'])
  assert.match(first, /重排后的实验时长/)
  assert.match(second, /重排后的对照安排/)
  assert.doesNotMatch(first, /填在原稿文字槽的结论/)
  assert.doesNotMatch(second, /School Crest/)
})
