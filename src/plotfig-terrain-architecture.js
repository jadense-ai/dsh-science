// 含缺测掩膜的高程重建架构。保留空间尺寸、跳跃连接、残差投影和对观测像元的逐值复制。
import {
  contourLoops,
  fieldMap,
  grid,
  ink,
  muted,
  paper,
  pointCommands,
  ramp,
  scale,
} from './plotfig-scientific-drawing.js'
const blue = '#416891',
  teal = '#33796f',
  ochre = '#ad6935',
  lineGrey = '#556972'
const tones = ramp(['#4d7086', '#87adb1', '#c8d5bf', '#d3ba8c', '#92745a'], 9)
const maskAt = (u, v) =>
  (u > 0.24 && u < 0.52 && v > 0.14 && v < 0.67) || (u > 0.62 && u < 0.89 && v > 0.58 && v < 0.8)
export function terrainStudy() {
  const observed = grid(64, 64, (u, v) => {
    const crest = 0.46 + 0.13 * Math.sin(5.5 * u) + 0.075 * Math.cos(12 * u)
    const ridge = 0.37 * Math.exp(-((v - crest) ** 2) / 0.024)
    const spur = 0.13 * Math.cos(12 * u - 6 * v + 0.8 * Math.sin(9 * v)) + 0.06 * Math.sin(17 * u + 11 * v)
    return 0.3 + 0.09 * v + ridge + spur + 0.032 * Math.sin(27 * v - 14 * u) * Math.cos(11 * u)
  })
  const mask = grid(64, 64, (u, v) => (maskAt(u, v) ? 0 : 1))
  const predicted = observed.map((row, j) => row.map((z, i) => z + 0.07 * Math.cos(i / 12 + j / 10)))
  const output = observed.map((row, j) => row.map((z, i) => (mask[j][i] ? z : predicted[j][i])))
  return { observed, mask, predicted, output }
}
function legend(d, v, x, y, w = 134, props = {}) {
  d.text(v, x - w / 2, y, w, 15, { align: 'center', ...props })
}
function route(d, n, pts, col = lineGrey, opts = {}) {
  if (pts.length > 2) d.trace(n + ' route', pts.slice(0, -1), col, 1.8, opts)
  const [a, b] = pts.slice(-2)
  d.line(n, ...a, ...b, col, 1.8, { arrowEnd: true, ...opts })
}
function terrain(d, src, m, x, y, sz, type) {
  if (type === 'mask') {
    d.rect('observed mask', x, y, sz, sz, '#dbe5df')
  } else {
    fieldMap(d, type, x, y, sz, sz, src, [0.05, 0.95], tones)
    for (const level of [0.3, 0.46, 0.62, 0.78]) {
      const paths = contourLoops(src, level).flatMap((loop) => [
        ...pointCommands(loop.map(([u, v]) => [x + sz * u, y + sz * v])),
        ['Z'],
      ])
      d.path('elevation contour ' + level, paths, '', '#586d64', 0.56, { opacity: 0.66 })
    }
  }
  if (type === 'mask' || type === 'observed') {
    // 根据真实离散掩膜合并相邻的缺失像元，边界与输出矩阵逐格一致。
    for (const lo of [0, 0.52]) {
      const coords = []
      m.forEach((row, j) =>
        row.forEach((v, i) => {
          if (!v && (lo === 0 ? i < 33 : i >= 33)) coords.push([i, j])
        }),
      )
      const xs = coords.map((p) => p[0]),
        ys = coords.map((p) => p[1])
      const a = Math.min(...xs),
        b = Math.max(...xs) + 1,
        c = Math.min(...ys),
        e = Math.max(...ys) + 1
      d.rect(
        'missing window',
        x + (a / 64) * sz,
        y + (c / 64) * sz,
        ((b - a) / 64) * sz,
        ((e - c) / 64) * sz,
        type === 'mask' ? '#42535e' : paper,
        { stroke: '#84949a', strokeWidth: 0.8 },
      )
    }
  }
  d.rect(type + ' boundary', x, y, sz, sz, '', { stroke: '#5f7277', strokeWidth: 1.1 })
}
function tensor(d, n, cx, cy, size, channels, color, fill) {
  const s = size,
    o = Math.min(14, 4 + Math.log2(channels)),
    x = cx - s / 2 - o / 2,
    y = cy - s / 2 + o / 2
  for (let j = 3; j >= 0; j--) {
    const dx = (j * o) / 3,
      dy = -dx * 0.7
    d.rect(n + ' plane ' + j, x + dx, y + dy, s, s, j ? paper : fill, { stroke: color, strokeWidth: 1.3 })
  }
  for (let i = 1; i < 4; i++) {
    d.line(n + ' column', x + (s * i) / 4, y, x + (s * i) / 4, y + s, color, 0.6)
    d.line(n + ' row', x, y + (s * i) / 4, x + s, y + (s * i) / 4, color, 0.6)
  }
}
function op(d, v, x, y, w, h, fill, stroke) {
  d.rect('operator', x, y, w, h, fill, { stroke, strokeWidth: 1.35 })
  legend(d, v, x + w / 2, y + h / 2 - 10, w)
}
export function terrainArchitecture(d) {
  const a = terrainStudy()
  d.panel('a', 9, 5, ['多尺度网络', 'Multiscale network'])
  // 按空间分辨率对齐两行张量。每列的尺寸由相应的短跳跃连接共享。
  const operators = [
    [['降采样', 'Downsample'], blue, false],
    [['上采样', 'Upsample'], ochre, false],
    [['跳跃连接', 'Skip connection'], teal, true],
  ]
  operators.forEach(([label, color, dashed], i) => {
    const x = 154 + 139 * i
    d.line('operator key', x, 15, x + 20, 15, color, 1.8, { arrowEnd: !dashed, dashed })
    d.text(label, x + 24, 5, 113, 14, { color: muted })
  })
  terrain(d, a.observed, a.mask, 22, 42, 57, 'observed')
  terrain(d, a.observed, a.mask, 22, 121, 53, 'mask')
  d.text('0', 33, 134, 19, 12, { align: 'center', color: paper })
  d.text('1', 54, 126, 18, 12, { align: 'center', color: ink })
  legend(d, 'zₒ', 51, 19, 60)
  legend(d, 'm', 48, 100, 60)
  route(d, 'elevation input', [
    [80, 69],
    [138, 69],
  ])
  route(d, 'mask input', [
    [77, 149],
    [109, 149],
    [109, 82],
    [138, 82],
  ])
  legend(d, '64² × 2', 113, 41, 73, { color: muted })
  const xs = [186, 319, 445],
    sizes = [71, 59, 49],
    sides = [64, 32, 16],
    channels = [16, 32, 64]
  const encY = 72,
    decY = 198
  xs.forEach((x, i) => {
    const size = sizes[i]
    tensor(d, 'encoder ' + i, x, encY, size, channels[i], blue, '#d6e5ed')
    tensor(d, 'decoder ' + i, x, decY, size, channels[i], ochre, '#f1ddc4')
    route(
      d,
      'same-scale skip ' + i,
      [
        [x, encY + size / 2 + 6],
        [x, decY - size / 2 - 10],
      ],
      teal,
      { dashed: true },
    )
    d.text(sides[i] + '² × ' + channels[i], x + 8, 124, 93, 15, { color: ink })
    if (i < 2) {
      route(
        d,
        'downsample ' + i,
        [
          [x + size / 2 + 8, encY],
          [xs[i + 1] - sizes[i + 1] / 2 - 11, encY],
        ],
        blue,
      )
      route(
        d,
        'upsample ' + i,
        [
          [xs[i + 1] - sizes[i + 1] / 2 - 7, decY],
          [x + size / 2 + 12, decY],
        ],
        ochre,
      )
    }
  })
  tensor(d, 'bottleneck', 568, 135, 43, 128, teal, '#cde3db')
  route(
    d,
    'down to bottleneck',
    [
      [478, 72],
      [509, 72],
      [540, 118],
    ],
    blue,
  )
  route(
    d,
    'up from bottleneck',
    [
      [544, 158],
      [513, 198],
      [480, 198],
    ],
    ochre,
  )
  legend(d, '8² × 128', 570, 167, 94)
  terrain(d, a.predicted, a.mask, 22, 194, 57, 'prediction')
  route(
    d,
    'pointwise readout',
    [
      [143, 201],
      [85, 201],
    ],
    ochre,
  )
  legend(d, '1 × 1', 115, 174, 62, { color: muted })
  legend(d, 'ẑ', 50, 252, 52)
  // 在 b 中展开一个解码块，投影支路与主支路占据相邻的两行。
  d.panel('b', 9, 275, ['特征融合', 'Feature fusion'])
  legend(d, 'sᵢ', 180, 263, 44)
  route(
    d,
    'stage skip',
    [
      [181, 281],
      [181, 292],
    ],
    teal,
    { dashed: true },
  )
  legend(d, 'hᵢ₊₁', 32, 298, 55)
  route(d, 'stage input', [
    [56, 308],
    [68, 308],
  ])
  op(d, ['上采样', 'Upsample'], 74, 290, 79, 36, '#f2e0c8', ochre)
  route(
    d,
    'upsampled input',
    [
      [153, 308],
      [163, 308],
    ],
    ochre,
  )
  d.oval('channel concatenation', 181, 308, 13, 13, paper, { stroke: teal, strokeWidth: 1.6 })
  legend(d, '∥', 181, 297, 26)
  route(d, 'concatenated features', [
    [194, 308],
    [232, 308],
  ])
  d.oval('split feature', 214, 308, 3, 3, lineGrey)
  op(d, '3 × 3', 238, 290, 66, 36, '#e4ecef', blue)
  route(d, 'activation input', [
    [304, 308],
    [326, 308],
  ])
  op(d, 'ReLU', 332, 290, 61, 36, '#eef2ec', teal)
  route(d, 'second convolution input', [
    [393, 308],
    [415, 308],
  ])
  op(d, '3 × 3', 421, 290, 64, 36, '#e4ecef', blue)
  route(d, 'main branch', [
    [485, 308],
    [521, 308],
  ])
  route(d, 'projection input', [
    [214, 310],
    [214, 357],
    [307, 357],
  ])
  op(d, '1 × 1', 314, 340, 72, 34, '#e4ecef', blue)
  route(d, 'shortcut branch', [
    [386, 357],
    [539, 357],
    [539, 325],
  ])
  d.oval('elementwise sum', 539, 308, 13, 13, paper, { stroke: lineGrey, strokeWidth: 1.6 })
  legend(d, '+', 539, 297, 26)
  route(d, 'decoded feature', [
    [552, 308],
    [585, 308],
  ])
  legend(d, 'hᵢ', 601, 297, 34)

  d.panel('c', 622, 5, ['重建与剖线', 'Reconstruction and transect'])
  const row = 39,
    y = 32,
    tile = 137
  const maps = [
    [648, 'observed', a.observed, 'zₒ'],
    [805, 'prediction', a.predicted, 'ẑ'],
    [961, 'reconstruction', a.output, 'z*'],
  ]
  maps.forEach(([x, type, src, v]) => {
    legend(d, v, x + tile / 2, 5, 78)
    terrain(d, src, a.mask, x, y, tile, type)
    const py = y + (row * tile) / 63
    d.line('transect underlay', x, py, x + tile, py, paper, 2.8)
    d.line('transect row 40', x, py, x + tile, py, ink, 1.2, { dashed: true })
  })
  d.line('composition arrow', 945, 99, 957, 99, teal, 1.4, { arrowEnd: true })
  scale(d, 649, 181, 95, tones, 0.05, 0.95, ['归一化高程', 'Elevation (norm.)'])
  legend(d, 'm ⊙ zₒ + (1 − m) ⊙ ẑ = z*', 989, 174, 219, { fontWeight: 600 })
  // 三条剖线取自同一行。掩膜为 0 的区间与小图的缺口、装配公式逐像元对应。
  const left = 690,
    right = 1087,
    top = 247,
    bottom = 334
  const X = (i) => left + ((right - left) * i) / 63,
    Y = (z) => bottom - ((z - 0.05) * (bottom - top)) / 0.9
  d.text(['第 40 行', 'Row 40'], 629, 215, 72, 14, { color: muted })
  d.oval('observed key', 753, 226, 2.8, 2.8, paper, { stroke: ink, strokeWidth: 1.3 })
  d.text('zₒ', 760, 215, 32, 14)
  d.line('prediction key', 802, 226, 825, 226, ochre, 1.7, { dashed: true })
  d.text('ẑ', 828, 215, 29, 14)
  d.line('output key', 866, 226, 890, 226, teal, 2)
  d.text('z*', 894, 215, 40, 14)
  d.rect('missing mask key', 950, 220, 17, 12, '#e1e9eb')
  d.text('m = 0', 971, 215, 62, 14)
  const mask = a.mask[row]
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue
    const start = i
    while (i + 1 < mask.length && !mask[i + 1]) i++
    d.rect('missing interval', X(start - 0.5), top, X(i + 0.5) - X(start - 0.5), bottom - top, '#e1e9eb')
  }
  for (const z of [0.1, 0.5, 0.9]) {
    d.line('profile reference', left - 4, Y(z), right, Y(z), '#cdd8d6', 0.9)
    d.text(String(z), left - 42, Y(z) - 10, 35, 13, { align: 'right', color: muted })
  }
  d.trace(
    'composed transect',
    a.output[row].map((v, i) => [X(i), Y(v)]),
    teal,
    2.5,
  )
  d.trace(
    'predicted transect',
    a.predicted[row].map((v, i) => [X(i), Y(v)]),
    ochre,
    1.3,
    { dashed: true },
  )
  a.observed[row].forEach((v, i) => {
    if (mask[i] && i % 3 === 0)
      d.oval('observed transect point', X(i), Y(v), 2.5, 2.5, paper, { stroke: ink, strokeWidth: 1.25 })
  })
  d.line('profile axis', left, bottom, right, bottom, lineGrey, 1.2)
  for (const i of [0, 15, 31, 47, 63]) {
    d.line('column tick', X(i), bottom, X(i), bottom + 3, lineGrey, 1)
    legend(d, String(i + 1), X(i), bottom + 4, 46, { color: muted })
  }
  legend(d, ['列序', 'Column'], (left + right) / 2, 363, 180)
}
