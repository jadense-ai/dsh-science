// 侧栏列表与目录选择器共用图文空态。列表占用剩余空间，弹窗内使用紧凑布局。
import React from 'react'
import { EmptyIllustration } from './empty-illustration.jsx'

export function EmptyState({ kind, title, hint, compact = false, action }) {
  const Title = compact ? 'p' : 'h3'
  return <div className={compact ? 'jds-empty jds-empty-compact' : 'jds-empty'}>
    <div className={action ? 'jds-empty-body jds-empty-with-action' : 'jds-empty-body'}>
      <EmptyIllustration kind={kind} />
      <div className="jds-empty-copy" role="status">
        <Title className="jds-empty-title">{title}</Title>
        {hint && <p className="jds-empty-hint">{hint}</p>}
      </div>
      {action}
    </div>
  </div>
}
