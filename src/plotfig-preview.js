// 将当前会话已挂载插图的已保存快照交给离线渲染器，发布可供宿主 read_image 读取的 PNG。
import { createHash, randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { paperDirectory } from './files.js'
import { getPlotfigFonts, previewFontSelection } from './plotfig-font-catalog.js'

/** 捕获完整 PNG 或 Worker 错误，渲染失败时不发布部分成图。 */
function renderPreview(item, assets, fonts) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../dist/plotfig-preview-worker.js', import.meta.url), {
      workerData: { item, assets, fonts }, execArgv: [],
    })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', code => reject(new Error(`整图预览未生成（渲染器退出码 ${code}）。`)))
  })
}

/** 仅从目标图实际可见的已挂载素材读取字节；缓存的目录与文件名由宿主决定。 */
export async function writeFigurePreview(store, canvas, item, cwd, catalog) {
  if (!cwd || !isAbsolute(cwd)) throw new Error('当前会话缺少可存放整图预览的工作目录。')
  const layers = item.layers.filter(layer => layer.kind === 'image' && layer.visible !== false)
  const assets = []
  for (const id of new Set(layers.map(layer => layer.assetId))) {
    if (!Object.hasOwn(canvas.assets, id)) throw new Error('当前插图的可见图片素材缺失，无法生成完整预览。')
    const { bytes, mime } = await store.readAssetBytes(canvas.id, id)
    assets.push({ id, mime, bytes })
  }
  const png = await renderPreview(item, assets, previewFontSelection(catalog ?? await getPlotfigFonts(), item, assets))
  const dir = await paperDirectory(cwd, join('.jadense', 'plotfig-previews', canvas.id), true)
  const key = createHash('sha256').update(item.id).update(png).digest('hex').slice(0, 24)
  const filePath = join(dir, `${key}-r${item.itemRevision}.png`)
  const temporary = join(dir, `${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, png, { flag: 'wx', mode: 0o600 })
    await rename(temporary, filePath)
  } finally {
    await rm(temporary, { force: true })
  }
  return { canvasId: canvas.id, figureId: item.id, title: item.title, itemRevision: item.itemRevision, file_path: filePath,
    ...(item.versionOf && { versionOf: item.versionOf }) }
}
