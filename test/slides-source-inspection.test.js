import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { strFromU8, strToU8, unzipSync, zipSync } from '../src/slides-ooxml.js'
import { analyzeTemplatePackage, inspectTemplateSource } from '../src/slides-template.js'
import { SlidesStore } from '../src/slides-store.js'
import { buildLayoutNativeFixture, buildMultiThemeFixture } from './fixtures/slides-fixtures.js'

test('原稿目录遵循声明顺序，分页可达第 83 页，并与供导出选择的原生版式对应', () => {
  const files = unzipSync(buildMultiThemeFixture())
  const order = Array.from({ length: 83 }, (_, i) => 250 - 2 * i)
  const slide = strFromU8(files['ppt/slides/slide1.xml'])
  const layoutRels = files['ppt/slides/_rels/slide3.xml.rels']
  for (const n of order) {
    files[`ppt/slides/slide${n}.xml`] = strToU8(slide.replace('单击此处添加标题', `原文 ${n}`))
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = layoutRels
  }
  const firstPresentation = strFromU8(files['ppt/presentation.xml'])
  files['ppt/presentation.xml'] = strToU8(firstPresentation.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/,
    `<p:sldIdLst>${order.map(n => `<p:sldId id="${1000 + n}" r:id="page${n}"/>`).join('')}</p:sldIdLst>`))
  const extraRels = order.map(n =>
    `<Relationship Id="page${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`
  ).join('')
  files['ppt/_rels/presentation.xml.rels'] = strToU8(strFromU8(files['ppt/_rels/presentation.xml.rels'])
    .replace('</Relationships>', extraRels + '</Relationships>'))

  const bytes = zipSync(files)
  const result = inspectTemplateSource(bytes, { kind: 'slides', startIndex: 82, pageSize: 9 })
  assert.deepEqual([result.masterCount, result.layoutCount, result.slideCount], [2, 4, 83])
  assert.deepEqual(result.slides.map(s => [s.index, s.path, s.textPreview]), [
    [82, 'ppt/slides/slide88.xml', '原文 88'], [83, 'ppt/slides/slide86.xml', '原文 86'],
  ])
  const last = result.slides[1]
  assert.equal(last.partId, '1086')
  assert.equal(last.relationshipId, 'page86')
  assert.equal(last.layoutRelationshipId, 'rId1')
  assert.equal(last.layoutIndex, 4)
  assert.equal(last.masterIndex, 2)
  assert.equal(last.shapes, undefined)
  assert.deepEqual(inspectTemplateSource(bytes, { kind: 'slides', startIndex: 84 }).slides, [])
  const catalog = inspectTemplateSource(bytes, { slideIndices: [] })
  assert.deepEqual(catalog.masters[0].layoutIndices, [1, 2, 3])
  assert.equal(catalog.layouts[3].masterPath, last.masterPath)
  const profile = analyzeTemplatePackage(bytes)
  assert.deepEqual(profile.nativeLayouts.map(l => l.layoutPath), catalog.layouts.map(l => l.path))
  assert.ok(profile.nativeLayouts.every(l => !l.sampleSlidePath))
  assert.equal(profile.sampleSlides[82].path, last.path)
})

test('源页详情保留正文、域、表格与组内文字，区分可填顶层对象及继承的背景图', () => {
  const files = unzipSync(buildLayoutNativeFixture().bytes)
  const slidePath = 'ppt/slides/slide1.xml'
  const masterPath = 'ppt/slideMasters/slideMaster1.xml'
  const edit = (path, transform) => { files[path] = strToU8(transform(strFromU8(files[path]))) }
  const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="8" name="组合"/></p:nvGrpSpPr><p:grpSpPr/>
    <p:sp><p:nvSpPr><p:cNvPr id="9" name="题注"/></p:nvSpPr><p:spPr/>
    <p:txBody><a:p><a:r><a:t>原始题注</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp>`
  const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="11" name="实际表格"/></p:nvGraphicFramePr>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
    <a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>单元格值</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>
    </a:graphicData></a:graphic></p:graphicFrame>`
  edit(slidePath, xml => xml.replace('</a:r></a:p>', '</a:r><a:br/><a:fld type="slidenum"><a:t>42</a:t></a:fld></a:p>')
    .replace('</p:spTree>', group + table + '</p:spTree>'))
  edit(masterPath, xml => xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/,
    '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rId4"/></a:blipFill></p:bgPr></p:bg>'))
  const bytes = zipSync(files)
  const [slide] = inspectTemplateSource(bytes, { kind: 'slides', detail: true }).slides
  assert.equal(slide.text, '单击此处添加标题\n42\n原始题注\n单元格值')
  assert.deepEqual(slide.fillableShapeIds, ['2'])
  assert.deepEqual(slide.shapes[0].placeholder, { type: 'title', idx: '0' })
  const groupChild = slide.shapes.find(sh => sh.shapeId === '9')
  assert.equal(groupChild.parentGroupId, '8')
  assert.equal(groupChild.fillable, false)
  assert.equal(slide.shapes.at(-1).graphicType, 'table')
  assert.deepEqual(slide.background, { kind: 'blipFill', sourcePath: masterPath, imagePaths: ['ppt/media/image1.png'] })
  assert.equal(slide.hasBackgroundImage, true)
  const sample = analyzeTemplatePackage(bytes).sampleSlides[0]
  assert.deepEqual(sample.textSlots.map(s => s.shapeId), slide.fillableShapeIds)
  assert.ok(sample.textSlots[0].box.w > 0)
  assert.equal(sample.textSlots[0].style.align, 'center')
})

test('零样页模板保留原生目录，无页面的目录与超范围按项选择有明确结果', () => {
  const bytes = buildMultiThemeFixture({ slideOrder: [] })
  const source = inspectTemplateSource(bytes)
  assert.equal(source.slideCount, 0)
  assert.equal(source.masterCount, 2)
  assert.equal(source.layoutCount, 4)
  assert.deepEqual(source.slides, [])
  assert.throws(() => inspectTemplateSource(bytes, { slideIndices: [1] }), /超出范围/)
})

async function testStore(t) {
  const home = await mkdtemp(join(tmpdir(), 'jadense-slide-source-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  return new SlidesStore(home)
}

test('原件只保存在指定稿内，重复附加幂等，无效原件不发布文稿', async t => {
  const store = await testStore(t)
  const { bytes, bannerPng } = buildLayoutNativeFixture()
  const source = { bytes, filename: '学校.pptx' }
  await assert.rejects(store.createDeck({ source: { bytes: Buffer.from('无效原件') } }), /无法解包/)
  await assert.rejects(store.createDeck({ source, validateSource: () => { throw new Error('所选页无效') } }), /所选页无效/)
  assert.deepEqual(await store.listDecks(), [])
  const deck = await store.createDeck({ source })
  const otherDeck = await store.createDeck()
  assert.ok(deck.sourceId)
  assert.equal(otherDeck.sourceId, '')
  assert.deepEqual(await store.readDeckSourceBytes(deck.id, deck.sourceId), Buffer.from(bytes))
  assert.equal(await store.getDeckSourceProfile(otherDeck.id, deck.sourceId), null)
  const first = await store.getDeckSourceProfile(deck.id, deck.sourceId)
  const rejectMapping = () => { throw new Error('页面映射无效') }
  await assert.rejects(store.attachDeckSource(otherDeck.id, bytes, {}, rejectMapping), /页面映射无效/)
  await assert.rejects(store.attachDeckSource(deck.id, bytes, {}, rejectMapping), /页面映射无效/)
  assert.equal(await store.readDeckSourceBytes(otherDeck.id, deck.sourceId), null)
  assert.deepEqual(await readdir(store.deckDir(otherDeck.id)), ['deck.json'])
  const second = await store.attachDeckSource(deck.id, bytes, { filename: '副本.pptx' })
  assert.equal(second.templateId, first.templateId)
  assert.equal(second.analyzedAt, first.analyzedAt)
  const media = await store.readDeckSourceMediaMap(deck.id, deck.sourceId)
  assert.equal(media['ppt/media/image1.png'], `data:image/png;base64,${Buffer.from(bannerPng).toString('base64')}`)
  assert.deepEqual(await readdir(store.root), ['decks'])
})

test('并发替换按稿校验版本，只有成功方写入原件和对应页映射', async t => {
  const store = await testStore(t)
  const other = new SlidesStore(dirname(dirname(store.root)))
  const deck = await store.createDeck({ slides: [{ id: 's-1' }] })
  const replacements = [buildLayoutNativeFixture().bytes, buildMultiThemeFixture()]
  const replace = async (writer, bytes) => {
    const snapshot = structuredClone(deck)
    return writer.saveDeck(snapshot, {
      expectedRevision: deck.deckRevision,
      source: { bytes },
      validateSource: profile => {
        snapshot.slides[0].templateSource = { slideIndex: profile.sampleSlideCount }
      },
    })
  }
  const results = await Promise.allSettled([replace(store, replacements[0]), replace(other, replacements[1])])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  const conflict = results.find(r => r.status === 'rejected')
  assert.equal(conflict.reason.code, 'SLIDES_REVISION_CONFLICT')
  const saved = await store.getDeck(deck.id)
  assert.equal(saved.deckRevision, deck.deckRevision + 1)
  const profile = await store.getDeckSourceProfile(deck.id, saved.sourceId)
  assert.deepEqual(saved.slides[0].templateSource, { slideIndex: profile.sampleSlideCount })
  assert.deepEqual(await readdir(join(store.deckDir(deck.id), 'sources')), [saved.sourceId])
})

test('旧稿仅可读取自身历史绑定原件，读取时保留历史目录的原件与解析记录', async t => {
  const store = await testStore(t)
  const deck = await store.createDeck()
  const otherDeck = await store.createDeck()
  const { bytes } = buildLayoutNativeFixture()
  const old = analyzeTemplatePackage(bytes)
  const dir = join(store.root, 'templates', old.templateId)
  await mkdir(dir, { recursive: true })
  const legacyJson = JSON.stringify({ ...old, nativeLayouts: undefined, profileVersion: 1, sourceFile: 'template.pptx' })
  await writeFile(join(dir, 'template.pptx'), bytes)
  await writeFile(join(dir, 'profile.json'), legacyJson)
  const { sourceId, ...legacyDeck } = deck
  await writeFile(join(store.deckDir(deck.id), 'deck.json'), JSON.stringify({ ...legacyDeck, templateId: old.templateId }))
  const current = await store.getDeckSourceProfile(deck.id, old.templateId)
  assert.equal(current.nativeLayouts.length, old.layoutCount)
  assert.deepEqual(await store.readDeckSourceBytes(deck.id, old.templateId), Buffer.from(bytes))
  assert.equal(await store.readDeckSourceBytes(otherDeck.id, old.templateId), null)
  assert.equal(await readFile(join(dir, 'profile.json'), 'utf8'), legacyJson)
})
