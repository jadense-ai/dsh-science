import { journalLabel } from './plotfig-journal-labels.js'
// 论文主图的手工矢量制图工具。等值带、轴测截面与普通标注均落成可编辑的 shape / text / connector。
export const ink = '#20333d',
  muted = '#506671',
  rule = '#bdc9ce',
  paper = '#ffffff'
export const orange = '#bb512d',
  blue = '#375e96',
  gold = '#bd812a'
export const range = (n) => Array.from({ length: n }, (_, i) => i)
export const mean = (a) => a.reduce((sum, v) => sum + v, 0) / a.length
export function sd(values) {
  const avg = mean(values)
  return Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (values.length - 1))
}
export const mix = (a, b, t) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export const grid = (nx, ny, f) => range(ny).map((j) => range(nx).map((i) => f(i / (nx - 1), j / (ny - 1), i, j)))
export function ramp(stops, count) {
  return range(count).map((i) => {
    const t = (i / (count - 1)) * (stops.length - 1),
      k = Math.min(Math.floor(t), stops.length - 2)
    return mix(stops[k], stops[k + 1], t - k)
  })
}
export function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

/** 将绝对坐标控制点装入独立图层，原始命令留在单位包围盒中，供编辑器任意缩放。 */
export function drawing(id, palette, { language = 'zh' } = {}) {
  const layers = []
  const groupNames = new Map()
  let groupId = ''
  // 面板标号和内容可分开绘制，切换分组保留图层的原始叠放顺序。
  function group(id, label) {
    groupId = id
    if (label) groupNames.set(id, journalLabel(label, language))
  }
  let frame = { x: 0, y: 0, scale: 1 }
  // 轴测器件和扇区细图使用自己的局部坐标，按同一倍率把端点、轮廓、文字及比例尺落到画板中。
  function place(from, at, scale, paint) {
    const parent = frame
    frame = {
      x: parent.x + parent.scale * (at[0] - from[0] * scale),
      y: parent.y + parent.scale * (at[1] - from[1] * scale),
      scale: parent.scale * scale,
    }
    try {
      paint()
    } finally {
      frame = parent
    }
  }
  function add(kind, name, props) {
    const key = id + '-' + kind + '-' + (layers.length + 1)
    if (kind === 'connector') {
      props.x1 = frame.x + props.x1 * frame.scale
      props.y1 = frame.y + props.y1 * frame.scale
      props.x2 = frame.x + props.x2 * frame.scale
      props.y2 = frame.y + props.y2 * frame.scale
    } else {
      props.x = frame.x + props.x * frame.scale
      props.y = frame.y + props.y * frame.scale
      props.width *= frame.scale
      props.height *= frame.scale
    }
    if (props.strokeWidth) props.strokeWidth *= frame.scale
    if (props.fontSize) props.fontSize *= frame.scale
    layers.push({ id: key, kind, name, visible: true, locked: false, opacity: 1,
      ...(groupId && { groupId, groupName: groupNames.get(groupId) }), ...props })
    return key
  }
  function text(value, x, y, width, size = 16, props = {}) {
    value = journalLabel(value, language)
    return add('text', props.name || value, {
      x,
      y,
      width,
      height: Math.ceil(size * 1.28 * value.split('\n').length + 6),
      text: value,
      fontSize: size,
      fontFamily: 'journal',
      fontWeight: 450,
      color: ink,
      align: 'left',
      ...props,
    })
  }
  function rect(name, x, y, w, h, fill, opt = {}) {
    return add('shape', name, { shape: 'rect', x, y, width: w, height: h, fill, strokeWidth: 0, ...opt })
  }
  function oval(name, cx, cy, rx, ry, fill, opt = {}) {
    return rect(name, cx - rx, cy - ry, rx * 2, ry * 2, fill, { shape: 'ellipse', ...opt })
  }
  function line(name, x1, y1, x2, y2, stroke = ink, strokeWidth = 1.5, opt = {}) {
    return add('connector', name, {
      x1,
      y1,
      x2,
      y2,
      stroke,
      strokeWidth,
      arrowEnd: false,
      curve: 'straight',
      ...opt,
    })
  }
  function bounds(commands, pad = 0) {
    let x = Infinity,
      y = Infinity,
      right = -Infinity,
      bottom = -Infinity
    for (const cmd of commands) {
      for (let i = 1; i < cmd.length; i += 2) {
        x = Math.min(x, cmd[i])
        right = Math.max(right, cmd[i])
        y = Math.min(y, cmd[i + 1])
        bottom = Math.max(bottom, cmd[i + 1])
      }
    }
    if (!Number.isFinite(x)) return
    x -= pad
    y -= pad
    const width = Math.max(1, right + pad - x),
      height = Math.max(1, bottom + pad - y)
    const pathCommands = commands.map(([op, ...coords]) => [
      op,
      ...coords.map((v, i) => Number(((v - (i % 2 ? y : x)) / (i % 2 ? height : width)).toFixed(5))),
    ])
    return { x, y, width, height, pathCommands }
  }
  function path(name, commands, fill = '', stroke = '', strokeWidth = 1.5, opt = {}) {
    const box = bounds(commands)
    if (box)
      return rect(name, box.x, box.y, box.width, box.height, fill, {
        ...box,
        shape: 'path',
        stroke,
        strokeWidth,
        ...opt,
      })
  }
  function curvedText(value, commands, size, props = {}) {
    const box = bounds(commands, size + 2)
    if (box) return text(value, box.x, box.y, box.width, size, { ...box, align: 'center', ...props })
  }
  function poly(name, points, fill, stroke = '', sw = 1.3, opts = {}) {
    return path(name, [...pointCommands(points), ['Z']], fill, stroke, sw, opts)
  }
  function trace(name, points, stroke, sw = 2, opts = {}) {
    return path(name, pointCommands(points), '', stroke, sw, opts)
  }
  function panel(letter, x, y, label) {
    group(letter, letter.toUpperCase() + ' · ' + journalLabel(label, language))
    text(letter, x - 3, y - 2, 28, 19, { fontWeight: 700, publicationRole: 'panel' })
  }
  return { layers, palette, language, group, place, text, curvedText, rect, oval, line, path, poly, trace, panel }
}

export const pointCommands = (points) => points.map(([x, y], i) => [i ? 'L' : 'M', x, y])
export function projection(x, y, ux, uy, vx, vy, zs = 1) {
  return (u, v, z = 0) => [x + ux * u + vx * v, y + uy * u + vy * v - zs * z]
}
/** 在同一投影中分别画正面、侧面与顶面，可继续在其表面投射器件、窗格或孔隙。 */
export function block(d, name, p, u, v, z, w, depth, h, colors) {
  const [a, b, c, e] = [
    [u, v],
    [u + w, v],
    [u + w, v + depth],
    [u, v + depth],
  ]
  const at = (pt, hi) => p(...pt, z + hi)
  d.poly(name + '侧面', [at(b, h), at(c, h), at(c, 0), at(b, 0)], colors[2], colors[3] || '', 1)
  d.poly(name + '正面', [at(a, h), at(b, h), at(b, 0), at(a, 0)], colors[1], colors[3] || '', 1)
  d.poly(
    name + '上表面',
    [a, b, c, e].map((pt) => at(pt, h)),
    colors[0],
    colors[3] || '',
    1,
  )
}
export function key(d, label, x, y, color, opts = {}) {
  d.line(label + '图例', x, y + 11, x + 23, y + 11, color, 3, opts)
  d.text(label, x + 26, y - 1, 138, 15)
}
export function scale(d, x, y, w, colors, low, high, label = '') {
  colors.forEach((c, i) =>
    d.rect('色标 ' + (i + 1), x + (i * w) / colors.length, y, w / colors.length + 0.15, 9, c),
  )
  d.text(String(low), x - 4, y + 9, 47, 14, { color: muted })
  d.text(String(high), x + w - 43, y + 9, 47, 14, { color: muted, align: 'right' })
  if (label) d.text(label, x + w + 5, y - 7, 235, 15, { color: muted })
}
export function axes(d, x, y, w, h, xlim, ylim, xticks, yticks) {
  const X = (n) => x + ((n - xlim[0]) / (xlim[1] - xlim[0])) * w
  const Y = (n) => y + h - ((n - ylim[0]) / (ylim[1] - ylim[0])) * h
  for (const t of yticks) {
    d.line('纵轴参考 ' + t, x, Y(t), x + w, Y(t), '#d5dfe1', 1)
    d.text(String(t), x - 47, Y(t) - 11, 40, 15, { color: muted, align: 'right' })
  }
  d.line('横坐标轴', x, y + h, x + w, y + h, muted, 1.3)
  xticks.forEach((t) => {
    d.line('横轴刻度 ' + t, X(t), y + h, X(t), y + h + 4, muted, 1)
    d.text(String(t), X(t) - 24, y + h + 4, 48, 15, { align: 'center', color: muted })
  })
  return { X, Y }
}

// 在共享边上拼接等值线；边缘值沿图框闭合，同一级别的孤岛与孔洞合为一层。
export function contourLoops(field, level) {
  const ny = field.length,
    nx = field[0].length
  const values = (i, j) => (i < 1 || i > nx || j < 1 || j > ny ? -Infinity : field[j - 1][i - 1])
  const pos = (i, n) => Math.min(1, Math.max(0, (i - 1) / (n - 1)))
  const locations = new Map(),
    links = new Map()
  function link(a, b) {
    for (const [k, v] of [
      [a, b],
      [b, a],
    ]) {
      if (!links.has(k)) links.set(k, [])
      links.get(k).push(v)
    }
  }
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const corners = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ]
      const v = corners.map(([a, b]) => values(a, b))
      const keys = ['h' + i + ',' + j, 'v' + (i + 1) + ',' + j, 'h' + i + ',' + (j + 1), 'v' + i + ',' + j]
      const hits = []
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4
        if (v[k] >= level === v[n] >= level) continue
        hits.push(keys[k])
        if (locations.has(keys[k])) continue
        const t = !Number.isFinite(v[k]) ? 1 : !Number.isFinite(v[n]) ? 0 : (level - v[k]) / (v[n] - v[k])
        const [a, b] = corners[k],
          [c, e] = corners[n]
        locations.set(keys[k], [
          pos(a, nx) + t * (pos(c, nx) - pos(a, nx)),
          pos(b, ny) + t * (pos(e, ny) - pos(b, ny)),
        ])
      }
      if (hits.length === 2) link(...hits)
      if (hits.length === 4) {
        const same = mean(v) >= level === v[0] >= level
        link(hits[0], hits[same ? 1 : 3])
        link(hits[2], hits[same ? 3 : 1])
      }
    }
  const loops = [],
    visited = new Set()
  for (const start of links.keys()) {
    if (visited.has(start)) continue
    const pts = []
    let current = start,
      prev
    while (current !== undefined && !visited.has(current)) {
      visited.add(current)
      const p = locations.get(current)
      if (!pts.length || p[0] !== pts.at(-1)[0] || p[1] !== pts.at(-1)[1]) pts.push(p)
      const neighbors = links.get(current)
      const next = neighbors[0] === prev ? neighbors[1] : neighbors[0]
      prev = current
      current = next
    }
    if (pts.length > 2) loops.push(pts)
  }
  return loops
}
/** 按同一数值域绘制连续空间场，轮廓和颜色均可在宿主中编辑。 */
export function fieldMap(d, name, x, y, w, h, field, limits, colors) {
  d.rect(name + '底色', x, y, w, h, colors[0])
  for (let i = 1; i < colors.length; i++) {
    const edge = limits[0] + (i * (limits[1] - limits[0])) / colors.length
    const commands = contourLoops(field, edge).flatMap((loop) => [
      ...pointCommands(loop.map(([u, v]) => [x + u * w, y + v * h])),
      ['Z'],
    ])
    d.path(name + ' ≥ ' + Number(edge.toFixed(3)), commands, colors[i], '', 0)
  }
}
