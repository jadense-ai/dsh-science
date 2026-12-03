import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildMultiThemeFixture } from './fixtures/slides-fixtures.js'
import { createSolidPng, decodePngRgba } from '../src/plotfig-pixels.js'
import { strFromU8, strToU8, unzipSync, zipSync } from '../src/slides-ooxml.js'
import { renderTemplateSourcePage, renderTemplateSourcePart } from '../src/slides-source-preview.js'

test('原稿第 2 页按声明次序渲染本页的整页底图和可编辑文字', async () => {
  const files = unzipSync(buildMultiThemeFixture())
  const slidePath = 'ppt/slides/slide3.xml' // fixture declares pages 1, 3, 4, 2 in this order
  const table = `<p:graphicFrame><p:xfrm><a:off x="6000000" y="4000000"/><a:ext cx="3000000" cy="1000000"/></p:xfrm>
    <a:graphic><a:graphicData><a:tbl><a:tblGrid><a:gridCol w="3000000"/></a:tblGrid>
    <a:tr h="1000000"><a:tc><a:txBody><a:p><a:r><a:t>表格</a:t></a:r></a:p></a:txBody>
    <a:tcPr><a:solidFill><a:srgbClr val="9933CC"/></a:solidFill></a:tcPr></a:tc></a:tr>
    </a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  files[slidePath] = strToU8(strFromU8(files[slidePath])
    .replace('<p:sld ', '<p:sld showMasterSp="0" ')
    .replace(/<p:bg>[\s\S]*?<\/p:bg>/, '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rImage"/></a:blipFill></p:bgPr></p:bg>')
    .replace('<p:spPr/>', '<p:spPr><a:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="8000000" cy="1000000"/></a:xfrm></p:spPr>')
    .replace('<a:r><a:t>', '<a:r><a:rPr sz="4200"><a:solidFill><a:srgbClr val="CC0000"/></a:solidFill></a:rPr><a:t>')
    .replace('</p:spTree>', `${table}<p:graphicFrame/></p:spTree>`))
  files['ppt/media/page.png'] = createSolidPng(2, 2, 20, 100, 125)
  const relPath = 'ppt/slides/_rels/slide3.xml.rels'
  files[relPath] = strToU8(strFromU8(files[relPath]).replace('</Relationships>',
    '<Relationship Id="rImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/page.png"/></Relationships>'))
  const font = fileURLToPath(new URL('../dist/NotoSansHans-Regular.otf', import.meta.url))
  const { png, warnings } = await renderTemplateSourcePage(zipSync(files), 2, { maxWidth: 640, catalog: { faces: [{ source: 'bundled', path: font }] } })
  const { width, height, data } = decodePngRgba(png)
  assert.equal(width, 640)
  assert.equal(height, 360)
  assert.deepEqual([...data.slice(0, 4)], [20, 100, 125, 255])
  assert.ok(data.some((v, i) => i % 4 === 0 && v > 150 && data[i + 1] < 50), 'source text appears on top of the source image')
  const tablePixel = (width * 240 + 430) * 4
  assert.deepEqual([...data.slice(tablePixel, tablePixel + 4)], [153, 51, 204, 255])
  assert.ok(warnings.some(w => w.includes('SmartArt')))
})

test('原稿页码不存在时报告可读的样页范围', async () => {
  const bytes = buildMultiThemeFixture({ slideOrder: [] })
  await assert.rejects(renderTemplateSourcePage(bytes, 1), /共有 0 张样页/)
})

test('零样页 POTX 可按原稿顺序查看母版和独立版式，解析主题中的背景图片关系', async () => {
  const files = unzipSync(buildMultiThemeFixture({ slideOrder: [], blankGreenLayout: true }))
  const edit = (path, transform) => { files[path] = strToU8(transform(strFromU8(files[path]))) }
  edit('[Content_Types].xml', xml => xml.replace('presentationml.presentation.main+xml', 'presentationml.template.main+xml'))
  edit('ppt/slideMasters/slideMaster2.xml', xml => xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/,
    '<p:bg><p:bgRef idx="1002"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'))
  edit('ppt/theme/theme2.xml', xml => xml.replace('<a:bgFillStyleLst/>', `<a:bgFillStyleLst>
    <a:solidFill><a:srgbClr val="112233"/></a:solidFill>
    <a:blipFill><a:blip xmlns:rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships" rel:embed="bgImage"/></a:blipFill>
    </a:bgFillStyleLst>`))
  files['ppt/theme/_rels/theme2.xml.rels'] = strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="bgImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/master-bg.png"/>
    </Relationships>`)
  files['ppt/media/master-bg.png'] = createSolidPng(4, 4, 31, 83, 125)
  const bytes = zipSync(files)
  const options = { maxWidth: 320, catalog: { faces: [] } }
  const samplePixel = async (kind, index) => {
    const { png } = await renderTemplateSourcePart(bytes, { kind, index }, options)
    const { data, width } = decodePngRgba(png)
    const offset = (width * 78 + 120) * 4
    return [...data.slice(offset, offset + 4)]
  }
  assert.deepEqual(await samplePixel('masters', 2), [31, 83, 125, 255])
  // The fourth declared layout points to slideLayout3.xml, whose green fill overrides the master.
  assert.deepEqual(await samplePixel('layouts', 4), [230, 245, 223, 255])
  await assert.rejects(renderTemplateSourcePart(bytes, { kind: 'layouts', index: 5 }, options), /共有 4 个版式/)
  await assert.rejects(renderTemplateSourcePart(bytes, { kind: 'slides', index: 1 }, options), /共有 0 张样页/)
})
