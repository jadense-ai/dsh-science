import { DOMParser, XMLSerializer } from '../dist/xmldom.js'

export const SVG = 'http://www.w3.org/2000/svg'
export const XLINK = 'http://www.w3.org/1999/xlink'
export const serializer = new XMLSerializer()
const tags = new Set(('svg g defs symbol title desc metadata style rect circle ellipse polygon polyline line path text tspan textPath image use ' +
  'linearGradient radialGradient stop clipPath mask pattern marker filter feGaussianBlur feOffset feBlend feMerge feMergeNode feFlood feComposite feColorMatrix feDropShadow').split(' '))
export const resources = new Set('defs style title desc metadata symbol linearGradient radialGradient pattern clipPath mask marker filter'.split(' '))
export const presentation = new Set(('fill stroke stroke-width stroke-linecap stroke-linejoin fill-rule clip-rule stroke-miterlimit fill-opacity stroke-opacity stroke-dasharray stroke-dashoffset ' +
  'opacity font font-family font-size font-weight font-style font-variant font-stretch text-anchor dominant-baseline alignment-baseline baseline-shift letter-spacing word-spacing text-decoration ' +
  'color clip-path mask filter marker-start marker-mid marker-end display visibility vector-effect paint-order shape-rendering text-rendering image-rendering ' +
  'writing-mode direction unicode-bidi text-orientation overflow ' +
  'stop-color stop-opacity flood-color flood-opacity color-interpolation color-interpolation-filters').split(' '))
export const childElements = node => Array.from(node.childNodes || []).filter(n => n.nodeType === 1)
export const elements = node => [node, ...Array.from(node.getElementsByTagName('*'))]
export const attrName = n => n.getAttribute('aria-label') || n.getAttribute('inkscape:label') ||
  childElements(n).find(child => child.localName === 'title')?.textContent?.trim() || n.getAttribute('id')

export const urlPattern = /url\(\s*(['"]?)#([\w.:-]+)\1\s*\)/gi

function assertLocalValue(value) {
  if (/[\\@<>]|\/\*|!important|(?:url\s*\(|var\s*\()/i.test(value.replace(urlPattern, ''))) {
    throw new Error('分层 SVG 需要使用静态样式和 SVG 内部引用。')
  }
}

function declarations(text) {
  const result = {}
  for (const entry of text.split(';').map(v => v.trim()).filter(Boolean)) {
    const match = /^([\w-]+)\s*:\s*(.+)$/s.exec(entry)
    if (!match || !presentation.has(match[1])) throw new Error('请将 SVG 样式转换为静态绘图属性：' + entry.slice(0, 75))
    const [, key, value] = match
    assertLocalValue(value)
    if (key === 'font') {
      const font = /^(?:(italic|normal)\s+)?(?:(bold|[1-9]00)\s+)?([\d.]+px)\s+(.+)$/i.exec(value)
      if (!font) throw new Error('请将 SVG 的 font 简写展开为 font-size、font-family 等属性。')
      Object.assign(result, { 'font-style': font[1] || 'normal', 'font-weight': font[2] || 'normal', 'font-size': font[3], 'font-family': font[4] })
    } else result[key] = value
  }
  return result
}

// Resolve common plotter styles before dividing the document. Structural CSS selectors would
// change meaning once a figure is split, so the author gets a diagnostic at import time.
function resolveStyles(root) {
  const rules = []
  for (const node of Array.from(root.getElementsByTagName('style'))) {
    const css = node.textContent.replace(/\/\*[\s\S]*?\*\//g, '').trim()
    if (css.replace(/[^{}]+\{[^{}]*\}/g, '').trim()) throw new Error('SVG 样式表包含不支持的嵌套规则。')
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const props = declarations(body)
      for (const raw of selectors.split(',')) {
        const selector = raw.trim()
        if (!/^(?:\*|[A-Za-z][\w-]*|[.#][\w-]+)$/.test(selector)) throw new Error('请将复杂 CSS 选择器展开为 SVG 绘图属性：' + selector.slice(0, 64))
        rules.push({ selector, props, priority: selector === '*' ? 0 : selector.startsWith('#') ? 3 : selector.startsWith('.') ? 2 : 1 })
      }
    }
    node.parentNode.removeChild(node)
  }
  rules.sort((a, b) => a.priority - b.priority)
  for (const node of elements(root)) {
    const classes = (node.getAttribute('class') || '').split(/\s+/)
    const props = {}
    for (const { selector, props: rule } of rules) {
      if (selector === '*' || selector === node.localName || selector === '#' + node.getAttribute('id') ||
          selector.startsWith('.') && classes.includes(selector.slice(1))) Object.assign(props, rule)
    }
    Object.assign(props, declarations(node.getAttribute('style') || ''))
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value)
    node.removeAttribute('style')
  }
}

export function readStaticSvg(text) {
  // Common illustrator/Matplotlib PUBLIC declarations carry no entity subset. Remove the
  // known declaration rather than handing any DTD or external stylesheet to the parser.
  const xml = text.replace(/^\uFEFF/, '').replace(/^\s*<\?xml\s[^?]*\?>/, '')
    .replace(/^\s*<!DOCTYPE\s+svg\s+PUBLIC\s+"-\/\/W3C\/\/DTD SVG 1\.1\/\/EN"\s+"https?:\/\/www\.w3\.org\/Graphics\/SVG\/1\.1\/DTD\/svg11\.dtd"\s*>/i, '')
  if (/<!DOCTYPE|<!ENTITY|<\?/i.test(xml)) throw new Error('分层 SVG 不支持外部文档、实体或处理指令。')
  const doc = new DOMParser({ onError(level, message) { throw new Error('SVG XML 解析失败：' + message.slice(0, 120)) } }).parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  if (root?.tagName !== 'svg' || (root.namespaceURI && root.namespaceURI !== SVG)) throw new Error('请选择含 SVG 根节点的静态矢量文件。')
  const ids = new Map()
  let count = 0
  function validate(node, depth) {
    if (++count > 100000 || depth > 128) throw new Error('SVG 结构过大，请按面板或数据系列拆分。')
    if (node.localName === 'metadata') { node.parentNode.removeChild(node); return }
    if ((node.namespaceURI && node.namespaceURI !== SVG) || !tags.has(node.localName)) throw new Error('分层 SVG 不支持元素 <' + node.tagName + '>。')
    for (const attr of Array.from(node.attributes)) {
      if (attr.name.startsWith('xmlns')) continue
      if (/^on/i.test(attr.localName) || attr.name === 'xml:base') throw new Error('分层 SVG 不支持脚本或外部基址。')
      if (attr.localName === 'href' && !/^#[\w.:-]+$/.test(attr.value) &&
        !(node.localName === 'image' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z\d+/=\s]+$/i.test(attr.value))) {
        throw new Error('SVG 素材需嵌入为 PNG/JPEG/WebP，矢量引用需指向当前文件内部。')
      }
      if (presentation.has(attr.name)) assertLocalValue(attr.value)
    }
    const id = node.getAttribute('id')
    if (id) {
      if (ids.has(id)) throw new Error('SVG 含有重复的 id：' + id.slice(0, 80))
      ids.set(id, node)
    }
    for (const child of childElements(node)) validate(child, depth + 1)
  }
  validate(root, 0)
  resolveStyles(root)
  return { root, ids }
}


// Serialize asset bytes back into the publication SVG as actual vector geometry.
// Validate again because project JSON and model-authored layer fields can reference
// any attached asset. Each instance owns a separate gradient/clip/marker ID space.
const geometryAttributes = new Set(('xmlns xmlns:xlink id class x y x1 y1 x2 y2 dx dy cx cy r rx ry d points width height viewBox ' +
  'preserveAspectRatio version transform href xlink:href offset gradientUnits gradientTransform spreadMethod fx fy fr ' +
  'clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits patternTransform markerUnits markerWidth markerHeight ' +
  'refX refY orient startOffset textLength lengthAdjust rotate pathLength filterUnits primitiveUnits in in2 result stdDeviation ' +
  'operator mode type values k1 k2 k3 k4 aria-label').split(' '))

export function placeVectorFragment(dataUrl, prefix, x, y, width, height, naturalWidth, naturalHeight) {
  if (!dataUrl.startsWith('data:image/svg+xml;base64,')) return null
  try {
    const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), c => c.charCodeAt(0))
    const { root } = readStaticSvg(new TextDecoder().decode(bytes))
    if (!root.hasAttribute('viewBox') && naturalWidth > 0 && naturalHeight > 0) {
      root.setAttribute('viewBox', `0 0 ${naturalWidth} ${naturalHeight}`)
    }
    for (const n of elements(root)) {
      for (const attr of Array.from(n.attributes)) {
        if (!presentation.has(attr.name) && !geometryAttributes.has(attr.name)) {
          n.removeAttributeNode(attr)
          continue
        }
        const scoped = attr.name === 'id' ? prefix + attr.value
          : attr.localName === 'href' && attr.value.startsWith('#') ? '#' + prefix + attr.value.slice(1)
          : attr.value.replace(urlPattern, (_, quote, id) => 'url(#' + prefix + id + ')')
        if (scoped !== attr.value) n.setAttributeNS(attr.namespaceURI, attr.name, scoped)
      }
    }
    for (const [name, value] of Object.entries({ x, y, width, height, preserveAspectRatio: 'none' })) root.setAttribute(name, String(value))
    return serializer.serializeToString(root)
  } catch {
    return null
  }
}
