// 验证高校/机构 .pptx/.potx 模板三模式解析（layout-native、slide-clone、theme-shell）、
// OOXML 字号继承链、Safe Content Rect 安全区计算、Watermark 识别、4:3 传统高校比例、旧 .ppt 拦截及 OKLCH/WCAG/APCA 校色衍生。
import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeTemplatePackage, createThemeShellProfile } from '../src/slides-template.js'
import { buildTemplateBackdropSvg } from '../src/slides-template-preview.js'
import {
  apcaContrast,
  contrastRatio,
  deriveBrandPalette,
  SLIDES_THEMES,
} from '../src/slides-theme.js'
import { buildLayoutNativeFixture, buildSlideCloneFixture } from './fixtures/slides-fixtures.js'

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

test('4 套内置原创双语主题与任意校色 hex 均满足 WCAG >= 4.5 与 APCA 对比度门禁', () => {
  assert.equal(SLIDES_THEMES.length, 4)
  for (const theme of SLIDES_THEMES) {
    assert.ok(contrastRatio(theme.palette.textPrimary, theme.palette.bg) >= 10)
    assert.ok(Math.abs(apcaContrast(theme.palette.textPrimary, theme.palette.bg)) >= 85)
    assert.ok(contrastRatio(theme.palette.accent, theme.palette.bg) >= 4.5)
    const prof = createThemeShellProfile({ themeId: theme.id })
    assert.equal(prof.mode, 'theme-shell')
    assert.ok(prof.roleLayouts.content.safeRect.w > 900)
  }

  const brightYellow = deriveBrandPalette('#FFFF00', { mode: 'light', surface: '#FFFFFF' })
  assert.ok(contrastRatio(brightYellow.accent, '#FFFFFF') >= 4.5, '高亮度刺眼校色应被安全收敛')
  assert.equal(brightYellow.chartSeries.length, 6)
})
