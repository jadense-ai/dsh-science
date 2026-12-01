// 扫描探针主图。薄膜场、逐行采集、边缘校正、残差与剖线共用同一个可复算的模拟试样。
import {
  axes,
  block,
  blue,
  fieldMap,
  grid,
  ink,
  key,
  mean,
  muted,
  orange,
  paper,
  projection,
  ramp,
  random,
  range,
  scale,
} from './plotfig-scientific-drawing.js'

export function scanObservation() {
  const nx = 49,
    ny = 37,
    lineIndex = 16
  const rng = random(67132)
  const grains = range(22).map(() => [
    0.13 + 0.72 * rng(),
    0.04 + 0.91 * rng(),
    0.035 + 0.035 * rng(),
    0.035 + 0.065 * rng(),
    5 + 17 * rng(),
  ])
  const truth = grid(nx, ny, (x, y) => {
    const hill = (cx, cy, wx, wy, h) => h * Math.exp(-(((x - cx) / wx) ** 2 + ((y - cy) / wy) ** 2))
    return (
      8 +
      hill(0.36 + 0.15 * y, 0.47, 0.105, 0.29, 88) +
      hill(0.67, 0.28, 0.095, 0.12, 67) +
      hill(0.59, 0.71, 0.14, 0.12, 56) +
      hill(0.29, 0.75, 0.08, 0.07, 36) +
      grains.reduce((v, params) => v + hill(...params), 0) +
      (4 * Math.sin(x * 34 + y * 8) + 2.3 * Math.cos(31 * y - 12 * x)) * Math.sin(Math.PI * x) ** 2
    )
  })
  const acquisition = truth.map((row, j) =>
    row.map((_, t) => {
      const col = j % 2 ? nx - 1 - t : t
      const noise = (rng() + rng() + rng() - 1.5) * 2.15 + 0.9 * Math.sin(t * 0.66 + j * 0.45)
      return row[col] + 12 * Math.sin(j * 0.72) + j * 0.22 + noise
    }),
  )
  const raw = acquisition.map((row, j) => (j % 2 ? row.slice().reverse() : row.slice()))
  const corrected = raw.map((r) => {
    const edge = mean([...r.slice(0, 3), ...r.slice(-3)]) - 8
    return r.map((v) => v - edge)
  })
  const residual = corrected.map((r, j) => r.map((v, i) => v - truth[j][i]))
  const rmse = (a) => Math.sqrt(mean(a.flatMap((r, j) => r.map((v, i) => (v - truth[j][i]) ** 2))))
  return { truth, acquisition, raw, corrected, residual, lineIndex, before: rmse(raw), after: rmse(corrected) }
}

/** 实际射线指向悬臂反光面，探针从该点向下接触薄膜；两个绑定点随器件拖动。 */
function apparatus(d, field, row) {
  const p = projection(93, 344, 1, 0.18, 0.58, -0.41)
  block(d, '测量台底座', p, -15, -20, -12, 375, 159, 15, ['#d7e2e3', '#94aaae', '#778f95', '#79949a'])
  const screw = []
  for (let i = 0; i < 17; i++)
    for (let j = 0; j < 7; j++) {
      const [x, y] = p(-6 + i * 22, -10 + j * 22, 3)
      screw.push(['M', x - 1.9, y], ['Q', x, y - 1.6, x + 1.9, y], ['Q', x, y + 1.6, x - 1.9, y], ['Z'])
    }
  d.path('光学平台安装孔阵列', screw, '#8fa4a9', '', 0)
  block(d, '压电叠堆底座', p, 60, 19, 4, 193, 95, 15, ['#788a98', '#586f7d', '#3c5261', '#506673'])
  for (let n = 0; n < 4; n++)
    block(d, '压电陶瓷叠片 ' + (n + 1), p, 74, 27, 19 + n * 7, 165, 80, 5, [
      '#b3b2c7',
      '#978ba8',
      '#817d98',
      '#818191',
    ])
  block(d, '承片台', p, 48, 13, 47, 216, 105, 9, ['#c4d1d2', '#9bafb1', '#82969c', '#739092'])
  block(d, '薄膜样品', p, 76, 23, 56, 158, 81, 5, ['#9bbcc1', '#6f989d', '#63858c', '#64888d'])
  const z = (u, v) => 61 + field[Math.min(36, Math.round(v * 36))][Math.min(48, Math.round(u * 48))] * 0.16
  for (let j = 0; j < 15; j++) {
    const v = j / 14,
      pts = range(34).map((i) => p(76 + (158 * i) / 33, 23 + 81 * v, z(i / 33, v)))
    d.trace('薄膜表面扫描纹理 ' + j, pts, j === 6 ? orange : '#3d8288', j === 6 ? 2.8 : 1.05)
  }
  block(d, '探针支座', p, 2, 82, 3, 27, 28, 144, ['#c1cccc', '#84979d', '#627780', '#637a81'])
  block(d, '悬臂夹具', p, 3, 78, 132, 73, 34, 15, ['#cfdbda', '#7f949a', '#627981', '#60777d'])
  const tip = p(158, 23 + (81 * row) / 36, z(0.52, row / 36)),
    hinge = [tip[0], tip[1] - 26]
  const jaw = p(76, 90, 140)
  d.poly(
    '硅悬臂反光面',
    [jaw, [jaw[0] + 5, jaw[1] - 6], [hinge[0] + 9, hinge[1] - 3], hinge],
    '#bdc5af',
    '#596b65',
    1.1,
  )
  const clamp = d.oval('悬臂固定点', ...jaw, 3.3, 3.3, ink),
    back = d.oval('探针悬点', ...hinge, 3.5, 3.5, ink)
  const contact = d.oval('样品接触点', ...tip, 3.4, 3.4, orange)
  d.line('悬臂力传递', ...jaw, ...hinge, ink, 1.9, { fromLayerId: clamp, toLayerId: back })
  d.poly('微型针尖', [[hinge[0] - 4, hinge[1]], [hinge[0] + 6, hinge[1] - 2], tip], '#596970')
  d.line('触针中心轴', ...hinge, ...tip, muted, 1.1, { fromLayerId: back, toLayerId: contact })
  const emission = [168, 179],
    sensor = [383, 171]
  block(d, '探测架固定脚', p, 252, 114, 4, 31, 29, 9, ['#bfcbce', '#91a4a9', '#687e88'])
  const base = p(269, 127, 13)
  d.poly(
    '读出器支撑立柱',
    [
      [base[0] - 3, base[1]],
      [base[0] + 4, base[1]],
      [389, 176],
      [383, 176],
    ],
    '#91a5ac',
    '#758c95',
    0.8,
  )
  d.trace(
    '读出器支撑高光',
    [
      [base[0], base[1] - 2],
      [386, 180],
    ],
    '#bbcccc',
    1.2,
  )
  const lens = [emission[0] * 0.42 + hinge[0] * 0.58, emission[1] * 0.42 + hinge[1] * 0.58]
  d.oval('聚焦透镜', ...lens, 5, 13, '#b9dadc', {
    stroke: '#5e979c',
    strokeWidth: 1.4,
    rotation: 44,
    opacity: 0.86,
  })
  d.trace(
    '透镜定位引线',
    [
      [lens[0] + 8, lens[1] - 9],
      [247, 181],
      [274, 181],
    ],
    '#9ba8ab',
    0.9,
  )
  d.text('聚焦透镜', 245, 157, 101, 14, { color: muted })
  d.poly(
    '光路光束截面',
    [
      [165, 178],
      [174, 179],
      [hinge[0] + 2, hinge[1]],
      [sensor[0] + 3, sensor[1] + 3],
      [sensor[0] - 3, sensor[1] - 2],
      hinge,
    ],
    '#fae2bc',
  )
  d.trace('入射与反射读出光路', [emission, hinge, sensor], orange, 2.4)
  d.poly(
    '激光头机身',
    [
      [110, 156],
      [148, 145],
      [181, 167],
      [161, 186],
      [122, 178],
    ],
    '#556e7e',
    '#405767',
    1.1,
  )
  d.poly(
    '激光头侧盖',
    [
      [110, 156],
      [122, 178],
      [161, 186],
      [150, 161],
    ],
    '#344c5a',
  )
  for (let i = 0; i < 5; i++)
    d.trace(
      '激光头散热槽',
      [
        [117 + i * 5.5, 157 - i * 1.4],
        [129 + i * 5.5, 165 - i * 1.4],
      ],
      '#8098a3',
      1.5,
    )
  d.oval('出光口', 166, 177, 6, 4, '#eed0a2')
  d.rect('分割探测器机壳', 369, 148, 39, 36, '#637994', { stroke: '#455873', strokeWidth: 1.5 })
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) d.rect('光电象限', 373 + i * 16, 152 + j * 13, 13, 10, '#d8c5aa')
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) d.oval('探测器固定铆点', 371 + i * 35, 150 + j * 32, 1.2, 1.2, '#c5d3d7')
  d.trace(
    '探测器信号电缆',
    [
      [407, 165],
      [446, 165],
      [462, 184],
      [495, 184],
    ],
    '#526d81',
    2,
  )
  d.text('激光二极管', 38, 136, 111, 14)
  d.text('分割探测器', 414, 137, 129, 14)
  d.text('差分读出', 494, 170, 110, 14, { color: muted })
  d.text('扫描方向', 452, 322, 110, 14, { color: orange })
  d.line('扫描方向', 456, 362, 506, 371, orange, 2.2, { arrowEnd: true })
  d.trace('压电台引线', [p(214, 0, 30), [437, 408], [475, 408]], muted, 1.15)
  d.text('XYZ 压电台', 477, 398, 142, 15)
}

export function scanPipeline(d) {
  const o = scanObservation(),
    teal = d.palette.primary
  const colors = ramp(['#211d42', '#394879', '#297b8a', '#79b7a0', '#e8d377', '#faf0bc'], 11)
  const diff = ramp(['#385f98', '#97bbd5', '#f5f5eb', '#dbab88', '#a54c37'], 11)
  d.panel('a', 9, 5, ['扫描装置', 'Scanning apparatus'])
  d.panel('b', 530, 5, ['逐行读数', 'Scan lines'])
  d.group('a')
  d.place([38, 137], [22, 8], 0.89, () => apparatus(d, o.truth, o.lineIndex))
  d.group('b')
  const x = 562,
    y = 57,
    w = 491
  for (let i = 0; i < 9; i++) {
    const j = i * 4,
      base = y + i * 23.6
    const a = o.raw[j].map((v, k) => [x + (k * w) / 48, base - v * 0.38])
    const b = o.corrected[j].map((v, k) => [x + (k * w) / 48, base - v * 0.38])
    d.trace('校正前行 ' + (j + 1), a, '#9ca7ac', 1.7, { dashed: true })
    d.trace('校正后行 ' + (j + 1), b, j === o.lineIndex ? orange : teal, j === o.lineIndex ? 2.9 : 1.6)
    if (i % 2 === 0) d.text(String(j + 1), 524, base - 10, 32, 14, { align: 'right', color: muted })
  }
  d.line('扫描行顺序', 1074, 45, 1074, 243, muted, 1.3, { arrowEnd: true })
  d.text('行序', 1057, 5, 46, 14, { color: muted })
  d.rect('边缘参考条（左）', x - 1, 34, 20, 214, blue, { opacity: 0.09 })
  d.rect('边缘参考条（右）', x + w - 19, 34, 20, 214, blue, { opacity: 0.09 })
  key(d, '原始读数', 577, 6, '#87979f', { dashed: true })
  key(d, '校正后', 707, 6, teal)
  key(d, '第 17 行', 865, 6, orange)
  const barX = x + w - 93,
    barY = 260
  d.line('扫描剖线横向标尺', barX, barY, barX + w / 8, barY, ink, 1.8)
  d.text('1 µm', barX + w / 8 + 2, barY - 11, 51, 12)
  const boxes = [
    [18, 'c', '原始高度', o.raw, colors, [-20, 140]],
    [290, 'd', '校正高度', o.corrected, colors, [-20, 140]],
    [562, 'e', '残差场', o.residual, diff, [-3, 3]],
  ]
  for (const [left, letter, label, field, cs, limits] of boxes) {
    d.panel(letter, left - 3, 269, [label, { c: 'Raw height', d: 'Corrected height', e: 'Residual field' }[letter]])
    const mapY = 294,
      mw = 252,
      mh = (mw * 6) / 8
    fieldMap(d, label, left, mapY, mw, mh, field, limits, cs)
    d.rect(label + '边框', left, mapY, mw, mh, '', { stroke: '#718384', strokeWidth: 1 })
    if (letter !== 'e') {
      const rowY = mapY + (o.lineIndex / 36) * mh
      d.line('第 17 行剖线衬底', left + 1, rowY, left + mw - 1, rowY, '#fdf9e8', 3.3)
      d.line('第 17 行剖线', left + 1, rowY, left + mw - 1, rowY, orange, 1.6, { dashed: true })
    }
    d.rect('比例尺底', left + 7, mapY + mh - 28, 76, 21, '#253539', { opacity: 0.8 })
    d.line('薄膜 1 微米比例尺', left + 11, mapY + mh - 17, left + 11 + mw / 8, mapY + mh - 17, paper, 2.3)
    d.text('1 µm', left + 13 + mw / 8, mapY + mh - 28, 40, 12, { color: paper })
    if (letter === 'e') d.text('0', left + 53, mapY + mh + 20, 45, 14, { align: 'center', color: muted })
    scale(d, left, mapY + mh + 11, 151, cs, limits[0], limits[1], letter === 'e' ? '误差 / nm' : '高度 / nm')
  }
  d.panel('f', 832, 269, ['高度剖线', 'Height profiles'])
  d.text('高度（nm）', 858, 269, 147, 15)
  const ax = axes(d, 865, 310, 232, 142, [0, 8], [-20, 120], [0, 2, 4, 6, 8], [-20, 20, 60, 100])
  const j = o.lineIndex
  d.trace(
    '原始剖线',
    o.raw[j].map((v, k) => [ax.X(k / 6), ax.Y(v)]),
    orange,
    1.6,
  )
  d.trace(
    '校正剖线',
    o.corrected[j].map((v, k) => [ax.X(k / 6), ax.Y(v)]),
    teal,
    2.6,
  )
  d.trace(
    '生成真值剖线',
    o.truth[j].map((v, k) => [ax.X(k / 6), ax.Y(v)]),
    ink,
    1.3,
    { dashed: true },
  )
  d.text('横向位置（µm）', 867, 478, 216, 15, { align: 'center' })
  key(d, '原始', 830, 507, orange)
  key(d, '校正', 907, 507, teal)
  key(d, '真值', 1027, 507, ink, { dashed: true })
}
