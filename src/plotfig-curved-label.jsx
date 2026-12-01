// 弧形文字在缩略图和编辑台共用同一条可缩放的基线，组件实例间的 SVG ID 互不冲突。
import React, { useId } from 'react'
import { shapePath } from './plotfig-path.js'
import { plotfigTextStyle } from './plotfig-typography.js'

export function CurvedPlotfigLabel({ layer, x = 0, y = 0 }) {
  const id = 'curve-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg
      x={x}
      y={y}
      width={layer.width}
      height={layer.height}
      style={{ overflow: 'visible', pointerEvents: 'none' }}
    >
      <defs>
        <path id={id} d={shapePath(layer)} />
      </defs>
      <text
        fill={layer.color}
        {...plotfigTextStyle(layer)}
        textAnchor="middle"
        style={{ pointerEvents: 'visiblePainted' }}
      >
        <textPath href={'#' + id} startOffset="50%">
          {layer.text}
        </textPath>
      </text>
    </svg>
  )
}
