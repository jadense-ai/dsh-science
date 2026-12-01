// 光斑对准的模拟闭环。每轮以已测坐标拟合高斯过程，再按同一采集函数选择下一点。
import {
  axes,
  block,
  blue,
  fieldMap,
  grid,
  ink,
  key,
  mix,
  muted,
  orange,
  paper,
  projection,
  ramp,
  range,
  scale,
} from './plotfig-scientific-drawing.js'

const angle = (i, j) => [-3 + (i * 6) / 16, 3 - (j * 6) / 16]
const candidates = range(17).flatMap((j) => range(17).map((i) => angle(i, j)))
function beam([x, y], u, v) {
  const cx = 0.43 * (x - 0.86) + 0.087 * (y + 0.57),
    cy = 0.39 * (y + 0.57) - 0.053 * (x - 0.86)
  return 0.012 + 0.965 * Math.exp(-(((u - cx) / 0.51) ** 2 + ((v - cy) / 0.43) ** 2))
}
const reading = (p) => Math.max(0, Math.min(1, beam(p, 0, 0) + 0.007 * Math.sin(4.1 * p[0] + 7.3 * p[1])))
const kernel = (a, b) => 0.25 * Math.exp(-((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) / (2 * 1.08 ** 2))
/** 小协方差矩阵的 Cholesky 分解复用于同一轮的所有候选点。 */
function posterior(points) {
  const L = points.map(() => []),
    z = [],
    alpha = [],
    prior = 0.12
  for (let i = 0; i < points.length; i++) {
    for (let j = 0; j <= i; j++) {
      let v = kernel(points[i], points[j]) + (i === j ? 0.015 ** 2 : 0)
      for (let k = 0; k < j; k++) v -= L[i][k] * L[j][k]
      L[i][j] = i === j ? Math.sqrt(v) : v / L[j][j]
    }
    let v = reading(points[i]) - prior
    for (let j = 0; j < i; j++) v -= L[i][j] * z[j]
    z[i] = v / L[i][i]
  }
  for (let i = points.length - 1; i >= 0; i--) {
    let q = z[i]
    for (let j = i + 1; j < points.length; j++) q -= L[j][i] * alpha[j]
    alpha[i] = q / L[i][i]
  }
  return (p) => {
    const k = points.map((a) => kernel(a, p)),
      v = []
    let mu = prior,
      sigma2 = 0.25
    for (let i = 0; i < k.length; i++) {
      mu += k[i] * alpha[i]
      let value = k[i]
      for (let j = 0; j < i; j++) value -= L[i][j] * v[j]
      v[i] = value / L[i][i]
      sigma2 -= v[i] ** 2
    }
    const sigma = Math.sqrt(Math.max(0, sigma2))
    return { mu, sigma, ucb: mu + 1.15 * sigma }
  }
}
export function alignmentStudy() {
  const points = [angle(2, 3), angle(11, 8), angle(6, 12)],
    budget = 14
  const snapshotCount = 8
  let snapshot
  while (points.length < budget) {
    const predict = posterior(points.slice())
    let best,
      score = -Infinity
    for (const p of candidates) {
      if (points.some((q) => q[0] === p[0] && q[1] === p[1])) continue
      const value = predict(p).ucb
      if (value > score) {
        best = p
        score = value
      }
    }
    if (points.length === snapshotCount) snapshot = { points: points.slice(), next: best, predict }
    points.push(best)
  }
  const baseline = range(budget).map((i) => (i < 3 ? points[i] : angle((3 + i * 7) % 17, (13 + i * 5) % 17)))
  return {
    points,
    values: points.map(reading),
    baselinePoints: baseline,
    baseline: baseline.map(reading),
    snapshot,
  }
}

function opticalBench(d) {
  const p = projection(77, 349, 1, 0.14, 0.71, -0.37)
  block(d, '光学平台', p, 0, 0, 0, 408, 134, 11, ['#dae2e2', '#9baeb1', '#8c9e9f', '#91a2a5'])
  const holes = []
  for (let i = 0; i < 20; i++)
    for (let j = 0; j < 7; j++) {
      const [x, y] = p(9 + i * 20, 9 + j * 19, 11)
      holes.push(['M', x - 2, y], ['Q', x, y - 1.8, x + 2, y], ['Q', x, y + 1.8, x - 2, y], ['Z'])
    }
  d.path('平台螺孔', holes, '#96a8aa', '', 0)
  block(d, '激光底座', p, 17, 34, 11, 72, 61, 11, ['#788a94', '#5e737e', '#526874', '#425965'])
  block(d, '准直光源', p, 20, 45, 22, 65, 43, 42, ['#8fa4ac', '#6e848f', '#536a76', '#50616a'])
  for (let j = 0; j < 6; j++) {
    const u = 25 + j * 8
    d.trace('激光器散热槽', [p(u, 47, 64), p(u, 85, 64)], '#596f7a', 2.1)
    d.trace('散热槽内侧高光', [p(u + 2, 48, 64), p(u + 2, 84, 64)], '#b3bfc0', 1)
  }
  const source = p(86, 65, 45),
    mirror = p(216, 65, 45),
    detector = p(306, 128, 75)
  d.oval('准直器出光口', ...source, 7, 11, '#c8d4d2', { stroke: '#526b74', strokeWidth: 2 })
  for (let i = 0; i < 4; i++)
    d.oval(
      '准直镜筒刻环',
      source[0] + 2 + i * 3,
      source[1] + i * 0.35,
      5,
      8 - i * 0.6,
      i % 2 ? '#98aaaf' : '#687e86',
      { stroke: '#4a6067', strokeWidth: 0.8 },
    )
  block(d, '镜座底板', p, 184, 36, 11, 56, 59, 9, ['#9facb1', '#798b91', '#60757c', '#6a7d83'])
  block(d, '镜座支撑', p, 205, 56, 20, 11, 15, 26, ['#90a1a6', '#71868b', '#546c73'])
  const [mx, my] = mirror
  d.path(
    '万向镜座的叉架',
    [
      ['M', mx - 23, my - 9],
      ['L', mx - 20, my + 17],
      ['Q', mx - 11, my + 30, mx + 8, my + 30],
      ['L', mx + 23, my + 11],
    ],
    '',
    '#546c77',
    4.2,
  )
  d.oval('万向镜框', mx, my, 12, 24, '#81959d', { rotation: -27, stroke: '#4a626b', strokeWidth: 1.7 })
  d.oval('反射镜镀层', mx, my, 8, 19, '#c0dadd', { rotation: -27, stroke: '#668990', strokeWidth: 1 })
  ;[
    [-16, 1],
    [7, 23],
  ].forEach(([dx, dy]) => {
    d.trace(
      '微调丝杠',
      [
        [mx + dx - 13, my + dy - 3],
        [mx + dx + 3, my + dy],
      ],
      '#5b6c6e',
      4,
    )
    for (let i = 0; i < 4; i++)
      d.trace(
        '丝杠螺纹',
        [
          [mx + dx - 11 + i * 2.2, my + dy - 5],
          [mx + dx - 12 + i * 2.2, my + dy],
        ],
        '#9aa8a2',
        0.9,
      )
    d.oval('角度微调旋钮', mx + dx - 13, my + dy - 3, 4, 5, orange, { stroke: '#82523f', strokeWidth: 1 })
  })
  block(d, '探测器底座', p, 287, 98, 11, 44, 33, 10, ['#91a4a9', '#697f86', '#4c6770'])
  block(d, '探测器立柱', p, 303, 112, 21, 9, 10, 43, ['#9dadb2', '#7a8f96', '#60747b'])
  d.rect('探测面阵', detector[0] - 17, detector[1] - 21, 38, 40, '#4b666c', {
    stroke: '#344c58',
    strokeWidth: 2,
  })
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      d.rect('感光单元', detector[0] - 12 + i * 7, detector[1] - 15 + j * 7, 5, 5, '#a0b9a1')
  d.poly(
    '光束包络',
    [
      [source[0], source[1] - 3],
      [mx, my - 2],
      [detector[0], detector[1] - 5],
      [detector[0], detector[1] + 4],
      [mx, my + 2],
      [source[0], source[1] + 3],
    ],
    '#f8dcae',
  )
  d.line('入射束', ...source, ...mirror, orange, 2, { arrowEnd: true })
  d.line('反射束', ...mirror, ...detector, orange, 2, { arrowEnd: true })
  const det = d.oval('读数端', detector[0] + 19, detector[1], 3.5, 3.5, blue)
  const controller = d.rect('控制器', 428, 167, 100, 33, '#eaf1f4', { stroke: blue, strokeWidth: 1.4 })
  d.text('角度控制器', 428, 170, 100, 15, { align: 'center', fontWeight: 650 })
  d.line('读取光电功率', detector[0] + 19, detector[1], 478, 200, blue, 1.7, {
    fromLayerId: det,
    toLayerId: controller,
    curve: 'elbow',
    arrowEnd: true,
  })
  d.trace(
    '镜座驱动线路',
    [
      [429, 182],
      [mx - 28, 182],
      [mx - 28, my + 13],
      [mx - 11, my + 13],
    ],
    blue,
    1.7,
    { dashed: true },
  )
  d.text('θ₁, θ₂', 316, 186, 90, 14, { color: blue })
  d.text('准直光源', 51, 241, 118, 15)
  d.text('双轴镜', 314, 222, 103, 15)
  d.text('阵列探测器', 497, 227, 108, 15)
  const ix = 146,
    iy = 205
  d.poly(
    '镜座局部示意',
    [
      [ix - 22, iy + 4],
      [ix + 13, iy - 12],
      [ix + 30, iy - 4],
      [ix - 6, iy + 13],
    ],
    '#d4e5e3',
    '#739298',
    1.1,
  )
  d.line('水平角轴', ix - 38, iy + 12, ix + 43, iy - 17, ink, 1.15, { arrowEnd: true })
  d.line('俯仰角轴', ix - 24, iy - 14, ix + 24, iy + 18, ink, 1.15, { arrowEnd: true })
  d.path(
    '水平角旋向',
    [
      ['M', ix - 28, iy - 6],
      ['Q', ix - 47, iy - 1, ix - 34, iy + 9],
    ],
    '',
    blue,
    1.6,
  )
  d.path(
    '俯仰角旋向',
    [
      ['M', ix + 17, iy + 21],
      ['Q', ix + 35, iy + 23, ix + 34, iy + 8],
    ],
    '',
    orange,
    1.6,
  )
  d.text('θ₁', ix - 72, iy - 9, 35, 14, { color: blue })
  d.text('θ₂', ix + 38, iy + 5, 35, 14, { color: orange })
}
export function mirrorFeedback(d) {
  const o = alignmentStudy(),
    s = o.snapshot,
    teal = d.palette.primary
  const heat = ramp(['#282545', '#41487e', '#2b7988', '#70ae92', '#eacb71', '#fff1af'], 12)
  const variance = ramp(['#f4f0e5', '#e3c2a0', '#cd866d', '#9c5065', '#4f3b66'], 10)
  const spots = ramp(['#161e30', '#213f5d', '#247c8a', '#88c9a2', '#fbdf82', '#fff4cb'], 13)
  d.panel('a', 9, 5, ['光学平台', 'Optical bench'])
  d.panel('b', 557, 5, ['探测面光强', 'Detector intensity'])
  d.group('a')
  d.place([51, 167], [22, 9], 1, () => opticalBench(d))
  d.group('b')
  const cutoffs = [1, 7, 14]
  cutoffs.forEach((n, k) => {
    const best = o.values.slice(0, n).indexOf(Math.max(...o.values.slice(0, n))),
      pt = o.points[best],
      left = 574 + k * 178
    const map = grid(29, 29, (u, v) => beam(pt, 4 * u - 2, 2 - 4 * v))
    d.text('k = ' + n, left + 10, 5, 150, 15, { fontWeight: 650 })
    const size = 168,
      top = 33
    fieldMap(d, '探测面光强 ' + n, left, top, size, size, map, [0, 1], spots)
    const cx = left + size / 2,
      cy = top + size / 2
    d.line('探测中心横线', cx - 9, cy, cx + 9, cy, paper, 1.1)
    d.line('探测中心纵线', cx, cy - 9, cx, cy + 9, paper, 1.1)
    d.line('探测面 1 mm 比例尺', left + 8, top + size - 12, left + 8 + size / 4, top + size - 12, paper, 2)
    if (!k) d.text('1 mm', left + 10 + size / 4, top + size - 24, 65, 13, { color: paper })
    d.text('P = ' + o.values[best].toFixed(3), left, top + size + 3, size, 17, { align: 'center', fontWeight: 650 })
  })
  scale(d, 716, 234, 146, spots, 0, 1, ['强度（任意单位）', 'Intensity (a.u.)'])
  const maps = [
    ['c', '预测均值 μ', 'mu', heat, [0, 1]],
    ['d', '预测标准差 σ', 'sigma', variance, [0, 0.5]],
    ['e', '候选点评分', 'ucb', heat, [0, 1.25]],
  ]
  const sampled = grid(33, 33, (u, v) => s.predict([u * 6 - 3, 3 - 6 * v]))
  maps.forEach(([letter, label, prop, colors, limits], i) => {
    const x = 35 + i * 245,
      y = 289,
      w = 209,
      h = w
    d.panel(letter, x - 17, 261, [label, { mu: 'Predictive mean', sigma: 'Predictive deviation', ucb: 'Acquisition score' }[prop]])
    if (!i) d.text('θ₂ (mrad)', x + 11, 261, 118, 14)
    if (!i) d.text('θ₁ (mrad)', x + 146, 521, 85, 13)
    fieldMap(
      d,
      label,
      x,
      y,
      w,
      h,
      sampled.map((r) => r.map((v) => v[prop])),
      limits,
      colors,
    )
    const pt = ([a, b]) => [x + ((a + 3) / 6) * w, y + ((3 - b) / 6) * h]
    if (i === 0) {
      const pp = s.points.map(pt)
      d.trace('观测顺序衬线', pp, paper, 3.5)
      for (let k = 1; k < pp.length; k++) d.line('已采样轨迹', ...pp[k - 1], ...pp[k], ink, 2.3)
    }
    s.points.forEach((p, j) =>
      d.oval('第 ' + (j + 1) + ' 次已测点', ...pt(p), 3.7, 3.7, ink, { stroke: paper, strokeWidth: 1.15 }),
    )
    if (i === 2) {
      const [px, py] = pt(s.next)
      d.oval('第九次拟采样点', px, py, 8, 8, '', { stroke: paper, strokeWidth: 2.5 })
      d.line('候选点中心', px - 4, py, px + 4, py, ink, 1.5)
      d.line('候选点中心', px, py - 4, px, py + 4, ink, 1.5)
    }
    ;[-3, 0, 3].forEach((v) => {
      const [xx, yy] = pt([v, v])
      d.text(String(v), xx - 16, y + h + 2, 32, 13, { align: 'center', color: muted })
      if (!i) d.text(String(v), x - 37, yy - 11, 31, 13, { align: 'right', color: muted })
    })
    scale(d, x, 524, 110, colors, limits[0], limits[1], ['μ', 'σ', 'UCB'][i])
  })
  d.panel('f', 761, 261, ['最佳相对功率', 'Best relative power'])
  d.text('历次最佳相对功率', 789, 261, 266, 15)
  const a = axes(d, 803, 306, 292, 144, [1, 14], [0, 1], [1, 4, 7, 10, 14], [0, 0.5, 1])
  ;[
    [o.values, teal],
    [o.baseline, orange],
  ].forEach(([values, color], j) => {
    let best = -Infinity
    const line = []
    values.forEach((v, k) => {
      if (k) line.push([a.X(k + 1), a.Y(best)])
      best = Math.max(best, v)
      line.push([a.X(k + 1), a.Y(best)])
      if (!j) d.oval('原始光功率 ' + (k + 1), a.X(k + 1), a.Y(v), 2.8, 2.8, '#8faeab')
    })
    d.trace(j ? '固定采样历次最佳' : '自适应历次最佳', line, color, 2.5, { dashed: !!j })
  })
  d.text('测量次数', 850, 481, 195, 15, { align: 'center' })
  key(d, '自适应', 796, 520, teal)
  key(d, '固定采样', 961, 520, orange, { dashed: true })
}
