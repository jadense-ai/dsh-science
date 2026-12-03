import assert from 'node:assert/strict'
import test from 'node:test'
import { createSolidPng } from '../src/plotfig-pixels.js'
import { parseXmlStrict, REL_TYPES } from '../src/slides-ooxml.js'
import { describeSourceLayers } from '../src/slides-source-layers.js'
import { renderSourceLayerText } from '../src/slides-svg.js'

test('选中图层片段遵循源顺序，保留组合、去字版与独立渐变，图片只引用包内资源', () => {
  const transform = '<a:xfrm rot="600000"><a:off x="0" y="0"/><a:ext cx="400000" cy="300000"/></a:xfrm>'
  const gradient = '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="112233"/></a:gs></a:gsLst></a:gradFill>'
  const box = id => `<p:sp><p:nvSpPr><p:cNvPr id="${id}"/></p:nvSpPr><p:spPr>${transform}${gradient}</p:spPr>
    <p:txBody><a:bodyPr lIns="95250" anchor="ctr"/><a:p><a:r><a:rPr sz="1600"><a:latin typeface="Example Font"/></a:rPr><a:t>SOURCE</a:t></a:r></a:p></p:txBody></p:sp>`
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="60"/></p:nvPicPr><p:blipFill><a:blip r:embed="rImg"/></p:blipFill><p:spPr>${transform}</p:spPr></p:pic>`
  const doc = parseXmlStrict(`<p:spTree xmlns:p="urn:p" xmlns:a="urn:a" xmlns:r="urn:r" xmlns:mc="urn:mc">
    <p:nvGrpSpPr><p:cNvPr id="1"/></p:nvGrpSpPr>
    ${box(17)}
    <p:grpSp><p:nvGrpSpPr><p:cNvPr id="18"/></p:nvGrpSpPr>${box(58)}${pic}</p:grpSp>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="20"/></p:nvGraphicFramePr></p:graphicFrame>
    <mc:AlternateContent><mc:Fallback>${box(74)}</mc:Fallback></mc:AlternateContent>
  </p:spTree>`)
  const slide = { path: 'ppt/slides/slide9.xml', tree: doc.documentElement, rels: [{ id: 'rImg', type: REL_TYPES.image, target: '../media/a.png' }] }
  const rows = describeSourceLayers({
    slide, files: { 'ppt/media/a.png': createSolidPng(2, 2) }, colorMap: {}, theme: { colors: { dk1: '#000000' } },
    size: { cx: 6096000, cy: 3429000, widthPx: 1280, heightPx: 720 },
  })
  assert.deepEqual(rows.map(r => r.shapeId), ['17', '18', '20'])
  assert.match(rows[0].svg, /scale\(2 2\)/)
  assert.match(rows[0].svg, /SOURCE/)
  assert.doesNotMatch(rows[0].shapeSvg, /SOURCE|<text/)
  assert.match(rows[0].shapeSvg, /<rect/)
  assert.deepEqual(rows[0].families, ['Example Font'])
  const replaced = renderSourceLayerText(rows[0], 'A&B\nnew')
  assert.match(replaced, /transform="scale\(2 2\) rotate\(10 /)
  assert.match(replaced, /x="10".*Example Font/)
  assert.match(replaced, /A&amp;B/)
  assert.match(replaced, />new<\/text>/)
  assert.doesNotMatch(replaced, /SOURCE/)
  assert.equal(renderSourceLayerText(rows[0], 'SOURCE').match(/<text.*?<\/text>/)[0], rows[0].svg.match(/<text.*?<\/text>/)[0])
  assert.match(rows[1].svg, /href="ppt\/media\/a.png"/)
  assert.match(rows[1].svg, /SOURCE/)
  assert.doesNotMatch(rows[1].svg, /base64/)
  assert.notEqual(rows[0].defs[0], rows[1].defs[0])
  assert.ok(rows[2].warnings.length)
})
