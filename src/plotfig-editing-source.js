import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, link, rm, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { collectItemAssetIds, serializeItemToEditableSvg } from '../dist/plotfig-svg-runtime.js'
import { paperDirectory } from './files.js'
import { assertSafeFigureId, figureRootId, sessionToCanvasId } from './plotfig-store.js'
import { artworkFingerprint, workspaceSourceKey } from './plotfig-svg-delivery.js'
import { inspectWorkspaceArtwork, readWorkspaceArtwork, sessionWorkspace } from './plotfig-workspace-asset.js'

const maxBytes = 30 * 1024 * 1024
const bytesId = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

// Provenance is project-relative. File references in assistant messages and in
// the read tool are interpreted against the session's actual working directory.
function sessionFileReference(workspace, projectPath) {
  return relative(workspace.cwd, join(workspace.root, projectPath)).split(sep).join('/')
}

async function matchesFile(ctx, session, path, id) {
  if (!path || !id) return false
  try {
    const { bytes } = await readWorkspaceArtwork(ctx, session, { filePath: path }, maxBytes)
    return bytesId(bytes) === id
  } catch {
    return false
  }
}

async function snapshotBytes(service, canvas, item) {
  const assets = {}
  for (const id of new Set(collectItemAssetIds(item))) {
    if (!Object.hasOwn(canvas.assets, id)) throw new Error('插图引用的素材缺失，无法准备完整的续改源稿。')
    const { bytes, mime } = await service.store.readAssetBytes(canvas.id, id)
    assets[id] = 'data:' + mime + ';base64,' + bytes.toString('base64')
  }
  const board = item.kind === 'image' ? { ...item, kind: 'artboard', background: item.background || 'transparent' } : item
  const bytes = Buffer.from(serializeItemToEditableSvg(board, assets, { editingSource: true }))
  if (bytes.length > maxBytes) throw new Error('当前插图的 SVG 超过 30 MB，请先将大型位图素材缩小再继续。')
  return bytes
}

// Publish an entire file without replacing a user file. An interrupted publication
// may leave an unreferenced complete snapshot, which the next attempt can reuse.
async function publishSnapshot(service, session, workspace, item, bytes) {
  const directory = 'figures/editable'
  const dir = await paperDirectory(workspace.root, directory, true)
  const temporary = join(dir, '.snapshot-' + randomUUID() + '.tmp')
  const id = bytesId(bytes)
  const stem = assertSafeFigureId(item.id) + '-r' + item.itemRevision + '-' + id
  await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 })
  try {
    for (let index = 0; ; index++) {
      const filename = stem + (index ? '-' + index : '') + '.svg'
      const path = directory + '/' + filename
      const checkedDir = await paperDirectory(workspace.root, directory)
      if (checkedDir !== dir) throw new Error('续改目录发生变更，请重新打开插图。')
      try {
        try {
          await link(temporary, join(dir, filename))
        } catch (err) {
          if (!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(err.code)) throw err
          await copyFile(temporary, join(dir, filename), constants.COPYFILE_EXCL)
        }
        return { outputPath: path, assetId: id }
      } catch (err) {
        if (err.code !== 'EEXIST') throw err
        if (await matchesFile(service.ctx, session, path, id)) return { outputPath: path, assetId: id }
      }
    }
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export async function prepareEditingSource(service, session, figureId) {
  if (!session?.id || !figureId) throw new Error('请打开目标对话并选中要续改的插图。')
  const workspace = await sessionWorkspace(service.ctx, session)
  if (!workspace) throw new Error('请在目标对话打开工作目录后再继续编辑。')
  const canvasId = sessionToCanvasId(session.id)
  let result
  await service.store.mutateCanvas(canvasId, async (canvas, helpers) => {
    const item = canvas.items.find(it => !it.superseded && (it.id === figureId || figureRootId(it) === figureId))
    if (!item) throw new Error('该插图未挂载到目标对话。')
    const root = figureRootId(item)
    const prior = canvas.figureRefs.find(ref => ref.figureId === root)?.editingSource
    const baseline = artworkFingerprint(item)
    let source
    if (prior?.workspaceKey === workspace.key && prior.baseline === baseline &&
        await matchesFile(service.ctx, session, prior.outputPath, prior.assetId)) {
      source = prior
    } else if (item.sourceWorkspaceKey === workspace.key && item.svgSyncBaseline === baseline &&
        await matchesFile(service.ctx, session, item.source?.outputPath, item.svgSourceAssetId)) {
      source = { ...item.source, assetId: item.svgSourceAssetId, snapshot: false }
    } else {
      const bytes = await snapshotBytes(service, canvas, item)
      source = { ...await publishSnapshot(service, session, workspace, item, bytes), snapshot: true }
    }
    const recorded = { ...source, baseline, workspaceKey: workspace.key }
    helpers.setEditingSource(root, recorded)
    helpers.bindSvgFigure(workspaceSourceKey(workspace.key, source.outputPath), root)
    result = { figureId: root, itemId: item.id, title: item.title, itemRevision: item.itemRevision,
      filePath: sessionFileReference(workspace, source.outputPath), snapshot: source.snapshot }
  }, { sessionId: session.id })
  return result
}

export async function editingSourceContext(service, session, view) {
  const workspace = await sessionWorkspace(service.ctx, session).catch(() => null)
  if (!workspace) return []
  const refs = new Map(view.figureRefs.map(ref => [ref.figureId, ref]))
  const active = item => item.id === view.activeFigureId || figureRootId(item) === view.activeFigureId
  const items = view.items.filter(item => !item.superseded)
    .sort((a, b) => Number(active(b)) - Number(active(a))).slice(0, 20)
  const lines = []
  for (const item of items) {
    const prepared = refs.get(figureRootId(item))?.editingSource
    const preparedHere = prepared?.workspaceKey === workspace.key
    if (!preparedHere && item.sourceWorkspaceKey !== workspace.key) continue
    const record = preparedHere ? prepared : item.source
    if (!record?.outputPath) continue
    const { sourceStatus } = await inspectWorkspaceArtwork(service.ctx, session, {
      sourceWorkspaceKey: workspace.key, source: record, layers: [],
    })
    const missingPaths = sourceStatus.missingPaths
    const baseline = preparedHere ? prepared.baseline : item.svgSyncBaseline
    if ((baseline && baseline !== artworkFingerprint(item)) || missingPaths.includes(record.outputPath)) {
      if (preparedHere && active(item)) {
        try {
          const source = await prepareEditingSource(service, session, item.id)
          lines.push('当前续改源稿：' + JSON.stringify({ title: item.title, outputPath: source.filePath }))
        } catch {
          lines.push('重新引用当前插图后，可读取其最新 SVG 源稿。')
        }
      }
      continue
    }
    const source = { title: item.title, outputPath: sessionFileReference(workspace, record.outputPath) }
    if (record.scriptPath && !missingPaths.includes(record.scriptPath)) source.scriptPath = sessionFileReference(workspace, record.scriptPath)
    if (Array.isArray(record.dataPaths)) source.dataPaths = record.dataPaths.filter(path => !missingPaths.includes(path)).map(path => sessionFileReference(workspace, path))
    lines.push((preparedHere && active(item) ? '当前续改源稿：' : '工作区已有插图源稿：') + JSON.stringify(source))
  }
  return lines
}
