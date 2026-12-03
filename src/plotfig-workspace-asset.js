// 工作区制图产物进入不可变资产池前解析来源；inspect 仅核对同一工作区的引用，不运行脚本或读取数据文件内容。
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { getSvc } from './research-mode.js'
import { isFigureScriptPath } from './plotfig-link.js'

/** 从会话自己的工作区注册信息或 cwd 取得根；来源记录只持久化根指纹与相对路径。 */
export async function sessionWorkspace(ctx, session) {
  if (!session?.id) return null
  const registered = getSvc(ctx, 'workspaceRegistry')?.list?.().find(ws => ws.sessionIds?.includes(session.id))
  const rawCwd = getSvc(ctx, 'workingDirectory')?.get?.(session) || session.header?.cwd || session.cwd
  const raw = registered?.path || rawCwd
  if (!raw || !isAbsolute(raw)) return null
  const root = await realpath(raw)
  const key = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex')
  const cwd = !rawCwd || rawCwd === raw || !isAbsolute(rawCwd) ? root : await realpath(rawCwd).catch(() => rawCwd)
  return { root, key, cwd }
}

function inside(root, path) {
  const rel = relative(root, path)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('文件路径超出当前会话工作区。')
  return rel.split(sep).join('/')
}

/** 可选来源允许暂缺。验证最近存在的祖先，避免以缺失文件名记录跳出工作区的链接。 */
async function localFile(root, value, allowMissing = false) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('请指定工作区文件路径。')
  const candidate = resolve(root, value)
  inside(root, candidate)
  let cursor = candidate
  for (;;) {
    try {
      await lstat(cursor)
      break
    } catch (error) {
      if (!allowMissing || error.code !== 'ENOENT' || cursor === root) throw error
      cursor = dirname(cursor)
    }
  }
  const canonical = await realpath(cursor)
  inside(root, canonical)
  const info = await stat(canonical, { bigint: true })
  const exists = cursor === candidate
  if (exists ? !info.isFile() : !info.isDirectory()) throw new Error('来源路径需要指向工作区中的文件。')
  const path = resolve(canonical, relative(cursor, candidate))
  return { path, relativePath: inside(root, path), info, exists }
}

/** Look up exactly the delivered SVG or the sibling SVG of a linked local preview.
 * Missing files keep their canonical identity so historical assets can still open. */
export async function resolveDeliveredSvg(ctx, session, input) {
  const workspace = await sessionWorkspace(ctx, session)
  if (!workspace) throw new Error('科研插图需要当前对话的工作目录。')
  const companion = !input.filePath && typeof input.previewPath === 'string'
  const value = companion ? input.previewPath : input.filePath
  if (typeof value !== 'string' || !value.trim()) throw new Error('请指定工作区内的 SVG 成图。')
  const extension = extname(value)
  if (companion ? !/^\.(?:png|jpe?g|webp)$/i.test(extension) : !/^\.svg$/i.test(extension)) {
    throw new Error('成图需要 SVG 文件，预览可使用同名的 PNG、JPEG 或 WebP。')
  }
  // Native Markdown and the model's file tools resolve links from the chat's working directory.
  const path = resolve(workspace.cwd, value)
  const linkedFile = await localFile(workspace.root, path, true)
  const svg = companion ? await localFile(workspace.root, path.slice(0, -extension.length) + '.svg', true) : linkedFile
  return { workspaceKey: workspace.key, filePath: svg.relativePath, available: linkedFile.exists && svg.exists, companion }
}

/** 最终回复的脚本链接从会话 cwd 解析，只登记当前工作区真实存在的脚本。 */
export async function resolveDeliveredScript(ctx, session, scriptPath, workspaceKey) {
  if (!isFigureScriptPath(scriptPath)) return undefined
  const workspace = await sessionWorkspace(ctx, session)
  if (workspace?.key !== workspaceKey) return undefined
  const file = await localFile(workspace.root, resolve(workspace.cwd, scriptPath)).catch(() => null)
  return file && isFigureScriptPath(file.relativePath) ? file.relativePath : undefined
}

/** 仅读成图字节。脚本与数据采用可选引用，越界或无效引用局部忽略。 */
export async function readWorkspaceArtwork(ctx, session, input, maxBytes) {
  const workspace = await sessionWorkspace(ctx, session)
  if (!workspace) throw new Error('请先在当前 DSH 会话打开工作目录。')
  const output = await localFile(workspace.root, input.filePath)
  const file = await open(output.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  let bytes
  try {
    // 读同一打开句柄。再次核对真实路径与打开文件身份，避免解析之后目录或链接被换成另一份文件。
    const info = await file.stat({ bigint: true })
    const checked = await localFile(workspace.root, output.relativePath)
    if (output.info.dev !== info.dev || output.info.ino !== info.ino || checked.info.dev !== info.dev || checked.info.ino !== info.ino) {
      throw new Error('成图文件在导入时发生替换，请重新导入已保存的文件。')
    }
    if (!info.isFile() || info.size > maxBytes) throw new Error('本地成图应为不超过 30 MB 的图片文件。')
    bytes = await buffer(file.createReadStream({ start: 0, end: maxBytes, autoClose: false }))
    if (bytes.length > maxBytes) throw new Error('本地成图应为不超过 30 MB 的图片文件。')
    const after = await file.stat({ bigint: true })
    if (after.mtimeNs !== info.mtimeNs || after.size !== info.size || BigInt(bytes.length) !== info.size) {
      throw new Error('成图文件仍在写入，请等待保存完成后再打开。')
    }
  } finally {
    await file.close()
  }
  const optionalPath = async value => (await localFile(workspace.root, value, true).catch(() => null))?.relativePath
  const scriptPath = await optionalPath(input.scriptPath)
  const dataPaths = new Set()
  for (const value of Array.isArray(input.dataPaths) ? input.dataPaths : []) {
    const path = await optionalPath(value)
    if (path) dataPaths.add(path)
  }
  const source = { outputPath: output.relativePath }
  if (scriptPath) source.scriptPath = scriptPath
  if (dataPaths.size) source.dataPaths = [...dataPaths]
  return { bytes, source, workspaceKey: workspace.key }
}

/** 重绘同一工作区文件时沿用脚本和数据引用，另存的文件使用新来源。 */
export function workspaceArtworkSource(input, artwork, previous) {
  const source = { ...artwork.source }
  if (previous?.sourceWorkspaceKey === artwork.workspaceKey && previous.source?.outputPath === source.outputPath) {
    if (input.scriptPath === undefined && previous.source.scriptPath) source.scriptPath = previous.source.scriptPath
    if (input.dataPaths === undefined && previous.source.dataPaths) source.dataPaths = previous.source.dataPaths
  }
  return { source, sourceWorkspaceKey: artwork.workspaceKey }
}

/** 将成图追加到目标画板，或原位替换指定图片层并保留版位与归一化裁剪区域。 */
export function placeWorkspaceArtwork(item, input, asset, artwork, previous, newLayerId) {
  const provenance = workspaceArtworkSource(input, artwork, previous)
  const content = { assetId: asset.id, originalAssetId: asset.id, naturalWidth: asset.width, naturalHeight: asset.height }
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (previous) {
    let crop = previous.crop
    if (crop && previous.naturalWidth && previous.naturalHeight) {
      const sx = asset.width / previous.naturalWidth
      const sy = asset.height / previous.naturalHeight
      crop = { x: crop.x * sx, y: crop.y * sy, width: crop.width * sx, height: crop.height * sy }
    }
    if (item.kind === 'image' || (previous.role === 'base' && item.assetId === previous.assetId)) {
      Object.assign(item, content, { crop })
    }
    Object.assign(previous, content, provenance, { crop, name: name || previous.name })
    return previous.id
  }
  const ratio = asset.width / Math.max(1, asset.height)
  const hasWidth = Number.isFinite(input.width) && input.width > 0
  const hasHeight = Number.isFinite(input.height) && input.height > 0
  const fit = Math.min(1, item.width / Math.max(1, asset.width), item.height / Math.max(1, asset.height))
  const width = hasWidth ? input.width : Math.max(1, Math.round(hasHeight ? input.height * ratio : asset.width * fit))
  const height = hasHeight ? input.height : Math.max(1, Math.round(width / ratio))
  const layer = {
    id: newLayerId, kind: 'image', name: name || basename(provenance.source.outputPath),
    ...content, ...provenance, width, height,
    x: Number.isFinite(input.x) ? input.x : Math.round((item.width - width) / 2),
    y: Number.isFinite(input.y) ? input.y : Math.round((item.height - height) / 2),
    rotation: 0, opacity: 1, visible: true, locked: false, lockAspect: true,
  }
  item.kind = 'artboard'
  item.layers.push(layer)
  return layer.id
}

/** 为模型检视动态标记已删除的来源，跨工作区只呈现资产及来源状态。 */
export async function inspectWorkspaceArtwork(ctx, session, figure) {
  if (!figure) return figure
  const { workspaceImportReceipts, ...publicFigure } = figure
  if (!figure.sourceWorkspaceKey && !figure.layers?.some(layer => layer.sourceWorkspaceKey)) return publicFigure
  const workspace = await sessionWorkspace(ctx, session).catch(() => null)
  async function inspectSource(record) {
    if (!record.sourceWorkspaceKey) return record
    const { sourceWorkspaceKey, source, ...visible } = record
    const scope = !workspace ? 'unavailable' : workspace.key === sourceWorkspaceKey ? 'current' : 'different'
    const dataPaths = Array.isArray(source?.dataPaths) ? source.dataPaths : []
    const status = { workspace: scope, hasScript: Boolean(source?.scriptPath), hasData: dataPaths.length > 0, missingPaths: [] }
    if (scope === 'current' && source) {
      visible.source = source
      const paths = [source.outputPath, source.scriptPath, ...dataPaths].filter(Boolean)
      for (const path of new Set(paths)) {
        if (!await localFile(workspace.root, path).catch(() => null)) status.missingPaths.push(path)
      }
    }
    return { ...visible, sourceStatus: status }
  }
  const layers = []
  for (const layer of figure.layers || []) layers.push(await inspectSource(layer))
  return { ...await inspectSource(publicFigure), layers }
}
