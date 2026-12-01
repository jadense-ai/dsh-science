// 两幅原创综述主图。轴测结构、程序合成形貌和边界条件曲线共用画板坐标，保留逐层编辑能力。
import {
  axes,
  block,
  blue,
  fieldMap,
  gold,
  grid,
  ink,
  key,
  mix,
  muted,
  orange,
  paper,
  pointCommands,
  projection,
  random,
  range,
} from './plotfig-scientific-drawing.js'

function arrow(d, name, coords, color, sw = 2.5) {
  d.path(name, coords, '', color, sw)
  const end = coords.at(-1),
    [x, y] = end.slice(-2),
    [cx, cy] = end.length > 3 ? end.slice(-4, -2) : coords.at(-2).slice(-2)
  const theta = Math.atan2(y - cy, x - cx),
    a = 8 + sw
  d.poly(
    name + '箭头',
    [
      [x, y],
      [x - a * Math.cos(theta - 0.43), y - a * Math.sin(theta - 0.43)],
      [x - a * Math.cos(theta + 0.43), y - a * Math.sin(theta + 0.43)],
    ],
    color,
  )
}
function callout(d, label, x, y, w, pts, color = muted) {
  d.trace(label + '引线', pts, color, 1.2)
  d.text(label, x, y, w, 15, { color })
}
function ring(x, y, rx, ry, phase, k = 0.14) {
  return range(16).map((i) => {
    const a = (2 * Math.PI * i) / 16,
      f = 1 + k * Math.sin(3 * a + phase) + k * 0.5 * Math.cos(5 * a - phase)
    return [x + rx * f * Math.cos(a), y + ry * f * Math.sin(a)]
  })
}
function loops(shapes) {
  return shapes.flatMap((pts) => [...pointCommands(pts), ['Z']])
}

/** 合成截面给定名义视野宽度；两种孔结构独立生成，纹理分成基质、孔缘和孔腔图层。 */
function morphology(d, x, y, w, h, coarse) {
  const rng = random(coarse ? 899 : 407),
    reps = coarse ? 4.1 : 8.0
  const waves = range(13).map((_, i) => {
    const angle = rng() * Math.PI,
      f = 2 * Math.PI * reps * (0.63 + rng() * 0.93)
    return [Math.cos(angle) * f, (Math.sin(angle) * f * h) / w, rng() * Math.PI * 2, i < 7 ? 0.36 : 0.15]
  })
  const relief = (u, v) => waves.reduce((s, [a, b, p, k]) => s + k * Math.cos(a * u + b * v + p), 0)
  const intensity = grid(91, 61, (u, v) => {
    const r = relief(u, v),
      slope = (relief(u + 0.004, v + 0.003) - r) * 5
    const wall = 1 / (1 + Math.exp(-6 * r)),
      rim = Math.exp(-(((r + 0.025) / 0.26) ** 2))
    return Math.max(
      0,
      Math.min(1, 0.075 + 0.55 * wall + 0.19 * rim + 0.27 * rim * slope + 0.035 * Math.sin(251 * u + 167 * v)),
    )
  })
  fieldMap(
    d,
    coarse ? '粗孔截面灰阶' : '细孔截面灰阶',
    x,
    y,
    w,
    h,
    intensity,
    [0, 1],
    ['#20272a', '#313638', '#414948', '#55605d', '#6d7872', '#89928a', '#a5aaa0', '#c3c7bd', '#e3e5dc'],
  )
  d.rect('标尺衬底', x + 5, y + h - 25, 82, 21, '#263230', { opacity: 0.84 })
  d.line('名义 20 微米标尺', x + 12, y + h - 11, x + 12 + w / 6, y + h - 11, paper, 2.2)
  d.text('20 µm', x + 12 + w / 6, y + h - 22, 44, 12, { color: paper })
}

export const wettingHeight = (t, coefficient) => Math.sqrt(coefficient * t)

function ceramicCutaway(d) {
  const teal = d.palette.primary
  const p = projection(67, 345, 1, 0.14, 0.69, -0.4)
  block(d, '储水槽', p, -6, -5, -28, 416, 154, 31, ['#a9d3d8', '#80b8c2', '#5e9aa8', '#477f8e'])
  block(d, '过渡陶层', p, 0, 0, 3, 400, 145, 34, ['#edcf9e', '#bd936d', '#a87350', '#9f795c'])
  block(d, '多孔传输层', p, 0, 0, 37, 400, 145, 56, ['#f1dab1', '#dbb788', '#bd956f', '#a48463'])
  block(d, '蒸发层', p, 0, 0, 93, 400, 145, 12, ['#e6d0a9', '#ccb38b', '#ac906f', '#a9906d'])
  const rng = random(277),
    pits = [[], [], []]
  for (let j = 0; j < 10; j++)
    for (let i = 0; i < 26; i++) {
      const u = ((i + 0.35 + rng() * 0.4) * 400) / 26,
        v = ((j + 0.35 + rng() * 0.4) * 145) / 10,
        r = 1.3 + 3.7 * rng()
      pits[(i + j) % 3].push(ring(u, v, r * 1.4, r, rng() * 6).map(([a, b]) => p(a, b, 105)))
    }
  pits.forEach((s, i) => d.path('蒸发表面孔群 ' + i, loops(s), ['#b29a74', '#927d61', '#f8e9c8'][i], '', 0))
  const flecks = [[], []]
  for (let i = 0; i < 220; i++) {
    const u = 4 + rng() * 391,
      z = 7 + rng() * 84
    flecks[i % 2].push(ring(u, z, 1 + 3.8 * rng(), 0.6 + 1.5 * rng(), rng() * 6).map(([a, b]) => p(a, 0, b)))
  }
  flecks.forEach((s, i) => d.path('骨架颗粒 ' + i, loops(s), i ? '#bc966d' : '#f1d3aa', '', 0))
  for (let k = 0; k < 7; k++) {
    const u = 20 + k * 51,
      h = k % 2 ? 54 : 74
    d.path(
      '横向连通支路 ' + (k + 1),
      [
        ['M', ...p(u, 0, h)],
        ['C', ...p(u + 16, 0, h - 10), ...p(u + 29, 0, h + 12), ...p(u + 47, 0, h + 4)],
      ],
      '',
      mix(teal, paper, 0.43),
      3 + (k % 3),
    )
  }
  for (let k = 0; k < 8; k++) {
    const u = 17 + k * 51,
      A = p(u, 0, -3),
      B = p(u + 9, 0, 33),
      C = p(u - 5, 0, 62),
      D = p(u + 5, 0, 105)
    const branch = p(u + 37, 0, 89),
      via = p(u + 22, 0, 65)
    const commands = [
      ['M', ...A],
      ['C', ...p(u - 12, 0, 8), ...p(u + 19, 0, 22), ...B],
    ]
    commands.push(
      ['C', ...p(u - 14, 0, 47), ...p(u - 11, 0, 52), ...C],
      ['C', ...p(u + 14, 0, 75), ...p(u - 5, 0, 91), ...D],
    )
    d.path('主补水孔道 ' + (k + 1), commands, '', mix(teal, '#e4f4ef', 0.36), 8)
    d.path(
      '细支孔 ' + (k + 1),
      [
        ['M', ...C],
        ['Q', ...via, ...branch],
      ],
      '',
      mix(teal, '#e4f4ef', 0.39),
      3.5,
    )
    if (k % 2 === 0)
      arrow(
        d,
        '水汽通量',
        [
          ['M', ...D],
          ['C', D[0] + 18, D[1] - 18, D[0] - 14, D[1] - 28, D[0] + 3, D[1] - 60],
        ],
        teal,
        2.6,
      )
  }
  const focus = p(290, 0, 103)
  d.oval('截面定位', ...focus, 24, 17, '', { stroke: orange, strokeWidth: 2, dashed: true })
  callout(
    d,
    '蒸发表皮',
    529,
    201,
    154,
    [
      [focus[0] + 21, focus[1] - 2],
      [508, 216],
      [532, 216],
    ],
    orange,
  )
  callout(d, '连通的供水孔道', 552, 279, 164, [p(364, 44, 57), [538, 294], [552, 294]], teal)
  callout(d, '液态水储层', 602, 391, 126, [p(390, 0, -15), [586, 403], [600, 403]], '#356b80')
  arrow(
    d,
    '环境热流',
    [
      ['M', 125, 160],
      ['Q', 139, 178, 161, 196],
    ],
    orange,
    2.8,
  )
  d.text('环境热流', 51, 143, 110, 15, { color: orange })
  d.text('水蒸气通量', 315, 146, 142, 15, { color: teal })
}

// 两个放大孔口保持接触角与纵横比例一致，让曲率差异直接对应上方的两种形貌。
function poreMouth(d, cx, y, r, index) {
  const wall = '#bd9672',
    water = mix(d.palette.primary, paper, 0.58),
    h = 66
  for (const x of [cx - r - 13, cx + r]) {
    d.rect('孔壁 ' + index, x, y, 13, h, wall)
    for (let i = 0; i < 4; i++) d.line('孔壁纹理', x + 2, y + 9 + 13 * i, x + 10, y + 4 + 13 * i, '#977652', 0.9)
  }
  d.path(
    '弯月面 ' + index,
    [
      ['M', cx - r, y + 13],
      ['Q', cx, y + 13 + r * 0.85, cx + r, y + 13],
      ['L', cx + r, y + h],
      ['L', cx - r, y + h],
      ['Z'],
    ],
    water,
    d.palette.primary,
    1.6,
  )
  d.line('半径 ' + index, cx, y + 10, cx + r - 3, y + 10, ink, 1.2, { arrowEnd: true })
  d.line('中心线', cx, y + 1, cx, y + h - 4, muted, 1, { dashed: true })
  d.text(index === 1 ? 'r₁' : 'r₂', cx + 2, y - 10, 36, 14, { italic: true })
}

export function transportSection(d) {
  const teal = d.palette.primary
  d.panel('a', 9, 5, ['陶板剖面', 'Ceramic cross-section'])
  d.place([51, 143], [29, 10], 1, () => ceramicCutaway(d))
  d.panel('b', 651, 5, ['孔隙网络', 'Pore networks'])
  d.text('细孔网络', 678, 5, 178, 16, { fontWeight: 650 })
  d.text('粗孔网络', 896, 5, 180, 16, { fontWeight: 650 })
  morphology(d, 657, 34, 216, 144, false)
  morphology(d, 884, 34, 216, 144, true)
  poreMouth(d, 752, 205, 28, 1)
  poreMouth(d, 970, 205, 49, 2)
  d.text('气相', 660, 190, 70, 14)
  callout(
    d,
    '弯月面',
    800,
    221,
    87,
    [
      [760, 227],
      [783, 235],
      [800, 235],
    ],
    teal,
  )
  callout(
    d,
    '湿润孔壁',
    1013,
    272,
    99,
    [
      [1026, 247],
      [1050, 259],
      [1050, 270],
    ],
    muted,
  )
  d.text('Δp = 2γ cos θ / r', 753, 278, 255, 15, { align: 'center' })
  d.panel('c', 9, 308, ['浸润前沿', 'Wetting fronts'])
  d.panel('d', 565, 308, ['前沿高度模型', 'Front-height model'])
  d.group('c')
  const times = [0, 8, 24, 48],
    coeff = 0.36
  times.forEach((t, i) => {
    const x = 36 + i * 131,
      y = 339,
      w = 119,
      h = 130,
      height = (wettingHeight(t, coeff) * h) / 5
    d.rect('干燥骨架 ' + t, x, y, w, h, '#ead5af', { stroke: '#947c62', strokeWidth: 1.2 })
    if (t) {
      const pts = range(20).map((j) => [x + 1 + (j * (w - 2)) / 19, y + h - height + Math.sin(j * 0.63 + i) * 2.5])
      d.poly('湿润区域 ' + t, [...pts, [x + w - 1, y + h], [x + 1, y + h]], mix(teal, paper, 0.49))
      d.trace('浸润前沿 ' + t, pts, teal, 2.3)
    }
    const pores = range(35).map((j) => {
      const px = x + 6 + (j % 7) * ((w - 15) / 6) + (j % 3),
        py = y + 7 + Math.floor(j / 7) * ((h - 20) / 4) + (j % 2) * 3
      return ring(px, py, 1.8, 2.6, j)
    })
    d.path('孔口分布 ' + t, loops(pores), '#846e50', '', 0, { opacity: 0.7 })
    d.rect('底部水浴 ' + t, x - 3, y + h, w + 6, 10, '#668e9f')
    d.text(t + ' s', x - 3, y + h + 11, w + 6, 16, { align: 'center' })
  })
  d.text('h (mm)', 33, 309, 80, 14)
  for (const mm of [0, 2, 4]) {
    const y = 469 - 26 * mm
    d.line('前沿刻度', 30, y, 35, y, muted, 1)
    d.text(String(mm), 6, y - 10, 23, 13, { align: 'right', color: muted })
  }
  d.group('d')
  d.text('前沿高度 h（mm）', 592, 308, 222, 16)
  key(d, 'K = 0.36', 866, 308, teal)
  key(d, 'K = 0.16', 991, 308, orange, { dashed: true })
  const { X, Y } = axes(d, 614, 343, 475, 126, [0, 8], [0, 5], [0, 2, 4, 6, 8], [0, 1, 2, 3, 4, 5])
  ;[
    [0.36, teal],
    [0.16, orange],
  ].forEach(([k, color], i) => {
    d.trace(
      '模型 K=' + k,
      [
        [X(0), Y(0)],
        [X(8), Y(8 * Math.sqrt(k))],
      ],
      color,
      2.2,
      { dashed: !!i },
    )
    ;[2, 8, 16, 24, 36, 48, 60].forEach((t) =>
      d.oval('前沿高度 ' + t + ' s', X(Math.sqrt(t)), Y(wettingHeight(t, k)), 4, 4, i ? paper : color, {
        stroke: color,
        strokeWidth: 1.7,
      }),
    )
  })
  d.text('√t（s½）', 751, 491, 207, 16, { align: 'center' })
}

function building(d) {
  const p = projection(100, 411, 1, 0.16, 0.66, -0.44)
  block(d, '街区剖切地台', p, -34, -24, -10, 443, 219, 10, ['#dee5df', '#bac9c1', '#a2b5aa', '#aebbb1'])
  for (let i = 0; i < 14; i++)
    d.trace('路面分缝', [p(-22 + i * 32, -23, 1), p(-22 + i * 32, -5, 1)], '#bcc9c4', 0.9)
  d.poly('室外地面投影', [p(30, -4, 1), p(327, -4, 1), p(366, -23, 1), p(68, -23, 1)], '#c6d2ca')
  block(d, '围护结构', p, 0, 0, 0, 344, 127, 117, ['#ecede2', '#e6e7dd', '#c4cbbf', '#99a69c'])
  const glazing = ([u, v, z], u2, v2, z2) => [p(u, v, z), p(u2, v2, z), p(u2, v2, z2), p(u, v, z2)]
  for (let level = 0; level < 3; level++) {
    for (let i = 0; i < 7; i++) {
      const u = 8 + 30 * i,
        z = 14 + level * 35
      d.poly(
        '南立面窗 ' + (level + 1) + '-' + (i + 1),
        glazing([u, 0, z], u + 22, 0, z + 21),
        i % 4 === 1 ? '#809ba1' : '#a6bcc0',
        '#6e8389',
        0.7,
      )
      d.trace('窗楣', [p(u - 1, 0, z + 22), p(u + 24, 0, z + 22)], '#657d83', 1.3)
      d.trace('中梃', [p(u + 11, 0, z), p(u + 11, 0, z + 21)], '#6f8589', 0.8)
      d.trace('窗面反光', [p(u + 3, 0, z + 3), p(u + 9, 0, z + 12)], '#d8e3de', 1)
    }
    const z = level * 35 + 7
    d.poly('剖开南立面后的房间', glazing([218, 0, z], 335, 0, z + 30), '#a9ada2', '#8f9a8d', 0.8)
    d.poly('室内楼面', [p(218, 0, z), p(335, 0, z), p(325, 15, z + 6), p(218, 15, z + 6)], '#d4c5a9')
    for (const u of [223, 277, 329]) d.poly('混凝土柱', glazing([u, 0, z], u + 4, 0, z + 30), '#e3dfcf')
    for (const u of [236, 294]) {
      d.poly('内侧窗洞', glazing([u, 4, z + 13], u + 15, 4, z + 24), '#8fa4a6', '#788e91', 0.6)
      d.trace('剖面桌板', [p(u + 1, 0, z + 9), p(u + 17, 0, z + 9)], '#776f61', 1.7)
      d.trace('剖面桌腿', [p(u + 4, 0, z + 9), p(u + 4, 0, z + 2)], '#776f61', 1.1)
    }
    for (let i = 0; i < 4; i++)
      d.poly(
        '东立面窗',
        glazing([344, 8 + 29 * i, 14 + level * 35], 344, 28 + 29 * i, 35 + level * 35),
        '#80979d',
        '#687f85',
        0.7,
      )
  }
  block(d, '屋面女儿墙', p, -5, -5, 116, 355, 137, 7, ['#f4f1dc', '#b9bdac', '#929e92', '#9da594'])
  const mark = (u, v, z, r, label, color) => {
    const [x, y] = p(u, v, z)
    d.oval('构造编号 ' + label, x, y, r, r, paper, { stroke: color, strokeWidth: 2 })
    d.text(label, x - r - 2, y - r - 3, r * 2 + 4, 15, { color, align: 'center', fontWeight: 700 })
  }
  const roof = [
    ['#eed7ab', '#c7995f', '#ac794a'],
    ['#abc0c5', '#8aa0a3', '#617f84'],
    ['#aed3cc', '#78a59a', '#567e75'],
  ]
  for (let k = 0; k < 3; k++) block(d, '功能屋面分区 ' + (k + 1), p, 5 + k * 112, 4, 123, 105, 115, 4, roof[k])
  for (let s = 0; s < 10; s++) {
    const v = 6 + s * 10
    d.poly('百叶在屋面上的投影', [p(12, v, 127), p(102, v, 127), p(102, v + 3, 127), p(12, v + 3, 127)], '#c6af87')
  }
  for (const u of [10, 102])
    for (const v of [7, 110]) d.trace('遮阳棚钢支柱', [p(u, v, 127), p(u, v, 177)], '#637774', 3)
  for (let s = 0; s < 11; s++) {
    const v = 8 + s * 9.9
    d.poly(
      '外置遮阳百叶 ' + (s + 1),
      [p(3, v, 177), p(110, v, 184), p(110, v + 7, 182), p(3, v + 7, 175)],
      s % 2 ? '#d1a56a' : '#e8c793',
      '#926f46',
      0.7,
    )
  }
  for (let s = 0; s < 6; s++) {
    block(d, '架空通风板 ' + (s + 1), p, 120, 8 + s * 18, 137, 99, 15, 5, [
      '#d8e3e2',
      '#a4b7b9',
      '#899ea1',
      '#82999c',
    ])
  }
  for (const u of [123, 210])
    for (const v of [13, 98]) block(d, '通风腔垫块', p, u, v, 127, 7, 8, 10, ['#a0b1af', '#7c9494', '#637d80'])
  for (let k = 0; k < 5; k++)
    d.trace('湿面供水支管', [p(239 + k * 18, 12, 129), p(239 + k * 18, 108, 129)], '#5c9995', 1.15)
  for (let i = 0; i < 3; i++) {
    const [x, y] = p(246 + i * 31, 52, 128)
    arrow(
      d,
      '湿面蒸发',
      [
        ['M', x, y],
        ['C', x + 13, y - 17, x - 11, y - 28, x + 4, y - 48],
      ],
      '#368578',
      2.1,
    )
  }
  for (const v of [30, 80]) {
    const a = p(112, v, 132),
      b = p(229, v, 132)
    arrow(
      d,
      '通风腔气流',
      [
        ['M', ...a],
        ['Q', (a[0] + b[0]) / 2, a[1] + 2, ...b],
      ],
      blue,
      2.1,
    )
  }
  const source = p(49, 75, 184)
  for (let i = 0; i < 3; i++)
    arrow(
      d,
      '日照入射',
      [
        ['M', source[0] - 62 + i * 23, source[1] - 68],
        ['L', source[0] - 26 + i * 23, source[1] - 10],
      ],
      gold,
      2.3,
    )
  mark(45, 21, 191, 11, '1', orange)
  mark(172, 94, 154, 11, '2', blue)
  mark(308, 105, 145, 11, '3', '#267c70')
  d.trace('屋面雨水立管', [p(332, 0, 125), p(332, 0, 11), p(349, -15, 7)], '#5b8b90', 4)
  const spl = p(360, -15, 15)
  d.oval('集水桶', ...spl, 14, 10, '#a6bfc0', { stroke: '#6c9194', strokeWidth: 1.4 })
  callout(
    d,
    '回收水',
    544,
    453,
    105,
    [
      [spl[0] + 12, spl[1]],
      [527, 468],
      [545, 468],
    ],
    '#447880',
  )
  d.text('外遮阳', 35, 173, 93, 15, { color: orange })
  d.text('通风夹层', 343, 166, 105, 15, { color: blue })
  d.text('湿表面', 450, 196, 86, 15, { color: '#267c70' })
  d.rect('平面地块', 541, 176, 117, 69, '#ecf0eb', { stroke: '#b7c5bf', strokeWidth: 0.9 })
  d.trace(
    '道路边界',
    [
      [542, 232],
      [567, 219],
      [600, 220],
      [656, 193],
    ],
    paper,
    7,
  )
  for (let j = 0; j < 4; j++) d.rect('周边建筑', 545 + j * 27, 179 + (j % 2) * 4, 16, 10, '#c3cdca')
  for (let j = 0; j < 3; j++)
    d.rect('屋面平面分区', 563 + j * 17, 201, 16, 18, roof[j][1], { stroke: ink, strokeWidth: 0.6 })
  d.line('指北', 644, 232, 644, 213, ink, 1.4, { arrowEnd: true })
  d.text('N', 638, 192, 17, 12)
}

export const roofTemperature = (t, s, sun = 1, wind = 1, water = 1) => {
  const light = Math.max(0, Math.sin(((t - 6) / 13) * Math.PI)),
    late = Math.max(0, Math.sin(((t - 7) / 14) * Math.PI))
  const base = 25 + 3.5 * Math.cos(((t - 16) * Math.PI) / 12) + 18 * late * sun
  return base - [0, 8.8 * light * sun, 5.2 * late * wind, 7.0 * late * water][s]
}
export function strategyAtlas(d) {
  d.panel('a', 9, 5, ['建筑剖面', 'Building section'])
  d.panel('b', 584, 5, ['屋面构造', 'Roof assemblies'])
  d.group('a')
  d.place([35, 134], [20, 8], 0.89, () => building(d))
  d.group('b')
  const labels = ['外遮阳', '通风夹层', '湿表面蒸发'],
    colors = [orange, blue, d.palette.primary]
  labels.forEach((label, i) => {
    const y = 20 + 102 * i,
      x = 613
    d.text(String(i + 1), x - 22, y + 28, 22, 17, { color: colors[i], fontWeight: 700 })
    d.text(label, x + 1, y + 28, 105, 16, { fontWeight: 650 })
    d.place([x + 183, y], [716, y], 1.43, () => {
      d.rect('保温层 ' + label, x + 183, y + 55, 264, 11, '#d7d5cc')
      d.rect('混凝土板 ' + label, x + 183, y + 66, 264, 9, '#9faeae')
      d.path(
        '截面绝热层纹理 ' + i,
        range(23).flatMap((k) => [
          ['M', x + 186 + k * 11, y + 65],
          ['L', x + 194 + k * 11, y + 56],
        ]),
        '',
        '#9f998a',
        0.9,
      )
      if (i === 0) {
        d.poly(
          '架空的遮阳板',
          [
            [x + 187, y + 34],
            [x + 428, y + 14],
            [x + 429, y + 21],
            [x + 188, y + 41],
          ],
          '#d4aa74',
          '#916a3d',
          1,
        )
        for (const dx of [206, 409]) d.line('棚架', x + dx, y + 36 - (dx - 206) * 0.08, x + dx, y + 54, muted, 2)
        for (const dx of [228, 263, 298])
          arrow(
            d,
            '入射短波',
            [
              ['M', x + dx - 13, y + 1],
              ['L', x + dx, y + 23],
            ],
            gold,
            1.8,
          )
      } else if (i === 1) {
        d.rect('架空外层板', x + 188, y + 17, 251, 8, '#aab9bf')
        for (const dx of [229, 345])
          arrow(
            d,
            '夹层对流',
            [
              ['M', x + dx - 36, y + 41],
              ['Q', x + dx, y + 32, x + dx + 51, y + 38],
            ],
            blue,
            2,
          )
      } else {
        d.rect('湿面吸水毡', x + 183, y + 43, 264, 12, '#82b4ab')
        for (const dx of [215, 265, 315, 365, 415])
          arrow(
            d,
            '蒸发表面',
            [
              ['M', x + dx, y + 43],
              ['Q', x + dx - 10, y + 27, x + dx + 3, y + 9],
            ],
            colors[i],
            1.9,
          )
      }
    })
  })
  d.panel('c', 9, 348, ['屋面温度', 'Roof temperature'])
  d.panel('d', 584, 348, ['降温效果', 'Cooling effects'])
  d.group('c')
  d.text('表面温度（°C）', 32, 348, 140, 15)
  const legendX = [168, 261, 350, 454]
  ;['基准', ...labels].forEach((l, i) => key(d, l, legendX[i], 348, [ink, ...colors][i], { dashed: i === 0 }))
  const { X, Y } = axes(d, 53, 384, 503, 108, [0, 24], [20, 50], [0, 4, 8, 12, 16, 20, 24], [20, 30, 40, 50])
  for (let s = 0; s < 4; s++)
    d.trace(
      '屋面温度 ' + s,
      range(97).map((i) => [X(i / 4), Y(roofTemperature(i / 4, s))]),
      [ink, ...colors][s],
      s ? 2.7 : 1.9,
      { dashed: s === 0 },
    )
  const mark = (i, x, y) => {
    if (i === 1) d.oval('shade marker', x, y, 3.1, 3.1, paper, { stroke: ink, strokeWidth: 1.3 })
    if (i === 2) d.rect('air-gap marker', x - 3, y - 3, 6, 6, paper, { stroke: ink, strokeWidth: 1.3 })
    if (i === 3)
      d.poly(
        'evaporation marker',
        [
          [x, y - 4],
          [x + 3.8, y + 2.8],
          [x - 3.8, y + 2.8],
        ],
        paper,
        ink,
        1.3,
      )
  }
  for (const i of [1, 2, 3]) {
    mark(i, legendX[i] + 11, 359)
    for (const h of [3, 7, 11, 15, 19, 23]) mark(i, X(h), Y(roofTemperature(h, i)))
  }
  d.text('地方时（h）', 169, 519, 220, 16, { align: 'center' })
  d.group('d')
  const conditions = [
    [1, 1, 1],
    [1, 0.3, 1],
    [1, 1, 0.25],
  ]
  ;['基准条件', '弱通风', '供水受限'].forEach((s, i) =>
    d.text(s, 683 + 142 * i, 350, 130, 15, { align: 'center', color: muted }),
  )
  const max = (s, c) => Math.max(...range(97).map((i) => roofTemperature(i / 4, s, ...c)))
  labels.forEach((label, i) => {
    const y = 383 + i * 48
    d.text(label, 583, y + 8, 102, 15, { color: colors[i], fontWeight: 650 })
    conditions.forEach((c, j) => {
      const delta = max(0, c) - max(i + 1, c),
        x = 683 + j * 142
      const shade = Math.min(0.86, delta / 11)
      d.rect(label + '峰值温差', x, y, 133, 42, mix('#f5f7f5', colors[i], shade))
      d.text(delta.toFixed(1) + ' °C', x, y + 10, 133, 16, {
        align: 'center',
        color: ink,
        fontWeight: 650,
      })
    })
  })
}
