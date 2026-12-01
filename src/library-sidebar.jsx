// 对话右侧保活「文献库」标签页（挂载于 sidebar.right.pane.tab: jadense-in-dsh:library）：
// 复用统一的 LibraryWorkspace 视图，使独立界面与侧栏标签页共享一致的操作栏、筛选胶囊、可折叠详情栏与拖拽导入体验，并支持向当前会话一键插入文献引用。
import React from 'react'
import { LibraryWorkspace } from './library-main.jsx'
import { LibraryTabIcon } from './tab-icons.jsx'

export const LIBRARY_TAB_ID = 'jadense-in-dsh:library'
export const LIBRARY_TAB_KIND = 'jadense-library'

export function LibraryTabTitle() {
  return (
    <>
      <LibraryTabIcon size={15} className="jds-tab-chip-icon" />
      <span className="jds-tab-title">文献库</span>
    </>
  )
}

export function LibrarySidebarTab({
  sessionId,
  inputActions,
  researchCall,
  onOpenLibraryMain,
  onOpenPaperReader,
}) {
  return (
    <LibraryWorkspace
      variant="tab"
      ariaLabel="文献库侧边面板"
      sessionId={sessionId}
      inputActions={inputActions}
      researchCall={researchCall}
      onOpenLibraryMain={onOpenLibraryMain}
      onOpenPaperReader={onOpenPaperReader}
    />
  )
}
