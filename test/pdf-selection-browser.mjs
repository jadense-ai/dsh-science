// 通过 smoke.mjs --package <本地包> --pdf-selection-only 在隔离宿主中检查实际划词、批注保存和重新打开。
import assert from 'node:assert/strict'
import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createSampleAcademicPdf } from './pdf-fixture.js'

// 合成 PDF 的第 1 页为 595 × 842 pt。按原件 Helvetica 字宽与排版矩阵计算三个片段的边界。
const expectedLines = [
  { text: 'Introduction', left: 64.842, right: 132.767, baseline: 144, size: 13 },
  { text: 'Room-temperature exciton lifetime reaches 420 ps under hBN encapsulation.', left: 54, right: 429.991, baseline: 164, size: 11 },
  { text: '2 Experimental', left: 54, right: 140.697, baseline: 186, size: 13 },
]

function assertPdfBounds(rects, label) {
  assert.equal(rects.length, expectedLines.length, label + ' 应只包含三个单行矩形')
  for (const [index, { x, y, w, h }] of rects.entries()) {
    const { left, right, baseline, size } = expectedLines[index]
    const actualLeft = x * 595
    const actualRight = (x + w) * 595
    const centerY = (y + h / 2) * 842
    assert.ok(Math.abs(actualLeft - left) < 2 && Math.abs(actualRight - right) < 2,
      `${label} 第 ${index + 1} 行期望 ${left}–${right} pt，实测 ${actualLeft}–${actualRight} pt`)
    assert.ok(centerY >= baseline - size && centerY <= baseline + 2, label + ' 的高亮应覆盖该行文字')
  }
}

export async function verifyPdfSelection(page) {
  const title = 'Synthetic Multiline Selection Geometry'
  const libraryButton = page.getByRole('button', { name: '文献库', exact: true }).first()
  await libraryButton.click()
  const library = page.getByRole('region', { name: '本地结构化文献库', exact: true })
  const paperRow = library.getByRole('article').filter({ hasText: title })
  await library.locator('input[type="file"]').setInputFiles({
    name: 'selection.pdf', mimeType: 'application/pdf', buffer: createSampleAcademicPdf({ title }),
  })
  await paperRow.getByText('PDF · 2页', { exact: true }).waitFor()
  const [pdfRequest] = await Promise.all([
    page.waitForRequest(request => new URL(request.url()).pathname === '/api/jadensePaper/pdf'),
    paperRow.getByRole('button', { name: '阅读', exact: true }).click(),
  ])
  const reader = page.getByRole('region', { name: '学术阅读器：' + title })
  const sheet = reader.locator('.jds-pdf-page-sheet[data-page-number="1"]')
  const layer = sheet.locator('.jds-pdf-text-layer')
  await layer.getByText(expectedLines[1].text, { exact: true }).waitFor()

  // 选择第一行的后半部分、中间整行及最后一行的前半部分。模拟与 PDF 字体明显不同的宿主字体。
  const selection = await layer.evaluate((container, texts) => {
    container.style.fontFamily = 'monospace'
    const sheetBounds = container.getBoundingClientRect()
    const ranges = texts.map(text => {
      const span = [...container.querySelectorAll('span')].find(node =>
        node.firstChild?.nodeType === Node.TEXT_NODE && node.textContent.includes(text))
      const offset = span.textContent.indexOf(text)
      const range = new Range()
      range.setStart(span.firstChild, offset)
      range.setEnd(span.firstChild, offset + text.length)
      return range
    })
    const range = new Range()
    range.setStart(ranges[0].startContainer, ranges[0].startOffset)
    range.setEnd(ranges[2].endContainer, ranges[2].endOffset)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    container.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    return {
      text: sel.toString().replace(/\s+/g, ' ').trim(),
      lines: ranges.map(line => {
        const bounds = line.getBoundingClientRect()
        return {
          x: (bounds.left - sheetBounds.left) / sheetBounds.width,
          y: (bounds.top - sheetBounds.top) / sheetBounds.height,
          w: bounds.width / sheetBounds.width,
          h: bounds.height / sheetBounds.height,
        }
      }),
    }
  }, expectedLines.map(line => line.text))
  const expectedText = expectedLines.map(line => line.text).join(' ')
  assertPdfBounds(selection.lines, '浏览器原生选区')
  assert.equal(selection.text, expectedText, '跨行复制的文字应保留词间分隔')

  await reader.getByRole('button', { name: '玉绿高亮', exact: true }).click()
  async function checkHighlight(label, color) {
    const highlights = sheet.locator(`.jds-pdf-highlights rect[fill="${color}"]`)
    await highlights.first().waitFor()
    await highlights.nth(3).waitFor({ state: 'hidden' })
    const rects = await highlights.evaluateAll(nodes => nodes.map(node => ({
      x: node.x.baseVal.value / 1000, y: node.y.baseVal.value / 1000,
      w: node.width.baseVal.value / 1000, h: node.height.baseVal.value / 1000,
    })))
    assertPdfBounds(rects, label)
  }
  const jade = 'rgba(22, 207, 140, 0.27)'
  await checkHighlight('保存后的批注', jade)
  const paperId = pdfRequest.postDataJSON().id
  assert.match(paperId, /^p_[\da-f]+$/)
  const noteFile = join(process.env.DSH_HOME, 'jadense/library/.jadense/papers', paperId, 'annotations.jsonl')
  const [saved] = (await readFile(noteFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(saved.quote, expectedText)
  assertPdfBounds(saved.rects, '磁盘批注')

  // 为同一合成论文附加旧版本产生过的批注：行间粘连、行尾超宽、中间一行留下两个重叠框。
  const oldRects = saved.rects.map(r => ({ ...r, w: r.w + 0.05 }))
  oldRects.splice(1, 0, { ...oldRects[1], y: oldRects[1].y + 0.002 })
  const legacy = {
    id: 'ann_synthetic_old', kind: 'highlight', page: 1, color: 'amber',
    quote: expectedLines.map(line => line.text).join(''), comment: 'legacy', rects: oldRects,
  }
  await appendFile(noteFile, JSON.stringify(legacy) + '\n')
  await page.reload()
  const welcome = page.getByRole('dialog').filter({ hasText: '登录 DeepSeek 账号，或添加 API Key' })
  await welcome.getByRole('button', { name: '添加 API Key', exact: true }).click()
  await page.getByRole('button', { name: '稍后配置', exact: true }).click()
  await libraryButton.click()
  await paperRow.getByRole('button', { name: '阅读', exact: true }).click()
  await layer.getByText(expectedLines[1].text, { exact: true }).waitFor()
  await checkHighlight('重新打开后的批注', jade)
  await checkHighlight('重新打开后的旧版批注', 'rgba(235, 170, 44, 0.29)')
}
