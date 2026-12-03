import { createHash, randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { figureUrl } from './plotfig-link.js'
import { parseLayeredSvg } from './plotfig-svg-import.js'
import { figureRootId, sessionToCanvasId } from './plotfig-store.js'
import { readWorkspaceArtwork, resolveDeliveredScript, resolveDeliveredSvg, workspaceArtworkSource } from './plotfig-workspace-asset.js'

const digest = value => createHash('sha256').update(value).digest('hex')
const pathKey = path => process.platform === 'win32' ? path.toLowerCase() : path

// Panning or recording a delivery does not change the artwork. A manual layer or
// publication-layout edit does, even for older clients that saved the whole canvas.
export function artworkFingerprint(item) {
  return digest(JSON.stringify([item.kind, item.title, item.width, item.height, item.printWidthMm,
    item.background, item.rotation || 0, item.opacity ?? 1, item.layers]))
}

export function workspaceSourceKey(workspaceKey, filePath) {
  return digest(JSON.stringify([workspaceKey, pathKey(filePath)]))
}

function matchesSource(item, source) {
  return item?.sourceWorkspaceKey === source.workspaceKey && typeof item.source?.outputPath === 'string' &&
    pathKey(item.source.outputPath) === pathKey(source.filePath)
}

async function legacyBaseline(store, canvasId, item) {
  if (item?.kind !== 'artboard' || !item.svgSourceAssetId) return null
  try {
    const { bytes } = await store.readAssetBytes(canvasId, item.svgSourceAssetId)
    // Content-addressed fragments have the same IDs without rewriting the pool.
    const svg = await parseLayeredSvg(bytes, async buffer => ({ id: digest(buffer).slice(0, 16) }))
    return artworkFingerprint({ ...item, width: svg.width, height: svg.height, background: svg.background, layers: svg.layers })
  } catch {
    // An older editor/importer may not expose an equivalent native representation.
    return null
  }
}

// 两个链接可指向同一张图，且只有其中之一附脚本。历史回放只对仍匹配的原稿补记来源。
async function fillBoundScript(service, session, input, source, item, canvas, helpers, maxBytes) {
  if (input.lookupOnly || !input.scriptPath || !source.available || item.source?.scriptPath || !matchesSource(item, source)) return
  const scriptPath = await resolveDeliveredScript(service.ctx, session, input.scriptPath, source.workspaceKey)
  if (!scriptPath) return
  const artwork = await readWorkspaceArtwork(service.ctx, session, { filePath: source.filePath }, maxBytes).catch(() => null)
  if (artwork?.workspaceKey !== source.workspaceKey || pathKey(artwork.source.outputPath) !== pathKey(source.filePath)
    || item.svgSourceAssetId !== digest(artwork.bytes).slice(0, 16)) return
  item.source.scriptPath = scriptPath
  const figureId = figureRootId(item)
  const editing = canvas.figureRefs.find(ref => ref.figureId === figureId)?.editingSource
  if (editing?.workspaceKey === source.workspaceKey && pathKey(editing.outputPath) === pathKey(source.filePath)
    && editing.assetId === item.svgSourceAssetId) helpers.setEditingSource(figureId, { ...editing, scriptPath })
}

/** File paths received from the final answer are session-scoped; message bindings
 * stay in the canvas manifest and the editorial baseline stays with the figure. */
export async function syncDeliveredSvg(service, input, session, maxBytes) {
  if (!session?.id || (input.sessionId && input.sessionId !== session.id)) throw new Error('请先打开交付这幅插图的对话。')
  const source = await resolveDeliveredSvg(service.ctx, session, input)
  const canvasId = sessionToCanvasId(session.id)
  const locator = [source.workspaceKey, pathKey(source.filePath)]
  const sourceKey = workspaceSourceKey(source.workspaceKey, source.filePath)
  const messageKey = input.messageId ? digest(JSON.stringify([...locator, String(input.messageId)])) : null
  const missing = new Error('当前工作区没有该 SVG 成图。')
  let item
  let status = 'existing'
  try {
    await service.store.mutateCanvas(canvasId, async (canvas, helpers) => {
      const visible = canvas.items.filter(it => !it.superseded)
      const attached = id => id && visible.find(it => figureRootId(it) === id)
      const priorMessage = messageKey && helpers.svgFigureFor(messageKey)
      if (priorMessage) {
        item = attached(priorMessage)
        if (!item) throw missing
        await fillBoundScript(service, session, input, source, item, canvas, helpers, maxBytes)
        return
      }
      if (input.lookupOnly === true) throw missing

      let previous = attached(helpers.svgFigureFor(sourceKey)) ||
        visible.find(it => matchesSource(it, source) && !it.forkedFrom)
      if (!source.available) {
        if (!previous) throw missing
        item = previous
        helpers.bindSvgFigure(messageKey, figureRootId(item))
        return
      }
      const request = { filePath: source.filePath }
      const artwork = await readWorkspaceArtwork(service.ctx, session, request, maxBytes)
      if (artwork.workspaceKey !== source.workspaceKey || pathKey(artwork.source.outputPath) !== pathKey(source.filePath)) {
        throw new Error('工作区或成图路径已变更，请重新打开成图。')
      }
      const scriptPath = await resolveDeliveredScript(service.ctx, session, input.scriptPath, source.workspaceKey)
      if (scriptPath) {
        request.scriptPath = scriptPath
        artwork.source.scriptPath = scriptPath
      }
      const assetId = digest(artwork.bytes).slice(0, 16)
      const title = basename(source.filePath, extname(source.filePath))
      // A previously uploaded whole SVG can acquire workspace provenance. An old
      // opaque panel inside a larger composition must keep its existing placement.
      previous ??= visible.find(it => !it.sourceWorkspaceKey && it.svgSourceAssetId === assetId &&
        it.title === title && !it.forkedFrom)
      previous ??= visible.find(it => it.layers?.length === 1 && it.layers[0].kind === 'image' && matchesSource(it.layers[0], source))
      const remember = target => {
        helpers.bindSvgFigure(sourceKey, figureRootId(target))
        helpers.bindSvgFigure(messageKey, figureRootId(target))
      }
      const editingSource = previous && canvas.figureRefs.find(ref => ref.figureId === figureRootId(previous))?.editingSource
      const resumed = editingSource?.workspaceKey === source.workspaceKey && pathKey(editingSource.outputPath) === pathKey(source.filePath)
      if (previous?.svgSourceAssetId === assetId || resumed && editingSource.assetId === assetId) {
        item = previous
        if (!item.sourceWorkspaceKey || (scriptPath && matchesSource(item, source))) {
          Object.assign(item, workspaceArtworkSource(request, artwork, item))
        }
        if (scriptPath && resumed && editingSource.scriptPath !== scriptPath) {
          helpers.setEditingSource(figureRootId(item), { ...editingSource, scriptPath })
        }
        remember(item)
        return
      }

      // Parse before publishing any figure or link. The store queue also serializes
      // editor saves and concurrent deliveries of this file from different clients.
      const svg = await parseLayeredSvg(artwork.bytes, helpers.putAssetInPlace)
      const original = await helpers.putAssetInPlace(artwork.bytes)
      const baseline = resumed ? editingSource.baseline : previous?.svgSyncBaseline || await legacyBaseline(service.store, canvasId, previous)
      const canReplace = previous && baseline === artworkFingerprint(previous) &&
        !service.findLockForFigure(previous.id, canvas.items) &&
        !service.listPresence(canvas).some(p => p.rootFigureId === figureRootId(previous) && p.dirty)
      if (canReplace) {
        item = previous
        status = 'updated'
      } else {
        const now = new Date().toISOString()
        item = { id: 'ab-' + randomUUID(), title, kind: 'artboard', itemRevision: 0, createdAt: now,
          ...(previous && { forkedFrom: { figureId: figureRootId(previous), itemId: previous.id } }) }
        canvas.items.push(item)
        status = previous ? 'forked' : 'created'
      }
      Object.assign(item, workspaceArtworkSource(request, artwork, previous), {
        kind: 'artboard', width: svg.width, height: svg.height, layers: svg.layers, background: svg.background,
        svgSourceAssetId: original.id, itemRevision: item.itemRevision + 1, updatedAt: new Date().toISOString(),
      })
      item.svgSyncBaseline = artworkFingerprint(item)
      if (resumed && canReplace) helpers.setEditingSource(figureRootId(item), {
        ...editingSource, ...(scriptPath && { scriptPath }), assetId: original.id, baseline: item.svgSyncBaseline,
      })
      remember(item)
    }, { sessionId: session.id, attachedBy: 'delivery' })
  } catch (error) {
    if (error === missing && (source.companion || input.lookupOnly === true)) return null
    throw error
  }
  const figureId = figureRootId(item)
  return { canvasId, figureId, figureUrl: figureUrl(figureId), title: item.title, itemRevision: item.itemRevision,
    layerCount: item.layers.length, filePath: source.filePath, status }
}
