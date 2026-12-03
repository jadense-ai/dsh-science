// 验证原生可编辑 .pptx 编译器（layout-native 模板无损装配、slide-clone 外壳克隆、theme-shell 从零生成）、
// 11 项 OOXML 安全自检（正向通过与负向故障拦截）、离线多页 .pdf 导出。
import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { createSolidPng } from '../src/plotfig-pixels.js'
import { buildMultiPagePdfFromPngs } from '../src/slides-pdf-export.js'
import { compileDeckToPptx, validatePptxPackage } from '../src/slides-pptx-compiler.js'
import { analyzeTemplatePackage, createThemeShellProfile } from '../src/slides-template.js'
import { renderSlideToSvg } from '../src/slides-template-preview.js'
import { buildChineseMasterOnlyFixture, buildLayoutNativeFixture, buildMultiThemeFixture, buildSlideCloneFixture } from './fixtures/slides-fixtures.js'

test('layout-native 模板无损导出 .pptx：100% 字节保真母版与媒体、.potx 类型改写、真实标题占位符、内嵌 .xlsx 图表与离线 OMML', () => {
  const { bytes: tplBytes, bannerPng, watermarkPng } = buildLayoutNativeFixture({ potx: true })
  const profile = analyzeTemplatePackage(tplBytes, { filename: 'HUST-WNLO.potx', name: 'HUST-WNLO' })

  const plotPng = createSolidPng(640, 320, [11, 110, 91, 255]) // 2:1 宽幅实验图
  const deck = {
    id: 'deck-hust-1',
    title: '二维异质结片上激光器研究',
    scenario: 'defense',
    durationMin: 15,
    slides: [
      {
        id: 's-cover',
        role: 'cover',
        layout: 'cover',
        title: '二维异质结片上微腔激光器',
        subtitle: '华中科技大学 · 武汉光电国家研究中心学位答辩',
        meta: ['答辩人：张研', '2026-12'],
      },
      {
        id: 's-res',
        layout: 'ablation-matrix',
        title: '界面钝化使室温激射阈值降低 42.5%',
        table: {
          headers: ['方案', '阈值 (kW/cm²)', 'Q 值'],
          rows: [
            ['未钝化基线', '18.4', '2100'],
            ['hBN 封装（本文）', { text: '10.6', highlight: true }, { text: '4850', highlight: true }],
          ],
          style: 'three-line',
        },
        chart: {
          title: '不同封装方案阈值对比',
          chartType: 'col',
          categories: ['基线', 'Al2O3', 'hBN (本文)'],
          series: [{ name: '阈值', values: [18.4, 14.1, 10.6] }],
        },
        footerCitation: 'Zhang et al., Nat. Photonics 2026, p.4',
        notes: '本页重点对比三种封装策略，强调 hBN 界面钝化后阈值下降至 10.6 kW/cm²。',
        citations: [{ paperId: 'p-1', label: 'Zhang 2026', page: 4, citeUrl: 'jadense-cite://p-1/b-12?p=4' }],
      },
      {
        id: 's-eq',
        layout: 'equation-derivation',
        title: 'Purcell 因子决定自发辐射增强与激射阈值下限',
        formula: { latex: String.raw`F_P = \frac{3}{4\pi^2} \left(\frac{\lambda_c}{n}\right)^3 \frac{Q}{V_{\mathrm{eff}}}`, fontSizePt: 24 },
        bullets: ['Q/V_eff 提升 2.3 倍直接降低泵浦阈值', '化学钝化过程：\\ce{H2O + O2 -> H2O2}'],
      },
      {
        id: 's-fig',
        layout: 'figure-left-notes-right',
        title: '实验原图保持 2:1 零拉伸等比内嵌',
        image: { assetId: 'fig001', caption: '时间分辨 PL 光谱' },
        bullets: ['载流子寿命由 120 ps 延长至 410 ps'],
      },
      {
        id: 's-end',
        role: 'ending',
        layout: 'conclusions-qa',
        title: '核心结论与 Q&A',
        bullets: ['室温连续激射阈值 10.6 kW/cm²', '微腔品质因子 Q = 4850', '提供片上低功耗光源新路径'],
      },
      {
        id: 's-app',
        role: 'appendix',
        layout: 'appendix-backup',
        title: '备用页：测试光路与误差分析',
        bullets: ['三组重复样本标准差 < 3.2%'],
        backLinkSlideId: 's-end',
      },
    ],
  }

  const pptx = compileDeckToPptx(deck, {
    templateBytes: tplBytes,
    profile,
    assetsById: {
      fig001: { bytes: plotPng, filename: 'pl.png', mime: 'image/png', width: 640, height: 320 },
    },
  })

  const qa = validatePptxPackage(pptx)
  assert.equal(qa.ok, true, `导出的 layout-native .pptx 必须通过 OOXML 安全校验: ${qa.errors.join('; ')}`)
  assert.equal(qa.stats.slideCount, 6)
  assert.equal(qa.stats.chartCount, 1)
  assert.equal(qa.stats.ommlSlideCount, 1)

  const outFiles = unzipSync(pptx)
  const tplFiles = unzipSync(tplBytes)

  // 1. 原始模板母版、版式、主题与媒体字节 100% 保持原样
  assert.deepEqual(outFiles['ppt/slideMasters/slideMaster1.xml'], tplFiles['ppt/slideMasters/slideMaster1.xml'])
  assert.deepEqual(outFiles['ppt/slideLayouts/slideLayout2.xml'], tplFiles['ppt/slideLayouts/slideLayout2.xml'])
  assert.deepEqual(outFiles['ppt/theme/theme1.xml'], tplFiles['ppt/theme/theme1.xml'])
  assert.deepEqual(Buffer.from(outFiles['ppt/media/image1.png']), Buffer.from(bannerPng))
  assert.deepEqual(Buffer.from(outFiles['ppt/media/image2.png']), Buffer.from(watermarkPng))

  // 2. .potx Content-Type 已转为标准 .pptx
  const ctXml = strFromU8(outFiles['[Content_Types].xml'])
  assert.match(ctXml, /presentationml\.presentation\.main\+xml/)
  assert.doesNotMatch(ctXml, /presentationml\.template\.main\+xml/)

  // 3. 正文页使用模板真实标题占位符并写入 <a:ea>
  const slide2Xml = strFromU8(outFiles['ppt/slides/slide2.xml'])
  assert.match(slide2Xml, /<p:ph type="title"/)
  assert.match(slide2Xml, /<a:ea typeface=/)

  // 4. 图表关联合法可解压内嵌 .xlsx 工作簿
  const xlsxEntry = outFiles['ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx']
  assert.ok(xlsxEntry, '原生图表必须内嵌真实 .xlsx 数据工作簿')
  const xlsxFiles = unzipSync(xlsxEntry)
  assert.ok(xlsxFiles['xl/worksheets/sheet1.xml'])
  assert.match(strFromU8(xlsxFiles['xl/sharedStrings.xml']), /hBN/)

  // 5. 公式页含 <mc:AlternateContent> 与原生 <m:oMathPara>
  const slide3Xml = strFromU8(outFiles['ppt/slides/slide3.xml'])
  assert.match(slide3Xml, /<mc:AlternateContent/)
  assert.match(slide3Xml, /<m:oMathPara/)

  // 6. 实验图纵横比误差 < 1%
  const slide4Xml = strFromU8(outFiles['ppt/slides/slide4.xml'])
  const picMatch = slide4Xml.match(/<p:pic>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"/)
  assert.ok(picMatch)
  const exportedAr = Number(picMatch[1]) / Number(picMatch[2])
  assert.ok(Math.abs(exportedAr - 2.0) / 2.0 < 0.01, `2:1 实验图导出比例 ${exportedAr} 误差须 < 1%`)

  // 7. 演讲备注携带 jadense-cite:// 且 Appendix 含双向回跳动作
  const notes2 = strFromU8(outFiles['ppt/notesSlides/notesSlide2.xml'])
  assert.match(notes2, /jadense-cite:\/\/p-1\/b-12\?p=4/)
  const slide6Xml = strFromU8(outFiles['ppt/slides/slide6.xml'])
  assert.match(slide6Xml, /ppaction:\/\/hlinksldjump/)
})

test('slide-clone 页面层装饰型模板导出：保留原锁定外壳 shapeId 并彻底清理旧样例页与孤立关系', () => {
  const colors = ['9E4311', '1B52AC', '31854E']
  const tplBytes = buildSlideCloneFixture({ bannerColors: colors })
  const profile = analyzeTemplatePackage(tplBytes, { filename: 'college-nav.pptx' })
  assert.equal(profile.mode, 'slide-clone')

  const deck = {
    id: 'deck-clone-1',
    title: '页面层装饰模板验证',
    slides: [
      { id: 's1', role: 'cover', layout: 'cover', title: '开题报告：智能显微成像' },
      { id: 's2', layout: 'bullets-visual', title: '单帧相位恢复加速 5.2 倍', bullets: ['保留顶部导航栏与左侧目录条', '正文内容严格落于右侧安全区'] },
      { id: 's2b', layout: 'bullets-visual', title: '不同波段测量结果', bullets: ['对比采集波段'] },
      { id: 's2c', layout: 'bullets-visual', title: '测量精度', bullets: ['对比重复测量结果'] },
      { id: 's3', role: 'ending', layout: 'conclusions-qa', title: '阶段结论与答辩 Q&A', bullets: ['成像帧率 60 FPS', '重建 PSNR 38.4 dB'] },
    ],
  }

  const pptx = compileDeckToPptx(deck, { templateBytes: tplBytes, profile })
  const qa = validatePptxPackage(pptx)
  assert.equal(qa.ok, true, `slide-clone 导出校验应通过: ${qa.errors.join('; ')}`)

  const outFiles = unzipSync(pptx)
  for (const [i, color] of [colors[0], colors[1], colors[2], colors[1]].entries()) {
    const svg = renderSlideToSvg(deck, deck.slides[i], { profile })
    assert.ok(svg.includes(`fill="#${color}"`), `第 ${i + 1} 页预览应使用横幅颜色 ${color}`)
    const xml = strFromU8(outFiles[`ppt/slides/slide${i + 1}.xml`])
    assert.doesNotMatch(xml, /原样页标题/)
    assert.ok(xml.includes(`<a:srgbClr val="${color}"/>`), `第 ${i + 1} 页 PPTX 应使用同样的横幅`)
  }
  const slide2Xml = strFromU8(outFiles['ppt/slides/slide2.xml'])
  assert.match(slide2Xml, /name="Top Nav Bar"/, '必须原样保留顶部导航栏外壳')
  assert.match(slide2Xml, /name="Left Sidebar Chrome"/, '必须原样保留左侧边栏外壳')
  assert.match(slide2Xml, /name="School Crest"/, '必须原样保留页面层校徽图片')
  assert.doesNotMatch(slide2Xml, /示例正文内容/, '旧示例正文形状必须已被清理')
})

test('多主题 PPTX 导出按每一页的实际版式关联母版，并保留原生版式上的样本页背景', () => {
  const templateBytes = buildMultiThemeFixture()
  const profile = analyzeTemplatePackage(templateBytes)
  const deck = { slides: [
    { id: 'cover', layout: 'cover', title: '封面' },
    { id: 'a', layout: 'bullets-visual', title: '结果 A', bullets: ['结论一'] },
    { id: 'section', layout: 'section-divider', title: '第二章' },
    { id: 'b', layout: 'bullets-visual', title: '结果 B', bullets: ['结论二'] },
    { id: 'c', layout: 'bullets-visual', title: '结果 C', bullets: ['结论三'] },
  ] }
  const pptx = compileDeckToPptx(deck, { profile, templateBytes })
  const qa = validatePptxPackage(pptx)
  assert.ok(qa.ok, qa.errors.join('\n'))
  const files = unzipSync(pptx)
  for (const [i, layout] of [1, 3, 4, 2, 3].entries()) {
    const rels = strFromU8(files[`ppt/slides/_rels/slide${i + 1}.xml.rels`])
    assert.ok(rels.includes(`Target="../slideLayouts/slideLayout${layout}.xml"`), `第 ${i + 1} 页应引用版式 ${layout}`)
    const xml = strFromU8(files[`ppt/slides/slide${i + 1}.xml`])
    if (layout === 3) {
      assert.match(xml, /<p:bg>[\s\S]*?<a:schemeClr val="lt2"\/>[\s\S]*?<\/p:bg>/)
      assert.match(xml, /<a:latin typeface="Georgia"/)
      assert.match(xml, /<a:latin typeface="Verdana"/)
    } else if (layout === 2) {
      assert.match(xml, /<a:latin typeface="Calibri"/)
      assert.doesNotMatch(xml, /Verdana|<p:bg>[\s\S]*?<a:schemeClr val="lt2"/)
    }
    assert.doesNotMatch(xml, /单击此处添加标题/)
  }
})

test('学校封面与章节页将标题、副标题和汇报信息写入原生占位符', () => {
  const source = unzipSync(buildChineseMasterOnlyFixture())
  const coverPath = 'ppt/slideLayouts/slideLayout5.xml'
  const subtitle = `<p:sp>
    <p:nvSpPr><p:cNvPr id="50" name="副标题"/><p:cNvSpPr/><p:nvPr><p:ph type="subTitle" idx="1"/></p:nvPr></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="1828800" y="3886200"/><a:ext cx="8534400" cy="1752600"/></a:xfrm></p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
  </p:sp>`
  source[coverPath] = strToU8(strFromU8(source[coverPath]).replace('</p:spTree>', subtitle + '</p:spTree>'))
  const templateBytes = zipSync(source)
  const profile = analyzeTemplatePackage(templateBytes)
  const deck = { slides: [
    { layout: 'cover', title: '研究汇报', subtitle: '答辩报告', meta: ['光学组'] },
    { layout: 'section-divider', title: '实验设计', sectionLabel: '第一章', subtitle: '测量方法' },
  ] }
  const files = unzipSync(compileDeckToPptx(deck, { templateBytes, profile }))
  for (const [i, [phType, line1, line2]] of [['subTitle', '答辩报告', '光学组'], ['body', '第一章', '测量方法']].entries()) {
    const xml = strFromU8(files[`ppt/slides/slide${i + 1}.xml`])
    const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)
    assert.equal(shapes.length, 2)
    assert.match(shapes[0], /<p:ph type="title"/)
    assert.ok(shapes[0].includes(`<a:t>${deck.slides[i].title}</a:t>`))
    assert.ok(shapes[1].includes(`<p:ph type="${phType}" idx="1"`))
    for (const line of [line1, line2]) assert.ok(shapes[1].includes(`<a:t>${line}</a:t>`))
  }
})

test('validatePptxPackage 负向检测：精准捕获越界旋转角、关系断链、ns0:Types 与未替换占位词', () => {
  const profile = createThemeShellProfile()
  const deck = {
    id: 'deck-neg',
    title: '校验测试',
    slides: [{ id: 's1', layout: 'bullets-visual', title: '正常页面标题', bullets: ['要点一'] }],
  }
  const goodPptx = compileDeckToPptx(deck, { profile })
  assert.equal(validatePptxPackage(goodPptx).ok, true)

  const files = unzipSync(goodPptx)
  // 故意注入 4 类典型 OOXML 损坏：ns0:Types、越界 rot、占位词残留、断链 .rels
  files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace('<Types ', '<ns0:Types ').replace('</Types>', '</ns0:Types>'))
  files['ppt/slides/slide1.xml'] = strToU8(
    strFromU8(files['ppt/slides/slide1.xml'])
      .replace('<a:xfrm>', '<a:xfrm rot="25000000">')
      .replace('要点一', '单击此处添加文本'),
  )
  files['ppt/slides/_rels/slide1.xml.rels'] = strToU8(
    strFromU8(files['ppt/slides/_rels/slide1.xml.rels']).replace(
      '</Relationships>',
      '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/missing.png"/></Relationships>',
    ),
  )

  const badCheck = validatePptxPackage(zipSync(files))
  assert.equal(badCheck.ok, false)
  assert.ok(badCheck.errors.some(e => e.includes('ns0:Types')))
  assert.ok(badCheck.errors.some(e => e.includes('越界旋转角')))
  assert.ok(badCheck.errors.some(e => e.includes('未替换模板占位词')))
  assert.ok(badCheck.errors.some(e => e.includes('关系断链')))
})

test('纯本地离线多页 .pdf 导出有效', () => {
  const p1 = createSolidPng(320, 180, [255, 255, 255, 255])
  const p2 = createSolidPng(320, 180, [240, 248, 255, 255])
  const pdfBytes = buildMultiPagePdfFromPngs([p1, p2], { title: '科研汇报 PDF' })
  const pdfHead = Buffer.from(pdfBytes).subarray(0, 64).toString('latin1')
  const pdfFull = Buffer.from(pdfBytes).toString('latin1')
  assert.ok(pdfHead.startsWith('%PDF-1.7'))
  assert.match(pdfFull, /\/Count 2\b/)
  assert.match(pdfFull, /%%EOF/)

})
