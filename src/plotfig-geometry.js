// 图层使用画板坐标与原始精度。宿主、编辑台和 SVG 输出共享这些尺寸，选择热区只存在于编辑台。

/** 仅在缺少有效正长度时使用新图层的默认值，保留有效的小数尺寸。 */
export function layerDimension(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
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
