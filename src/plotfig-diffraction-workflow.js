// 可复算的粉末衍射流程图。晶胞边长、反射位置、峰形、最小二乘系数与差谱共用同一模拟观测。
import { ink, muted, paper, range, random } from './plotfig-scientific-drawing.js'
const hkl = [
  [1, 1, 1],
  [2, 0, 0],
  [2, 2, 0],
  [3, 1, 1],
  [2, 2, 2],
]
const centers = (a) => hkl.map((v) => (360 / Math.PI) * Math.asin((1.5406 * Math.hypot(...v)) / (2 * a)))
function profile(x, c, w) {
  const z = (2 * (x - c)) / w
  return 0.42 / (1 + z * z) + 0.58 * Math.exp(-Math.LN2 * z * z)
}
function solve(matrix, rhs) {
  const n = rhs.length,
    rows = matrix.map((row, i) => [...row, rhs[i]])
  for (let k = 0; k < n; k++) {
    const scale = rows[k][k]
    for (let j = k; j <= n; j++) rows[k][j] /= scale
    for (let i = 0; i < n; i++)
      if (i !== k) {
        const c = rows[i][k]
        for (let j = k; j <= n; j++) rows[i][j] -= c * rows[k][j]
      }
  }
  return rows.map((r) => r[n])
}
let cachedStudy
export function diffractionStudy() {
  if (cachedStudy) return cachedStudy
  const x = range(601).map((i) => 20 + i / 10),
    rng = random(284311)
  const source = centers(4.2),
    amplitudes = [0.94, 0.52, 0.39, 0.33, 0.16]
  const observation = x.map(
    (t) =>
      0.065 +
      (t - 20) * 0.0006 +
      amplitudes.reduce((s, v, i) => s + v * profile(t, source[i], 0.68), 0) +
      0.019 * (rng() + rng() + rng() - 1.5) +
      0.006 * Math.sin(t * 2.7),
  )
  let best
  for (const a of [4.18, 4.19, 4.2, 4.21, 4.22])
    for (const width of [0.58, 0.63, 0.68, 0.73, 0.78]) {
      const peaks = centers(a)
      const basis = x.map((t) => [1, (t - 50) / 30, ...peaks.map((c) => profile(t, c, width))])
      const mat = range(7).map((i) => range(7).map((j) => basis.reduce((v, row) => v + row[i] * row[j], 0)))
      const rhs = range(7).map((i) => basis.reduce((v, row, k) => v + row[i] * observation[k], 0))
      const coeff = solve(mat, rhs),
        fit = basis.map((row) => row.reduce((v, c, i) => v + c * coeff[i], 0))
      const residual = observation.map((v, i) => v - fit[i]),
        sse = residual.reduce((v, r) => v + r * r, 0)
      if (!best || sse < best.sse) best = { x, observation, fit, residual, sse, peaks, a, width, hkl }
    }
  cachedStudy = best
  return best
}
const oxide = '#ac5438',
  teal = '#246e73',
  edge = '#445965',
  tint = '#edf4f4'
function label(d, v, cx, y, w = 150, size = 15, props = {}) {
  return d.text(v, cx - w / 2, y, w, size, { align: 'center', ...props })
}
function lead(d, name, pts, color = edge, opts = {}) {
  if (pts.length > 2) d.trace(name + ' route', pts.slice(0, -1), color, 1.8, opts)
  const [a, b] = pts.slice(-2)
  d.line(name, ...a, ...b, color, 1.8, { arrowEnd: true, ...opts })
}
function detector(d, x, y) {
  d.rect('area detector', x - 38, y - 33, 76, 66, '#253d49', { stroke: edge, strokeWidth: 1.5 })
  for (const [r, col] of [
    [29, '#748c91'],
    [24, '#bdd9ca'],
    [18, '#779a9a'],
    [12, '#dac699'],
    [7, '#92a5a3'],
  ]) {
    d.oval('Debye ring', x, y, r, r, '', { stroke: col, strokeWidth: r === 24 ? 2.7 : 1.5 })
  }
  d.line('beamstop arm', x, y, x - 33, y + 27, '#253d49', 4)
  d.oval('beamstop', x, y, 3.5, 3.5, '#172c35')
  d.line('module gap', x + 12, y - 32, x + 12, y + 32, '#263c49', 1.8)
}
function lattice(d, x, y) {
  const points = [
    [-22, 2],
    [4, 11],
    [23, -2],
    [-3, -12],
    [-22, -23],
    [4, -14],
    [23, -27],
    [-3, -37],
  ].map(([u, v]) => [x + u, y + v])
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ])
    d.line('unit-cell edge', ...points[a], ...points[b], edge, 1.4)
  points.forEach(([u, v]) => d.oval('lattice site', u, v, 3.5, 3.5, '#b17c5a', { stroke: edge, strokeWidth: 0.8 }))
}
function operation(d, x, y, w, caption, icon) {
  d.rect('operation', x, y, w, 78, tint, { stroke: '#7f9d9e', strokeWidth: 1.4 })
  const cx = x + w / 2
  if (icon === 'geometry') {
    d.line('detector normal', cx - 27, y + 24, cx + 28, y + 24, muted, 1, { dashed: true })
    d.line('incident ray', cx - 25, y + 32, cx, y + 24, oxide, 2)
    d.line('diffracted ray', cx, y + 24, cx + 24, y + 9, oxide, 2)
    d.line('detector face', cx + 29, y + 7, cx + 35, y + 35, edge, 3)
    d.oval('sample', cx, y + 24, 3, 3, teal)
  } else {
    const pts = range(55).map((i) => [
      cx - 34 + i * 1.25,
      y + 34 - 19 * Math.exp(-((i - 16) ** 2) / 4) - 12 * Math.exp(-((i - 35) ** 2) / 6),
    ])
    d.trace('profile miniature', pts, teal, 1.9)
    d.line('reference baseline', cx - 36, y + 35, cx + 37, y + 35, muted, 1)
    if (icon === 'fit')
      d.trace(
        'background component',
        [
          [cx - 35, y + 31],
          [cx + 35, y + 26],
        ],
        oxide,
        1.25,
        { dashed: true },
      )
  }
  label(d, caption, cx, y + 48, w - 6, 15, { fontWeight: 600 })
}
export function diffractionWorkflow(d) {
  const data = diffractionStudy()
  d.panel('a', 9, 5, ['精修流程', 'Refinement workflow'])
  detector(d, 65, 49)
  label(d, ['二维衍射图', 'Detector frame'], 65, 85, 123, 14)
  lattice(d, 66, 161)
  label(d, ['标准样', 'Calibrant'], 66, 177, 104, 14)
  operation(d, 139, 16, 145, ['几何标定', 'Calibrate geometry'], 'geometry')
  lead(d, 'frame to calibration', [
    [105, 50],
    [132, 50],
  ])
  lead(d, 'calibrant to calibration', [
    [94, 151],
    [117, 151],
    [117, 69],
    [132, 69],
  ])
  operation(d, 306, 16, 155, ['方位积分', 'Integrate in azimuth'], 'integrate')
  lead(d, 'geometry to integration', [
    [284, 55],
    [302, 55],
  ])
  operation(d, 308, 135, 151, ['峰形拟合', 'Fit peak profile'], 'fit')
  lead(d, 'integrated profile', [
    [383, 94],
    [383, 129],
  ])
  lattice(d, 225, 164)
  label(d, ['候选相', 'Candidate phase'], 225, 182, 144, 14)
  lead(d, 'reflections to fit', [
    [252, 164],
    [302, 164],
  ])
  const cx = 227,
    cy = 266,
    rx = 60,
    ry = 37
  d.poly(
    'diagnostic decision',
    [
      [cx - rx, cy],
      [cx, cy - ry],
      [cx + rx, cy],
      [cx, cy + ry],
    ],
    '#f6eee0',
    '#b79567',
    1.6,
  )
  label(d, ['残差合格？', 'Accept fit?'], cx, cy - 10, 109, 15, { fontWeight: 650 })
  lead(d, 'profile diagnostics', [
    [383, 213],
    [383, cy],
    [cx + rx + 5, cy],
  ])
  lead(
    d,
    'accepted fit',
    [
      [cx - rx, cy],
      [148, cy],
    ],
    teal,
  )
  label(d, ['是', 'Yes'], 157, 239, 48, 13, { color: teal })
  // 直接列出此次拟合的参数值，使输出节点与右栏的拟合谱相对应。
  d.rect('refinement output', 15, 226, 127, 104, '#f1f6f3', { stroke: '#91aaa6', strokeWidth: 1.2 })
  label(d, ['精修结果', 'Refinement'], 78, 234, 124, 15, { fontWeight: 600 })
  d.line('output header rule', 26, 261, 132, 261, '#aebfbb', 1)
  d.text('a (Å)', 23, 269, 56, 14)
  d.text(data.a.toFixed(2), 86, 269, 45, 14, { align: 'right' })
  d.text('FWHM (°)', 23, 298, 69, 14)
  d.text(data.width.toFixed(2), 86, 298, 45, 14, { align: 'right' })
  lead(
    d,
    'rejected fit',
    [
      [cx, cy + ry],
      [cx, 332],
    ],
    oxide,
  )
  label(d, ['否', 'No'], 249, 307, 43, 13, { color: oxide })
  d.rect('revisit model', 163, 339, 135, 40, '#fbf2ec', { stroke: '#b28268', strokeWidth: 1.4 })
  label(d, ['修订峰形', 'Revise model'], 230, 350, 130, 15)
  lead(
    d,
    'refit',
    [
      [298, 359],
      [433, 359],
      [433, 219],
    ],
    oxide,
    { dashed: true },
  )

  d.panel('b', 472, 5, ['衍射谱与残差', 'Diffraction pattern and residuals'])
  d.text(['强度（任意单位）', 'Intensity (a.u.)'], 497, 5, 168, 15)
  d.oval('observation key', 847, 15, 3, 3, paper, { stroke: ink, strokeWidth: 1.2 })
  d.text(['观测', 'Observed'], 854, 5, 88, 14)
  d.line('fit key', 953, 15, 980, 15, oxide, 2.2)
  d.text(['拟合', 'Fit'], 984, 5, 68, 14)
  const left = 539,
    right = 1080,
    baseline = 219
  const X = (t) => left + ((t - 20) * (right - left)) / 60,
    Y = (v) => baseline - v * 163
  for (const q of [0, 0.5, 1]) {
    d.line('intensity tick', left - 5, Y(q), right, Y(q), q ? '#dce2e0' : edge, q ? 1 : 1.3)
    d.text(String(q), left - 47, Y(q) - 10, 39, 14, { align: 'right', color: muted })
  }
  d.line('ordinate', left, 43, left, baseline, edge, 1.2)
  d.trace(
    'least-squares fit',
    data.x.map((t, i) => [X(t), Y(data.fit[i])]),
    oxide,
    2.3,
  )
  data.x.forEach((t, i) => {
    if (i % 6 === 0)
      d.oval('observed intensity', X(t), Y(data.observation[i]), 2.2, 2.2, paper, {
        stroke: ink,
        strokeWidth: 1.05,
      })
  })
  for (const [i, c] of data.peaks.entries()) {
    d.line('Bragg reflection', X(c), 226, X(c), 240, teal, 2.1)
    const peak = data.fit[Math.round((c - 20) * 10)]
    label(d, '(' + hkl[i].join('') + ')', X(c), Y(peak) - 22, 52, 13, { color: muted })
  }
  d.text(['反射', 'hkl'], 494, 223, 38, 14, { align: 'right', color: teal })
  // 使用主图右上方的低占用区放大 (111) 峰，局部横轴为偏离峰心的角度。
  const x0 = 837,
    y0 = 33,
    iw = 170,
    ih = 56,
    c = data.peaks[0],
    base = y0 + ih
  const zoomX = (t) => x0 + ((t - c + 1.2) * iw) / 2.4,
    zoomY = (v) => base - v * 54
  d.rect('local profile inset', x0 - 8, y0 - 4, iw + 16, ih + 27, paper, { stroke: '#aab9bb', strokeWidth: 0.9 })
  label(d, '(111)', x0 + 20, y0 + 2, 45, 12, { color: muted })
  d.line('inset zero baseline', x0, base, x0 + iw, base, edge, 0.9)
  for (const offset of [-1, 0, 1])
    d.line('inset angle tick', zoomX(c + offset), base, zoomX(c + offset), base + 2.5, edge, 0.9)
  const ids = data.x.map((v, i) => (Math.abs(v - c) <= 1.2 ? i : -1)).filter((i) => i >= 0)
  d.trace(
    'local fitted peak',
    ids.map((i) => [zoomX(data.x[i]), zoomY(data.fit[i])]),
    oxide,
    1.6,
  )
  ids.forEach((i) =>
    d.oval('local peak observation', zoomX(data.x[i]), zoomY(data.observation[i]), 1.9, 1.9, paper, {
      stroke: ink,
      strokeWidth: 1,
    }),
  )
  label(d, '−1°', x0 + 13, base + 2, 38, 12)
  label(d, 'Δ2θ', x0 + iw / 2, base + 2, 52, 12)
  label(d, '+1°', x0 + iw - 13, base + 2, 38, 12)
  const Yres = (v) => 291 - v * 1070
  for (const v of [-0.03, 0, 0.03]) {
    d.line('residual tick', left - 4, Yres(v), right, Yres(v), v ? '#e1e6e4' : '#a1afae', 1)
    d.text(String(v), left - 48, Yres(v) - 10, 41, 13, { align: 'right', color: muted })
  }
  d.text('ΔI', 473, 278, 32, 15)
  d.trace(
    'observed minus fitted',
    data.x.map((t, i) => [X(t), Yres(data.residual[i])]),
    teal,
    1.4,
  )
  d.line('diffraction angle axis', left, 336, right, 336, edge, 1.3)
  for (const t of [20, 30, 40, 50, 60, 70, 80]) {
    d.line('angle tick', X(t), 336, X(t), 341, edge, 1.2)
    label(d, '' + t, X(t), 344, 47, 14, { color: muted })
  }
  label(d, '2θ (°)', (left + right) / 2, 371, 120, 15)
}
