// 用科研制图软件常见的 SVG 文件头核对 Host 资产登记的像素尺寸与宽高比。
import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectImageBytes } from '../src/plotfig-pixels.js'

function dimensions(xml) {
  const { mime, width, height } = inspectImageBytes(Buffer.from(xml))
  assert.equal(mime, 'image/svg+xml')
  return [width, height]
}

test('只从真正的 SVG 根元素读取尺寸，兼容 XML 声明、长注释和出版软件的 DOCTYPE', () => {
  const xml = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<!-- <svg width="1" height="1"/> ${'研究数据'.repeat(1500)} -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg aria-label='a > b width="2"' viewBox="-20, .5, 9.6e2, 320">
<g><rect width="20" height="20"/></g></svg>`
  assert.deepEqual(dimensions(xml), [960, 320])
  assert.deepEqual(dimensions('<svg><rect width="9" height="8"/></svg>'), [1024, 768])
  assert.throws(() => dimensions('<?xml version="1.0"?><document><svg width="6"/></document>'), /不支持/)
})

test('解析绝对长度并从 viewBox 推导百分比尺寸和缺失的单边', () => {
  for (const [attrs, expected] of [
    ['width="100%" height="100%" viewBox="0 0 960 320"', [960, 320]],
    ['width="6in" height="4in"', [576, 384]],
    ['width="183mm" height="7.62cm"', [692, 288]],
    ['width="72pt" height="6pc"', [96, 96]],
    ['width="2in" height="100%" viewBox="0 0 300 100"', [192, 64]],
    ['height="1e2px" viewBox="0 0 3 2"', [150, 100]],
    ['width="120" height="40"', [120, 40]],
  ]) assert.deepEqual(dimensions('<svg ' + attrs + '/>'), expected, attrs)
})
