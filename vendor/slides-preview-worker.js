// Host 离屏幻灯片渲染 Worker（打包至 dist/slides-preview-worker.js）：
// 复用随包 resvg.wasm、webp-dec.wasm 与 NotoSansHans 字体，在独立线程中将幻灯片矢量 SVG
// （含高校模板底图、横幅、水印、公式路径 SVG 与 plotfig 插图）光栅化为高分 PNG，不阻塞宿主事件循环。
import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { encodePngRgba } from '../src/plotfig-pixels.js'

const bundled = name => readFile(new URL(name, import.meta.url))

const { mode = 'render-svgs', svgs = [], item = null, assetDataUrls = {}, maxWidth = 1280, fonts = { paths: [] } } = workerData
const { paths = [], ...families } = fonts

const [buffers] = await Promise.all([
  Promise.all(paths.map(p => readFile(p).catch(() => null))),
  initWasm(bundled('resvg.wasm')),
])
const font = { ...families, fontBuffers: buffers.filter(Boolean) }

let webpReady = false
async function preprocessEmbeddedDataUrls(svgText) {
  let result = String(svgText || '')
  // 1. 若含 data:image/webp，先离线解码为 PNG（resvg 原生支持 PNG/JPEG）
  const webpRe = /data:image\/webp;base64,([A-Za-z0-9+/=]+)/g
  const webpMatches = [...result.matchAll(webpRe)]
  if (webpMatches.length) {
    if (!webpReady) {
      await initWebp(await WebAssembly.compile(await bundled('webp-dec.wasm')))
      webpReady = true
    }
    for (const m of webpMatches) {
      try {
        const raw = Buffer.from(m[1], 'base64')
        const { width, height, data } = await decodeWebp(raw)
        const png = encodePngRgba(width, height, data)
        result = result.replace(m[0], `data:image/png;base64,${Buffer.from(png).toString('base64')}`)
      } catch {
        // 单个损坏位图不中断整页渲染
      }
    }
  }

  // 2. 嵌套 SVG 子图含 <text> 时先在子 Resvg 中轮廓化文字，防丢失中文字库
  const nestedSvgRe = /data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/g
  const svgMatches = [...result.matchAll(nestedSvgRe)]
  for (const m of svgMatches) {
    try {
      const childBytes = Buffer.from(m[1], 'base64')
      const childText = childBytes.toString('utf8')
      if (!/<text[\s>]/.test(childText)) continue
      const childRenderer = new Resvg(childBytes, { font })
      try {
        const outlined = Buffer.from(childRenderer.toString())
        result = result.replace(m[0], `data:image/svg+xml;base64,${outlined.toString('base64')}`)
      } finally {
        childRenderer.free()
      }
    } catch {
      // 保留原嵌套 SVG
    }
  }
  return result
}

if (mode === 'render-plotfig' && item) {
  const svgText = serializeItemToEditableSvg(item, assetDataUrls, { widthMm: 0 })
  const prepared = await preprocessEmbeddedDataUrls(svgText)
  const renderer = new Resvg(prepared, {
    font,
    fitTo: { mode: 'width', value: Math.max(320, Math.min(2400, Number(maxWidth) || 1600)) },
  })
  try {
    const png = renderer.render().asPng()
    parentPort.postMessage({ svg: svgText, png }, [png.buffer])
  } finally {
    renderer.free()
  }
} else {
  const outPngs = []
  for (const rawSvg of svgs) {
    const prepared = await preprocessEmbeddedDataUrls(rawSvg)
    const renderer = new Resvg(prepared, {
      font,
      fitTo: { mode: 'width', value: Math.max(320, Math.min(2400, Number(maxWidth) || 1280)) },
    })
    try {
      const rendered = renderer.render()
      outPngs.push(rendered.asPng())
    } finally {
      renderer.free()
    }
  }

  parentPort.postMessage(outPngs, outPngs.map(p => p.buffer))
}
