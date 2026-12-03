import assert from 'node:assert/strict'
import test from 'node:test'
import { compileDeckToPptx, validatePptxPackage } from '../src/slides-pptx-compiler.js'
import { analyzeTemplatePackage, inspectTemplateSource } from '../src/slides-template.js'
import { renderSlideToSvg, resolveSlideTemplateLayout } from '../src/slides-template-preview.js'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { buildMultiThemeFixture, buildSlideCloneFixture } from './fixtures/slides-fixtures.js'

test('新原稿待选版页面先显示普通底色，原有稿件继续按旧版角色还原', () => {
  const bytes = buildSlideCloneFixture({ bannerColors: ['BB4400', '2266FF'] })
  const profile = analyzeTemplatePackage(bytes)
  const slide = { id: 's', role: 'content', title: '已有正文', body: '测试记录' }
  const current = { sourceId: 'current', slides: [slide] }
  const svg = renderSlideToSvg(current, slide, { profile })
  assert.match(svg, /已有正文/)
  assert.match(svg, /测试记录/)
  assert.doesNotMatch(svg, /#2266FF/)
  assert.throws(() => compileDeckToPptx(current, { templateBytes: bytes, profile }), /待选版/)
  assert.match(renderSlideToSvg({ templateId: 'legacy', slides: [slide] }, slide, { profile }), /#2266FF/)
})

test('指定原稿页码优先于页面角色，并在预览及导出中沿用原稿顺序、装饰及文本槽', () => {
  const source = unzipSync(buildSlideCloneFixture({ bannerColors: ['AA2200', '00BB55', '0055CC'] }))
  const pres = 'ppt/presentation.xml'
  source[pres] = strToU8(strFromU8(source[pres]).replace('r:id="rId2"/><p:sldId id="257" r:id="rId3"', 'r:id="rId3"/><p:sldId id="257" r:id="rId2"'))
  const bytes = zipSync(source)
  const profile = analyzeTemplatePackage(bytes)
  const slide = { id: 'target', role: 'ending', title: '导航标题', templateSource: { slideIndex: 1 }, slotFills: { 30: '结果一\n结果二', 31: '答辩标题' } }
  const deck = { slides: [slide] }
  const selected = resolveSlideTemplateLayout(deck, slide, profile)
  assert.equal(selected.sampleSlidePath, 'ppt/slides/slide2.xml')
  const svg = renderSlideToSvg(deck, slide, { profile })
  assert.match(svg, /#00BB55/)
  assert.match(svg, /结果一/)
  assert.match(svg, /答辩标题/)
  assert.doesNotMatch(svg, /导航标题|Q &amp; A/)
  const out = compileDeckToPptx(deck, { templateBytes: bytes, profile })
  assert.deepEqual(validatePptxPackage(out).errors, [])
  const xml = strFromU8(unzipSync(out)['ppt/slides/slide1.xml'])
  assert.match(xml, /srgbClr val="00BB55"/)
  assert.match(xml, /name="Sample Body Box"/)
  assert.match(xml, /<a:rPr sz="1800">[\s\S]*?<a:t>结果一<\/a:t>/)
  assert.match(xml, /<a:t>结果二<\/a:t>/)
  assert.match(xml, /答辩标题/)
  assert.doesNotMatch(xml, /示例正文|原样页标题|导航标题|Q &amp; A/)
})

test('同一个 layout 可明确绑定原生版式，也可克隆含独立底色的原稿页', () => {
  const bytes = buildMultiThemeFixture()
  const profile = analyzeTemplatePackage(bytes)
  const path = 'ppt/slideLayouts/slideLayout3.xml'
  const sample = { id: 'sample', title: '案例', templateSource: { slideIndex: 2 } }
  const native = { id: 'native', title: '结果', layout: 'bullets-visual', bullets: ['观测'], templateSource: { layoutPath: path } }
  const deck = { slides: [sample, native] }
  const layout = resolveSlideTemplateLayout(deck, native, profile)
  assert.equal(layout.cloneSample, false)
  assert.equal(layout.sampleSlidePath, '')
  assert.equal(resolveSlideTemplateLayout(deck, sample, profile).sampleSlidePath, 'ppt/slides/slide3.xml')
  const nativeSvg = renderSlideToSvg(deck, native, { profile })
  const sampleSvg = renderSlideToSvg(deck, sample, { profile })
  assert.match(nativeSvg, /观测/)
  assert.match(sampleSvg, /#E6F5DF/)
  const out = unzipSync(compileDeckToPptx(deck, { templateBytes: bytes, profile }))
  assert.match(strFromU8(out['ppt/slides/slide1.xml']), /<p:bg>/)
  const nativeXml = strFromU8(out['ppt/slides/slide2.xml'])
  assert.doesNotMatch(nativeXml, /<p:bg>/)
  assert.match(nativeXml, /<p:ph type="(?:obj|body)" idx="1"/)
  assert.match(nativeXml, /<a:t>观测<\/a:t>/)
  for (const index of [1, 2]) assert.match(strFromU8(out[`ppt/slides/_rels/slide${index}.xml.rels`]), /Target="\.\.\/slideLayouts\/slideLayout3.xml"/)
})

test('显式保留原稿组合与裁切图片，填词遵循原有叠放顺序，未选中的对象不会出现在预览或导出中', () => {
  const files = unzipSync(buildSlideCloneFixture())
  const path = 'ppt/slides/slide1.xml'
  const xml = strFromU8(files[path])
  const sidebar = xml.match(/<p:sp><p:nvSpPr><p:cNvPr id="21"[\s\S]*?<\/p:sp>/)[0]
  const group = '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="40" name="Frame group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
  files[path] = strToU8(xml.replace(sidebar, group + sidebar.replace('id="21"', 'id="210"') + '</p:grpSp>')
    .replace('<a:stretch>', '<a:srcRect l="25000" r="25000"/><a:stretch>'))
  const bytes = zipSync(files)
  const profile = analyzeTemplatePackage(bytes)
  const details = inspectTemplateSource(bytes, { kind: 'slides', startIndex: 1, pageSize: 1, detail: true }).slides[0]
  assert.deepEqual(details.keepableShapeIds, ['31', '20', '40', '22', '30'])
  assert.equal(details.shapes.find(s => s.shapeId === '210').keepable, false)

  const slide = {
    id: 'design', templateSource: { slideIndex: 1 }, keepShapeIds: [22, '40', 31],
    slotFills: { 31: '覆盖原稿标题', 30: '覆盖原稿正文' },
    elements: [{ kind: 'text', text: '新增证据', x: 300, y: 320, w: 240, h: 80 }],
  }
  const deck = { slides: [slide] }
  const options = { profile, mediaUrlByPath: { 'ppt/media/logo.png': 'data:image/png;base64,TEST' } }
  const svg = renderSlideToSvg(deck, slide, options)
  const layerOrder = ['覆盖原稿标题', 'fill="#EFF4F8"', 'viewBox="0.25 0 0.5 1"', 'base64,TEST', '覆盖原稿正文', '新增证据']
  assert.ok(layerOrder.every((item, i) => svg.indexOf(item) > (i ? svg.indexOf(layerOrder[i-1]) : -1)))
  assert.doesNotMatch(svg, /原样页标题|示例正文内容|fill="#14365D"/)
  const out = compileDeckToPptx(deck, { templateBytes: bytes, profile })
  assert.deepEqual(validatePptxPackage(out).errors, [])
  const outputXml = strFromU8(unzipSync(out)[path])
  assert.match(outputXml, /覆盖原稿标题[\s\S]+Frame group[\s\S]+School Crest[\s\S]+srcRect l="25000" r="25000"[\s\S]+覆盖原稿正文[\s\S]+新增证据/)
  assert.doesNotMatch(outputXml, /Top Nav Bar|原样页标题|示例正文内容/)
  const ids = [...outputXml.matchAll(/<p:cNvPr id="(\d+)"/g)].map(match => Number(match[1]))
  assert.equal(ids.length, new Set(ids).size)
  assert.ok(ids.at(-1) > 210)

  const empty = { ...slide, keepShapeIds: [] }
  assert.doesNotMatch(renderSlideToSvg(deck, empty, options), /base64,TEST|fill="#EFF4F8"|fill="#14365D"/)
  assert.match(renderSlideToSvg(deck, empty, options), /覆盖原稿正文/)
  for (const invalid of [[210], [999], [true], [{}], '22']) {
    assert.throws(() => renderSlideToSvg(deck, { ...slide, keepShapeIds: invalid }, options), /keepShapeIds/)
  }
})

test('显式选择或槽位无效时预览和导出均报错，不轮换到另一页', () => {
  const bytes = buildSlideCloneFixture()
  const profile = analyzeTemplatePackage(bytes)
  for (const fields of [
    { templateSource: {} },
    { templateSource: { slideIndex: 0 } },
    { templateSource: { slideIndex: 99 } },
    { templateSource: { slideIndex: '1' } },
    { templateSource: { slideIndex: 1, layoutPath: 'ppt/slideLayouts/slideLayout1.xml' } },
    { templateSource: { layoutPath: 'ppt/slideLayouts/slideLayout777.xml' } },
    { templateSource: { slideIndex: 1 }, slotFills: { 999: '不应忽略' } },
    { templateSource: { layoutPath: 'ppt/slideLayouts/slideLayout1.xml' }, slotFills: { 10: '不应忽略' } },
    { templateSource: { layoutPath: 'ppt/slideLayouts/slideLayout1.xml' }, keepShapeIds: [] },
    { templateSource: { slideIndex: 1 }, keepShapeIds: ['unknown'] },
    { keepShapeIds: [] }, { slotFills: { 30: '不应忽略' } },
  ]) {
    const slide = { id: 'invalid', ...fields }
    const deck = { slides: [slide] }
    assert.throws(() => renderSlideToSvg(deck, slide, { profile }), /原稿|templateSource|layoutPath|slotFills/)
    assert.throws(() => compileDeckToPptx(deck, { templateBytes: bytes, profile }), /原稿|templateSource|layoutPath|slotFills/)
  }
  const deck = { slides: [{ id: 'valid', templateSource: { slideIndex: 1 } }] }
  assert.throws(() => compileDeckToPptx(deck, { profile }), /模板原文件/)
  const files = unzipSync(bytes)
  delete files['ppt/slides/slide1.xml']
  assert.throws(() => compileDeckToPptx(deck, { profile, templateBytes: zipSync(files) }), /模板原文件/)
})
