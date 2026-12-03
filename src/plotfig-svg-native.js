import { svgPath } from '../dist/plotfig-svg-runtime.js'

const numberPattern = /^[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?(?:px)?$/i
const length = value => value != null && numberPattern.test(value) ? parseFloat(value) : NaN
const unit = (v, fallback) => v == null ? fallback : length(v)
const point = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f]
const close = (a, b) => Math.abs(a - b) < 0.000001

function nativePath(d, matrix) {
  const path = svgPath(d).abs().unshort().unarc().matrix(matrix)
  if (path.err) throw new Error('SVG 路径语法无效：' + path.err.slice(0, 100))
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const commands = []
  path.iterate((segment, i, x, y) => {
    const [op, ...values] = segment
    const cmd = op === 'H' ? ['L', values[0], y] : op === 'V' ? ['L', x, values[0]] : [op.toUpperCase(), ...values]
    for (let j = 1; j < cmd.length; j += 2) {
      minX = Math.min(minX, cmd[j]); maxX = Math.max(maxX, cmd[j])
      minY = Math.min(minY, cmd[j + 1]); maxY = Math.max(maxY, cmd[j + 1])
    }
    commands.push(cmd)
  })
  if (!Number.isFinite(minX + minY + maxX + maxY)) return null
  const width = Math.max(0.001, maxX - minX), height = Math.max(0.001, maxY - minY)
  return { shape: 'path', x: minX, y: minY, width, height,
    pathCommands: commands.map(([op, ...v]) => [op, ...v.map((n, i) => i % 2 ? (n - minY) / height : (n - minX) / width)]) }
}

function shapeGeometry(node, matrix) {
  const attr = key => unit(node.getAttribute(key), 0)
  const [a, b, c, d] = matrix
  switch (node.localName) {
    case 'circle':
    case 'ellipse':
    case 'rect': {
      if (a <= 0 || d <= 0 || !close(b, 0) || !close(c, 0)) return null
      const rect = node.localName === 'rect'
      const rx = node.localName === 'circle' ? attr('r') : attr('rx')
      const ry = node.localName === 'circle' ? attr('r') : attr('ry')
      const [x, y] = point(matrix, rect ? attr('x') : attr('cx') - rx, rect ? attr('y') : attr('cy') - ry)
      const width = (rect ? attr('width') : rx * 2) * a, height = (rect ? attr('height') : ry * 2) * d
      const radius = attr(node.hasAttribute('rx') ? 'rx' : 'ry') * a
      if (rect && (rx || ry) && !close(radius, attr(node.hasAttribute('ry') ? 'ry' : 'rx') * d)) return null
      if (!(width > 0 && height > 0) || !Number.isFinite(x + y + width + height + radius)) return null
      return { shape: rect ? radius > 0 ? 'roundRect' : 'rect' : 'ellipse', x, y, width, height, radius }
    }
    case 'path': return nativePath(node.getAttribute('d') || '', matrix)
    case 'line': {
      const coords = ['x1', 'y1', 'x2', 'y2'].map(attr)
      return coords.every(Number.isFinite) ? nativePath('M' + coords.slice(0, 2).join(' ') + 'L' + coords.slice(2).join(' '), matrix) : null
    }
    case 'polygon':
    case 'polyline': return nativePath('M' + node.getAttribute('points') + (node.localName === 'polygon' ? 'Z' : ''), matrix)
    default: return null
  }
}

function nativeText(node, style, matrix, scale) {
  if (style['font-style'] && !['normal', 'italic'].includes(style['font-style'])) return null
  if (Array.from(node.childNodes).some(n => n.nodeType === 1 && n.localName !== 'title' && n.localName !== 'desc')) return null
  if (node.hasAttribute('textLength') || node.hasAttribute('rotate') || style.stroke && style.stroke !== 'none') return null
  const [a, b, c, d] = matrix
  if (!close(a, d) || !close(b, -c) || scale <= 0) return null
  const localX = unit(node.getAttribute('x'), 0) + unit(node.getAttribute('dx'), 0)
  const localY = unit(node.getAttribute('y'), 0) + unit(node.getAttribute('dy'), 0)
  const [ax, ay] = point(matrix, localX, localY)
  const fontSize = unit(style['font-size'], 16) * scale
  if (!Number.isFinite(ax + ay + fontSize) || fontSize <= 0) return null
  const text = Array.from(node.childNodes).filter(n => n.nodeType === 3 || n.nodeType === 4)
    .map(n => n.nodeValue).join('').replace(/[\t\r\n ]+/g, ' ').trim()
  const width = Math.max(1, [...text].length) * fontSize
  const height = fontSize * 1.3
  const anchor = style['text-anchor']
  const align = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left'
  const midX = width / 2 - (align === 'center' ? width / 2 : align === 'right' ? width : 0)
  const midY = height / 2 - fontSize
  const x = ax + (a * midX - b * midY) / scale - width / 2
  const y = ay + (b * midX + a * midY) / scale - height / 2
  const fontStack = style['font-family'] || 'serif'
  const fontFamily = fontStack.split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2')
  const weight = style['font-weight'] || 'normal'
  if (!/^(normal|bold|[1-9]\d{0,2}|1000)$/.test(weight)) return null
  return { kind: 'text', x, y, width, height, rotation: Math.atan2(b, a) * 180 / Math.PI, text, align, fontSize, fontFamily,
    svgFontFamily: fontFamily, svgFontStack: fontStack, svgBaseline: true, fontWeight: weight === 'normal' ? 400 : weight === 'bold' ? 700 : Number(weight),
    italic: style['font-style'] === 'italic', color: style.fill || '#000000', opacity: Number(style.opacity ?? 1) * Number(style['fill-opacity'] ?? 1) }
}

const nativePaint = new Set(('fill stroke stroke-width stroke-linecap stroke-linejoin fill-rule fill-opacity stroke-opacity opacity ' +
  'font-family font-size font-style font-weight text-anchor stroke-dasharray stroke-miterlimit').split(' '))

/** Faithfully represent simple SVG in the editor's existing shape/text model. Complex paint stays in a scoped SVG fragment. */
export function nativeSvgLayer(node, style, matrix) {
  if (['opacity','fill-opacity','stroke-opacity'].some(key => style[key] != null && !Number.isFinite(Number(style[key])))) return null
  if (Object.keys(style).some(key => !nativePaint.has(key)) || [style.fill, style.stroke].some(v => v && /url\(|currentcolor|inherit|var\(/i.test(v))) return null
  const [a, b, c, d] = matrix
  const scale = Math.hypot(a, b)
  if (node.localName === 'text') return nativeText(node, style, matrix, scale)
  if (style.stroke && style.stroke !== 'none' && (!close(scale, Math.hypot(c, d)) || !close(a*c + b*d, 0))) return null
  const strokeWidth = unit(style['stroke-width'], 1) * scale
  if (!Number.isFinite(strokeWidth)) return null
  const dash = style['stroke-dasharray']
  const dashValues = dash && dash !== 'none' ? dash.split(/[\s,]+/).map(length) : []
  if (!dashValues.every(Number.isFinite)) return null
  const geom = shapeGeometry(node, matrix)
  if (!geom) return null
  const paint = { fillRule: style['fill-rule'] || 'nonzero', strokeLinecap: style['stroke-linecap'] || 'butt',
    strokeLinejoin: style['stroke-linejoin'] || 'miter', strokeMiterlimit: style['stroke-miterlimit'] || '4',
    fillOpacity: style['fill-opacity'] || '1', strokeOpacity: style['stroke-opacity'] || '1' }
  return { kind: 'shape', ...geom, fill: style.fill || '#000000', stroke: style.stroke || 'none', strokeWidth,
    opacity: Number(style.opacity ?? 1), dashed: dashValues.length > 0,
    ...(dashValues.length && { svgDasharray: dashValues.map(v => v * scale).join(' ') }), svgPaint: paint }
}
