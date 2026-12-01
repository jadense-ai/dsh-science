// Host 离屏合成当前插图。随包字体及 WASM 从 dist 加载，整图渲染与解码不占用宿主事件循环。
import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { encodePngRgba } from '../src/plotfig-pixels.js'

const bundled = name => readFile(new URL(name, import.meta.url))

const { item, assets, fonts } = workerData
const assetUrls = {}
const { paths, ...families } = fonts
const [buffers] = await Promise.all([
  Promise.all(paths.map(path => readFile(path).catch(() => null))),
  initWasm(bundled('resvg.wasm')),
])
const font = { ...families, fontBuffers: buffers.filter(Boolean) }
if (assets.some(asset => asset.mime === 'image/webp')) {
  await initWebp(await WebAssembly.compile(await bundled('webp-dec.wasm')))
}
for (const asset of assets) {
  let { mime, bytes } = asset
  if (mime === 'image/webp') {
    const { width, height, data } = await decodeWebp(bytes)
    bytes = encodePngRgba(width, height, data)
    mime = 'image/png'
  } else if (mime === 'image/svg+xml' && /<text[\s>]/.test(Buffer.from(bytes).toString('utf8'))) {
    // resvg 的嵌套 image 不继承父级字库。在预览副本内先解析子图文字，导出仍使用源 SVG 活文字。
    const panel = new Resvg(bytes, { font })
    try {
      bytes = Buffer.from(panel.toString())
    } finally {
      panel.free()
    }
  }
  assetUrls[asset.id] = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
}

const svg = serializeItemToEditableSvg(item, assetUrls, { widthMm: 0, transparentBg: item.kind === 'image' })
const renderer = new Resvg(svg, {
  font,
  fitTo: { mode: 'zoom', value: Math.min(1, 1600 / Math.max(item.width, item.height)) },
})
const image = renderer.render()
const png = image.asPng()
parentPort.postMessage(png, [png.buffer])
