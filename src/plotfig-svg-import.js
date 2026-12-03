import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { readStaticSvg, SVG, XLINK, resources, presentation, childElements, elements, attrName, serializer, urlPattern } from './plotfig-svg-document.js'
import { initWasm, Resvg, transformMatrix } from '../dist/plotfig-svg-runtime.js'
import { inspectImageBytes } from './plotfig-pixels.js'
import { nativeSvgLayer } from './plotfig-svg-native.js'

const hash = key => createHash('sha256').update(key).digest('hex').slice(0, 16)
const compactSize = 64 * 1024 * 1024
let wasm, font

function paint(node) {
  const style = Object.fromEntries(Array.from(node.attributes).filter(a => presentation.has(a.name)).map(a => [a.name, a.value]))
  for (const key of ['opacity', 'fill-opacity', 'stroke-opacity']) {
    if (style[key]?.endsWith('%')) style[key] = String(parseFloat(style[key]) / 100)
  }
  return style
}

function viewport(root, width, height) {
  if (!root.hasAttribute('viewBox')) return [1, 0, 0, 1, 0, 0]
  const box = root.getAttribute('viewBox').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite) || !(box[2] > 0 && box[3] > 0)) throw new Error('SVG viewBox 无效。')
  const [x, y, w, h] = box
  const align = root.getAttribute('preserveAspectRatio') || 'xMidYMid meet'
  if (align === 'none') return [width/w, 0, 0, height/h, -x*width/w, -y*height/h]
  if (!/^x(Min|Mid|Max)Y(Min|Mid|Max)(\s+(meet|slice))?$/.test(align)) throw new Error('SVG preserveAspectRatio 无效。')
  const s = align.endsWith('slice') ? Math.max(width/w, height/h) : Math.min(width/w, height/h)
  const offset = (extra, mode) => mode === 'Min' ? 0 : mode === 'Mid' ? extra/2 : extra
  return [s, 0, 0, s, offset(width-w*s, align.slice(1, 4))-x*s, offset(height-h*s, align.slice(5, 8))-y*s]
}

async function fragmentLayer(node, root, ids, frame, putAsset, budget) {
  const outer = root.cloneNode(false)
  outer.setAttribute('xmlns', SVG)
  outer.setAttribute('width', String(frame.width))
  outer.setAttribute('height', String(frame.height))
  let branch = node.cloneNode(true)
  for (let p = node.parentNode; p !== root; p = p.parentNode) {
    const parent = p.cloneNode(false)
    parent.appendChild(branch)
    branch = parent
  }
  outer.appendChild(branch)
  const defs = root.ownerDocument.createElementNS(SVG, 'defs')
  const included = new Set(elements(outer).map(n => n.getAttribute('id')).filter(Boolean))
  function dependencies(tree, depth = 0) {
    if (depth > 128) throw new Error('SVG 内部资源引用层数过深。')
    for (const el of elements(tree)) for (const attr of Array.from(el.attributes)) {
      const refs = attr.localName === 'href' && attr.value.startsWith('#') ? [attr.value.slice(1)] :
        [...attr.value.matchAll(urlPattern)].map(m => m[2])
      for (const id of refs) {
        if (included.has(id)) continue
        const resource = ids.get(id)
        if (!resource) throw new Error('SVG 缺少内部资源 #' + id)
        for (const n of elements(resource)) if (n.hasAttribute('id')) included.add(n.getAttribute('id'))
        defs.appendChild(resource.cloneNode(true))
        dependencies(resource, depth + 1)
      }
    }
  }
  dependencies(outer)
  if (defs.firstChild) outer.insertBefore(defs, outer.firstChild)
  const content = serializer.serializeToString(outer)
  budget.bytes += Buffer.byteLength(content)
  if (budget.bytes > compactSize) throw new Error('展开后的 SVG 面板超过 64 MB，请合并重复素材或拆分面板。')
  wasm ??= initWasm(readFile(new URL('../dist/resvg.wasm', import.meta.url)))
  await wasm
  const hasText = outer.getElementsByTagName('text').length > 0
  const opts = hasText ? { font: { fontBuffers: [await (font ??= readFile(new URL('../dist/NotoSansHans-Regular.otf', import.meta.url)))] } } : {}
  const renderer = new Resvg(content, opts)
  let box
  try {
    const measured = renderer.getBBox()
    if (measured) {
      const [sx,,,sy,tx,ty] = frame.matrix
      const x = Math.max(0, Math.floor(measured.x*sx+tx)-1), y = Math.max(0, Math.floor(measured.y*sy+ty)-1)
      const right = Math.min(frame.width, Math.ceil((measured.x+measured.width)*sx+tx)+1)
      const bottom = Math.min(frame.height, Math.ceil((measured.y+measured.height)*sy+ty)+1)
      if (!hasText && right > x && bottom > y) box = { x, y, width: right-x, height: bottom-y }
      measured.free()
    }
  } finally { renderer.free() }
  // An absent measurement (e.g. an image decoder without a glyph/font) must not discard source geometry.
  box ??= { x: 0, y: 0, width: frame.width, height: frame.height }
  const wrapped = '<svg xmlns="' + SVG + '" width="' + box.width + '" height="' + box.height + '" viewBox="' +
    [box.x, box.y, box.width, box.height].join(' ') + '">' + content + '</svg>'
  const asset = await putAsset(Buffer.from(wrapped))
  const fragmentKind = elements(outer).some(el => el.localName === 'image') ? 'embedded-image' : 'vector'
  return { kind: 'image', assetId: asset.id, originalAssetId: asset.id, naturalWidth: box.width, naturalHeight: box.height,
    ...box, svgFragment: fragmentKind, lockAspect: true }
}

function vectorForNode(node, style, transform, ids) {
  if (node.hasAttribute('pathLength') || node.hasAttribute('xml:space')) return null
  if (node.localName !== 'use') return nativeSvgLayer(node, style, transformMatrix(transform).toArray())
  const href = node.getAttribute('href') || node.getAttributeNS(XLINK, 'href') || ''
  const ref = ids.get(href.slice(1))
  const x = Number(node.getAttribute('x') || 0), y = Number(node.getAttribute('y') || 0)
  if (!ref || !Number.isFinite(x+y) || ref.hasAttribute('pathLength')) return null
  return nativeSvgLayer(ref, { ...style, ...paint(ref) }, transformMatrix(
    transform + ' translate(' + x + ' ' + y + ') ' + (ref.getAttribute('transform') || '')).toArray())
}

// A plotter often clips every series and bar to its axes, including series that
// never touch those bounds. Keep those paths editable when containment is provable.
function enclosedByClip(node, style, transform, ids) {
  const ref = /^url\(\s*['"]?#([\w.:-]+)['"]?\s*\)$/.exec(style['clip-path'] || '')
  const clip = ref && ids.get(ref[1])
  if (clip?.localName !== 'clipPath' || clip.getAttribute('clipPathUnits') === 'objectBoundingBox' || clip.hasAttribute('clip-path')) return false
  const [rect, extra] = childElements(clip)
  if (extra || rect?.localName !== 'rect' || rect.hasAttribute('rx') || rect.hasAttribute('ry') || rect.hasAttribute('clip-path')) return false
  const clipTransform = [transform, clip.getAttribute('transform'), rect.getAttribute('transform')].filter(Boolean).join(' ')
  const box = nativeSvgLayer(rect, {}, transformMatrix(clipTransform).toArray())
  if (!box) return false
  const { ['clip-path']: ignored, ...plain } = style
  const members = node.localName === 'g' ? childElements(node).filter(n => !resources.has(n.localName)) : [node]
  return members.length && members.every(n => {
    const layer = n === node ? vectorForNode(n, plain, transform, ids)
      : vectorForNode(n, { ...plain, ...paint(n) }, transform + ' ' + (n.getAttribute('transform') || ''), ids)
    if (layer?.kind !== 'shape') return false
    const limit = layer.svgPaint.strokeLinejoin === 'miter' ? Number(layer.svgPaint.strokeMiterlimit) : Math.SQRT2
    const pad = layer.stroke === 'none' ? 0 : layer.strokeWidth * Math.max(Math.SQRT2, limit) / 2
    const epsilon = 0.00001
    return layer.x - pad >= box.x - epsilon && layer.y - pad >= box.y - epsilon &&
      layer.x + layer.width + pad <= box.x + box.width + epsilon &&
      layer.y + layer.height + pad <= box.y + box.height + epsilon
  })
}

export async function parseLayeredSvg(bytes, putAsset, { allowSingleImage = false } = {}) {
  const { root, ids } = readStaticSvg(Buffer.from(bytes).toString('utf8'))
  const { width: sourceW, height: sourceH } = inspectImageBytes(bytes)
  // The editor stores artboard dimensions as whole pixels of at least 24 units per side.
  const scale = Math.max(1, 24/sourceW, 24/sourceH)
  const width = Math.round(sourceW * scale), height = Math.round(sourceH * scale)
  const matrix = viewport(root, sourceW, sourceH).map(n => n * scale)
  if (!root.hasAttribute('viewBox')) root.setAttribute('viewBox', '0 0 ' + sourceW + ' ' + sourceH)
  const frame = { width, height, matrix }
  const rootTransform = 'matrix(' + matrix.join(' ') + ') ' + (root.getAttribute('transform') || '')
  const layers = [], budget = { bytes: 0 }
  const counts = { native: 0, vectorFragments: 0, embeddedImages: 0 }
  async function visit(node, context, key) {
    if (resources.has(node.localName)) return
    const { group, ancestors, wrapperName } = context
    const own = paint(node)
    const hidden = context.hidden || own.display === 'none'
    const visibility = own.visibility || context.visibility
    // The layer list can switch these back on, including the original geometry of
    // an entire hidden group. Descendants of visibility:hidden may opt back in.
    for (const prop of ['display', 'visibility']) {
      delete own[prop]
      node.removeAttribute(prop)
    }
    const style = { ...context.style, ...own }
    const transform = context.transform + ' ' + (node.getAttribute('transform') || '')
    if (own['clip-path'] && enclosedByClip(node, style, transform, ids)) {
      delete own['clip-path']
      delete style['clip-path']
    }
    const name = attrName(node)
    const isolate = ['clip-path','mask','filter'].some(k => own[k] && own[k] !== 'none') || Number(own.opacity ?? 1) < 1
    if (node.localName === 'g' && !isolate) {
      const children = childElements(node)
      // Matplotlib wraps each glyph, tick and stroke in another <g>. Keep panels and
      // author-provided names discoverable without a separate folder for every tick.
      const wrapper = /^(?:figure|text|line2d|patch|[xy]tick|matplotlib\.axis|PathCollection|PolyCollection)_\d+$/.test(name || '')
      const semantic = name && (!wrapper || node.hasAttribute('aria-label') || node.hasAttribute('inkscape:label'))
      const path = semantic ? [...ancestors, name] : ancestors
      const explicitLayer = node.getAttribute('inkscape:groupmode') === 'layer'
      const next = semantic && (!group || explicitLayer || /^axes_\d+$/.test(name))
        ? { id: 'svg-group-' + hash(node.getAttribute('id') || key), name } : group
      const childContext = { style, transform, group: next, ancestors: path, wrapperName: name || wrapperName, hidden, visibility }
      for (const [i, child] of children.entries()) await visit(child, childContext, key + '/' + i)
      return
    }
    const native = vectorForNode(node, style, transform, ids)
    if (layers.length >= 10000) throw new Error('SVG 图层超过 10,000 个，请将数据点整理为每系列一条复合路径。')
    const layer = native || await fragmentLayer(node, root, ids, frame, putAsset, budget)
    counts[native ? 'native' : layer.svgFragment === 'vector' ? 'vectorFragments' : 'embeddedImages']++
    const idKey = node.hasAttribute('id') ? 'id:' + node.getAttribute('id') : 'path:' + key
    layers.push({ id: 'svg-' + hash(idKey), rotation: 0, visible: !hidden && visibility !== 'hidden' && visibility !== 'collapse',
      locked: false, opacity: 1, ...layer,
      name: name || layer.text || wrapperName || node.tagName,
      ...(group && { groupId: group.id, groupName: group.name, svgGroupPath: ancestors.join(' / ') }) })
  }
  if (root.hasAttribute('transform') || ['opacity','mask','clip-path','filter','display','visibility'].some(key => root.hasAttribute(key))) {
    throw new Error('请将根节点的变换、可见性或合成效果放入命名的 <g> 图层。')
  }
  const initial = { style: paint(root), transform: rootTransform, ancestors: [], hidden: false }
  for (const [i, node] of childElements(root).entries()) await visit(node, initial, String(i))
  const visible = layers.filter(l => l.visible && l.opacity > 0)
  const editable = visible.some(l => l.kind !== 'image') || visible.length >= 2 && visible.some(l => l.svgFragment === 'vector')
  if (!layers.length || !allowSingleImage && !editable) {
    throw new Error('此 SVG 缺少可独立编辑的矢量图层，请保留分组、文字和几何对象，整幅位图可作为局部素材导入。')
  }
  return { width, height, layers, background: 'transparent', counts }
}
