// 仅解析最终回复中真实的 Markdown 图片和文件链接。宿主与历史回合 UI 均按相同路径登记成品。
import { marked } from 'marked'
import { isFigureScriptPath } from './plotfig-link.js'

function localPath(href, sessionId) {
  try {
    const destination = href.split(/[?#]/, 1)[0]
    if (href.startsWith('dsh-resource://file/')) {
      const [scope, ...segments] = destination.slice('dsh-resource://file/'.length).split('/').map(decodeURIComponent)
      if (scope === 'session') return segments.shift() === sessionId ? segments.join('/') : null
      if (scope !== 'absolute') return null
      return (/^[a-z]:$/i.test(segments[0]) ? '' : '/') + segments.join('/')
    }
    if (href.startsWith('file:///')) {
      return decodeURIComponent(new URL(href).pathname).replace(/^\/(?=[a-z]:\/)/i, '')
    }
    if (href.startsWith('/api/file?') || href.startsWith('dsh-app://app/api/file?')) {
      return new URL(href, 'dsh-app://app/').searchParams.get('path')
    }
    if (href.startsWith('//') || (/^[a-z][a-z\d+.\-]*:/i.test(href) && !/^[a-z]:[\\/]/i.test(href))) return null
    return decodeURIComponent(destination)
  } catch {
    return null
  }
}

/** 文件路径留给宿主校验工作区边界。同名预览只在没有明确的对应 SVG 时进行伴随文件查询。 */
export function extractFigureDelivery(text, sessionId) {
  const sources = new Map()
  const previews = new Map()
  const scripts = new Set()
  const linkedFigures = new Set()
  if (text && (text.includes(']') || text.includes('<'))) {
    marked.walkTokens(marked.lexer(text), token => {
      if (token.type !== 'link' && token.type !== 'image') return
      if (token.type === 'link' && /^dsh-resource:\/\/jadense-figure\/[a-z\d_-]+$/i.test(token.href)) {
        linkedFigures.add(token.href)
        return
      }
      const path = localPath(token.href, sessionId)?.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
      if (!path || /[\u0000-\u001f]/.test(path)) return
      if (token.type === 'link' && isFigureScriptPath(path)) {
        scripts.add(path)
        return
      }
      const suffix = /\.(svg|png|jpe?g|webp)$/i.exec(path)
      if (!suffix) return
      const stem = path.slice(0, suffix.index)
      if (suffix[1].toLowerCase() === 'svg') sources.set(stem, { filePath: path })
      else previews.set(stem, { previewPath: path })
    })
  }
  const files = [...sources.values()]
  for (const [stem, preview] of previews) if (!sources.has(stem)) files.push(preview)
  const byStem = new Map()
  for (const script of scripts) {
    const stem = script.slice(0, script.lastIndexOf('.'))
    byStem.set(stem, byStem.has(stem) ? null : script)
  }
  const soleScript = sources.size === 1 && scripts.size === 1 ? scripts.values().next().value : null
  const matchesPreview = soleScript && previews.has(soleScript.slice(0, soleScript.lastIndexOf('.')))
  for (const file of files) {
    const path = file.filePath || file.previewPath
    const match = byStem.get(path.slice(0, path.lastIndexOf('.')))
    if (match) file.scriptPath = match
    else if (file.filePath && soleScript && !matchesPreview) file.scriptPath = soleScript
  }
  return { files, linkedFigures: [...linkedFigures] }
}
