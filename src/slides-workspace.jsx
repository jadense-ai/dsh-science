// 右侧保活「科研演示」预览、高校模板管理与原生导出工作台（SlidesSidebarTab）：
// 1. 高校/机构 .pptx/.potx 模板拖拽/按钮上传、实时安全区预览、一键切换母版并刷新全套幻灯片；
// 2. 左侧/顶部自适应页码胶片轨 + 中央等比实时矢量预览舞台（支持安全区绿框叠加与双击/快捷改字）；
// 3. 演讲者提词与倒计时视图 + 可点击 jadense-cite:// 脚注直达右侧学术阅读器原页；
// 4. 确定性 QA 状态胶囊 + 一键导出原生可编辑 .pptx / 离线 .pdf / 离线 .html / 保存至工作区。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState } from './empty-state.jsx'
import {
  consumePendingSlidesFocus,
  SLIDES_FOCUS_EVENT,
  SLIDES_UPDATED_EVENT,
} from './slides-composer.jsx'
import { renderSlideToSvg } from './slides-template-preview.js'
import { estimateSpeakingTimeSec } from './slides-typography.js'
import { SlidesTabIcon } from './tab-icons.jsx'
import { focusComposerInput, showToast } from './toast.jsx'

export const SLIDES_TAB_ID = 'jadense-in-dsh:slides'
export const SLIDES_TAB_KIND = 'jadense-slides'

const ROLE_LABELS = {
  cover: '封面',
  section: '章节',
  content: '正文',
  ending: '结论/Q&A',
  appendix: '备用',
}

const SCENARIO_LABELS = {
  conference: '顶会报告',
  'group-meeting': '组会汇报',
  proposal: '开题/中期',
  defense: '学位答辩',
  competition: '竞赛路演',
  grant: '基金申报',
}

const MODE_BADGE = {
  'layout-native': '标准母版',
  'slide-clone': '外壳克隆',
  'theme-shell': '原创主题',
}

export function SlidesTabTitle() {
  return (
    <>
      <SlidesTabIcon size={15} className="jds-tab-chip-icon" />
      <span className="jds-tab-title">科研PPT</span>
    </>
  )
}

function UploadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  )
}

function CheckShieldIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  )
}

function NotesIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="M8 8.5h8M8 12.5h8M8 16.5h5" />
    </svg>
  )
}

function EditIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z" />
    </svg>
  )
}

function formatClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const str = String(reader.result || '')
      const idx = str.indexOf('base64,')
      resolve(idx >= 0 ? str.slice(idx + 7) : str)
    }
    reader.onerror = () => reject(new Error('读取模板文件失败。'))
    reader.readAsDataURL(file)
  })
}

export function SlidesSidebarTab({
  sessionId,
  researchCall,
  onOpenPaperReader,
  initialState = null,
}) {
  const [state, setState] = useState(initialState)
  const [loading, setLoading] = useState(!initialState)
  const [busyAction, setBusyAction] = useState('')
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0)
  const [showSafeRect, setShowSafeRect] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [editingSlide, setEditingSlide] = useState(false)
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  // 行内微调草稿状态
  const [draftTitle, setDraftTitle] = useState('')
  const [draftBulletsText, setDraftBulletsText] = useState('')
  const [draftNotes, setDraftNotes] = useState('')

  // 提词计时器
  const [timerRunning, setTimerRunning] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)

  const fileInputRef = useRef(null)
  const mountedRef = useRef(true)

  const loadState = useCallback(async (deckIdOverride = null) => {
    if (!researchCall) return
    setLoading(true)
    try {
      const res = await researchCall('slides', {
        action: 'get_state',
        sessionId: sessionId || undefined,
        ...(deckIdOverride ? { deckId: deckIdOverride } : {}),
      })
      if (!mountedRef.current) return
      setState(res)
      const count = res?.deck?.slides?.length || 0
      setSelectedSlideIdx(prev => (count > 0 ? Math.min(prev, count - 1) : 0))
    } catch (e) {
      if (mountedRef.current) {
        showToast({ id: 'slides-load-err', tone: 'error', text: e?.message || '读取科研PPT失败' })
      }
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [researchCall, sessionId])

  useEffect(() => {
    mountedRef.current = true
    if (!initialState) void loadState()
    return () => { mountedRef.current = false }
  }, [loadState, initialState])

  // 监听对话工具卡片刷新与聚焦事件
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onUpdated = evt => {
      const deckId = evt?.detail?.data?.deckId || null
      void loadState(deckId)
    }
    const onFocus = evt => {
      const detail = evt?.detail || consumePendingSlidesFocus()
      if (!detail) return
      void loadState(detail.deckId || null)
    }
    const pending = consumePendingSlidesFocus()
    if (pending?.deckId) void loadState(pending.deckId)

    window.addEventListener(SLIDES_UPDATED_EVENT, onUpdated)
    window.addEventListener(SLIDES_FOCUS_EVENT, onFocus)
    return () => {
      window.removeEventListener(SLIDES_UPDATED_EVENT, onUpdated)
      window.removeEventListener(SLIDES_FOCUS_EVENT, onFocus)
    }
  }, [loadState])

  useEffect(() => {
    if (!timerRunning) return undefined
    const id = setInterval(() => setElapsedSec(s => s + 1), 1000)
    return () => clearInterval(id)
  }, [timerRunning])

  const deck = state?.deck || null
  const slides = deck?.slides || []
  const activeSlide = slides[selectedSlideIdx] || slides[0] || null
  const profile = state?.profile || null
  const templates = state?.templates || []
  const builtinThemes = state?.builtinThemes || []

  // 当切换幻灯片时同步行内编辑器草稿
  useEffect(() => {
    if (!activeSlide) return
    setDraftTitle(activeSlide.title || '')
    setDraftBulletsText(
      Array.isArray(activeSlide.bullets)
        ? activeSlide.bullets.map(b => (typeof b === 'string' ? b : (b?.text || ''))).join('\n')
        : String(activeSlide.body || ''),
    )
    setDraftNotes(activeSlide.notes || '')
  }, [activeSlide?.id, deck?.deckRevision])

  const currentSvg = useMemo(() => {
    if (!deck || !activeSlide) return ''
    if (!showSafeRect && Array.isArray(state?.slideSvgs) && state.slideSvgs[selectedSlideIdx]) {
      return state.slideSvgs[selectedSlideIdx]
    }
    return renderSlideToSvg(deck, activeSlide, {
      profile,
      showSafeRect,
      slideNumber: selectedSlideIdx + 1,
      totalSlides: slides.length,
    })
  }, [deck, activeSlide, state?.slideSvgs, selectedSlideIdx, profile, showSafeRect, slides.length])

  const totalSpeakingSec = useMemo(() => {
    return slides
      .filter(s => s?.role !== 'appendix' && s?.layout !== 'appendix-backup')
      .reduce((acc, s) => acc + estimateSpeakingTimeSec(s?.notes || '').seconds, 0)
  }, [slides])

  const activeSlideSec = useMemo(
    () => estimateSpeakingTimeSec(activeSlide?.notes || '').seconds,
    [activeSlide?.notes],
  )

  const handleUploadTemplateFile = async file => {
    if (!file) return
    const name = file.name || 'template.pptx'
    if (!/\.(pptx|potx)$/i.test(name)) {
      showToast({
        id: 'slides-tpl-ext',
        tone: 'warning',
        text: '请上传 .pptx 或 .potx 格式模板（旧版 .ppt 请先在 PowerPoint/WPS 中另存为 .pptx）。',
      })
      return
    }
    setBusyAction('upload-template')
    try {
      const fileBase64 = await readFileAsBase64(file)
      const res = await researchCall('slides', {
        action: 'import_template',
        sessionId: sessionId || undefined,
        filename: name,
        fileBase64,
        setDefault: true,
      })
      const tpl = res?.template
      showToast({
        id: 'slides-tpl-ok',
        tone: 'success',
        text: `已导入模板《${tpl?.name || name}》（${MODE_BADGE[tpl?.mode] || tpl?.mode} · ${tpl?.slideSize?.aspect || '16:9'}）`,
      })
      // 若当前已有演示文稿，自动套用刚上传的高校模板
      if (deck?.id && tpl?.templateId) {
        await researchCall('slides', {
          action: 'bind_template',
          sessionId: sessionId || undefined,
          deckId: deck.id,
          templateId: tpl.templateId,
        })
      }
      await loadState(deck?.id || null)
    } catch (e) {
      showToast({ id: 'slides-tpl-err', tone: 'error', text: e?.message || '模板解析失败' })
    } finally {
      setBusyAction('')
    }
  }

  const handleSwitchTemplateOrTheme = async value => {
    if (!deck?.id) return
    setBusyAction('bind-template')
    try {
      const isBuiltin = value.startsWith('theme:')
      await researchCall('slides', {
        action: 'bind_template',
        sessionId: sessionId || undefined,
        deckId: deck.id,
        templateId: isBuiltin ? '' : value,
        ...(isBuiltin ? { themeId: value.slice('theme:'.length) } : {}),
      })
      showToast({ id: 'slides-bind-ok', tone: 'success', text: '已切换主题模板并重新适配安全内容区' })
      await loadState(deck.id)
    } catch (e) {
      showToast({ id: 'slides-bind-err', tone: 'error', text: e?.message || '切换模板失败' })
    } finally {
      setBusyAction('')
    }
  }

  const handleSaveQuickEdit = async () => {
    if (!deck?.id || !activeSlide?.id) return
    setBusyAction('save-slide')
    try {
      const lines = draftBulletsText.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
      const patch = {
        id: activeSlide.id,
        title: draftTitle.trim() || activeSlide.title,
        notes: draftNotes,
      }
      if (Array.isArray(activeSlide.bullets) || lines.length > 1) {
        patch.bullets = lines
      } else {
        patch.body = draftBulletsText
      }
      await researchCall('slides', {
        action: 'upsert_slide',
        sessionId: sessionId || undefined,
        deckId: deck.id,
        expectedRevision: deck.deckRevision,
        slide: patch,
      })
      setEditingSlide(false)
      showToast({ id: 'slides-edit-ok', tone: 'success', text: '当前页修改已保存' })
      await loadState(deck.id)
    } catch (e) {
      showToast({ id: 'slides-edit-err', tone: 'error', text: e?.message || '保存修改失败' })
    } finally {
      setBusyAction('')
    }
  }

  const handleRunQa = async () => {
    if (!deck?.id) return
    setBusyAction('validate')
    try {
      const report = await researchCall('slides', {
        action: 'validate',
        sessionId: sessionId || undefined,
        deckId: deck.id,
      })
      showToast({
        id: 'slides-qa-res',
        tone: report.ok ? 'success' : 'warning',
        text: report.ok
          ? `学术与版式质检通过（警告 ${report.warnings?.length || 0} 项，预计讲述 ${report.metrics?.estimatedSpeakingMin || 0} 分钟）`
          : `发现 ${report.blockers?.length || 0} 项阻断问题，请查看详情修正`,
      })
      await loadState(deck.id)
    } catch (e) {
      showToast({ id: 'slides-qa-err', tone: 'error', text: e?.message || '执行质检失败' })
    } finally {
      setBusyAction('')
    }
  }

  const handleExport = async (format = 'pptx', saveToWorkspace = false) => {
    if (!deck?.id) return
    setBusyAction(`export-${format}`)
    try {
      const res = await researchCall('slides', {
        action: 'export',
        sessionId: sessionId || undefined,
        deckId: deck.id,
        format,
        saveToWorkspace,
      })
      if (saveToWorkspace && res.workspaceSavedPath) {
        showToast({ id: 'slides-exp-ws', tone: 'success', text: `已保存至工作区：${res.filename}` })
      } else if (res.downloadUrl && typeof document !== 'undefined') {
        const a = document.createElement('a')
        a.href = res.downloadUrl
        a.download = res.filename || `presentation.${format}`
        document.body.append(a)
        a.click()
        a.remove()
        showToast({ id: 'slides-exp-dl', tone: 'success', text: `已导出 ${res.filename}` })
      }
    } catch (e) {
      showToast({ id: 'slides-exp-err', tone: 'error', text: e?.message || `导出 ${format.toUpperCase()} 失败` })
    } finally {
      setBusyAction('')
    }
  }

  const handleCreateStarterDeck = async (themeId = 'academic-clean') => {
    setBusyAction('create-starter')
    try {
      const res = await researchCall('slides', {
        action: 'create_deck',
        sessionId: sessionId || undefined,
        title: '课题研究进展汇报',
        scenario: 'defense',
        themeId,
        templateId: state?.defaultTemplateId || '',
        slides: [
          {
            role: 'cover',
            layout: 'cover',
            title: '课题研究进展与答辩汇报',
            subtitle: '可在对话输入 /slides-sci 结合本地文献库与 plotfig 插图自动填充完整内容',
            meta: ['汇报人 · 课题组', new Date().toISOString().slice(0, 10)],
          },
          {
            role: 'ending',
            layout: 'conclusions-qa',
            title: '核心研究结论与后续工作计划',
            bullets: [
              '请使用 /slides-sci 导入课题论文与实验结果生成可溯源结论',
              '支持一键上传高校/重点实验室 .pptx/.potx 母版零损保留校徽与横幅',
              '公式本机离线编译为可双击编辑 OMML，导出原生 .pptx 与离线 .pdf',
            ],
            qaHeading: 'Q & A · 欢迎指正',
          },
        ],
      })
      await loadState(res.deckId)
    } catch (e) {
      showToast({ id: 'slides-create-err', tone: 'error', text: e?.message || '创建演示文稿失败' })
    } finally {
      setBusyAction('')
    }
  }

  const handleDeleteTemplate = async templateId => {
    setBusyAction('delete-tpl')
    try {
      await researchCall('slides', { action: 'delete_template', templateId })
      showToast({ id: 'slides-tpl-del', tone: 'info', text: '已移除该自定义模板' })
      await loadState(deck?.id || null)
    } catch (e) {
      showToast({ id: 'slides-tpl-del-err', tone: 'error', text: e?.message || '删除模板失败' })
    } finally {
      setBusyAction('')
    }
  }

  const insertSlashPrompt = (suffix = '') => {
    const prompt = `/slides-sci ${suffix || '请结合当前工作区论文与 plotfig 插图，为我制作一份 12 页学位论文答辩 PPT，并严格套用已上传的高校模板。'}`
    if (typeof focusComposerInput === 'function') {
      focusComposerInput(prompt)
    }
    showToast({ id: 'slides-prompt-fill', tone: 'info', text: '已将 /slides-sci 指令填入输入框' })
  }

  const activeSelectValue = deck?.templateId
    ? deck.templateId
    : `theme:${deck?.themeId || 'academic-clean'}`

  const qa = deck?.lastQa || null
  const aspectStyle = profile?.slideSize
    ? { aspectRatio: `${profile.slideSize.widthPx} / ${profile.slideSize.heightPx}` }
    : { aspectRatio: '16 / 9' }

  const onDropFile = e => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer?.files?.[0]
    if (file) void handleUploadTemplateFile(file)
  }

  return (
    <section
      className={`jds-sl-root${dragOver ? ' is-drag-over' : ''}`}
      aria-label="科研PPT工作台"
      onDragOver={e => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDropFile}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pptx,.potx"
        style={{ display: 'none' }}
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void handleUploadTemplateFile(f)
        }}
      />

      {/* 顶部工具栏：演示切换、高校模板选择/上传、导出原生 PPTX/PDF/HTML */}
      <header className="jds-sl-toolbar">
        <div className="jds-sl-toolbar-row">
          <div className="jds-sl-title-group">
            {state?.decks?.length > 1 ? (
              <select
                aria-label="选择演示文稿"
                className="jds-sl-select"
                value={deck?.id || ''}
                onChange={e => { void loadState(e.target.value) }}
              >
                {state.decks.map(d => (
                  <option key={d.id} value={d.id}>{d.title}（{d.slideCount} 页）</option>
                ))}
              </select>
            ) : (
              <strong className="jds-sl-deck-title">{deck?.title || '科研PPT'}</strong>
            )}
            {deck?.scenario && (
              <span className="jds-sl-pill">{SCENARIO_LABELS[deck.scenario] || deck.scenario}</span>
            )}
          </div>
          <div className="jds-sl-toolbar-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(busyAction)}
              onClick={() => fileInputRef.current?.click()}
              title="上传高校、重点实验室或赛事 .pptx / .potx 主题模板"
            >
              <UploadIcon />
              <span>{busyAction === 'upload-template' ? '解析中…' : '上传高校模板'}</span>
            </Button>
            {deck && (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={Boolean(busyAction)}
                  onClick={() => { void handleExport('pptx', false) }}
                  title="导出原生可编辑 .pptx（保留高校母版、OMML 公式与内嵌图表）"
                >
                  <DownloadIcon />
                  <span>{busyAction === 'export-pptx' ? '编译中…' : '导出 PPTX'}</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => { void handleExport('pdf', false) }}
                  title="本机离线导出多页 PDF"
                >
                  PDF
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => { void handleExport('pptx', true) }}
                  title="将原生 .pptx 直接保存到当前工作区 slides/ 目录"
                >
                  存至工作区
                </Button>
              </>
            )}
          </div>
        </div>

        {/* 模板与主题切换栏 */}
        <div className="jds-sl-toolbar-row jds-sl-template-row">
          <label className="jds-sl-inline-label" htmlFor="jds-sl-tpl-select">母版/主题</label>
          <select
            id="jds-sl-tpl-select"
            className="jds-sl-select jds-sl-grow"
            disabled={!deck || Boolean(busyAction)}
            value={activeSelectValue}
            onChange={e => { void handleSwitchTemplateOrTheme(e.target.value) }}
          >
            {templates.length > 0 && (
              <optgroup label="已导入高校 / 机构模板（无损保留母版）">
                {templates.map(t => (
                  <option key={t.templateId} value={t.templateId}>
                    {t.name} · {MODE_BADGE[t.mode] || t.mode} ({t.slideSize?.aspect || '16:9'})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="内置原创双语主题（零版权风险）">
              {builtinThemes.map(t => (
                <option key={t.id} value={`theme:${t.id}`}>
                  {t.name}（{t.nameEn}）
                </option>
              ))}
            </optgroup>
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowTemplatesDrawer(v => !v)}
          >
            模板库 ({templates.length})
          </Button>
        </div>
      </header>

      {/* 可折叠模板库抽屉 */}
      {showTemplatesDrawer && (
        <div className="jds-sl-tpl-drawer" role="region" aria-label="已导入高校模板管理">
          <div className="jds-sl-tpl-drawer-head">
            <strong>高校 / 机构模板库（拖入 .pptx / .potx 即可解析）</strong>
            <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>+ 导入模板</Button>
          </div>
          {templates.length === 0 ? (
            <p className="jds-muted">尚未上传高校或重点实验室模板。上传后将自动识别母版横幅、校徽、水印与安全内容区，全课题永久复用。</p>
          ) : (
            <ul className="jds-sl-tpl-list">
              {templates.map(t => (
                <li key={t.templateId} className="jds-sl-tpl-item">
                  <div className="jds-sl-tpl-info">
                    <span className="jds-sl-tpl-name">{t.name}</span>
                    <span className="jds-muted">
                      {MODE_BADGE[t.mode] || t.mode} · {t.slideSize?.aspect || '16:9'} · 版式 {t.layoutCount} 套
                    </span>
                  </div>
                  <div className="jds-sl-tpl-btns">
                    {deck && (
                      <Button size="sm" variant="outline" onClick={() => { void handleSwitchTemplateOrTheme(t.templateId) }}>
                        套用
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => { void handleDeleteTemplate(t.templateId) }}>
                      删除
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 主区域：空态 vs 胶片轨 + 预览舞台 */}
      {loading && !deck ? (
        <div className="jds-sl-loading" role="status">正在读取科研PPT…</div>
      ) : !deck ? (
        <div className="jds-sl-empty">
          <EmptyState
            title="离线制作高校与科研竞赛答辩 PPT"
            description="可直接拖入学校/重点实验室 .pptx 或 .potx 母版（零损保留校徽横幅与水印），或在对话中输入 /slides-sci 结合课题文献与 plotfig 插图生成原生可编辑演示文稿。"
            actions={(
              <div className="jds-actions">
                <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()}>
                  上传高校 .pptx/.potx 模板
                </Button>
                <Button variant="outline" size="sm" onClick={() => insertSlashPrompt()}>
                  填入 /slides-sci 指令
                </Button>
                <Button variant="outline" size="sm" onClick={() => { void handleCreateStarterDeck('academic-clean') }}>
                  新建演示草稿
                </Button>
              </div>
            )}
          />
          {builtinThemes.length > 0 && (
            <div className="jds-sl-theme-grid" aria-label="内置零版权风险原创主题">
              {builtinThemes.map(t => (
                <button
                  key={t.id}
                  type="button"
                  className="jds-sl-theme-swatch"
                  onClick={() => { void handleCreateStarterDeck(t.id) }}
                >
                  <span className="jds-sl-swatch-dot" style={{ backgroundColor: t.primaryHex }} />
                  <span className="jds-sl-swatch-text">
                    <strong>{t.name}</strong>
                    <span className="jds-muted">{t.nameEn}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="jds-sl-body">
          {/* 左侧/顶部页码胶片轨 */}
          <nav className="jds-sl-filmstrip" aria-label="幻灯片页码胶片轨">
            {slides.map((s, idx) => {
              const isSelected = idx === selectedSlideIdx
              const hasBlocker = qa?.blockers?.some(b => b.slideId === s.id)
              const hasWarning = !hasBlocker && qa?.warnings?.some(w => w.slideId === s.id)
              const thumbSvg = state?.slideSvgs?.[idx] || ''
              return (
                <button
                  key={s.id || idx}
                  type="button"
                  className={`jds-sl-thumb${isSelected ? ' is-selected' : ''}`}
                  onClick={() => setSelectedSlideIdx(idx)}
                  aria-current={isSelected ? 'page' : undefined}
                >
                  <div className="jds-sl-thumb-head">
                    <span className="jds-sl-num">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="jds-sl-role">{ROLE_LABELS[s.role] || '正文'}</span>
                    {(hasBlocker || hasWarning) && (
                      <span
                        className={`jds-sl-qa-dot ${hasBlocker ? 'is-err' : 'is-warn'}`}
                        title={hasBlocker ? '存在阻断项' : '存在提醒项'}
                      />
                    )}
                  </div>
                  <div className="jds-sl-thumb-frame" style={aspectStyle}>
                    {thumbSvg ? (
                      <div className="jds-sl-svg-host" dangerouslySetInnerHTML={{ __html: thumbSvg }} />
                    ) : (
                      <div className="jds-sl-thumb-fallback">{s.title || `第 ${idx + 1} 页`}</div>
                    )}
                  </div>
                  <span className="jds-sl-thumb-title">{s.title || `第 ${idx + 1} 页`}</span>
                </button>
              )
            })}
          </nav>

          {/* 中央预览舞台 + 快速微调 + 提词计时 */}
          <div className="jds-sl-stage-col">
            <div className="jds-sl-stage-controls">
              <span className="jds-sl-counter">
                第 {selectedSlideIdx + 1} / {slides.length} 页
                {profile?.mode ? ` · ${MODE_BADGE[profile.mode] || profile.mode}` : ''}
              </span>
              <div className="jds-sl-stage-btns">
                <Button
                  size="sm"
                  variant={showSafeRect ? 'primary' : 'outline'}
                  onClick={() => setShowSafeRect(v => !v)}
                  title="显示高校模板安全内容区（绿色虚线框）"
                >
                  安全区
                </Button>
                <Button
                  size="sm"
                  variant={editingSlide ? 'primary' : 'outline'}
                  onClick={() => setEditingSlide(v => !v)}
                >
                  <EditIcon />
                  <span>微调文字</span>
                </Button>
                <Button
                  size="sm"
                  variant={showNotes ? 'primary' : 'outline'}
                  onClick={() => setShowNotes(v => !v)}
                >
                  <NotesIcon />
                  <span>提词计时</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => { void handleExport('html', false) }}
                  title="导出单文件离线 HTML 演讲台"
                >
                  HTML 演讲台
                </Button>
              </div>
            </div>

            <div className="jds-sl-stage-wrap">
              <div
                className="jds-sl-stage-canvas"
                style={aspectStyle}
                onDoubleClick={() => setEditingSlide(true)}
                title="双击可快速修改当前页标题、要点与备注"
              >
                {currentSvg && (
                  <div className="jds-sl-svg-host" dangerouslySetInnerHTML={{ __html: currentSvg }} />
                )}
              </div>
            </div>

            {/* 行内快捷改字区 */}
            {editingSlide && activeSlide && (
              <div className="jds-sl-editor" role="region" aria-label="当前页快速微调">
                <label className="jds-sl-field">
                  <span>行动标题</span>
                  <Input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} />
                </label>
                <label className="jds-sl-field">
                  <span>要点 / 正文（每行一条）</span>
                  <textarea
                    className="jds-sl-textarea"
                    rows={4}
                    value={draftBulletsText}
                    onChange={e => setDraftBulletsText(e.target.value)}
                  />
                </label>
                <label className="jds-sl-field">
                  <span>演讲者备注</span>
                  <textarea
                    className="jds-sl-textarea"
                    rows={3}
                    value={draftNotes}
                    onChange={e => setDraftNotes(e.target.value)}
                  />
                </label>
                <div className="jds-actions">
                  <Button size="sm" variant="primary" disabled={busyAction === 'save-slide'} onClick={() => { void handleSaveQuickEdit() }}>
                    {busyAction === 'save-slide' ? '保存中…' : '保存当前页'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditingSlide(false)}>取消</Button>
                </div>
              </div>
            )}

            {/* 演讲者提词与计时视图 + 可点击文献溯源 */}
            {showNotes && activeSlide && (
              <div className="jds-sl-notes-pane" role="region" aria-label="演讲者提词与计时">
                <div className="jds-sl-notes-head">
                  <strong>演讲提词（本页约 {activeSlideSec || 25} 秒 · 全场 {formatClock(totalSpeakingSec)} / {deck.durationMin || 15} 分钟）</strong>
                  <div className="jds-sl-timer-group">
                    <span className="jds-sl-timer-val">{formatClock(elapsedSec)}</span>
                    <Button size="sm" variant="outline" onClick={() => setTimerRunning(r => !r)}>
                      {timerRunning ? '暂停' : '计时'}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => { setTimerRunning(false); setElapsedSec(0) }}>
                      重置
                    </Button>
                  </div>
                </div>
                <p className="jds-sl-notes-body">{activeSlide.notes || '本页暂无演讲备注，可点击「微调文字」补充或让 /slides-sci 自动撰写提词稿。'}</p>
                {Array.isArray(activeSlide.citations) && activeSlide.citations.length > 0 && (
                  <div className="jds-sl-cites">
                    <span className="jds-muted">证据溯源：</span>
                    {activeSlide.citations.map((c, ci) => (
                      <button
                        key={ci}
                        type="button"
                        className="jds-sl-cite-chip"
                        onClick={() => {
                          if (c.paperId && onOpenPaperReader) {
                            onOpenPaperReader('auto', c.paperId, null, c.title || c.label || '', c.page || 1, {
                              blockId: c.blockId || '',
                              quote: c.quote || '',
                            })
                          }
                        }}
                      >
                        {c.label || c.title || c.paperId}{c.page ? ` p.${c.page}` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 底部 QA 状态与快捷微调指令条 */}
      <footer className="jds-sl-footer">
        <div className="jds-sl-footer-status">
          <CheckShieldIcon />
          {qa ? (
            <span>
              {qa.ok ? '学术与版式质检通过' : (qa.needsHuman ? '已达 3 轮熔断，请人工微调' : `阻断 ${qa.blockers?.length || 0} 项`)}
              {qa.warnings?.length ? ` · 提醒 ${qa.warnings.length} 项` : ''}
            </span>
          ) : (
            <span className="jds-muted">离线零依赖 · 支持 PowerPoint / WPS 原生双击编辑</span>
          )}
        </div>
        <div className="jds-sl-footer-actions">
          {deck && (
            <Button size="sm" variant="outline" disabled={busyAction === 'validate'} onClick={() => { void handleRunQa() }}>
              {busyAction === 'validate' ? '质检中…' : '运行 QA 质检'}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => insertSlashPrompt(activeSlide ? `请帮我优化第 ${selectedSlideIdx + 1} 页「${activeSlide.title || ''}」的排版与数据图表：` : '')}
          >
            /slides-sci 微调
          </Button>
        </div>
      </footer>
    </section>
  )
}
