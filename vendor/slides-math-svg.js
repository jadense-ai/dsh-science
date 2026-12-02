// 静态打包入口（esbuild -> dist/slides-math-svg.js）：
// 仅打包 mathjax-full 的纯离线 TeX/AMS/mhchem -> 自包含 SVG 路径子集（fontCache: 'none'），
// 无需客户端或宿主机安装任何数学字体，供离线预览台、resvg-wasm 光栅化与 PPTX <mc:Fallback> 使用。
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'

// 显式按需加载常用科研/数理/化学 TeX 宏包，避免打包无用的浏览器交互与无障碍语音引擎
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js'
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js'
import 'mathjax-full/js/input/tex/cases/CasesConfiguration.js'
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js'
import 'mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js'
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js'
import 'mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js'
import 'mathjax-full/js/input/tex/physics/PhysicsConfiguration.js'
import 'mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js'
import 'mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js'
import 'mathjax-full/js/input/tex/noerrors/NoErrorsConfiguration.js'
import 'mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js'

const PACKAGES = [
  'base',
  'ams',
  'boldsymbol',
  'braket',
  'cancel',
  'cases',
  'color',
  'gensymb',
  'mathtools',
  'mhchem',
  'physics',
  'upgreek',
  'textmacros',
  'noerrors',
  'noundefined',
]

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)

const tex = new TeX({ packages: PACKAGES })
const svgJax = new SVG({ fontCache: 'none' })
const doc = mathjax.document('', { InputJax: tex, OutputJax: svgJax })

function parseExDimension(attrVal, fontSizePx) {
  const m = String(attrVal || '').match(/([0-9.]+)\s*ex/i)
  if (!m) return null
  return Math.max(8, Math.round(parseFloat(m[1]) * fontSizePx * 0.52))
}

/**
 * 纯离线将 LaTeX / \ce{...} 编译为自包含纯路径 SVG。
 */
export function renderLatexToSvg(latex, { display = true, color = '#15202B', fontSizePx = 22 } = {}) {
  const clean = String(latex || '').trim().replace(/^\$\$|\$\$$/g, '').replace(/^\$|\$$/g, '').trim()
  if (!clean) {
    return { svg: '', widthPx: 0, heightPx: 0, viewBox: '0 0 1 1', error: '公式内容为空' }
  }
  try {
    const node = doc.convert(clean, { display: Boolean(display) })
    const rawHtml = adaptor.innerHTML(node)
    const svgMatch = rawHtml.match(/<svg[\s\S]*?<\/svg>/i)
    if (!svgMatch) {
      return { svg: '', widthPx: 0, heightPx: 0, viewBox: '0 0 1 1', error: '未能提取公式 SVG 节点' }
    }
    let svg = svgMatch[0]
    const wAttr = svg.match(/\bwidth="([^"]+)"/i)?.[1]
    const hAttr = svg.match(/\bheight="([^"]+)"/i)?.[1]
    const vbAttr = svg.match(/\bviewBox="([^"]+)"/i)?.[1] || '0 0 1000 400'
    const widthPx = parseExDimension(wAttr, fontSizePx) || Math.round(fontSizePx * 4)
    const heightPx = parseExDimension(hAttr, fontSizePx) || Math.round(fontSizePx * 1.4)

    // 显式写入绝对像素宽高与固定填充色，保证在 resvg-wasm / PowerPoint / WPS 中独立清晰渲染
    const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(color || '').trim()) ? String(color).trim() : '#15202B'
    svg = svg
      .replace(/\bwidth="[^"]*"/i, `width="${widthPx}"`)
      .replace(/\bheight="[^"]*"/i, `height="${heightPx}"`)
      .replace(/\bstyle="[^"]*"/i, '')
      .replace(/currentColor/g, safeColor)
    if (!/\bxmlns=/.test(svg)) {
      svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
    }
    return { svg, widthPx, heightPx, viewBox: vbAttr, error: null }
  } catch (error) {
    return { svg: '', widthPx: 0, heightPx: 0, viewBox: '0 0 1 1', error: error?.message || '公式渲染失败' }
  }
}
