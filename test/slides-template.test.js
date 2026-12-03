// 验证高校/机构 .pptx/.potx 模板三模式解析（layout-native、slide-clone、theme-shell）、
// OOXML 字号继承链、Safe Content Rect 安全区计算、Watermark 识别、4:3 传统高校比例、旧 .ppt 拦截及 OKLCH/WCAG/APCA 校色衍生。
import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeTemplatePackage, createThemeShellProfile } from '../src/slides-template.js'
import { buildTemplateBackdropSvg, renderSlideToSvg } from '../src/slides-template-preview.js'
import {
  apcaContrast,
  contrastRatio,
  deriveBrandPalette,
  getSlideDefaults,
} from '../src/slides-theme.js'
import { buildChineseMasterOnlyFixture, buildLayoutNativeFixture, buildMultiThemeFixture, buildSlideCloneFixture } from './fixtures/slides-fixtures.js'

test('layout-native 标准高校母版解析：识别横幅/水印、继承红字居中标题、精准计算 Safe Content Rect 并生成底图 SVG', () => {
  const { bytes } = buildLayoutNativeFixture()
  const profile = analyzeTemplatePackage(bytes, { filename: 'HUST-WNLO.pptx', name: '华中科技大学·武汉光电国家研究中心' })

  assert.equal(profile.mode, 'layout-native')
  assert.equal(profile.sourceFormat, 'pptx')
  assert.equal(profile.slideSize.aspect, '16:9')
  assert.equal(profile.slideSize.widthPx, 1280)
  assert.equal(profile.slideSize.heightPx, 720)
  assert.equal(profile.theme.colors.accent1, '#004B8D')
  assert.equal(profile.theme.fonts.majorEa, 'SimSun')
  assert.equal(profile.theme.fonts.minorEa, 'Microsoft YaHei')
  assert.equal(profile.roleLayouts.cover.layoutPath, 'ppt/slideLayouts/slideLayout1.xml', '模板只有一张正文样例时，封面仍使用原生封面版式')

  const contentRole = profile.roleLayouts.content
  assert.ok(contentRole.titlePlaceholder)
  assert.equal(contentRole.titlePlaceholder.fontSizePt, 28)
  assert.equal(contentRole.titlePlaceholder.color, '#B31B1B')
  assert.equal(contentRole.titlePlaceholder.align, 'center')

  assert.ok(contentRole.safeRect.y >= 190, `Safe Rect 顶部 ${contentRole.safeRect.y} 应避开横幅与标题`)
  assert.ok(contentRole.safeRect.y + contentRole.safeRect.h <= 670, 'Safe Rect 底部应避开页码占位符')
  assert.equal(contentRole.watermarkRegions.length, 1, '应单独识别右下角半透明水印区而不裁切正文安全区')

  const svg = buildTemplateBackdropSvg(profile, 'content', {
    'ppt/media/image1.png': 'data:image/png;base64,AAA',
    'ppt/media/image2.png': 'data:image/png;base64,BBB',
  }, { showSafeRect: true })
  assert.match(svg, /<svg[^>]+viewBox="0 0 1280 720"/)
  assert.match(svg, /data:image\/png;base64,AAA/)
  assert.match(svg, /stroke="#16CF8C"/)
})

test('slide-clone 页面层装饰型模板解析：准确锁定顶部导航条与左侧边栏，安全区避开左栏', () => {
  const bytes = buildSlideCloneFixture()
  const profile = analyzeTemplatePackage(bytes, { filename: 'college-nav.pptx' })

  assert.equal(profile.mode, 'slide-clone')
  const contentRole = profile.roleLayouts.content
  assert.ok(contentRole.sampleChromeShapeIds.includes('20'), '应锁定顶部导航条 shapeId=20')
  assert.ok(contentRole.sampleChromeShapeIds.includes('21'), '应锁定左侧边栏 shapeId=21')
  assert.ok(contentRole.sampleChromeShapeIds.includes('22'), '应锁定校徽图片 shapeId=22')
  assert.ok(contentRole.safeRect.x >= 200, `Safe Rect 左侧 ${contentRole.safeRect.x} 应避开左侧边栏`)
  assert.ok(contentRole.safeRect.y >= 80, `Safe Rect 顶部 ${contentRole.safeRect.y} 应避开顶部导航条`)
})

test('多母版模板预览按源演示顺序匹配正文版式，保留各页的主题字体、标题颜色和独立背景', () => {
  const profile = analyzeTemplatePackage(buildMultiThemeFixture())
  const deck = { slides: [
    { id: 'cover', layout: 'cover', title: '封面' },
    { id: 'a', layout: 'bullets-visual', title: '结果 A', bullets: ['观察一'] },
    { id: 'section', layout: 'section-divider', title: '方法' },
    { id: 'b', layout: 'bullets-visual', title: '结果 B', bullets: ['观察二'] },
    { id: 'c', layout: 'bullets-visual', title: '结果 C', bullets: ['观察三'] },
  ] }
  const previews = deck.slides.map(slide => renderSlideToSvg(deck, slide, { profile }))
  for (const i of [1, 4]) {
    assert.match(previews[i], /fill="#E6F5DF"/, '正文 A 使用模板第三个文件中的页层背景')
    assert.match(previews[i], /fill="#166534"/, '标题颜色继承第二个母版')
    assert.match(previews[i], /Georgia/)
    assert.match(previews[i], /Verdana/)
  }
  assert.match(previews[3], /fill="#B31B1B"/, '章节页不消耗正文版式')
  assert.match(previews[3], /Times New Roman/)
  assert.match(previews[3], /Calibri/)
  for (const i of [0, 2, 3]) assert.doesNotMatch(previews[i], /#E6F5DF|Verdana/)
})

test('原生正文版式只有一部分附带样例时，后续正文仍可使用另一母版的版式', () => {
  const profile = analyzeTemplatePackage(buildMultiThemeFixture({ slideOrder: [1, 2] }))
  const deck = { slides: [
    { id: 'a', layout: 'bullets-visual', title: '第一张正文' },
    { id: 'b', layout: 'bullets-visual', title: '第二张正文' },
  ] }
  assert.match(renderSlideToSvg(deck, deck.slides[0], { profile }), /Times New Roman/)
  assert.match(renderSlideToSvg(deck, deck.slides[1], { profile }), /Georgia/)

  const blank = analyzeTemplatePackage(buildMultiThemeFixture({ slideOrder: [1, 2], blankGreenLayout: true }))
  const svg = renderSlideToSvg(deck, deck.slides[1], { profile: blank })
  assert.match(svg, /fill="#E6F5DF"/, '带背景的空白版式也可以承载正文')
  assert.match(svg, /Georgia/)
})

test('零样例中文学校模板优先使用带设计的母版，并保留学校封面、章节和多套正文版式', () => {
  const profile = analyzeTemplatePackage(buildChineseMasterOnlyFixture())
  assert.equal(profile.sampleSlideCount, 0)
  assert.equal(profile.mode, 'layout-native')
  const path = n => `ppt/slideLayouts/slideLayout${n}.xml`
  assert.deepEqual(profile.roleLayoutVariants.cover.map(v => v.layoutPath), [path(5)], '学校的“标题幻灯片”没有 type 属性，使用普通 title 占位符')
  assert.deepEqual(profile.roleLayoutVariants.section.map(v => v.layoutPath), [path(6)])
  assert.deepEqual(profile.roleLayoutVariants.content.map(v => v.layoutPath), [path(3), path(7)])
  const deck = { slides: [
    { id: 'cover', layout: 'cover', title: '研究计划' },
    { id: 'body', layout: 'bullets-visual', title: '研究问题' },
    { id: 'section', layout: 'section-divider', title: '方法' },
    { id: 'two', layout: 'bullets-visual', title: '测量与分析' },
  ] }
  const banner = 'data:image/png;base64,iVBORw0KGgo='
  for (const slide of deck.slides) {
    const svg = renderSlideToSvg(deck, slide, { profile, mediaUrlByPath: { 'ppt/media/image1.png': banner } })
    assert.ok(svg.includes(banner), `“${slide.title}”应带学校的横幅图片`)
    assert.match(svg, /Georgia/)
  }
})

test('.potx 模板与 4:3 传统高校比例准确解析，旧版二进制 .ppt 给出清晰转换提示', () => {
  const { bytes } = buildLayoutNativeFixture({ potx: true, aspect: '4:3' })
  const profile = analyzeTemplatePackage(bytes, { filename: 'legacy-4-3.potx' })
  assert.equal(profile.sourceFormat, 'potx')
  assert.equal(profile.slideSize.aspect, '4:3')
  assert.equal(profile.slideSize.widthPx, 960)
  assert.equal(profile.slideSize.heightPx, 720)

  const oleHeader = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
  assert.throws(
    () => analyzeTemplatePackage(oleHeader, { filename: 'old.ppt' }),
    err => err.code === 'SLIDES_LEGACY_PPT_UNSUPPORTED' && /另存为 \.pptx/.test(err.message),
  )
})

test('空白演示以可读的默认样式绘制，并可传入校色', () => {
  for (const brandHex of [null, '#8C1D2C']) {
    const theme = getSlideDefaults(brandHex)
    assert.ok(contrastRatio(theme.palette.textPrimary, theme.palette.bg) >= 10)
    assert.ok(Math.abs(apcaContrast(theme.palette.textPrimary, theme.palette.bg)) >= 85)
    assert.ok(contrastRatio(theme.palette.accent, theme.palette.bg) >= 4.5)
    const prof = createThemeShellProfile({ brandHex })
    assert.equal(prof.templateId, '')
    assert.equal(prof.mode, 'theme-shell')
    assert.ok(prof.roleLayouts.content.safeRect.w > 900)
  }

  const brightYellow = deriveBrandPalette('#FFFF00', { mode: 'light', surface: '#FFFFFF' })
  assert.ok(contrastRatio(brightYellow.accent, '#FFFFFF') >= 4.5, '高亮度刺眼校色应被安全收敛')
  assert.equal(brightYellow.chartSeries.length, 6)
})
