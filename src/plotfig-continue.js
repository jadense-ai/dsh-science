const flushers = new Set()

export function registerFigureFlusher(flush) {
  flushers.add(flush)
  return () => flushers.delete(flush)
}

export async function flushFigureForEditing(figureId, itemId) {
  for (const flush of flushers) {
    if (!await flush(figureId, itemId)) throw new Error('当前插图的修改尚未保存，请处理编辑器里的保存提示后重试。')
  }
}

export async function prepareFigureForChat(researchCall, sessionId, figureId, itemId) {
  if (!sessionId) throw new Error('请先打开要继续编辑的对话。')
  const attached = await researchCall('plotfig', { action: 'attachFigure', sessionId, figureId, itemId, focus: true })
  const source = await researchCall('plotfig', {
    action: 'prepareEditingSource', sessionId, figureId: attached.focusItemId || itemId || figureId,
  })
  return { attached, source }
}
