// 图层使用画板坐标与原始精度。宿主、编辑台和 SVG 输出共享这些尺寸，选择热区只存在于编辑台。

/** 仅在缺少有效正长度时使用新图层的默认值，保留有效的小数尺寸。 */
export function layerDimension(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

function getBoxAnchor(box, targetCenter) {
  const cx = (Number(box.x) || 0) + (Number(box.width) || 0) / 2
  const cy = (Number(box.y) || 0) + (Number(box.height) || 0) / 2
  const dx = targetCenter.x - cx
  const dy = targetCenter.y - cy
  const w = Number(box.width) || 0
  const h = Number(box.height) || 0

  if (Math.abs(dx) * h >= Math.abs(dy) * w) {
    return {
      x: dx >= 0 ? (Number(box.x) || 0) + w : (Number(box.x) || 0),
      y: cy,
      side: dx >= 0 ? 'right' : 'left',
    }
  }
  return {
    x: cx,
    xCenter: true,
    y: dy >= 0 ? (Number(box.y) || 0) + h : (Number(box.y) || 0),
    side: dy >= 0 ? 'bottom' : 'top',
  }
}

/**
 * 计算连线起止坐标：若绑定了 fromLayerId / toLayerId 则自动吸附到节点边框中点，随节点拖拽实时跟随。
 */
export function resolveConnectorPoints(connector, layers = []) {
  const fromLayer = connector.fromLayerId ? layers.find(l => l.id === connector.fromLayerId && l.kind !== 'connector') : null
  const toLayer = connector.toLayerId ? layers.find(l => l.id === connector.toLayerId && l.kind !== 'connector') : null

  let x1 = Number(connector.x1 ?? 80)
  let y1 = Number(connector.y1 ?? 80)
  let x2 = Number(connector.x2 ?? 240)
  let y2 = Number(connector.y2 ?? 80)
  let side1 = 'right'
  let side2 = 'left'

  const toRefCenter = toLayer
    ? { x: (Number(toLayer.x) || 0) + (Number(toLayer.width) || 0) / 2, y: (Number(toLayer.y) || 0) + (Number(toLayer.height) || 0) / 2 }
    : { x: x2, y: y2 }
  const fromRefCenter = fromLayer
    ? { x: (Number(fromLayer.x) || 0) + (Number(fromLayer.width) || 0) / 2, y: (Number(fromLayer.y) || 0) + (Number(fromLayer.height) || 0) / 2 }
    : { x: x1, y: y1 }

  if (fromLayer) {
    const a1 = getBoxAnchor(fromLayer, toRefCenter)
    x1 = a1.x
    y1 = a1.y
    side1 = a1.side
  }
  if (toLayer) {
    const a2 = getBoxAnchor(toLayer, fromRefCenter)
    x2 = a2.x
    y2 = a2.y
    side2 = a2.side
  }

  return { x1, y1, x2, y2, side1, side2 }
}

/** 用起始几何计算拖动后的框。图层可以小于一个画板单位，外层画幅沿用整像素尺寸。 */
export function computeResizeBox(orig, handle, dx, dy, lockAspect, isFigure = false) {
  const west = handle.includes('w')
  const north = handle.includes('n')
  const horizontal = west || handle.includes('e')
  const vertical = north || handle.includes('s')
  const minWidth = isFigure ? 24 : Math.min(orig.width, 0.001)
  const minHeight = isFigure ? 24 : Math.min(orig.height, 0.001)
  let width = horizontal ? Math.max(minWidth, orig.width + (west ? -dx : dx)) : orig.width
  let height = vertical ? Math.max(minHeight, orig.height + (north ? -dy : dy)) : orig.height
  if (lockAspect) {
    const scale = Math.max(horizontal ? width / orig.width : height / orig.height,
      minWidth / orig.width, minHeight / orig.height)
    width = orig.width * scale
    height = orig.height * scale
  }
  if (isFigure) {
    width = Math.round(width)
    height = Math.round(height)
  }
  const x = west ? orig.x + (orig.width - width)
    : lockAspect && !horizontal ? orig.x + (orig.width - width) / 2 : orig.x
  const y = north ? orig.y + (orig.height - height) : orig.y
  return { x, y, width, height }
}
