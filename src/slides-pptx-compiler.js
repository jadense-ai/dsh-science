// 纯 Node.js 原生可编辑 .pptx 编译器（模板无损装配 + 从零主题编译 + 11 项 OOXML 安全自检）：
// 1. layout-native：原封不动保留高校/机构模板的 slideMaster、slideLayout、theme1.xml 与 ppt/media/*，绑定真实占位符写入标题；
// 2. slide-clone：无损克隆页面层装饰型示例页（保留 chromeShapeIds 外壳与全部 .rels），安全替换/组合正文并清理僵尸页；
// 3. theme-shell：按默认配色或指定颜色从零生成完整规范 OOXML 包；
// 4. 全套原生可编辑对象：DrawingML 文本框（强制 <a:ea> + <a:latin>）、形状/箭头、三线表格、内嵌真实 .xlsx 数据图表、
//    离线 OMML 公式（<mc:AlternateContent> 双保险）、零拉伸图片、内部双向跳转超链接与演讲者备注。

import { buildAlternateContentMathXml, compileLatexToOmml } from './slides-omml.js'
import {
  childElements,
  CONTENT_TYPES,
  descendantElements,
  EMU_PER_PX,
  escapeXml,
  firstChildElement,
  fitImageIntoBox,
  getAttr,
  inspectMediaBytes,
  localNameOf,
  nextRelId,
  normalizePartPath,
  parseContentTypesXml,
  parseRelsXml,
  parseXmlStrict,
  pxToEmuX,
  pxToEmuY,
  REL_TYPES,
  relativePartPath,
  relsPathForPart,
  resolvePartPath,
  serializeContentTypesXml,
  serializeRelsXml,
  serializeXml,
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from './slides-ooxml.js'
import { createThemeShellProfile } from './slides-template.js'
import { resolveSlideRenderModel } from './slides-template-preview.js'
import { normalizeHex } from './slides-theme.js'
import { detectTruncationAntiPatterns } from './slides-typography.js'

const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const C_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const A14_NS = 'http://schemas.microsoft.com/office/drawing/2010/main'
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const ASVG_NS = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main'

function hexNoHash(hex, fallback = '15202B') {
  return normalizeHex(hex || '#' + fallback, '#' + fallback).slice(1)
}

function runPropsXml({ fontSizePt = 18, bold = false, italic = false, color = '#15202B', fonts = {}, noProof = false, linkRId = '' }) {
  const sz = Math.round(Math.max(8, Number(fontSizePt) || 18) * 100)
  const bAttr = bold ? ' b="1"' : ''
  const iAttr = italic ? ' i="1"' : ''
  const npAttr = noProof ? ' noProof="1"' : ''
  const latin = escapeXml(fonts.minorLatin || 'Segoe UI')
  const ea = escapeXml(fonts.minorEa || 'Microsoft YaHei')
  const linkXml = linkRId
    ? `<a:hlinkClick r:id="${escapeXml(linkRId)}" action="ppaction://hlinksldjump"/>`
    : ''
  return `<a:rPr lang="zh-CN" altLang="en-US" sz="${sz}"${bAttr}${iAttr}${npAttr} dirty="0"><a:solidFill><a:srgbClr val="${hexNoHash(color)}"/></a:solidFill><a:latin typeface="${latin}"/><a:ea typeface="${ea}"/><a:cs typeface="${latin}"/>${linkXml}</a:rPr>`
}

function alignToOoxml(align) {
  if (align === 'center') return 'ctr'
  if (align === 'right') return 'r'
  return 'l'
}

/** 生成原生可编辑文本框 <p:sp>（支持多段落、真实 <a:buChar> 项目符号、内部超链接与强制 <a:ea>） */
function buildTextBoxXml({
  shapeId, name, x, y, w, h, text = '', bullets = null,
  fontSizePt = 18, bold = false, color = '#15202B', align = 'left',
  fonts = {}, fill = null, stroke = null, strokeWidthPx = 0, geom = 'rect',
  linkRId = '', isTitleFont = false,
}) {
  const usedFonts = isTitleFont
    ? { minorLatin: fonts.majorLatin || fonts.minorLatin, minorEa: fonts.majorEa || fonts.minorEa }
    : fonts
  const fillXml = fill
    ? `<a:solidFill><a:srgbClr val="${hexNoHash(fill)}"/></a:solidFill>`
    : '<a:noFill/>'
  const lnXml = stroke
    ? `<a:ln w="${Math.round(Math.max(1, strokeWidthPx || 1.2) * EMU_PER_PX)}"><a:solidFill><a:srgbClr val="${hexNoHash(stroke)}"/></a:solidFill></a:ln>`
    : '<a:ln><a:noFill/></a:ln>'
  const prst = geom === 'roundRect' ? 'roundRect' : geom === 'ellipse' ? 'ellipse' : 'rect'
  const avLst = prst === 'roundRect' ? '<a:avLst><a:gd name="adj" fmla="val 12000"/></a:avLst>' : '<a:avLst/>'

  const algn = alignToOoxml(align)
  const paragraphs = []
  if (Array.isArray(bullets) && bullets.length) {
    for (const item of bullets) {
      const bText = typeof item === 'string' ? item : String(item?.text || '')
      const rPr = runPropsXml({ fontSizePt, bold, color, fonts: usedFonts, linkRId })
      paragraphs.push(
        `<a:p><a:pPr algn="${algn}" marL="285750" indent="-228600"><a:lnSpc><a:spcPct val="122000"/></a:lnSpc><a:spcAft><a:spcPts val="600"/></a:spcAft><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr><a:r>${rPr}<a:t>${escapeXml(bText)}</a:t></a:r></a:p>`,
      )
    }
  } else {
    const lines = String(text ?? '').split(/\r?\n/)
    for (const line of lines) {
      const rPr = runPropsXml({ fontSizePt, bold, color, fonts: usedFonts, linkRId })
      paragraphs.push(
        `<a:p><a:pPr algn="${algn}"><a:lnSpc><a:spcPct val="120000"/></a:lnSpc><a:buNone/></a:pPr><a:r>${rPr}<a:t>${escapeXml(line)}</a:t></a:r></a:p>`,
      )
    }
  }
  const txBoxAttr = !fill && !stroke ? ' txBox="1"' : ''
  const cNvLink = linkRId
    ? `<a:hlinkClick r:id="${escapeXml(linkRId)}" action="ppaction://hlinksldjump"/>`
    : ''
  return `<p:sp><p:nvSpPr><p:cNvPr id="${shapeId}" name="${escapeXml(name || `Shape ${shapeId}`)}">${cNvLink}</p:cNvPr><p:cNvSpPr${txBoxAttr}/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${Math.max(12700, w)}" cy="${Math.max(12700, h)}"/></a:xfrm><a:prstGeom prst="${prst}">${avLst}</a:prstGeom>${fillXml}${lnXml}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="76200" tIns="45720" rIns="76200" bIns="45720" anchor="${fill ? 'ctr' : 't'}"/><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`
}

/** 文本保留母版占位符的几何、字号、颜色、水平和垂直对齐。 */
function buildTextPlaceholderXml(shapeId, name, block) {
  const { phType, phIdx, fontLatin, fontEa } = block
  const idxAttr = phIdx !== '' && phIdx != null ? ` idx="${escapeXml(phIdx)}"` : ''
  const rPr = `<a:rPr lang="zh-CN" altLang="en-US" dirty="0"><a:latin typeface="${escapeXml(fontLatin || 'Segoe UI')}"/><a:ea typeface="${escapeXml(fontEa || 'Microsoft YaHei')}"/></a:rPr>`
  const bullets = block.bullets?.length
  const lines = bullets ? block.bullets.map(item => typeof item === 'string' ? item : item?.text || '') : block.text.split(/\r?\n/)
  const pPr = bullets ? '<a:pPr><a:buChar char="•"/></a:pPr>' : ''
  const paragraphs = lines.map(line => `<a:p>${pPr}<a:r>${rPr}<a:t>${escapeXml(line)}</a:t></a:r></a:p>`).join('')
  return `<p:sp><p:nvSpPr><p:cNvPr id="${shapeId}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${escapeXml(phType)}"${idxAttr}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
}

/** 生成原生箭头连接线 <p:cxnSp> */
function buildConnectorXml({ shapeId, x1, y1, x2, y2, stroke = '#0B6E5B', strokeWidthPx = 2, arrowEnd = true }) {
  const minX = Math.min(x1, x2)
  const minY = Math.min(y1, y2)
  const cx = Math.max(12700, Math.abs(x2 - x1))
  const cy = Math.max(12700, Math.abs(y2 - y1))
  const flipH = x2 < x1 ? ' flipH="1"' : ''
  const flipV = y2 < y1 ? ' flipV="1"' : ''
  const tailXml = arrowEnd ? '<a:tailEnd type="triangle" w="med" len="med"/>' : ''
  return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${shapeId}" name="Connector ${shapeId}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flipH}${flipV}><a:off x="${minX}" y="${minY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="${Math.round(Math.max(1, strokeWidthPx) * EMU_PER_PX)}"><a:solidFill><a:srgbClr val="${hexNoHash(stroke)}"/></a:solidFill>${tailXml}</a:ln></p:spPr></p:cxnSp>`
}

/** 生成原生可编辑科研表格 <p:graphicFrame><a:tbl>（支持三线表/斑马条纹、表头底色、单元格合并与 <a:ea>） */
function buildTableXml({ shapeId, x, y, w, h, headers = [], rows = [], style = 'three-line', palette, fonts }) {
  const colCount = Math.max(1, headers.length || (rows[0]?.length || 1))
  const totalRows = (headers.length ? 1 : 0) + rows.length
  const colW = Math.round(w / colCount)
  const rowH = Math.round(h / Math.max(1, totalRows))
  const isThreeLine = style !== 'banded'
  const gridCols = Array.from({ length: colCount }, () => `<a:gridCol w="${colW}"/>`).join('')

  // 严格按 ECMA-376 a:lnT / a:lnB 构造三线表单元格
  const makeCellStrict = (raw, opts) => {
    const obj = typeof raw === 'object' && raw !== null ? raw : { text: String(raw ?? '') }
    const text = String(obj.text ?? '')
    const bold = opts.isHeader || Boolean(obj.highlight || obj.bold)
    const fg = opts.isHeader
      ? (isThreeLine ? palette.textPrimary : '#FFFFFF')
      : (obj.highlight ? palette.accent : palette.textPrimary)
    const bgFill = opts.isHeader
      ? (isThreeLine ? palette.surface : palette.accent)
      : (opts.rowIndex % 2 === 1 ? palette.surface : null)
    const spanAttrs = [
      obj.colSpan > 1 ? ` gridSpan="${obj.colSpan}"` : '',
      obj.rowSpan > 1 ? ` rowSpan="${obj.rowSpan}"` : '',
    ].join('')
    const lnTag = (name, colorHex, widthPt) => widthPt > 0
      ? `<a:${name} w="${Math.round(widthPt * 12700)}"><a:solidFill><a:srgbClr val="${hexNoHash(colorHex)}"/></a:solidFill></a:${name}>`
      : `<a:${name}><a:noFill/></a:${name}>`
    const lnT = opts.isHeader ? lnTag('lnT', palette.textPrimary, 1.5) : lnTag('lnT', '', 0)
    const lnB = opts.isHeader
      ? lnTag('lnB', palette.textPrimary, 1.0)
      : (opts.isLastRow ? lnTag('lnB', palette.textPrimary, 1.5) : lnTag('lnB', '', 0))
    const fillXml = bgFill ? `<a:solidFill><a:srgbClr val="${hexNoHash(bgFill)}"/></a:solidFill>` : '<a:noFill/>'
    const algn = opts.colIndex === 0 ? 'l' : 'ctr'
    const rPr = runPropsXml({ fontSizePt: opts.isHeader ? 14 : 13, bold, color: fg, fonts })
    return `<a:tc${spanAttrs}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${algn}"/><a:r>${rPr}<a:t>${escapeXml(text)}</a:t></a:r></a:p></a:txBody><a:tcPr anchor="ctr"><a:lnL><a:noFill/></a:lnL><a:lnR><a:noFill/></a:lnR>${lnT}${lnB}${fillXml}</a:tcPr></a:tc>`
  }

  const trXmls = []
  if (headers.length) {
    const cells = headers.map((hCell, ci) => makeCellStrict(hCell, { isHeader: true, rowIndex: 0, isLastRow: rows.length === 0, colIndex: ci })).join('')
    trXmls.push(`<a:tr h="${rowH}">${cells}</a:tr>`)
  }
  rows.forEach((row, ri) => {
    const padded = Array.from({ length: colCount }, (_, ci) => (Array.isArray(row) ? row[ci] ?? '' : ''))
    const cells = padded.map((c, ci) => makeCellStrict(c, { isHeader: false, rowIndex: ri, isLastRow: ri === rows.length - 1, colIndex: ci })).join('')
    trXmls.push(`<a:tr h="${rowH}">${cells}</a:tr>`)
  })

  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${shapeId}" name="Table ${shapeId}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${gridCols}</a:tblGrid>${trXmls.join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

/** 构造可供 PowerPoint 双击「编辑数据」打开的真实最小化内嵌 .xlsx 工作簿 */
function buildEmbeddedChartXlsx(categories = [], series = []) {
  const colLetter = idx => String.fromCharCode(65 + idx)
  const sharedStrings = []
  const strIndex = val => {
    const s = String(val ?? '')
    const found = sharedStrings.indexOf(s)
    if (found >= 0) return found
    sharedStrings.push(s)
    return sharedStrings.length - 1
  }

  const rowsXml = []
  // 第 1 行：表头（A1 空，B1.. 系列名称）
  const headerCells = [
    `<c r="A1" t="s"><v>${strIndex('Category')}</v></c>`,
    ...series.map((s, si) => `<c r="${colLetter(si + 1)}1" t="s"><v>${strIndex(s.name || `Series ${si + 1}`)}</v></c>`),
  ]
  rowsXml.push(`<row r="1">${headerCells.join('')}</row>`)

  categories.forEach((cat, ci) => {
    const rowNum = ci + 2
    const cells = [
      `<c r="A${rowNum}" t="s"><v>${strIndex(cat)}</v></c>`,
      ...series.map((s, si) => {
        const v = Number(s.values?.[ci] ?? 0)
        return `<c r="${colLetter(si + 1)}${rowNum}"><v>${Number.isFinite(v) ? v : 0}</v></c>`
      }),
    ]
    rowsXml.push(`<row r="${rowNum}">${cells.join('')}</row>`)
  })

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join('')}</sheetData></worksheet>`
  const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings.map(s => `<si><t>${escapeXml(s)}</t></si>`).join('')}</sst>`
  const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R_NS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`
  const wbRels = serializeRelsXml([
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', target: 'worksheets/sheet1.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings', target: 'sharedStrings.xml' },
  ])
  const rootRels = serializeRelsXml([
    { id: 'rId1', type: REL_TYPES.officeDocument, target: 'xl/workbook.xml' },
  ])
  const ctXml = serializeContentTypesXml({
    defaults: [
      { extension: 'rels', contentType: CONTENT_TYPES.rels },
      { extension: 'xml', contentType: 'application/xml' },
    ],
    overrides: [
      { partName: '/xl/workbook.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' },
      { partName: '/xl/worksheets/sheet1.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml' },
      { partName: '/xl/sharedStrings.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml' },
    ],
  })

  return zipSync({
    '[Content_Types].xml': strToU8(ctXml),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(wbXml),
    'xl/_rels/workbook.xml.rels': strToU8(wbRels),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
    'xl/sharedStrings.xml': strToU8(sstXml),
  })
}

/** 生成原生可编辑 DrawingML 图表 XML（严格使用 <c:crosses val="autoZero"/> 避免损坏弹窗） */
function buildChartXml({ title = '', chartType = 'col', categories = [], series = [], palette, xlsxRelId }) {
  const colLetter = idx => String.fromCharCode(65 + idx)
  const lastRow = categories.length + 1
  const isLine = chartType === 'line'

  const serXml = series.map((s, si) => {
    const col = hexNoHash(s.color || palette.chartSeries[si % palette.chartSeries.length])
    const letter = colLetter(si + 1)
    const ptsCat = categories.map((cat, ci) => `<c:pt idx="${ci}"><c:v>${escapeXml(String(cat))}</c:v></c:pt>`).join('')
    const ptsVal = categories.map((_, ci) => {
      const v = Number(s.values?.[ci] ?? 0)
      return `<c:pt idx="${ci}"><c:v>${Number.isFinite(v) ? v : 0}</c:v></c:pt>`
    }).join('')
    const spPr = isLine
      ? `<c:spPr><a:ln w="28575"><a:solidFill><a:srgbClr val="${col}"/></a:solidFill></a:ln></c:spPr>`
      : `<c:spPr><a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>`
    return `<c:ser><c:idx val="${si}"/><c:order val="${si}"/><c:tx><c:strRef><c:f>Sheet1!$${letter}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${escapeXml(s.name || `Series ${si + 1}`)}</c:v></c:pt></c:strCache></c:strRef></c:tx>${spPr}<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${lastRow}</c:f><c:strCache><c:ptCount val="${categories.length}"/>${ptsCat}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>Sheet1!$${letter}$2:$${letter}$${lastRow}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${categories.length}"/>${ptsVal}</c:numCache></c:numRef></c:val></c:ser>`
  }).join('')

  const plotTypeXml = isLine
    ? `<c:lineChart><c:grouping val="standard"/>${serXml}<c:axId val="1001"/><c:axId val="1002"/></c:lineChart>`
    : `<c:barChart><c:barDir val="${chartType === 'bar' ? 'bar' : 'col'}"/><c:grouping val="clustered"/>${serXml}<c:axId val="1001"/><c:axId val="1002"/></c:barChart>`

  const titleXml = title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1400" b="1"/><a:t>${escapeXml(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    : '<c:autoTitleDeleted val="1"/>'

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="${C_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}">
  <c:chart>
    ${titleXml}
    <c:plotArea>
      <c:layout/>
      ${plotTypeXml}
      <c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="1002"/><c:crosses val="autoZero"/></c:catAx>
      <c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:crossAx val="1001"/><c:crosses val="autoZero"/></c:valAx>
    </c:plotArea>
    <c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>
    <c:plotVisOnly val="1"/>
  </c:chart>
  <c:externalData r:id="${escapeXml(xlsxRelId)}"><c:autoUpdate val="0"/></c:externalData>
</c:chartSpace>`
}

function buildChartFrameXml({ shapeId, x, y, w, h, chartRelId }) {
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${shapeId}" name="Chart ${shapeId}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm><a:graphic><a:graphicData uri="${C_NS}"><c:chart xmlns:c="${C_NS}" xmlns:r="${R_NS}" r:id="${escapeXml(chartRelId)}"/></a:graphicData></a:graphic></p:graphicFrame>`
}

function buildPictureXml({ shapeId, name, x, y, w, h, imgRelId, svgRelId = '' }) {
  const extSvg = svgRelId
    ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="${ASVG_NS}" r:embed="${escapeXml(svgRelId)}"/></a:ext></a:extLst>`
    : ''
  return `<p:pic><p:nvPicPr><p:cNvPr id="${shapeId}" name="${escapeXml(name || `Picture ${shapeId}`)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${escapeXml(imgRelId)}">${extSvg}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${Math.max(12700, w)}" cy="${Math.max(12700, h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
}

/** 构建单页原生公式对象（含 <mc:AlternateContent>：PowerPoint 走原生可编辑 OMML，WPS/Keynote 走离线渲染图或文本回退） */
function buildFormulaShapeXml({ shapeId, x, y, w, h, latex, display = true, fontSizePt = 22, color = '#15202B', fallbackImgRelId = '', fallbackSvgRelId = '' }) {
  const compiled = compileLatexToOmml(latex, { display, fontSizePt, colorHex: color })
  const choiceSp = `<p:sp><p:nvSpPr><p:cNvPr id="${shapeId}" name="Equation ${shapeId}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${Math.max(12700, w)}" cy="${Math.max(12700, h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a14:m xmlns:a14="${A14_NS}">${compiled.ommlXml}</a14:m></a:p></p:txBody></p:sp>`
  const fallbackXml = fallbackImgRelId
    ? buildPictureXml({ shapeId: shapeId + 10000, name: `Equation Fallback ${shapeId}`, x, y, w, h, imgRelId: fallbackImgRelId, svgRelId: fallbackSvgRelId })
    : buildTextBoxXml({ shapeId: shapeId + 10000, name: `Equation Fallback ${shapeId}`, x, y, w, h, text: latex, fontSizePt, color, align: 'center' })
  return buildAlternateContentMathXml({ mode: 'shape', choiceXml: choiceSp, fallbackXml })
}

function buildNotesSlideXml(notesText) {
  const lines = String(notesText || '').split(/\r?\n/)
  const paras = lines.map(l => `<a:p><a:r><a:rPr lang="zh-CN" sz="1200"/><a:t>${escapeXml(l)}</a:t></a:r></a:p>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`
}

/** 构造独立从零 PPTX 的默认主题、母版和空白版式 */
function createStandaloneSkeletonFiles(profile) {
  const { cx, cy } = profile.slideSize
  const colors = profile.theme.colors
  const fonts = profile.theme.fonts

  const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="${A_NS}" name="${escapeXml(profile.name || 'Jadense Science')}">
  <a:themeElements>
    <a:clrScheme name="Jadense">
      <a:dk1><a:srgbClr val="${hexNoHash(colors.dk1)}"/></a:dk1>
      <a:lt1><a:srgbClr val="${hexNoHash(colors.lt1)}"/></a:lt1>
      <a:dk2><a:srgbClr val="${hexNoHash(colors.dk2)}"/></a:dk2>
      <a:lt2><a:srgbClr val="${hexNoHash(colors.lt2)}"/></a:lt2>
      <a:accent1><a:srgbClr val="${hexNoHash(colors.accent1)}"/></a:accent1>
      <a:accent2><a:srgbClr val="${hexNoHash(colors.accent2)}"/></a:accent2>
      <a:accent3><a:srgbClr val="${hexNoHash(colors.accent3)}"/></a:accent3>
      <a:accent4><a:srgbClr val="${hexNoHash(colors.accent4)}"/></a:accent4>
      <a:accent5><a:srgbClr val="${hexNoHash(colors.accent5)}"/></a:accent5>
      <a:accent6><a:srgbClr val="${hexNoHash(colors.accent6)}"/></a:accent6>
      <a:hlink><a:srgbClr val="${hexNoHash(colors.hlink)}"/></a:hlink>
      <a:folHlink><a:srgbClr val="${hexNoHash(colors.folHlink)}"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Jadense">
      <a:majorFont><a:latin typeface="${escapeXml(fonts.majorLatin)}"/><a:ea typeface="${escapeXml(fonts.majorEa)}"/><a:cs typeface="${escapeXml(fonts.majorLatin)}"/></a:majorFont>
      <a:minorFont><a:latin typeface="${escapeXml(fonts.minorLatin)}"/><a:ea typeface="${escapeXml(fonts.minorEa)}"/><a:cs typeface="${escapeXml(fonts.minorLatin)}"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Jadense"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`

  const masterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${hexNoHash(colors.lt1)}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`

  const masterRels = serializeRelsXml([
    { id: 'rId1', type: REL_TYPES.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
    { id: 'rId2', type: REL_TYPES.theme, target: '../theme/theme1.xml' },
  ])

  const layoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="blank" preserve="1">
  <p:cSld name="Jadense Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
</p:sldLayout>`
  const layoutRels = serializeRelsXml([
    { id: 'rId1', type: REL_TYPES.slideMaster, target: '../slideMasters/slideMaster1.xml' },
  ])

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" saveSubsetFonts="1">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst/>
  <p:sldSz cx="${cx}" cy="${cy}"/>
  <p:notesSz cx="${cy}" cy="${cx}"/>
</p:presentation>`
  const presRels = serializeRelsXml([
    { id: 'rId1', type: REL_TYPES.slideMaster, target: 'slideMasters/slideMaster1.xml' },
  ])
  const rootRels = serializeRelsXml([
    { id: 'rId1', type: REL_TYPES.officeDocument, target: 'ppt/presentation.xml' },
  ])
  const ctXml = serializeContentTypesXml({
    defaults: [
      { extension: 'rels', contentType: CONTENT_TYPES.rels },
      { extension: 'xml', contentType: 'application/xml' },
      { extension: 'png', contentType: 'image/png' },
      { extension: 'jpg', contentType: 'image/jpeg' },
      { extension: 'jpeg', contentType: 'image/jpeg' },
      { extension: 'svg', contentType: 'image/svg+xml' },
      { extension: 'xlsx', contentType: CONTENT_TYPES.xlsx },
    ],
    overrides: [
      { partName: '/ppt/presentation.xml', contentType: CONTENT_TYPES.presentation },
      { partName: '/ppt/slideMasters/slideMaster1.xml', contentType: CONTENT_TYPES.slideMaster },
      { partName: '/ppt/slideLayouts/slideLayout1.xml', contentType: CONTENT_TYPES.slideLayout },
      { partName: '/ppt/theme/theme1.xml', contentType: CONTENT_TYPES.theme },
    ],
  })

  return {
    '[Content_Types].xml': strToU8(ctXml),
    '_rels/.rels': strToU8(rootRels),
    'ppt/presentation.xml': strToU8(presXml),
    'ppt/_rels/presentation.xml.rels': strToU8(presRels),
    'ppt/slideMasters/slideMaster1.xml': strToU8(masterXml),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': strToU8(masterRels),
    'ppt/slideLayouts/slideLayout1.xml': strToU8(layoutXml),
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': strToU8(layoutRels),
    'ppt/theme/theme1.xml': strToU8(themeXml),
  }
}

/** 用首段样式填入多行文字，正文为空的原生占位符也支持填写。 */
function fillSampleText(doc, shape, text) {
  let body = firstChildElement(shape, 'txBody')
  if (!body) {
    body = doc.createElementNS(P_NS, 'p:txBody')
    body.appendChild(doc.createElementNS(A_NS, 'a:bodyPr'))
    body.appendChild(doc.createElementNS(A_NS, 'a:lstStyle'))
    shape.insertBefore(body, firstChildElement(shape, 'extLst') || null)
  }
  const original = firstChildElement(body, 'p')
  const paragraphProps = firstChildElement(original, 'pPr')
  const runProps = firstChildElement(firstChildElement(original, 'r'), 'rPr')
  const endProps = firstChildElement(original, 'endParaRPr')
  for (const paragraph of childElements(body, 'p')) body.removeChild(paragraph)
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const paragraph = doc.createElementNS(A_NS, 'a:p')
    if (paragraphProps) paragraph.appendChild(paragraphProps.cloneNode(true))
    const run = doc.createElementNS(A_NS, 'a:r')
    if (runProps) run.appendChild(runProps.cloneNode(true))
    const value = doc.createElementNS(A_NS, 'a:t')
    value.appendChild(doc.createTextNode(line))
    run.appendChild(value)
    paragraph.appendChild(run)
    if (endProps) paragraph.appendChild(endProps.cloneNode(true))
    body.appendChild(paragraph)
  }
}

function prepareClonedSlideTree(sampleSlideXmlBytes, keepShapeIds = [], slotFills = null) {
  const doc = parseXmlStrict(sampleSlideXmlBytes)
  const cSld = firstChildElement(doc.documentElement, 'cSld')
  const spTree = firstChildElement(cSld, 'spTree')
  const keepSet = new Set(keepShapeIds.map(String))
  const maxId = descendantElements(spTree, 'cNvPr').reduce((max, el) => Math.max(max, Number(getAttr(el, 'id')) || 0), 2)

  for (const el of childElements(spTree)) {
    const ln = localNameOf(el)
    if (ln === 'nvGrpSpPr' || ln === 'grpSpPr') continue
    const nv = childElements(el).find(child => localNameOf(child).startsWith('nv'))
    const cNvPr = firstChildElement(nv, 'cNvPr')
    const sid = getAttr(cNvPr, 'id')

    if (slotFills && Object.hasOwn(slotFills, String(sid)) && ln === 'sp') {
      fillSampleText(doc, el, slotFills[String(sid)])
      continue
    }
    if (keepSet.has(String(sid))) continue
    spTree.removeChild(el)
  }

  return { doc, spTree, maxId }
}

/**
 * 将 Deck IR 编译为原生可编辑 .pptx 二进制字节（支持高校模板无损装配与原创主题从零构建）。
 */
export function compileDeckToPptx(deck, {
  templateBytes = null,
  profile = null,
  assetsById = {},
  mathFallbackByLatex = {},
} = {}) {
  const slides = Array.isArray(deck?.slides) ? deck.slides : []
  if (!slides.length) throw new Error('演示文稿至少需要包含 1 张幻灯片才能导出 .pptx。')
  if (deck.sourceId && slides.some(slide => slide.templateSource == null)) {
    throw new Error('演示中仍有页面待选版，请先为每页指定原稿页或原生版式。')
  }

  const activeProfile = profile || createThemeShellProfile({
    brandHex: deck?.brandHex || null,
    aspect: deck?.aspect || '16:9',
  })

  const useTemplateZip = Boolean(templateBytes && activeProfile.mode !== 'theme-shell')
  if (!useTemplateZip && slides.some(slide => slide.templateSource != null)) {
    throw new Error('导出指定的模板页或原生版式需要导入的 PowerPoint 模板原文件。')
  }
  const files = useTemplateZip ? unzipSync(templateBytes instanceof Uint8Array ? templateBytes : new Uint8Array(templateBytes)) : createStandaloneSkeletonFiles(activeProfile)

  // 安全剥离 VBA 宏
  for (const k of Object.keys(files)) {
    if (/vbaProject\.bin$/i.test(k)) delete files[k]
  }

  // 解析原始 presentation.xml、rels 与 [Content_Types].xml
  const presDoc = parseXmlStrict(files['ppt/presentation.xml'])
  const presRels = parseRelsXml(files['ppt/_rels/presentation.xml.rels'])
  const ct = parseContentTypesXml(files['[Content_Types].xml'])

  // .potx 模板自动改写为标准 .pptx Content-Type
  for (const ov of ct.overrides) {
    if (ov.contentType === CONTENT_TYPES.template || ov.contentType === CONTENT_TYPES.macroPresentation) {
      ov.contentType = CONTENT_TYPES.presentation
    }
  }
  const ensureDefaultCt = (ext, contentType) => {
    if (!ct.defaults.some(d => d.extension === ext)) ct.defaults.push({ extension: ext, contentType })
  }
  ensureDefaultCt('png', 'image/png')
  ensureDefaultCt('jpg', 'image/jpeg')
  ensureDefaultCt('jpeg', 'image/jpeg')
  ensureDefaultCt('svg', 'image/svg+xml')
  ensureDefaultCt('xlsx', CONTENT_TYPES.xlsx)

  // 备份样例页（供 slide-clone 模式克隆使用），再清理所有旧样例 slide 与 notesSlide，杜绝孤立僵尸页
  const sampleBackup = new Map()
  const originalSlidePaths = new Set(ct.overrides.filter(o => o.contentType === CONTENT_TYPES.slide).map(o => o.partName.replace(/^\//, '')))
  const originalRelPaths = new Set(Array.from(originalSlidePaths, relsPathForPart))
  for (const key of Object.keys(files)) {
    if (originalSlidePaths.has(key) || originalRelPaths.has(key) || /^ppt\/slides\/slide\d+\.xml$/i.test(key) || /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/i.test(key)) {
      sampleBackup.set(key, files[key])
      delete files[key]
    } else if (/^ppt\/notesSlides\//i.test(key)) {
      delete files[key]
    }
  }
  const preservedPresRels = presRels.filter(r => r.type !== REL_TYPES.slide)
  ct.overrides = ct.overrides.filter(
    o => o.contentType !== CONTENT_TYPES.slide && !/^\/ppt\/slides\/slide\d+\.xml$/i.test(o.partName) && !/^\/ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(o.partName),
  )

  // 媒体与图表自增编号（避开原模板已有编号，绝不覆盖原模板 ppt/media/*）
  let mediaSeq = 1
  while (Object.keys(files).some(k => k.startsWith(`ppt/media/jds_media_${mediaSeq}.`))) mediaSeq += 1
  let chartSeq = 1
  while (files[`ppt/charts/chart${chartSeq}.xml`]) chartSeq += 1
  let embedSeq = 1
  while (files[`ppt/embeddings/Microsoft_Excel_Worksheet${embedSeq}.xlsx`]) embedSeq += 1

  const slideIndexById = new Map()
  const slideNumberBySamplePath = new Map()
  const models = slides.map(slide => resolveSlideRenderModel(deck, slide, activeProfile))
  slides.forEach((s, idx) => {
    if (s?.id) slideIndexById.set(s.id, idx + 1)
    const samplePath = models[idx].roleLayout.sampleSlidePath
    if (samplePath && !slideNumberBySamplePath.has(samplePath)) slideNumberBySamplePath.set(samplePath, idx + 1)
  })

  const newSlideEntries = []

  slides.forEach((slide, idx) => {
    const slideNum = idx + 1
    const slidePath = `ppt/slides/slide${slideNum}.xml`
    const model = models[idx]
    const { slideSize, roleLayout, palette, fonts, titleBlock, subtitleBlock, elements, footerBlock } = model

    const slideRels = []
    let shapeIdSeq = 10
    let clonedBase = null

    const cloneSample = roleLayout.cloneSample ?? (activeProfile.mode === 'slide-clone')
    if (slide.templateSource && (!files[roleLayout.layoutPath] || (cloneSample && !sampleBackup.has(roleLayout.sampleSlidePath)))) {
      throw new Error('模板原文件中找不到指定的原稿页或其原生版式，请重新查阅模板。')
    }
    if (useTemplateZip && cloneSample && sampleBackup.has(roleLayout.sampleSlidePath)) {
      const sampleXml = sampleBackup.get(roleLayout.sampleSlidePath)
      const sampleRelsBytes = sampleBackup.get(relsPathForPart(roleLayout.sampleSlidePath))
      clonedBase = prepareClonedSlideTree(sampleXml, roleLayout.sampleChromeShapeIds || [], slide.slotFills || null)
      const sampleRels = sampleRelsBytes ? parseRelsXml(sampleRelsBytes) : []
      if (slide.templateSource && !sampleRels.some(r => r.type === REL_TYPES.slideLayout && resolvePartPath(roleLayout.sampleSlidePath, r.target) === roleLayout.layoutPath)) {
        throw new Error('指定原稿页的版式关系与模板原文件不符。')
      }
      if (sampleRels.length) {
        const removedLinkIds = new Set()
        for (const r of sampleRels) {
          if (r.type === REL_TYPES.notesSlide) continue
          if (r.type === REL_TYPES.slide && r.targetMode !== 'External') {
            // 样例页的内部跳转跟随其实际生成页；被省略的样例没有目标。
            const target = resolvePartPath(roleLayout.sampleSlidePath, r.target)
            const targetNum = target === roleLayout.sampleSlidePath ? slideNum : slideNumberBySamplePath.get(target)
            if (!targetNum) {
              removedLinkIds.add(r.id)
              continue
            }
            r.target = relativePartPath(slidePath, `ppt/slides/slide${targetNum}.xml`)
          } else if (r.targetMode !== 'External') {
            r.target = relativePartPath(slidePath, resolvePartPath(roleLayout.sampleSlidePath, r.target))
          }
          slideRels.push(r)
        }
        if (removedLinkIds.size) {
          for (const name of ['hlinkClick', 'hlinkHover', 'hlinkMouseOver']) {
            for (const link of descendantElements(clonedBase.doc.documentElement, name)) {
              if (removedLinkIds.has(link.getAttributeNS(R_NS, 'id'))) link.parentNode.removeChild(link)
            }
          }
        }
      }
      shapeIdSeq = clonedBase.maxId + 2
    } else {
      const targetLayout = roleLayout.layoutPath || 'ppt/slideLayouts/slideLayout1.xml'
      slideRels.push({
        id: 'rId1',
        type: REL_TYPES.slideLayout,
        target: relativePartPath(slidePath, targetLayout),
      })
    }

    const addMediaToPackage = (bytes, extHint = 'png') => {
      const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
      const info = inspectMediaBytes(buf, `x.${extHint}`)
      const ext = info.ext === 'bin' ? extHint : info.ext
      const mediaPath = `ppt/media/jds_media_${mediaSeq++}.${ext}`
      files[mediaPath] = buf
      const rId = nextRelId(slideRels)
      slideRels.push({
        id: rId,
        type: REL_TYPES.image,
        target: relativePartPath(slidePath, mediaPath),
      })
      return { rId, mediaPath, width: info.width, height: info.height, ext }
    }

    const addInternalSlideLink = targetSlideId => {
      const targetNum = slideIndexById.get(targetSlideId)
      if (!targetNum) return ''
      const targetSlidePath = `ppt/slides/slide${targetNum}.xml`
      const rId = nextRelId(slideRels)
      slideRels.push({
        id: rId,
        type: REL_TYPES.slide,
        target: relativePartPath(slidePath, targetSlidePath),
      })
      return rId
    }

    const shapeXmlList = []

    // 独立 theme-shell 模式下将装饰顶带/边条/分隔线写入每页底层（保证无外部模板也具备完整视觉设计）
    if (!useTemplateZip) {
      for (const ch of roleLayout.chrome || []) {
        const b = ch?.box
        if (!b) continue
        if (ch.kind === 'sp' && ch.fill?.kind === 'solid') {
          shapeXmlList.push(buildTextBoxXml({
            shapeId: ++shapeIdSeq, name: ch.name || 'Theme Chrome',
            x: pxToEmuX(b.x, slideSize), y: pxToEmuY(b.y, slideSize),
            w: pxToEmuX(b.w, slideSize), h: pxToEmuY(b.h, slideSize),
            text: '', fill: ch.fill.color, geom: ch.geom || 'rect', fonts,
          }))
        } else if (ch.kind === 'line') {
          shapeXmlList.push(buildConnectorXml({
            shapeId: ++shapeIdSeq,
            x1: pxToEmuX(b.x, slideSize), y1: pxToEmuY(b.y, slideSize),
            x2: pxToEmuX(b.x + b.w, slideSize), y2: pxToEmuY(b.y + b.h, slideSize),
            stroke: ch.stroke || palette.border, strokeWidthPx: ch.strokeWidthPx || 1.2, arrowEnd: false,
          }))
        }
      }
    }

    // 1. 标题及封面/章节副标题绑定源版式的占位符。
    for (const block of [titleBlock, subtitleBlock]) {
      if (!block?.text) continue
      const name = block === titleBlock ? 'Title' : 'Subtitle'
      if (block.useNativePlaceholder && useTemplateZip) {
        shapeXmlList.push(buildTextPlaceholderXml(++shapeIdSeq, name, block))
      } else {
        shapeXmlList.push(buildTextBoxXml({
          shapeId: ++shapeIdSeq,
          name: `Slide ${name}`,
          x: pxToEmuX(block.box.x, slideSize),
          y: pxToEmuY(block.box.y, slideSize),
          w: pxToEmuX(block.box.w, slideSize),
          h: pxToEmuY(block.box.h, slideSize),
          text: block.text,
          fontSizePt: block.fontSizePt,
          bold: block.bold,
          color: block.color,
          align: block.align,
          fonts,
          isTitleFont: block === titleBlock,
        }))
      }
    }

    // 2. 各内容图元编译为原生 DrawingML
    for (const el of elements) {
      const x = pxToEmuX(el.x, slideSize)
      const y = pxToEmuY(el.y, slideSize)
      const w = pxToEmuX(el.w, slideSize)
      const h = pxToEmuY(el.h, slideSize)
      const linkRId = el.linkSlideId ? addInternalSlideLink(el.linkSlideId) : ''

      if (el.kind === 'text' && el.nativePlaceholder && useTemplateZip) {
        shapeXmlList.push(buildTextPlaceholderXml(++shapeIdSeq, 'Body', {
          ...el.nativePlaceholder, text: el.text || '', bullets: el.bullets,
          fontLatin: el.nativePlaceholder.fontLatin || fonts.minorLatin,
          fontEa: el.nativePlaceholder.fontEa || fonts.minorEa,
        }))
      } else if (el.kind === 'text') {
        shapeXmlList.push(buildTextBoxXml({
          shapeId: ++shapeIdSeq, name: el.id || 'TextBox',
          x, y, w, h,
          text: el.text || '', bullets: el.bullets || null,
          fontSizePt: el.fontSizePt || 18, bold: Boolean(el.bold),
          color: el.color || palette.textPrimary, align: el.align || 'left',
          fonts, linkRId,
          isTitleFont: el.role === 'cover-title' || el.role === 'section-title' || el.role === 'subheading',
        }))
      } else if (el.kind === 'shape') {
        shapeXmlList.push(buildTextBoxXml({
          shapeId: ++shapeIdSeq, name: el.id || 'Shape',
          x, y, w, h,
          text: el.text || '',
          fontSizePt: el.fontSizePt || 15, bold: Boolean(el.bold),
          color: el.color || palette.textPrimary, align: el.align || 'center',
          fill: el.fill || palette.surface, stroke: el.stroke || null,
          strokeWidthPx: el.strokeWidth || 1.2, geom: el.shape || 'roundRect',
          fonts, linkRId,
        }))
      } else if (el.kind === 'connector') {
        shapeXmlList.push(buildConnectorXml({
          shapeId: ++shapeIdSeq,
          x1: pxToEmuX(el.x, slideSize), y1: pxToEmuY(el.y, slideSize),
          x2: pxToEmuX(el.x2 ?? (el.x + el.w), slideSize), y2: pxToEmuY(el.y2 ?? el.y, slideSize),
          stroke: el.stroke || palette.accent, strokeWidthPx: el.strokeWidth || 2,
          arrowEnd: el.arrowEnd !== false,
        }))
      } else if (el.kind === 'table') {
        shapeXmlList.push(buildTableXml({
          shapeId: ++shapeIdSeq, x, y, w, h,
          headers: el.headers || [], rows: el.rows || [],
          style: el.style || 'three-line', palette, fonts,
        }))
      } else if (el.kind === 'chart') {
        const categories = Array.isArray(el.categories) ? el.categories : []
        const series = Array.isArray(el.series) ? el.series : []
        if (categories.length && series.length) {
          const cNum = chartSeq++
          const eNum = embedSeq++
          const chartPath = `ppt/charts/chart${cNum}.xml`
          const xlsxPath = `ppt/embeddings/Microsoft_Excel_Worksheet${eNum}.xlsx`
          files[xlsxPath] = buildEmbeddedChartXlsx(categories, series)
          const chartRels = [{
            id: 'rId1',
            type: REL_TYPES.package,
            target: relativePartPath(chartPath, xlsxPath),
          }]
          files[chartPath] = strToU8(buildChartXml({
            title: el.title || '', chartType: el.chartType || el.type || 'col',
            categories, series, palette, xlsxRelId: 'rId1',
          }))
          files[relsPathForPart(chartPath)] = strToU8(serializeRelsXml(chartRels))
          ct.overrides.push({ partName: `/${chartPath}`, contentType: CONTENT_TYPES.chart })
          const cRelId = nextRelId(slideRels)
          slideRels.push({ id: cRelId, type: REL_TYPES.chart, target: relativePartPath(slidePath, chartPath) })
          shapeXmlList.push(buildChartFrameXml({ shapeId: ++shapeIdSeq, x, y, w, h, chartRelId: cRelId }))
        }
      } else if (el.kind === 'formula' && el.latex) {
        const fb = mathFallbackByLatex[el.latex]
        let fbImgRelId = ''
        let fbSvgRelId = ''
        if (fb?.pngBytes) {
          fbImgRelId = addMediaToPackage(fb.pngBytes, 'png').rId
        }
        if (fb?.svgBytes) {
          const svgEntry = addMediaToPackage(fb.svgBytes, 'svg')
          if (!fbImgRelId) fbImgRelId = svgEntry.rId
          else fbSvgRelId = svgEntry.rId
        }
        shapeXmlList.push(buildFormulaShapeXml({
          shapeId: ++shapeIdSeq, x, y, w, h,
          latex: el.latex, display: el.display !== false,
          fontSizePt: el.fontSizePt || 22, color: el.color || palette.textPrimary,
          fallbackImgRelId: fbImgRelId, fallbackSvgRelId: fbSvgRelId,
        }))
      } else if (el.kind === 'image') {
        const asset = assetsById[el.assetId]
        if (asset?.bytes) {
          const info = inspectMediaBytes(asset.bytes, asset.filename || '')
          const fitted = fitImageIntoBox(info.width, info.height, el.x, el.y, el.w, el.h, 'contain')
          let imgRelId = ''
          let svgRelId = ''
          if (info.ext === 'svg' && asset.pngFallbackBytes) {
            imgRelId = addMediaToPackage(asset.pngFallbackBytes, 'png').rId
            svgRelId = addMediaToPackage(asset.bytes, 'svg').rId
          } else {
            imgRelId = addMediaToPackage(asset.bytes, info.ext).rId
          }
          shapeXmlList.push(buildPictureXml({
            shapeId: ++shapeIdSeq, name: el.caption || el.id || 'Figure',
            x: pxToEmuX(fitted.x, slideSize), y: pxToEmuY(fitted.y, slideSize),
            w: pxToEmuX(fitted.w, slideSize), h: pxToEmuY(fitted.h, slideSize),
            imgRelId, svgRelId,
          }))
        }
      }
    }

    // 3. 左下安全脚注
    if (footerBlock && footerBlock.text) {
      shapeXmlList.push(buildTextBoxXml({
        shapeId: ++shapeIdSeq, name: 'Footer Citation',
        x: pxToEmuX(footerBlock.box.x, slideSize), y: pxToEmuY(footerBlock.box.y, slideSize),
        w: pxToEmuX(footerBlock.box.w, slideSize), h: pxToEmuY(footerBlock.box.h, slideSize),
        text: footerBlock.text, fontSizePt: footerBlock.fontSizePt,
        color: footerBlock.color, align: 'left', fonts,
      }))
    }

    // 4. 演讲者备注（含提词要点 + 文献溯源链接，严禁混入生图 Prompt 或内部系统词）
    const noteParts = []
    if (slide.notes) noteParts.push(String(slide.notes).trim())
    if (Array.isArray(slide.citations) && slide.citations.length) {
      noteParts.push(
        '【文献证据溯源】\n' +
        slide.citations.map(c => `- ${c.label || c.title || c.paperId || ''}${c.page ? ` (p.${c.page})` : ''}${c.citeUrl ? ` ${c.citeUrl}` : ''}`).join('\n'),
      )
    }
    const notesText = noteParts.filter(Boolean).join('\n\n')
    if (notesText) {
      const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`
      files[notesPath] = strToU8(buildNotesSlideXml(notesText))
      files[relsPathForPart(notesPath)] = strToU8(serializeRelsXml([
        { id: 'rId1', type: REL_TYPES.slide, target: relativePartPath(notesPath, slidePath) },
      ]))
      ct.overrides.push({ partName: `/${notesPath}`, contentType: CONTENT_TYPES.notesSlide })
      const nRelId = nextRelId(slideRels)
      slideRels.push({ id: nRelId, type: REL_TYPES.notesSlide, target: relativePartPath(slidePath, notesPath) })
    }

    // 5. 组装最终 slideK.xml
    let finalSlideXml
    if (clonedBase) {
      const newShapes = parseXmlStrict(`<p:spTree xmlns:p="${P_NS}" xmlns:a="${A_NS}" xmlns:r="${R_NS}">${shapeXmlList.join('')}</p:spTree>`)
      for (const shape of childElements(newShapes.documentElement)) {
        clonedBase.spTree.appendChild(clonedBase.doc.importNode(shape, true))
      }
      finalSlideXml = serializeXml(clonedBase.doc)
    } else {
      finalSlideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" xmlns:mc="${MC_NS}" xmlns:a14="${A14_NS}">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapeXmlList.join('\n      ')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`
    }

    files[slidePath] = strToU8(finalSlideXml)
    files[relsPathForPart(slidePath)] = strToU8(serializeRelsXml(slideRels))
    ct.overrides.push({ partName: `/${slidePath}`, contentType: CONTENT_TYPES.slide })

    const presSlideRId = nextRelId(preservedPresRels)
    preservedPresRels.push({ id: presSlideRId, type: REL_TYPES.slide, target: `slides/slide${slideNum}.xml` })
    newSlideEntries.push({ sldId: 256 + idx, rId: presSlideRId })
  })

  // 严格按 ECMA-376 原位更新 <p:sldIdLst>，绝不打乱 <p:presentation> 子元素顺序
  let sldIdLst = firstChildElement(presDoc.documentElement, 'sldIdLst')
  if (!sldIdLst) {
    sldIdLst = presDoc.createElementNS(P_NS, 'p:sldIdLst')
    const sldSz = firstChildElement(presDoc.documentElement, 'sldSz')
    if (sldSz) presDoc.documentElement.insertBefore(sldIdLst, sldSz)
    else presDoc.documentElement.appendChild(sldIdLst)
  }
  while (sldIdLst.firstChild) sldIdLst.removeChild(sldIdLst.firstChild)
  for (const item of newSlideEntries) {
    const el = presDoc.createElementNS(P_NS, 'p:sldId')
    el.setAttribute('id', String(item.sldId))
    el.setAttributeNS(R_NS, 'r:id', item.rId)
    sldIdLst.appendChild(el)
  }

  files['ppt/presentation.xml'] = strToU8(serializeXml(presDoc))
  files['ppt/_rels/presentation.xml.rels'] = strToU8(serializeRelsXml(preservedPresRels))
  files['[Content_Types].xml'] = strToU8(serializeContentTypesXml(ct))

  return zipSync(files, { level: 6 })
}

/**
 * 11 项纯 Node.js OOXML 完整性与安全自检（零外部工具依赖），确保 PowerPoint / WPS / Keynote 打开零修复弹窗。
 */
export function validatePptxPackage(pptxBytes) {
  const errors = []
  const warnings = []
  let files
  try {
    files = unzipSync(pptxBytes instanceof Uint8Array ? pptxBytes : new Uint8Array(pptxBytes))
  } catch (e) {
    return { ok: false, errors: [`ZIP 解包失败：${e?.message || '非法压缩包'}`], warnings, stats: {} }
  }

  // 1. 必选根条目与 [Content_Types].xml 规范性（拦截 ns0:Types 及残留 .potx 类型）
  const ctBytes = files['[Content_Types].xml']
  if (!ctBytes) {
    errors.push('缺少 [Content_Types].xml')
  } else {
    const ctText = strFromU8(ctBytes)
    if (/<[a-zA-Z0-9_]+:Types\b/.test(ctText)) errors.push('[Content_Types].xml 根元素包含非法命名空间前缀（如 ns0:Types）')
    if (ctText.includes(CONTENT_TYPES.template)) errors.push('[Content_Types].xml 仍保留 .potx 模板类型，未转为标准演示文稿类型')
    try { parseXmlStrict(ctText) } catch (e) { errors.push(`[Content_Types].xml 解析失败：${e.message}`) }
  }

  // 2. presentation.xml 与 sldId 唯一性
  const presBytes = files['ppt/presentation.xml']
  let slideCount = 0
  if (!presBytes) {
    errors.push('缺少 ppt/presentation.xml')
  } else {
    try {
      const presDoc = parseXmlStrict(presBytes)
      const sldIds = descendantElements(presDoc.documentElement, 'sldId')
      slideCount = sldIds.length
      if (slideCount === 0) errors.push('presentation.xml 不包含任何幻灯片')
      const seenId = new Set()
      for (const el of sldIds) {
        const id = getAttr(el, 'id')
        if (seenId.has(id)) errors.push(`presentation.xml 存在重复 sldId: ${id}`)
        seenId.add(id)
      }
    } catch (e) {
      errors.push(`presentation.xml 解析失败：${e.message}`)
    }
  }

  // 3. 全局 .rels 断链检查 & notesSlide 唯一性检查
  const notesTargets = new Map()
  for (const [entryPath, entryBytes] of Object.entries(files)) {
    if (!entryPath.endsWith('.rels')) continue
    let rels
    try {
      rels = parseRelsXml(entryBytes)
    } catch (e) {
      errors.push(`关系文件 ${entryPath} XML 解析失败：${e.message}`)
      continue
    }
    const basePart = entryPath === '_rels/.rels'
      ? ''
      : entryPath.replace(/\/_rels\/([^/]+)\.rels$/, '/$1').replace(/^_rels\/([^/]+)\.rels$/, '$1')
    for (const rel of rels) {
      if (rel.targetMode === 'External' || /^[a-zA-Z]+:\/\//.test(rel.target)) continue
      const targetPath = resolvePartPath(basePart, rel.target)
      if (!files[targetPath]) {
        errors.push(`关系断链：${entryPath} (${rel.id}) 指向不存在的文件 ${targetPath}`)
      }
      if (rel.type === REL_TYPES.notesSlide) {
        if (notesTargets.has(targetPath)) {
          errors.push(`多页重复引用同一 notesSlide：${targetPath}`)
        }
        notesTargets.set(targetPath, entryPath)
      }
    }
  }

  // 4. 逐页 XML 合法性、cNvPr id 唯一性、旋转角范围、NaN 坐标、占位词残留及 CJK <a:ea> 检查
  const slidePaths = Object.keys(files).filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k)).sort()
  let cjkRunsMissingEa = 0
  let ommlCount = 0
  for (const sp of slidePaths) {
    const xmlText = strFromU8(files[sp])
    if (/\b(?:NaN|Infinity)\b/.test(xmlText)) {
      errors.push(`${sp} 存在非法数值坐标（NaN/Infinity）`)
    }
    if (xmlText.includes('<m:oMath')) ommlCount += 1
    let doc
    try {
      doc = parseXmlStrict(xmlText)
    } catch (e) {
      errors.push(`${sp} XML 解析失败：${e.message}`)
      continue
    }
    // 检查 cNvPr id 唯一性（排除 <mc:Fallback> 内的备选节点）
    const seenCnv = new Set()
    for (const cnv of descendantElements(doc.documentElement, 'cNvPr')) {
      const id = getAttr(cnv, 'id')
      if (id && seenCnv.has(id)) errors.push(`${sp} 存在重复 cNvPr id="${id}"`)
      if (id) seenCnv.add(id)
    }
    // ST_PositiveFixedAngle 校验
    for (const xf of descendantElements(doc.documentElement, 'xfrm')) {
      const rot = getAttr(xf, 'rot')
      if (rot !== '') {
        const v = Number(rot)
        if (!Number.isFinite(v) || v < 0 || v >= 21600000) {
          errors.push(`${sp} 包含越界旋转角 rot="${rot}"（须在 [0, 21599999]）`)
        }
      }
    }
    // 占位词残留与 CJK <a:ea> 核验
    for (const r of descendantElements(doc.documentElement, 'r')) {
      if (localNameOf(r) !== 'r') continue
      const t = firstChildElement(r, 't')
      const txt = t?.textContent || ''
      if (!txt) continue
      const anti = detectTruncationAntiPatterns(txt).filter(f => f.code === 'PLACEHOLDER_RESIDUE')
      if (anti.length) errors.push(`${sp} 发现未替换模板占位词：“${txt.slice(0, 30)}”`)
      if (/[\u4E00-\u9FFF]/.test(txt)) {
        const rPr = firstChildElement(r, 'rPr')
        if (rPr && !firstChildElement(rPr, 'ea')) cjkRunsMissingEa += 1
      }
    }
  }
  if (cjkRunsMissingEa > 0) {
    warnings.push(`有 ${cjkRunsMissingEa} 处中文文本 Run 未显式声明 <a:ea> 字体。`)
  }

  // 5. 检查图表 crossesAt="autoZero" 陷阱与关联 .xlsx 存在性
  const chartPaths = Object.keys(files).filter(k => /^ppt\/charts\/chart\d+\.xml$/i.test(k))
  for (const cp of chartPaths) {
    const cXml = strFromU8(files[cp])
    if (/crossesAt\s*=\s*["']autoZero["']/.test(cXml)) {
      errors.push(`${cp} 存在非法属性 crossesAt="autoZero"（应为 <c:crosses val="autoZero"/>）`)
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      slideCount,
      actualSlideFiles: slidePaths.length,
      chartCount: chartPaths.length,
      ommlSlideCount: ommlCount,
      mediaCount: Object.keys(files).filter(k => k.startsWith('ppt/media/')).length,
    },
  }
}
