import assert from 'node:assert/strict'
import test from 'node:test'
import { extractFigureDelivery } from '../src/plotfig-delivery.js'

test('从真实 Markdown 交付链接识别本地 SVG，保留工作区路径，并把同名预览合并到源稿', () => {
  const text = [
    '![预览](plots/result.png) [矢量稿](./plots/result.svg "图一")',
    '[系统图][sys] ![原图](<file:///C:/My%20project/图%232.svg>)',
    '[sys]: <D:/My Project/图 (a).SVG>',
    '<dsh-resource://file/session/this/other%20figure.svg>',
    '[论文配图](dsh-resource://file/absolute/tmp/final.svg)',
    '[画板](dsh-resource://jadense-figure/ab-science)',
    '![其余预览](summary.webp) [PNG](summary.png)',
  ].join('\n\n')
  assert.deepEqual(extractFigureDelivery(text, 'this'), {
    files: [
      { filePath: 'plots/result.svg' }, { filePath: 'D:/My Project/图 (a).SVG' },
      { filePath: 'C:/My project/图#2.svg' }, { filePath: 'other figure.svg' },
      { filePath: '/tmp/final.svg' }, { previewPath: 'summary.png' },
    ],
    linkedFigures: ['dsh-resource://jadense-figure/ab-science'],
  })
})

test('代码示例、远程资源、其他会话的地址以及未引用的中间文件不构成交付', () => {
  const text = [
    '`[示例](example.svg)`', '```md\n![中间图](tmp.svg)\n```',
    '[远程](https://example.com/diagram.svg)', '![](//example.com/p.png)',
    '[外部会话](dsh-resource://file/session/other/figure.svg)',
    '[路径](dsh-resource://file/session/this/%XX.svg)', '[未使用]: elsewhere.svg',
    '使用 helper.svg 制作草稿。', '![原生预览](/api/file?path=D%3A%2Fplot%202.png)',
    '[原生资源](dsh-app://app/api/file?path=D%3A%2Fplot%202.svg)',
  ].join('\n\n')
  assert.deepEqual(extractFigureDelivery(text, 'this'), { files: [{ filePath: 'D:/plot 2.svg' }], linkedFigures: [] })
  assert.deepEqual(extractFigureDelivery('<dsh-resource://file/session/this/file.svg>', 'this').files, [{ filePath: 'file.svg' }])
})

test('只将有明确对应关系的工作区脚本与其 SVG 配对', () => {
  const parse = text => extractFigureDelivery(text, 'this').files
  assert.deepEqual(parse('[图](figures/mean.svg) [重绘](scripts/draw.R)'), [
    { filePath: 'figures/mean.svg', scriptPath: 'scripts/draw.R' },
  ])
  assert.deepEqual(parse('[a](one/plot.svg) [b](two/plot.svg) [a脚本](one/plot.py) [其他](draw.mjs)'), [
    { filePath: 'one/plot.svg', scriptPath: 'one/plot.py' }, { filePath: 'two/plot.svg' },
  ])
  assert.deepEqual(parse('[图](plot.svg) [旧](plot.js) [新](plot.py) [重复](./plot.py)'), [{ filePath: 'plot.svg' }])
  assert.deepEqual(parse('![图](plot.png) [重绘](plot.mjs) [外链](https://example.org/plot.py)'), [
    { previewPath: 'plot.png', scriptPath: 'plot.mjs' },
  ])
  assert.deepEqual(parse('![图](plot.png) [不明确](draw.py)'), [{ previewPath: 'plot.png' }])
  assert.deepEqual(parse('[成图](mean.svg) ![样片](sample.png) [重绘](draw.py)'), [
    { filePath: 'mean.svg', scriptPath: 'draw.py' }, { previewPath: 'sample.png' },
  ])
  assert.deepEqual(parse('[文档](notes.md) [重绘](plot.py)'), [])
  assert.deepEqual(parse('[图](figures/mean.svg) [HTML 源稿](figures/mean.html)'), [
    { filePath: 'figures/mean.svg', scriptPath: 'figures/mean.html' },
  ])
})
