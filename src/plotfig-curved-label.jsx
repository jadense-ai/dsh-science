// 弧形文字在缩略图和编辑台共用同一条可缩放的基线，组件实例间的 SVG ID 互不冲突。
import React, { useId } from 'react'
import { shapePath } from './plotfig-path.js'
import { plotfigTextStyle } from './plotfig-typography.js'

/** The imported text anchor uses SVG's alphabetic baseline at the original position. */
export function SvgBaselineLabel({ layer, x = 0, y = 0 }) {
  const anchor = layer.align === 'center' ? 'middle' : layer.align === 'right' ? 'end' : 'start'
  const tx = anchor === 'middle' ? layer.width / 2 : anchor === 'end' ? layer.width : 0
  const style = plotfigTextStyle(layer)
  return <svg x={x} y={y} width={layer.width} height={layer.height} style={{ display: 'block', overflow: 'visible' }}>
    <text {...style} textAnchor={anchor} fill={layer.color} pointerEvents="visiblePainted">
      {String(layer.text).split(/\r?\n/).map((line, i) =>
        <tspan key={i} x={tx} y={style.fontSize * (1 + i * 1.38)}>{line}</tspan>)}
    </text>
  </svg>
}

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
