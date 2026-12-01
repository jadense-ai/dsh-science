// 储热综述圆盘。弧段用三次贝塞尔曲线近似，分类、基线、局部器件与符号均为独立原生图层。
import { ink, paper } from './plotfig-scientific-drawing.js'

const heat = '#b4492c',
  cold = '#275e89',
  outline = '#415764'
const families = [
  {
    title: ['显热储存', 'Sensible heat storage'],
    relation: 'Q = m cₚ ΔT',
    outer: '#abd5cd',
    inner: '#dceee9',
    light: '#f1f7f4',
    dark: '#235e58',
    media: [
      ['分层水箱', 'Stratified water'],
      ['岩石填充床', 'Packed rock'],
      ['陶瓷蓄热砖', 'Ceramic bricks'],
    ],
  },
  {
    title: ['潜热储存', 'Latent heat storage'],
    relation: 'Q = m L',
    outer: '#e9c18e',
    inner: '#f6e3c9',
    light: '#fcf5e9',
    dark: '#7b4b23',
    media: [
      ['冰水两相', 'Ice–water'],
      ['包封石蜡', 'Encapsulated paraffin'],
      ['共晶合金', 'Eutectic alloy'],
    ],
  },
  {
    title: ['热化学储存', 'Thermochemical storage'],
    relation: 'Q = n |ΔH|',
    outer: '#b7c6e1',
    inner: '#e2e8f4',
    light: '#f1f3fa',
    dark: '#3e537c',
    media: [
      ['沸石吸附', 'Zeolite adsorption'],
      ['盐水合', 'Salt hydration'],
      ['碳酸盐反应', 'Carbonate reaction'],
    ],
  },
]
function polar(r, degrees) {
  const a = ((degrees - 90) * Math.PI) / 180
  return [500 + r * Math.cos(a), 500 + r * Math.sin(a)]
}
function arc(r, from, to) {
  const n = Math.ceil(Math.abs(to - from) / 50)
  const step = (to - from) / n
  const out = [['M', ...polar(r, from)]]
  for (let i = 0; i < n; i++) {
    const a = from + i * step,
      b = a + step
    const [x, y] = polar(r, a),
      [u, v] = polar(r, b)
    const t = (4 / 3) * Math.tan((step * Math.PI) / 720)
    out.push(['C', x - (y - 500) * t, y + (x - 500) * t, u + (v - 500) * t, v - (u - 500) * t, u, v])
  }
  return out
}
function sector(d, name, inner, outer, a, b, fill) {
  const back = arc(inner, b, a)
  back[0][0] = 'L'
  d.path(name, [...arc(outer, a, b), ...back, ['Z']], fill, paper, 3)
}
function arcLabel(d, caption, radius, mid, span, fontSize, color, weight) {
  const reverse = Math.cos((mid * Math.PI) / 180) < -0.001
  const a = mid - span / 2,
    b = mid + span / 2
  // 反向弧的字身位于半径外侧，两种方向的字面中心落在同一圈。
  const baseline = radius + (reverse ? 1 : -1) * fontSize * 0.34
  d.curvedText(caption, arc(baseline, reverse ? b : a, reverse ? a : b), fontSize, { color, fontWeight: weight })
}
function glyph(d, cx, cy, prefix) {
  const pt = (x, y) => [cx + x, cy + y]
  const rect = (n, x, y, w, h, f, opt = {}) => d.rect(prefix + n, cx + x, cy + y, w, h, f, opt)
  const oval = (n, x, y, rx, ry, f, stroke = outline, sw = 1.5) =>
    d.oval(prefix + n, cx + x, cy + y, rx, ry, f, { stroke, strokeWidth: sw })
  const line = (n, x, y, u, v, c = outline, w = 2, opts = {}) =>
    d.line(prefix + n, cx + x, cy + y, cx + u, cy + v, c, w, opts)
  const poly = (n, pts, f, stroke = outline, w = 1.6) =>
    d.poly(
      prefix + n,
      pts.map((p) => pt(...p)),
      f,
      stroke,
      w,
    )
  const trace = (n, pts, c = outline, w = 2, opt = {}) =>
    d.trace(
      prefix + n,
      pts.map((p) => pt(...p)),
      c,
      w,
      opt,
    )
  const path = (n, commands, f = '', c = outline, w = 2) =>
    d.path(
      prefix + n,
      commands.map(([o, ...v]) => [o, ...v.map((a, i) => a + (i % 2 ? cy : cx))]),
      f,
      c,
      w,
    )
  const text = (v, x, y, w, size = 14, opts = {}) =>
    d.text(v, cx + x, cy + y, w, size, { name: prefix + (Array.isArray(v) ? v[1] : v), align: 'center', ...opts })
  const arrow = (n, x, y, u, v, c) => line(n, x, y, u, v, c, 2, { arrowEnd: true })
  return { rect, oval, line, poly, trace, path, text, arrow }
}
function stratified(g) {
  const colors = ['#dc9676', '#e9b69a', '#e6ccad', '#c7d9ce', '#9ec6cb', '#71a6b8']
  colors.forEach((c, i) => g.rect('fluid stratum ' + i, -44, -35 + i * 11, 88, 12, c))
  g.path(
    'dished base',
    [
      ['M', -44, 26],
      ['L', -44, 31],
      ['C', -44, 48, 44, 48, 44, 31],
      ['L', 44, 26],
    ],
    colors.at(-1),
    outline,
    1.6,
  )
  g.oval('upper cover', 0, -35, 44, 10, '#f3d0b9')
  g.line('shell L', -44, -35, -44, 30)
  g.line('shell R', 44, -35, 44, 30)
  g.trace(
    'supply pipe',
    [
      [-64, -20],
      [-50, -20],
      [-50, -28],
      [-40, -28],
    ],
    heat,
    3,
  )
  g.trace(
    'return pipe',
    [
      [41, 27],
      [56, 27],
      [56, 37],
      [68, 37],
    ],
    cold,
    3,
  )
  g.text('T₁', -83, -42, 34)
  g.text('T₂', 52, 6, 36)
  for (const y of [-15, 4, 20])
    g.path(
      'isotherm',
      [
        ['M', -34, y],
        ['Q', -1, y + 8, 33, y],
      ],
      '',
      '#fff7ed',
      1.25,
    )
}
function packed(g) {
  g.rect('vessel', -48, -37, 96, 74, '#f8f5ed', { stroke: outline, strokeWidth: 2 })
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 5; i++) {
      const x = -38 + i * 17 + (j % 2) * 6,
        y = -25 + j * 16
      g.poly(
        'stone ' + j + '-' + i,
        [
          [x - 7, y + 1],
          [x - 4, y - 6],
          [x + 3, y - 7],
          [x + 8, y - 2],
          [x + 6, y + 5],
          [x - 2, y + 7],
        ],
        ['#98a59c', '#c8bf9f', '#aca991'][(i + j) % 3],
        '#68736d',
        1,
      )
    }
  for (const x of [-61, 62]) g.arrow('air stream', x, -23, x, 25, x < 0 ? heat : cold)
  g.path(
    'interstitial streamline',
    [
      ['M', -29, -50],
      ['C', -13, -38, -31, -30, -20, -24],
      ['C', -10, -18, -30, -9, -19, -3],
      ['C', -9, 5, -27, 14, -16, 23],
      ['Q', -7, 29, -14, 39],
    ],
    '',
    '#3e7a86',
    2.1,
  )
  g.arrow('flow exit', -14, 39, -14, 49, '#3e7a86')
  g.line('distributor', -48, 29, 48, 29, outline, 1.5, { dashed: true })
}
function bricks(g) {
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) {
      const x = -60 + 39 * i + (j % 2) * 7,
        y = 18 - 23 * j
      g.poly(
        'brick face',
        [
          [x, y],
          [x + 36, y],
          [x + 36, y + 20],
          [x, y + 20],
        ],
        '#cc987d',
      )
      g.poly(
        'brick top',
        [
          [x, y],
          [x + 9, y - 8],
          [x + 44, y - 8],
          [x + 36, y],
        ],
        '#efd1af',
      )
      g.poly(
        'brick side',
        [
          [x + 36, y],
          [x + 44, y - 8],
          [x + 44, y + 11],
          [x + 36, y + 20],
        ],
        '#af795f',
      )
      for (const dx of [8, 21]) g.rect('air channel', x + dx, y + 6, 7, 8, '#634f43')
    }
  g.arrow('hot gas entering channel', -66, 51, -48, 35, heat)
  g.trace(
    'channel outlet',
    [
      [43, -3],
      [55, -11],
      [65, -11],
    ],
    cold,
    2,
  )
  g.arrow('exhaust', 56, -11, 69, -11, cold)
}
function ice(g) {
  g.path(
    'liquid bath',
    [['M', -57, -7], ['Q', -34, -18, -6, -9], ['Q', 20, -1, 55, -12], ['L', 48, 36], ['L', -47, 36], ['Z']],
    '#9dcad4',
    outline,
  )
  for (const [x, y, s] of [
    [-29, -13, 22],
    [4, -22, 24],
    [25, -5, 14],
  ]) {
    g.poly(
      'ice front',
      [
        [x - s, y - s / 2],
        [x, y],
        [x, y + s],
        [x - s, y + s / 2],
      ],
      '#bddfe4',
    )
    g.poly(
      'ice side',
      [
        [x, y],
        [x + s, y - s / 2],
        [x + s, y + s / 2],
        [x, y + s],
      ],
      '#8bbbc9',
    )
    g.poly(
      'ice top',
      [
        [x - s, y - s / 2],
        [x, y - s],
        [x + s, y - s / 2],
        [x, y],
      ],
      '#e8f5f4',
    )
  }
  g.text('(s)', -77, -41, 31, 13)
  g.line('solid leader', -49, -26, -37, -18, outline, 1)
  g.text('(l)', 40, 24, 35, 13)
  g.line('liquid leader', 43, 27, 35, 18, outline, 1)
  g.trace(
    'beaker lip',
    [
      [-62, -26],
      [-57, -25],
      [-48, 37],
      [48, 37],
      [58, -25],
      [63, -26],
    ],
    outline,
    2,
  )
}
function capsule(g) {
  for (const [x, y, r] of [
    [-44, -15, 17],
    [-38, 21, 14],
    [41, -23, 14],
  ]) {
    g.oval('intact capsule', x, y, r, r, '#e7b67e')
    g.oval('shell detail', x - 3, y - 3, r * 0.63, r * 0.63, '#f3cf98', '#b48154', 1)
  }
  g.oval('cut capsule', 10, 6, 34, 34, '#e8c29a', outline, 2)
  g.oval('paraffin core', 10, 6, 28, 28, '#f2ddad', '#926e4f', 1.1)
  for (let i = 0; i < 4; i++)
    g.trace(
      'crystal lamella',
      [
        [0, 8 + i * 4],
        [7, 4 + i * 4],
        [14, 9 + i * 4],
        [21, 5 + i * 4],
        [27, 7 + i * 4],
      ],
      '#a7774e',
      1.5,
    )
  g.trace(
    'shell leader',
    [
      [9, 39],
      [2, 48],
      [-13, 48],
    ],
    outline,
    1,
  )
  g.text(['壳', 'Shell'], -57, 39, 42, 13)
  g.path(
    'solid–liquid interface',
    [
      ['M', -15, 7],
      ['Q', -6, -2, 5, 4],
      ['Q', 15, 10, 37, -1],
    ],
    '',
    '#875e47',
    1.4,
  )
}
function eutectic(g) {
  g.rect('eutectic section', -58, -35, 116, 70, '#d4c9bb', { stroke: outline, strokeWidth: 1.6 })
  for (let i = 0; i < 11; i++) {
    const x = -52 + i * 10
    g.path(
      'lamellar phase β',
      [
        ['M', x, -34],
        ['C', x + 6, -15, x - 4, 1, x + 2, 15],
        ['Q', x + 5, 24, x + 1, 34],
        ['L', x + 5, 34],
        ['C', x + 9, 16, x + 2, 0, x + 6, -14],
        ['L', x + 5, -34],
        ['Z'],
      ],
      '#727b86',
      '',
      0,
    )
  }
  g.text('α', -59, 37, 40)
  g.text('β', 18, 37, 40)
  g.line('α leader', -33, 37, -28, 22)
  g.line('β leader', 34, 37, 30, 18)
}
function zeolite(g) {
  const nodes = [
    [-43, -19],
    [-23, -34],
    [0, -20],
    [21, -34],
    [43, -18],
    [43, 7],
    [22, 22],
    [0, 8],
    [-22, 22],
    [-43, 8],
    [-22, -8],
    [22, -8],
    [0, 36],
  ]
  const edges = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 9],
    [9, 0],
    [0, 10],
    [10, 2],
    [10, 8],
    [2, 11],
    [11, 4],
    [11, 6],
    [6, 12],
    [8, 12],
  ]
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const [x, y] = nodes[i]
    g.line('cage depth', x, y, x + 6, y - 8, '#a6b1c3', 1)
  }
  for (const [a, b] of edges.slice(0, 10)) {
    g.line('back framework', nodes[a][0] + 6, nodes[a][1] - 8, nodes[b][0] + 6, nodes[b][1] - 8, '#a6b1c3', 1)
  }
  edges.forEach(([a, b]) => g.line('framework bond', ...nodes[a], ...nodes[b], '#7f88a5', 3))
  nodes.forEach(([x, y]) => g.oval('framework node', x, y, 4.5, 4.5, '#e6ddcd'))
  for (const [x, y] of [
    [-55, 22],
    [-32, -11],
    [7, 16],
    [56, -16],
  ]) {
    g.oval('adsorbate oxygen', x, y, 4.5, 4.5, '#b96d54', '#895747', 0.8)
    g.oval('hydrogen', x - 4, y - 4, 2.4, 2.4, paper, '#89939a', 0.8)
    g.oval('hydrogen', x + 4, y - 3, 2.4, 2.4, paper, '#89939a', 0.8)
  }
}
function hydrate(g) {
  for (const [x, y] of [
    [-38, -8],
    [-21, 7],
    [29, -16],
    [45, 0],
    [27, 18],
  ]) {
    g.poly(
      'salt crystal',
      [
        [x - 7, y - 11],
        [x + 4, y - 14],
        [x + 10, y - 4],
        [x + 6, y + 10],
        [x - 5, y + 12],
        [x - 11, y + 3],
      ],
      x < 0 ? '#ccd1d7' : '#adcad9',
    )
    g.trace(
      'facet',
      [
        [x - 7, y - 11],
        [x + 1, y - 1],
        [x + 6, y + 10],
      ],
      '#758ca1',
      1,
    )
  }
  for (const [x, y] of [
    [20, -34],
    [51, -24],
    [54, 18],
    [17, 32],
  ]) {
    g.oval('hydration water', x, y, 3.4, 3.4, '#7da7bd', '#5d7d93', 0.7)
    g.line('water–crystal coordination', x, y, (x + 33) / 2, (y + 1) / 2, '#7b99aa', 0.9, { dashed: true })
  }
  g.arrow('hydration', -9, -2, 17, -2, cold)
  g.arrow('dehydration', 17, 6, -9, 6, heat)
  g.text('H₂O', -18, -32, 48)
}
function carbonate(g) {
  g.rect('reactor body', -39, -30, 78, 57, '#e8ded0', { stroke: outline, strokeWidth: 2 })
  g.oval('bed top', 0, -30, 39, 8, '#f2e5ce')
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 6; i++)
      g.oval(
        'bed grain',
        -29 + i * 11 + (j % 2) * 3,
        0 + j * 8,
        4.4,
        3.4,
        ['#ba9e80', '#b8a99c'][(i + j) % 2],
        outline,
        0.7,
      )
  g.trace(
    'gas line',
    [
      [17, -31],
      [17, -49],
      [42, -49],
    ],
    outline,
    2,
  )
  g.arrow('gas outlet', 42, -49, 58, -49, outline)
  for (const [x, y] of [
    [-12, -17],
    [4, -7],
  ]) {
    g.line('CO2 axis', x - 5, y + 2, x + 5, y - 2, outline, 1)
    g.oval('CO2 carbon', x, y, 2, 2, outline, outline, 0.6)
    g.oval('CO2 oxygen', x - 5, y + 2, 2.4, 2.4, '#c98367', outline, 0.6)
    g.oval('CO2 oxygen', x + 5, y - 2, 2.4, 2.4, '#c98367', outline, 0.6)
  }
  g.text('CO₂', 46, -43, 47)
  g.text('CaO / CaCO₃', -69, 30, 138)
}
function hub(d) {
  const g = glyph(d, 500, 487, 'thermal store · ')
  for (let i = 0; i < 5; i++) {
    const y = 16 - i * 8
    g.poly(
      'exchanger lamella',
      [
        [-43, y],
        [-7, y - 23],
        [45, y - 6],
        [9, y + 17],
      ],
      i === 4 ? '#f2e6c9' : '#d2d9c5',
      outline,
      1.3,
    )
    g.poly(
      'lamella edge',
      [
        [-43, y],
        [9, y + 17],
        [9, y + 20],
        [-43, y + 3],
      ],
      '#a7b9ae',
      outline,
      0.8,
    )
  }
  g.trace(
    'copper circuit',
    [
      [-32, -16],
      [-9, -30],
      [28, -18],
      [17, -11],
      [-10, -20],
      [-18, -16],
      [10, -7],
    ],
    heat,
    2.3,
  )
  g.trace(
    'hot connection',
    [
      [-82, -23],
      [-62, -23],
      [-62, -8],
      [-42, -2],
    ],
    heat,
    2.5,
  )
  g.arrow('heat input', -88, -23, -70, -23, heat)
  g.trace(
    'cold connection',
    [
      [44, 12],
      [59, 17],
      [59, 30],
      [73, 30],
    ],
    cold,
    2.5,
  )
  g.arrow('heat output', 68, 30, 84, 30, cold)
  g.text('Qᵢₙ', -94, -45, 48, 14)
  g.text('Qₒᵤₜ', 48, 34, 54, 14)
  d.text(['储热单元', 'Thermal store'], 412, 551, 176, 17, { align: 'center', fontWeight: 650 })
}
// 容量关系两端的状态图标沿用同一放大倍率。温标、粒子排列和结合状态分别表达三个机制的状态变化。
function storageState(d, family, high, x, y) {
  const g = glyph(d, x, y, 'state ' + family + ' ' + Number(high) + ' · ')
  if (family === 0) {
    g.rect('capillary', -4, -18, 8, 28, paper, { stroke: outline, strokeWidth: 1.35 })
    const top = high ? -14 : 1,
      color = high ? heat : cold
    g.rect('column', -2.2, top, 4.4, 13 - top, color)
    g.oval('bulb', 0, 14, 7, 7, color, outline, 1.2)
    for (const y of [-13, -6, 1, 8]) g.line('temperature tick', 5, y, 10, y, outline, 0.9)
  } else if (family === 1) {
    const points = high
      ? [
          [-12, -9],
          [0, -15],
          [13, -7],
          [-15, 2],
          [5, -1],
          [16, 7],
          [-10, 13],
          [1, 11],
          [8, 18],
        ]
      : [
          [-12, -12],
          [0, -12],
          [12, -12],
          [-12, 0],
          [0, 0],
          [12, 0],
          [-12, 12],
          [0, 12],
          [12, 12],
        ]
    if (!high)
      for (const v of [-12, 0, 12]) {
        g.line('lattice row', -12, v, 12, v, '#91a1a5', 1)
        g.line('lattice column', v, -12, v, 12, '#91a1a5', 1)
      }
    for (const [u, v] of points) g.oval('particle', u, v, 3.7, 3.7, high ? '#d3b382' : '#adc9d1', outline, 0.9)
  } else {
    g.poly(
      'host phase',
      [
        [-15, 9],
        [-12, -6],
        [-1, -12],
        [9, -6],
        [7, 7],
        [-3, 14],
      ],
      '#c9d4df',
      outline,
      1.3,
    )
    const dx = high ? 17 : 8,
      dy = high ? -15 : -4
    if (!high) g.line('bound guest', 0, 0, dx, dy, outline, 2)
    g.oval('guest', dx, dy, 5.5, 5.5, '#cf987c', outline, 1.15)
  }
}

export function thermalWheel(d) {
  const illustrations = [
    [stratified, 1.28, 295],
    [packed, 1.47, 310],
    [bricks, 1.37, 297],
    [ice, 1.48, 297],
    [capsule, 1.48, 296],
    [eutectic, 1.47, 305],
    [zeolite, 1.54, 296],
    [hydrate, 1.62, 297],
    [carbonate, 1.35, 302],
  ]
  families.forEach((f, k) => {
    const mid = 120 * k,
      from = mid - 60,
      to = mid + 60
    d.group('family-' + k, f.title)
    sector(d, f.title[1], 445, 489, from, to, f.outer)
    sector(d, f.relation, 105, 177, from, to, f.inner)
    arcLabel(d, f.title, 467, mid, 110, 19, f.dark, 700)
    arcLabel(d, f.relation, 142, mid, 67, 16, ink, 600)
    storageState(d, k, false, ...polar(142, mid - 42))
    storageState(d, k, true, ...polar(142, mid + 42))
    f.media.forEach((label, i) => {
      const a = from + i * 40,
        b = a + 40,
        angle = (a + b) / 2
      d.group('medium-' + k + '-' + i, label)
      sector(d, label[1], 178, 444, a, b, i % 2 ? f.inner : f.light)
      arcLabel(d, label, 419, angle, 37, 16, ink, 600)
      const [paint, magnification, radius] = illustrations[k * 3 + i]
      d.place([0, 0], polar(radius, angle), magnification, () => paint(glyph(d, 0, 0, label[1] + ' · ')))
    })
  })
  d.group('hub', ['储能循环', 'Storage cycle'])
  d.oval('hub boundary', 500, 500, 101, 101, paper, { stroke: '#c3cccd', strokeWidth: 1.4 })
  hub(d)
}
