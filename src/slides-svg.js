// Shared SVG helpers for the original page and generated slide renderers.
import { bundledFontFamily } from './plotfig-typography.js'
import { wrapTextKinsoku } from './slides-typography.js'

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function renderFillAttr(fill, gradId, defs) {
  if (!fill) return 'none'
  if (fill.kind === 'solid') return escapeXml(fill.color || '#FFFFFF')
  if (fill.kind === 'gradient' && Array.isArray(fill.stops) && fill.stops.length) {
    const rad = ((Number(fill.angleDeg) || 0) * Math.PI) / 180
    const x1 = Number((50 - Math.cos(rad) * 50).toFixed(1))
    const y1 = Number((50 - Math.sin(rad) * 50).toFixed(1))
    const x2 = Number((50 + Math.cos(rad) * 50).toFixed(1))
    const y2 = Number((50 + Math.sin(rad) * 50).toFixed(1))
    const stopXml = fill.stops
      .map(s => `<stop offset="${Math.round((s.offset || 0) * 100)}%" stop-color="${escapeXml(s.color)}" stop-opacity="${s.alpha ?? 1}" />`)
      .join('')
    defs.push(`<linearGradient id="${gradId}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stopXml}</linearGradient>`)
    return `url(#${gradId})`
  }
  return 'none'
}

export function renderSourceParagraphs(block, paragraphs) {
  const lines = []
  for (const { text, style } of paragraphs) {
    const wrapped = block.wrap ? wrapTextKinsoku(text, block.width / style.size) : text.split('\n')
    for (const line of wrapped) lines.push({ ...style, text: line })
  }
  const height = lines.reduce((sum, line) => sum + line.size * 1.15, 0)
  const spare = Math.max(0, block.height - height)
  let y = block.y + (block.anchor === 'ctr' ? spare / 2 : block.anchor === 'b' ? spare : 0)
  return lines.map(line => {
    y += line.size
    const svg = `<text x="${line.x}" y="${y}" font-family="${escapeXml(line.family)}, ${bundledFontFamily}" font-size="${line.size}" font-weight="${line.bold ? 700 : 400}" fill="${escapeXml(line.fill)}" text-anchor="${line.anchor}">${escapeXml(line.text)}</text>`
    y += line.size * 0.15
    return svg
  }).join('')
}

/** A filled native text slot uses its original first paragraph's formatting for every new paragraph. */
export function renderSourceLayerText(layer, newText) {
  const block = layer.textStyle
  if (!block?.paragraph) return ''
  const paragraphs = String(newText ?? '').split(/\r?\n/).map(text => ({ text, style: block.paragraph }))
  const text = renderSourceParagraphs(block, paragraphs)
  return block.transform ? `<g transform="${escapeXml(block.transform)}">${text}</g>` : text
}
