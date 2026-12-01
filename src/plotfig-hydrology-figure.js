// 土柱的空间场、各时间点的均值，以及配对处理效应，都由同一批合成观测计算。
import {
  axes,
  contourLoops,
  fieldMap,
  grid,
  ink,
  key,
  mean,
  mix,
  muted,
  orange,
  paper,
  pointCommands,
  ramp,
  random,
  range,
  scale,
  sd,
} from './plotfig-scientific-drawing.js'

const days = [0, 2, 4, 6, 8, 10],
  n = 12
export function columnStudy() {
  const readings = range(n).map((id) =>
    days.map((t) =>
      [false, true].map((covered) =>
        grid(27, 31, (x, z) => {
          const wave =
            1.4 * Math.sin(7.1 * x + 9 * z + id * 0.18) +
            1.3 * Math.cos(12 * x - 5 * z + id * 0.16) +
            1.1 * Math.sin(21 * z + 3.2 * Math.sin(6 * x)) +
            0.75 * Math.cos(17 * x - 9 * z) * Math.sin(13 * z + 3 * x)
          const lens =
            2.5 * Math.exp(-(((x - 0.7) / 0.2) ** 2 + ((z - 0.66) / 0.16) ** 2)) -
            1.8 * Math.exp(-(((x - 0.32) / 0.13) ** 2 + ((z - 0.39) / 0.2) ** 2))
          const initial = 34 + 2.1 * z + 1.55 * Math.sin(id * 1.9) + wave + lens
          const loss = (11 + 8 * Math.exp(-2.4 * z) + 2.2 * Math.sin(id * 1.45)) * (1 - Math.exp(-t / 6.1))
          const benefit =
            (3.3 +
              6.9 * Math.exp(-2.15 * z) +
              1.45 * Math.cos(id * 1.2) +
              1.45 * Math.sin(x * 7 + z * 5 + id * 0.12) +
              0.85 * Math.cos(16 * z + 3 * Math.sin(9 * x)) +
              0.42 * Math.sin(19 * x - 7 * z)) *
            (1 - Math.exp(-t / 3.6))
          return initial - loss + (covered ? benefit : 0)
        }),
      ),
    ),
  )
  const averageField = (t, s) => grid(27, 31, (_, __, i, j) => mean(readings.map((pair) => pair[t][s][j][i])))
  const last = days.length - 1,
    bare = averageField(last, 0),
    covered = averageField(last, 1)
  const delta = covered.map((r, j) => r.map((v, i) => v - bare[j][i]))
  const totals = readings.map((pair) => pair.map((atDay) => atDay.map((field) => mean(field.flat()))))
  const bands = [
    [0, 10],
    [10, 20],
    [20, 31],
  ].map(([from, to]) =>
    readings.map((pair) => mean(pair[last][1].slice(from, to).flat()) - mean(pair[last][0].slice(from, to).flat())),
  )
  return { days, readings, totals, bare, covered, delta, bands, widthCm: 36, depthCm: 30 }
}

function core(d, x, y, covered, color) {
  const w = 65,
    h = 125,
    top = covered ? '#997c58' : '#c6a780'
  d.path(
    '柱内土样',
    [
      ['M', x, y],
      ['Q', x + w / 2, y - 15, x + w, y],
      ['L', x + w, y + h],
      ['Q', x + w / 2, y + h + 15, x, y + h],
      ['Z'],
    ],
    '#dacaaf',
    '#8d806d',
    1.5,
  )
  const bands = ['#cab892', '#b3b297', '#9daea0', '#91a8a3']
  for (let i = 0; i < 4; i++) {
    const z = y + 22 + i * 25
    d.path(
      '土芯含水分层 ' + i,
      [
        ['M', x + 1, z],
        ['Q', x + 33, z + 8, x + w - 1, z],
        ['L', x + w - 1, z + 23],
        ['Q', x + 30, z + 31, x + 1, z + 23],
        ['Z'],
      ],
      bands[i],
      '',
      0,
    )
  }
  const rng = random(covered ? 734 : 352)
  const grains = range(110).map(() => {
    const px = x + 4 + rng() * (w - 8),
      py = y + 9 + rng() * (h - 13),
      rx = 0.4 + 1.7 * rng()
    return [['M', px - rx, py], ['Q', px, py - 1.6, px + rx, py], ['Q', px, py + 1.1, px - rx, py], ['Z']]
  })
  d.path('土芯颗粒纹理', grains.flat(), '#887a60', '', 0, { opacity: 0.6 })
  d.oval('土柱上表面', x + w / 2, y, w / 2, 8, top, { stroke: '#887b64', strokeWidth: 1.1 })
  if (covered) {
    const straw = range(31).map((i) => {
      const a = i * 2.4,
        r = Math.sqrt(i / 32)
      const px = x + 32 + 26 * r * Math.cos(a),
        py = y + 5 * r * Math.sin(a)
      return [
        ['M', px - 3, py + 2],
        ['L', px + 4, py - 2],
      ]
    })
    d.path('覆盖物纹理', straw.flat(), '', '#715838', 1.4)
  }
  ;[0.18, 0.49, 0.81].forEach((t) => {
    d.line('侧壁传感器', x + w - 13, y + h * t, x + w + 4, y + h * t, color, 2)
    d.oval('传感器接头', x + w + 5, y + h * t, 3, 3, color)
  })
}

export function soilComparison(d) {
  const s = columnStudy(),
    teal = d.palette.primary,
    last = days.length - 1
  const wet = ramp(['#b68862', '#d6be96', '#e9dfbe', '#bfd5bf', '#75aca7', '#347c90', '#214d72'], 13)
  const effect = ramp(['#f4f0d7', '#c9deae', '#86bea0', '#408e8c', '#24576b'], 11)
  d.panel('a', 9, 5, ['土柱装置', 'Soil columns'])
  d.panel('b', 264, 5, ['含水率剖面', 'Moisture profiles'])
  d.panel('c', 837, 5, ['配对差值', 'Paired differences'])
  d.group('a')
  d.text('裸土', 29, 6, 80, 16, { align: 'center', color: orange, fontWeight: 650 })
  d.text('覆盖', 145, 6, 78, 16, { align: 'center', color: teal, fontWeight: 650 })
  // 土柱测点与水分截面共享一条深度方向，保持真实的截面宽深比。
  const top = 59,
    magnification = 1.24
  d.place([0, 0], [29, top], magnification, () => core(d, 0, 0, false, orange))
  d.place([0, 0], [148, top], magnification, () => core(d, 0, 0, true, teal))
  for (const [j, z] of [5, 15, 25].entries()) {
    const yy = top + 125 * magnification * [0.18, 0.49, 0.81][j]
    d.text(String(z), 236, yy - 10, 28, 13, { color: muted })
  }
  d.text('cm', 235, 38, 30, 13, { color: muted })
  d.group('b')
  d.text('深度（cm）', 288, 5, 106, 14)
  d.text('裸土组', 406, 6, 110, 16, { color: orange, fontWeight: 650 })
  d.text('覆盖组', 666, 6, 125, 16, { color: teal, fontWeight: 650 })
  d.group('c')
  d.text('Δθ (pp)', 865, 6, 168, 15)
  const y = 36,
    h = 198,
    w = (h * s.widthCm) / s.depthCm
  for (const [x, f, name, limits, colors] of [
    [295, s.bare, '裸土剖面', [16, 36], wet],
    [568, s.covered, '覆盖剖面', [16, 36], wet],
    [855, s.delta, '配对差剖面', [2, 10], effect],
  ]) {
    d.group(name === '配对差剖面' ? 'c' : 'b')
    fieldMap(d, name, x, y, w, h, f, limits, colors)
    const iso = name === '配对差剖面' ? 6 : 24
    const contours = contourLoops(f, iso).flatMap((loop) => {
      const pts = loop.map(([u, v]) => [x + u * w, y + v * h])
      // 长度为零的框边交点无需画；面板边框随后覆盖外边缘。
      return [...pointCommands(pts), ['Z']]
    })
    d.path('参考等值线 ' + iso, contours, '', name === '配对差剖面' ? '#365e57' : '#5b7168', 1.15, {
      dashed: true,
    })
    d.rect(name + '边框', x, y, w, h, '', { stroke: '#7f8984', strokeWidth: 1 })
    for (const z of [0, 15, 30]) {
      d.line('深度刻度', x - 4, y + (z / 30) * h, x, y + (z / 30) * h, muted, 1)
      d.text(String(z), x - 40, y + (z / 30) * h - 11, 33, 14, { align: 'right', color: muted })
    }
    const scaleRight = x + 9 + (w * 5) / s.widthCm
    d.line('水平 5 cm 比例尺衬底', x + 9, y + h - 11, scaleRight, y + h - 11, paper, 4)
    if (x === 295) d.text('5 cm', scaleRight + 3, y + h - 24, 53, 13)
    d.line('水平 5 cm 比例尺', x + 9, y + h - 11, scaleRight, y + h - 11, ink, 1.8)
  }
  d.group('b')
  scale(d, 296, 243, 194, wet, 16, 36, 'θ (%)')
  d.group('c')
  scale(d, 856, 243, 182, effect, 2, 10)
  d.panel('d', 9, 282, ['含水率变化', 'Water content over time'])
  d.panel('e', 485, 282, ['分层效应', 'Effects by depth'])
  d.panel('f', 833, 282, ['末次观测', 'Final observations'])
  d.group('d')
  d.text('体积含水率（%）', 35, 282, 191, 15)
  key(d, '覆盖', 239, 282, teal)
  key(d, '裸土', 360, 282, orange, { dashed: true })
  const a = axes(d, 54, 321, 406, 121, [0, 10], [16, 40], [0, 2, 4, 6, 8, 10], [16, 24, 32, 40])
  for (const g of [0, 1]) {
    const center = days.map((t, j) => mean(s.totals.map((p) => p[j][g]))),
      dev = days.map((t, j) => sd(s.totals.map((p) => p[j][g])))
    const c = g ? teal : orange
    const pts = (sign) => days.map((t, j) => [a.X(t), a.Y(center[j] + sign * dev[j])])
    d.poly('组内一个标准差 ' + g, [...pts(1), ...pts(-1).reverse()], mix(c, paper, 0.79))
    d.trace('组均值 ' + g, pts(0), c, 2.8, { dashed: !g })
    pts(0).forEach(([px, py]) =>
      g
        ? d.oval('覆盖组均值', px, py, 4, 4, c)
        : d.rect('裸土组均值', px - 3.6, py - 3.6, 7.2, 7.2, paper, { stroke: c, strokeWidth: 1.8 }),
    )
  }
  d.text('停水时间（天）', 124, 468, 235, 16, { align: 'center' })
  d.group('e')
  d.text('Δθ (pp)', 511, 282, 143, 15)
  const effectX = (v) => 569 + v * 23.5
  ;[0, 2, 4, 6, 8, 10].forEach((v) => {
    d.line('效应参考 ' + v, effectX(v), 315, effectX(v), 442, '#dbe3df', 1)
    d.text(String(v), effectX(v) - 19, 448, 38, 14, { align: 'center', color: muted })
  })
  s.bands.forEach((vals, i) => {
    const yy = 332 + i * 43,
      m = mean(vals),
      ci = (2.201 * sd(vals)) / Math.sqrt(n)
    d.text(['0–10', '10–20', '20–30'][i] + ' cm', 485, yy - 12, 84, 15)
    vals.forEach((v, k) =>
      d.oval('各对土柱的层内差值', effectX(v), yy + ((k % 4) - 1.5) * 3.5, 2.7, 2.7, '#acc2bc'),
    )
    d.line('95% 置信区间', effectX(m - ci), yy, effectX(m + ci), yy, teal, 3)
    for (const bound of [m - ci, m + ci])
      d.line('置信限', effectX(bound), yy - 5, effectX(bound), yy + 5, teal, 1.7)
    d.poly(
      '配对均值',
      [
        [effectX(m), yy - 6],
        [effectX(m) + 6, yy],
        [effectX(m), yy + 6],
        [effectX(m) - 6, yy],
      ],
      ink,
    )
  })
  d.group('f')
  d.text('体积含水率（%）', 858, 282, 225, 15)
  const ax = axes(d, 874, 321, 217, 121, [0, 1], [18, 34], [], [18, 22, 26, 30, 34])
  s.totals.forEach((pair, i) => {
    const [bare, covered] = pair[last],
      offset = ((i % 4) - 1.5) * 3.3
    const left = 897 + offset,
      right = 1067 + offset
    d.line('同一对土柱 ' + (i + 1), left, ax.Y(bare), right, ax.Y(covered), '#91aaa4', 1.3)
    d.rect('裸土末次观测', left - 3.4, ax.Y(bare) - 3.4, 6.8, 6.8, paper, { stroke: orange, strokeWidth: 1.6 })
    d.oval('覆盖末次观测', right, ax.Y(covered), 3.6, 3.6, teal, { stroke: paper, strokeWidth: 0.6 })
  })
  d.text('裸土', 872, 451, 50, 15, { align: 'center' })
  d.text('覆盖', 1041, 451, 53, 15, { align: 'center' })
}
