// 用隔离的官方 DSH 宿主验证可浏览、可插入的真实样例，以及窄窗口内的样例选择器。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sampleCaptions, sampleReferenceUrl } from '../src/plotfig-sample-captions.js'
import { PLOTFIG_TEMPLATES } from '../src/plotfig-templates.js'

export async function verifyPlotfigSamples(page, screenshots) {
  await page.getByRole('button', { name: '绘图库', exact: true }).first().click()
  const library = page.getByRole('region', { name: '可编辑科研绘图库', exact: true })
  const gallery = library.getByRole('region', { name: '论文绘图样例', exact: true })
  await gallery.waitFor()
  for (const sample of PLOTFIG_TEMPLATES.filter(t => t.category)) {
    await gallery.getByRole('button', { name: sample.category, exact: true }).click()
    await gallery.getByRole('button', { name: 'English', exact: true }).click()
    const preview = gallery.getByRole('img', { name: sampleCaptions[sample.id].titleEn, exact: true })
    assert.deepEqual(await preview.evaluate(async img => {
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    }), [sample.width, sample.height])
    const fit = await preview.evaluate(img => {
      const picture = img.getBoundingClientRect()
      const frame = img.parentElement
      return {
        shapeError: Math.abs(picture.height - picture.width * img.naturalHeight / img.naturalWidth),
        frameError: Math.max(Math.abs(frame.clientWidth - picture.width), Math.abs(frame.clientHeight - picture.height)),
      }
    })
    assert.ok(fit.shapeError < 1 && fit.frameError < 1, sample.id + ' 的预览边框应贴合原始画幅')
    assert.equal(await gallery.getByRole('link').getAttribute('href'),
      sampleReferenceUrl(sample.reference))
  }
  assert.equal(await library.getByRole('article').count(), 0, '只浏览样例不创建记录')
  await gallery.getByRole('button', { name: '中文', exact:true }).click()
  await gallery.getByRole('button', { name: '机理剖面图' }).click()
  await gallery.screenshot({ path: join(screenshots, 'figure-samples-library.png') })
  await gallery.getByRole('button', { name: '使用此样例' }).click()
  const record = library.getByRole('article').filter({ hasText: '水如何穿过多孔陶板' })
  await record.waitFor()

  await library.getByRole('button', { name: '+ 新建画板' }).click()
  await page.getByRole('menuitem', { name: '浏览论文图例' }).click()
  const dialog = page.getByRole('dialog', { name: '论文绘图样例', exact: true })
  await dialog.waitFor()
  await page.setViewportSize({ width: 560, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await dialog.getByRole('button', { name: '定量结果组合图' }).click()
  await dialog.getByRole('img', { name: '覆盖层怎样改变土柱失水' }).evaluate(img => img.decode())
  await dialog.getByRole('button', { name: '原尺寸查看' }).click()
  const scroll = dialog.getByRole('region', { name: '可滚动原尺寸图例' })
  assert.ok(await scroll.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight > el.clientHeight))
  await scroll.evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight))
  await dialog.getByRole('button', { name: '适应宽度' }).click()
  const bounds = await dialog.getByRole('button', { name: '使用此样例' }).boundingBox()
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 560 && bounds.y + bounds.height <= 720)
  await dialog.screenshot({ path: join(screenshots, 'figure-samples-dark-narrow.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await library.getByRole('article').count(), 1)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 860 })
  await record.dblclick()

  const editor = page.getByRole('region', { name: '科研绘图侧边面板', exact: true }).first()
  await editor.locator('.jds-pf-canvas-item').waitFor()
  await editor.getByRole('button', { name: '+ 模板 / 画布' }).click()
  await page.getByRole('menuitem', { name: '浏览论文图例' }).click()
  await dialog.getByRole('button', { name: '闭环优化图' }).click()
  await dialog.getByRole('button', { name:'English', exact:true }).click()
  await dialog.getByRole('button', { name: '使用此样例' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const stage = editor.locator('.jds-pf-canvas-item')
  const objectLabel = stage.locator('.jds-pf-text-content').filter({ hasText: 'Controller' })
  await objectLabel.waitFor()
  // 光功率场在采样轨迹下方，编辑器的实际命中顺序必须与 SVG 预览、导出相同。
  const hasOverlay = await stage.evaluate(surface => {
    const sampleLines = Array.from(surface.querySelectorAll('.jds-pf-connector-svg')).find(svg =>
      svg.querySelector('path[stroke="#20333d"][stroke-width="2.3"]'))
    const heatCell = surface.querySelector('.is-shape[title^="预测均值 μ ≥"]')
    return sampleLines && heatCell && Number(sampleLines.style.zIndex) > Number(heatCell.style.zIndex)
  })
  assert.ok(hasOverlay)
  const inspector = editor.getByRole('button', { name: '图层与微调', exact: true })
  const search = editor.getByRole('searchbox', { name: '搜索图层或分组' })
  const wasOpen = await search.isVisible()
  if (!wasOpen) await inspector.click()
  const opticalGroup = editor.getByRole('button', { name: /A · Optical bench/ })
  assert.equal(await opticalGroup.getAttribute('aria-expanded'), 'false')
  await opticalGroup.click()
  const controllerRow = editor.getByRole('option').filter({ hasText: 'Controller' }).first()
  await controllerRow.waitFor()
  await search.fill('Controller')
  await controllerRow.click()
  assert.equal(await controllerRow.getAttribute('aria-selected'), 'true')
  await search.fill('')
  await editor.screenshot({ path: join(screenshots, 'figure-samples-layer-groups.png') })
  if (!wasOpen) await editor.getByRole('button', { name: '收起图层与微调栏' }).click()
  await editor.screenshot({ path: join(screenshots, 'figure-samples-editor.png') })
  const housing = stage.locator('.is-shape[title="准直光源正面"]')
  const hit = await housing.evaluate(el => {
    const path = el.querySelector('path')
    const box = path.getBoundingClientRect()
    for (const row of [.5, .65, .35]) for (const col of [.5, .3, .7]) {
      const x = box.left + box.width * col, y = box.top + box.height * row
      if (document.elementFromPoint(x, y) === path) return { x, y, left: parseFloat(el.style.left) }
    }
  })
  assert.ok(hit, '可以直接命中轴测光源的前壁')
  await page.mouse.move(hit.x, hit.y)
  await page.mouse.down()
  await page.mouse.move(hit.x + 12, hit.y + 5, { steps: 5 })
  await page.mouse.up()
  assert.ok(await housing.evaluate((el, left) => parseFloat(el.style.left) > left + 2, hit.left))
  await objectLabel.dblclick()
  const input = stage.locator('textarea.jds-pf-inline-textarea')
  await input.fill('Angle control')
  await input.press('Escape')
  await stage.locator('.jds-pf-text-content').filter({ hasText: 'Angle control' }).waitFor()
  await editor.getByRole('button', { name: '导出此图', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /导出当前图真矢量分层 SVG/ }).click(),
  ])
  const svg = await readFile(await download.path(), 'utf8')
  assert.match(svg, /Angle control/)
  assert.doesNotMatch(svg, /<image\b/)
  await editor.getByRole('button', { name: '导出此图', exact: true }).click()
  const [printDownload] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('menuitem', { name: '导出论文双栏 SVG（183 mm）' }).click(),
  ])
  const printed = await readFile(await printDownload.path(), 'utf8')
  assert.match(printed, /width="183mm"/)
  assert.match(printed, /<title>Sequential alignment of a tip–tilt mirror<\/title>/)
  assert.match(printed, /<desc>[^<]*simulated/)
  assert.doesNotMatch(printed, /<tspan[^>]*>[^<]*simulated/)
  await editor.getByRole('button', { name: '+ 模板 / 画布' }).click()
  await page.getByRole('menuitem', { name: '浏览论文图例' }).click()
  await dialog.getByRole('button', { name: '综述圆盘图' }).click()
  await dialog.getByRole('button', { name: 'English', exact: true }).click()
  await dialog.getByRole('button', { name: '使用此样例' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const curved = stage.locator('textPath').filter({ hasText: 'Packed rock' })
  await curved.waitFor()
  assert.equal(await stage.locator('textPath').count(), 15)
  // 命中真实字形，以验证扇区中未绘文字的大片区域不会遮挡相邻的图示和标签。
  const xy = await curved.evaluate(el=>{
    const text=el.parentNode, matrix=el.getScreenCTM()
    for(let i=0;i<text.getNumberOfChars();i++){
      const p=text.getExtentOfChar(i), c=new DOMPoint(p.x+p.width/2,p.y+p.height/2).matrixTransform(matrix)
      if(el.contains(document.elementFromPoint(c.x,c.y)) || document.elementFromPoint(c.x,c.y)===text) return [c.x,c.y]
    }
  })
  assert.ok(xy)
  await page.mouse.dblclick(...xy)
  await stage.locator('textarea').fill('Rock bed')
  await stage.locator('textarea').press('Escape')
  await stage.locator('textPath').filter({hasText:'Rock bed'}).waitFor()
  await editor.getByRole('button', { name: '导出此图', exact:true }).click()
  const [wheelDownload] = await Promise.all([page.waitForEvent('download'),page.getByRole('menuitem',{name:'导出论文双栏 SVG（183 mm）'}).click()])
  const wheel=await readFile(await wheelDownload.path(),'utf8')
  assert.match(wheel,/<textPath[^>]*>Rock bed<\/textPath>/)
  assert.equal((wheel.match(/<textPath /g)||[]).length,15)
}
