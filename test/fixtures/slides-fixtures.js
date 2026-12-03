// 共享高校/机构 PPTX/POTX 模板夹具构造器（供 slides-template / slides-pptx-compiler / slides-service 测试复用）。
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { createSolidPng } from '../../src/plotfig-pixels.js'
import { CONTENT_TYPES, parseContentTypesXml, serializeContentTypesXml } from '../../src/slides-ooxml.js'

const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'

function relsXml(items) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${items.map(i => `  <Relationship Id="${i.id}" Type="${i.type}" Target="${i.target}"/>`).join('\n')}
</Relationships>`
}

export function buildLayoutNativeFixture({ potx = false, aspect = '16:9' } = {}) {
  const cx = aspect === '4:3' ? 9144000 : 12192000
  const cy = 6858000
  const bannerPng = createSolidPng(1280, 120, [0, 75, 141, 255])
  const watermarkPng = createSolidPng(360, 260, [210, 218, 226, 255])

  const mainType = potx
    ? 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml'
    : 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'

  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="${mainType}"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`

  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="${A_NS}" name="HUST-WNLO">
  <a:themeElements>
    <a:clrScheme name="HUST">
      <a:dk1><a:srgbClr val="1A1A1A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="004B8D"/></a:dk2>
      <a:lt2><a:srgbClr val="F2F5F9"/></a:lt2>
      <a:accent1><a:srgbClr val="004B8D"/></a:accent1>
      <a:accent2><a:srgbClr val="B31B1B"/></a:accent2>
      <a:accent3><a:srgbClr val="4E79A7"/></a:accent3>
      <a:accent4><a:srgbClr val="2E7D32"/></a:accent4>
      <a:accent5><a:srgbClr val="D97706"/></a:accent5>
      <a:accent6><a:srgbClr val="64748B"/></a:accent6>
      <a:hlink><a:srgbClr val="0563C1"/></a:hlink>
      <a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="HUST">
      <a:majorFont><a:latin typeface="Times New Roman"/><a:ea typeface="SimSun"/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface="Microsoft YaHei"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="HUST"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme>
  </a:themeElements>
</a:theme>`

  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="2" name="Top Banner HUST WNLO"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId4"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      </p:pic>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="3" name="WNLO Watermark"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId5"><a:alphaModFix amt="22000"/></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr><a:xfrm><a:off x="${Math.round(cx * 0.62)}" y="${Math.round(cy * 0.56)}"/><a:ext cx="${Math.round(cx * 0.34)}" cy="${Math.round(cy * 0.36)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      </p:pic>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Master Title Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="${Math.round(cx * 0.05)}" y="1143000"/><a:ext cx="${Math.round(cx * 0.90)}" cy="590550"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="2800" b="1"><a:solidFill><a:srgbClr val="B31B1B"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle><a:p/></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="5" name="Slide Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" idx="12"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="${Math.round(cx * 0.88)}" y="${Math.round(cy * 0.93)}"/><a:ext cx="800000" cy="300000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst>
    <p:sldLayoutId id="2147483649" r:id="rId1"/>
    <p:sldLayoutId id="2147483650" r:id="rId2"/>
  </p:sldLayoutIdLst>
  <p:txStyles>
    <p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="2800" b="1"><a:solidFill><a:srgbClr val="B31B1B"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle>
    <p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:srgbClr val="1A1A1A"/></a:solidFill></a:defRPr></a:lvl1pPr></p:bodyStyle>
  </p:txStyles>
</p:sldMaster>`

  const layoutCover = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="title">
  <p:cSld name="Cover Slide">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Cover Title"/><p:cNvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="${Math.round(cx * 0.08)}" y="${Math.round(cy * 0.30)}"/><a:ext cx="${Math.round(cx * 0.84)}" cy="${Math.round(cy * 0.24)}"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sldLayout>`

  const layoutContent = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="obj">
  <p:cSld name="Title and Content">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content Placeholder 2"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="${Math.round(cx * 0.045)}" y="${Math.round(cy * 0.28)}"/><a:ext cx="${Math.round(cx * 0.91)}" cy="${Math.round(cy * 0.63)}"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Slide Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" idx="12"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sldLayout>`

  const sampleSlide1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>单击此处添加标题</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`

  const pres = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>
  <p:sldSz cx="${cx}" cy="${cy}"/>
  <p:notesSz cx="${cy}" cy="${cx}"/>
</p:presentation>`

  return {
    bannerPng,
    watermarkPng,
    bytes: zipSync({
      '[Content_Types].xml': strToU8(ct),
      '_rels/.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', target: 'ppt/presentation.xml' }])),
      'ppt/presentation.xml': strToU8(pres),
      'ppt/_rels/presentation.xml.rels': strToU8(relsXml([
        { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: 'slideMasters/slideMaster1.xml' },
        { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide', target: 'slides/slide1.xml' },
      ])),
      'ppt/theme/theme1.xml': strToU8(theme),
      'ppt/slideMasters/slideMaster1.xml': strToU8(master),
      'ppt/slideMasters/_rels/slideMaster1.xml.rels': strToU8(relsXml([
        { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout1.xml' },
        { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout2.xml' },
        { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: '../theme/theme1.xml' },
        { id: 'rId4', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', target: '../media/image1.png' },
        { id: 'rId5', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', target: '../media/image2.png' },
      ])),
      'ppt/slideLayouts/slideLayout1.xml': strToU8(layoutCover),
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: '../slideMasters/slideMaster1.xml' }])),
      'ppt/slideLayouts/slideLayout2.xml': strToU8(layoutContent),
      'ppt/slideLayouts/_rels/slideLayout2.xml.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: '../slideMasters/slideMaster1.xml' }])),
      'ppt/slides/slide1.xml': strToU8(sampleSlide1),
      'ppt/slides/_rels/slide1.xml.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout2.xml' }])),
      'ppt/media/image1.png': bannerPng,
      'ppt/media/image2.png': watermarkPng,
    }),
  }
}

// 两个母版各有正文版式。演示顺序为封面、绿色正文、章节、蓝色正文，与 slide 文件编号不同。
export function buildMultiThemeFixture({ slideOrder = [1, 3, 4, 2], blankGreenLayout = false } = {}) {
  const files = unzipSync(buildLayoutNativeFixture().bytes)
  const read = path => strFromU8(files[path])
  const write = (path, xml) => { files[path] = strToU8(xml) }
  const relationship = (id, type, target) => ({ id, type: `${R_NS}/${type}`, target })
  const background = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="lt2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'

  write('ppt/theme/theme2.xml', read('ppt/theme/theme1.xml')
    .replaceAll('004B8D', '166534').replaceAll('F2F5F9', 'E6F5DF')
    .replace('Times New Roman', 'Georgia').replace('Calibri', 'Verdana'))
  const master1 = read('ppt/slideMasters/slideMaster1.xml')
  write('ppt/slideMasters/slideMaster1.xml', master1.replace('</p:sldLayoutIdLst>',
    '<p:sldLayoutId id="2147483651" r:id="rId6"/></p:sldLayoutIdLst>'))
  write('ppt/slideMasters/_rels/slideMaster1.xml.rels', read('ppt/slideMasters/_rels/slideMaster1.xml.rels')
    .replace('</Relationships>', `<Relationship Id="rId6" Type="${R_NS}/slideLayout" Target="../slideLayouts/slideLayout4.xml"/></Relationships>`))
  write('ppt/slideMasters/slideMaster2.xml', master1
    .replace(/<p:sldLayoutIdLst>[\s\S]*?<\/p:sldLayoutIdLst>/,
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483671" r:id="rId1"/></p:sldLayoutIdLst>')
    .replaceAll('<a:srgbClr val="B31B1B"/>', '<a:schemeClr val="accent1"/>'))
  write('ppt/slideMasters/_rels/slideMaster2.xml.rels', relsXml([
    relationship('rId1', 'slideLayout', '../slideLayouts/slideLayout3.xml'),
    relationship('rId3', 'theme', '../theme/theme2.xml'),
    relationship('rId4', 'image', '../media/image1.png'),
    relationship('rId5', 'image', '../media/image2.png'),
  ]))
  const contentLayout = read('ppt/slideLayouts/slideLayout2.xml')
  const greenLayout = blankGreenLayout
    ? `<p:sldLayout xmlns:p="${P_NS}" xmlns:a="${A_NS}" type="blank"><p:cSld name="Green">${background}<p:spTree/></p:cSld></p:sldLayout>`
    : contentLayout.replace('Title and Content', 'Green Content')
  write('ppt/slideLayouts/slideLayout3.xml', greenLayout)
  write('ppt/slideLayouts/slideLayout4.xml', contentLayout.replace('Title and Content', 'Section Divider'))
  write('ppt/slideLayouts/_rels/slideLayout3.xml.rels', relsXml([relationship('rId1', 'slideMaster', '../slideMasters/slideMaster2.xml')]))
  files['ppt/slideLayouts/_rels/slideLayout4.xml.rels'] = files['ppt/slideLayouts/_rels/slideLayout2.xml.rels']

  const slide = read('ppt/slides/slide1.xml')
  for (const number of slideOrder) {
    write(`ppt/slides/slide${number}.xml`, number === 3 ? slide.replace('<p:cSld>', `<p:cSld>${background}`) : slide)
    write(`ppt/slides/_rels/slide${number}.xml.rels`, relsXml([
      relationship('rId1', 'slideLayout', `../slideLayouts/slideLayout${number}.xml`),
    ]))
  }
  write('ppt/presentation.xml', read('ppt/presentation.xml')
    .replace('</p:sldMasterIdLst>', '<p:sldMasterId id="2147483670" r:id="rMaster2"/></p:sldMasterIdLst>')
    .replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/,
      `<p:sldIdLst>${slideOrder.map(n => `<p:sldId id="${255 + n}" r:id="rSlide${n}"/>`).join('')}</p:sldIdLst>`))
  write('ppt/_rels/presentation.xml.rels', relsXml([
    relationship('rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'),
    relationship('rMaster2', 'slideMaster', 'slideMasters/slideMaster2.xml'),
    ...slideOrder.map(n => relationship(`rSlide${n}`, 'slide', `slides/slide${n}.xml`)),
  ]))
  const contentTypes = parseContentTypesXml(files['[Content_Types].xml'])
  for (const [part, contentType] of [
    ['theme/theme2.xml', CONTENT_TYPES.theme],
    ['slideMasters/slideMaster2.xml', CONTENT_TYPES.slideMaster],
    ...[3, 4].map(n => [`slideLayouts/slideLayout${n}.xml`, CONTENT_TYPES.slideLayout]),
    ...slideOrder.filter(n => n !== 1).map(n => [`slides/slide${n}.xml`, CONTENT_TYPES.slide]),
  ]) {
    contentTypes.overrides.push({ partName: `/ppt/${part}`, contentType })
  }
  write('[Content_Types].xml', serializeContentTypesXml(contentTypes))
  return zipSync(files)
}

// 模拟 WPS 保存的空模板：两个母版均有同名的中文版式，只有学校母版带横幅和自定义封面。
export function buildChineseMasterOnlyFixture() {
  const files = unzipSync(buildMultiThemeFixture({ slideOrder: [] }))
  const read = path => strFromU8(files[path])
  const write = (path, xml) => { files[path] = strToU8(xml) }
  delete files['ppt/slides/slide1.xml']
  delete files['ppt/slides/_rels/slide1.xml.rels']
  write('ppt/presentation.xml', read('ppt/presentation.xml').replace('<p:sldIdLst></p:sldIdLst>', ''))

  const masterPath = 'ppt/slideMasters/slideMaster1.xml'
  write(masterPath, read(masterPath).replace(/<p:pic>[\s\S]*?<\/p:pic>/g, '')
    .replaceAll('<a:srgbClr val="B31B1B"/>', '<a:schemeClr val="tx1"/>')
    .replace(/<p:bg>[\s\S]*?<\/p:bg>/, '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'))
  const genericRelsPath = 'ppt/slideMasters/_rels/slideMaster1.xml.rels'
  write(genericRelsPath, read(genericRelsPath).replace(/<Relationship [^>]+\/image"[^>]+\/>/g, ''))
  write('ppt/theme/theme1.xml', read('ppt/theme/theme1.xml').replace('name="HUST-WNLO"', 'name="Office 主题"').replaceAll('name="HUST"', 'name="Office"'))
  const master2Path = 'ppt/slideMasters/slideMaster2.xml'
  const schoolMaster = read(master2Path)
  const coverPath = 'ppt/slideLayouts/slideLayout1.xml'
  const contentPath = 'ppt/slideLayouts/slideLayout2.xml'
  const sectionPath = 'ppt/slideLayouts/slideLayout4.xml'
  write(coverPath, read(coverPath).replace('Cover Slide', '标题幻灯片'))
  write(contentPath, read(contentPath).replace('Title and Content', '标题和内容'))
  write(sectionPath, read(sectionPath).replace('Section Divider', '节标题').replace('type="obj"', 'type="secHead"'))
  write('ppt/slideLayouts/slideLayout3.xml', read('ppt/slideLayouts/slideLayout3.xml').replace('Green Content', '标题和内容'))

  const coverPicture = schoolMaster.match(/<p:pic>[\s\S]*?<\/p:pic>/)[0].replace('id="2"', 'id="20"')
  const schoolCover = read(coverPath).replace('type="title">', 'showMasterSp="0">')
    .replace('type="ctrTitle"', 'type="title"')
    .replace('</p:spTree>', `${coverPicture}</p:spTree>`)
  const masterRelsPath = 'ppt/slideMasters/_rels/slideMaster2.xml.rels'
  const contentTypes = parseContentTypesXml(files['[Content_Types].xml'])
  contentTypes.overrides = contentTypes.overrides.filter(item => item.contentType !== CONTENT_TYPES.slide)
  const additions = [[5, schoolCover], [6, read(sectionPath)], [7, read(contentPath).replace('标题和内容', '两栏内容').replace('type="obj"', 'type="twoObj"')]]
  for (const [n, xml] of additions) {
    const path = `ppt/slideLayouts/slideLayout${n}.xml`
    write(path, xml)
    const rels = [{ id: 'rId1', type: `${R_NS}/slideMaster`, target: '../slideMasters/slideMaster2.xml' }]
    if (n === 5) rels.push({ id: 'rId4', type: `${R_NS}/image`, target: '../media/image1.png' })
    write(`ppt/slideLayouts/_rels/slideLayout${n}.xml.rels`, relsXml(rels))
    write(master2Path, read(master2Path).replace('</p:sldLayoutIdLst>',
      `<p:sldLayoutId id="${2147483680 + n}" r:id="rLayout${n}"/></p:sldLayoutIdLst>`))
    write(masterRelsPath, read(masterRelsPath).replace('</Relationships>',
      `<Relationship Id="rLayout${n}" Type="${R_NS}/slideLayout" Target="../slideLayouts/slideLayout${n}.xml"/></Relationships>`))
    contentTypes.overrides.push({ partName: `/${path}`, contentType: CONTENT_TYPES.slideLayout })
  }
  write('[Content_Types].xml', serializeContentTypesXml(contentTypes))
  return zipSync(files)
}

export function buildSlideCloneFixture({ bannerColors = ['14365D', '14365D'] } = {}) {
  const cx = 12192000
  const cy = 6858000
  const logoPng = createSolidPng(140, 44, [20, 54, 93, 255])

  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${bannerColors.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${CONTENT_TYPES.slide}"/>`).join('\n')}
</Types>`

  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="${A_NS}" name="PageChrome"><a:themeElements><a:clrScheme name="C"><a:dk1><a:srgbClr val="1E293B"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="14365D"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2><a:accent1><a:srgbClr val="14365D"/></a:accent1><a:accent2><a:srgbClr val="0B6E5B"/></a:accent2><a:accent3><a:srgbClr val="9A6B2F"/></a:accent3><a:accent4><a:srgbClr val="64748B"/></a:accent4><a:accent5><a:srgbClr val="B4232C"/></a:accent5><a:accent6><a:srgbClr val="475569"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="C"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/></a:minorFont></a:fontScheme><a:fmtScheme name="C"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>`
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
  const layoutBlank = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="blank"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld></p:sldLayout>`

  const contentSlide = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    <p:sp><p:nvSpPr><p:cNvPr id="31" name="Slide Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="100000" y="100000"/><a:ext cx="5000000" cy="400000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>原样页标题</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="20" name="Top Nav Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="14365D"/></a:solidFill></p:spPr></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="21" name="Left Sidebar Chrome"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="762000"/><a:ext cx="1905000" cy="${cy - 762000}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="EFF4F8"/></a:solidFill></p:spPr></p:sp>
    <p:pic><p:nvPicPr><p:cNvPr id="22" name="School Crest"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="190500" y="152400"/><a:ext cx="1333500" cy="419100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>
    <p:sp><p:nvSpPr><p:cNvPr id="30" name="Sample Body Box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="2286000" y="1524000"/><a:ext cx="9144000" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:ea typeface="Microsoft YaHei"/></a:rPr><a:t>示例正文内容，用于页面层模板占位</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`

  const slideIds = bannerColors.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')
  const pres = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideIds}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="${cy}" cy="${cx}"/></p:presentation>`
  const pages = {}
  const slideRels = strToU8(relsXml([
    { id: 'rId1', type: `${R_NS}/slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
    { id: 'rId2', type: `${R_NS}/image`, target: '../media/logo.png' },
  ]))
  for (const [i, color] of bannerColors.entries()) {
    pages[`ppt/slides/slide${i + 1}.xml`] = strToU8(contentSlide.replace('14365D', color))
    pages[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = slideRels
  }

  return zipSync({
    '[Content_Types].xml': strToU8(ct),
    '_rels/.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', target: 'ppt/presentation.xml' }])),
    'ppt/presentation.xml': strToU8(pres),
    'ppt/_rels/presentation.xml.rels': strToU8(relsXml([
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: 'slideMasters/slideMaster1.xml' },
      ...bannerColors.map((_, i) => ({ id: `rId${i + 2}`, type: `${R_NS}/slide`, target: `slides/slide${i + 1}.xml` })),
    ])),
    'ppt/theme/theme1.xml': strToU8(theme),
    'ppt/slideMasters/slideMaster1.xml': strToU8(master),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': strToU8(relsXml([
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout', target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', target: '../theme/theme1.xml' },
    ])),
    'ppt/slideLayouts/slideLayout1.xml': strToU8(layoutBlank),
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': strToU8(relsXml([{ id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster', target: '../slideMasters/slideMaster1.xml' }])),
    ...pages,
    'ppt/media/logo.png': logoPng,
  })
}
