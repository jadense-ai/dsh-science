// 自由形状使用单位包围盒中的数值命令。缩放、拖动、预览和导出共享同一几何。
const coordinateCounts = { M: 2, L: 2, Q: 4, C: 6, Z: 0 }

/** 只把数值几何转成 SVG 路径；无法解释的附加命令对其他轮廓没有影响。 */
export function shapePath(layer, left = 0, top = 0) {
  if (!Array.isArray(layer.pathCommands)) return ''
  const parts = []
  const width = Number(layer.width) || 1
  const height = Number(layer.height) || 1
  for (const cmd of layer.pathCommands) {
    if (!Array.isArray(cmd) || !Object.hasOwn(coordinateCounts, cmd[0])) continue
    const count = coordinateCounts[cmd[0]]
    const values = cmd.slice(1, count + 1)
    if (values.length !== count || !values.every(Number.isFinite)) continue
    const coords = values.map((v, i) =>
      Number(((i % 2 ? top : left) + v * (i % 2 ? height : width)).toFixed(layer.svgPaint ? 6 : 2)),
    )
    parts.push(cmd[0] + coords.join(' '))
  }
  return parts.join(' ')
}

/** Limit imported presentation attributes to static paint, including after project edits. */
export function pathPaint(layer) {
  const p = layer.svgPaint || {}
  return { fillRule: p.fillRule || 'evenodd', strokeLinecap: p.strokeLinecap || 'round',
    strokeLinejoin: p.strokeLinejoin || 'round', strokeMiterlimit: p.strokeMiterlimit,
    fillOpacity: p.fillOpacity, strokeOpacity: p.strokeOpacity }
}
