// 对话与全局 Markdown 证据溯源交互控制器（对标 Zotero 插件 chat-evidence-ui）：
// 1. 事件委托拦截所有 a[href^="jadense-cite:"] 引用胶囊，零侵入兼容 DSH 流式与落定消息；
// 2. 鼠标悬停或键盘聚焦时按需向 Host 解析本机权威文献、页码与原文段落，在 document.body 挂载防裁切预览卡片；
// 3. 点击引用胶囊或预览卡片动作按钮，自动唤起右侧保活学术阅读器、滚动至对应文献精确页码与段落矩形并点亮聚光框；
// 4. 完整管理 Escape、滚动位移、外部点击、窗口失焦与文献库更新缓存失效生命周期。
import { CITATION_PROTOCOL, parseCitationUrl } from './citation-protocol.js'
import { LIBRARY_CHANGED_EVENT } from './paper-detail.jsx'

function createDom(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag)
  if (className) el.className = className
  if (text) el.textContent = text
  return el
}

function withinNode(container, target) {
  return Boolean(container && target && typeof target === 'object' && 'nodeType' in target && container.contains(target))
}

export function installCitationInteractions({ researchCall, getSessionId, onOpenPaperReader }) {
  if (
    typeof document === 'undefined'
    || typeof window === 'undefined'
    || typeof document.addEventListener !== 'function'
  ) {
    return () => {}
  }

  const cache = new Map()
  let activeAnchor = null
  let activeCard = null
  let dismissTimer = null
  let anchorStartRect = null
  let requestSeq = 0

  const clearCache = () => cache.clear()
  window.addEventListener(LIBRARY_CHANGED_EVENT, clearCache)

  function resolveCached(parsed) {
    const sessionId = getSessionId?.() || ''
    const cacheKey = JSON.stringify([
      sessionId,
      parsed.scope,
      parsed.paperId,
      parsed.blockId,
      parsed.annotationId,
      parsed.page,
      parsed.quoteHint,
    ])
    if (cache.has(cacheKey)) return cache.get(cacheKey)
    const promise = researchCall('papers', {
      action: 'resolveCitation',
      sessionId: sessionId || undefined,
      scope: parsed.scope || 'auto',
      paperId: parsed.paperId,
      blockId: parsed.blockId,
      annotationId: parsed.annotationId,
      page: parsed.page,
      quoteHint: parsed.quoteHint,
    }).catch(err => ({
      found: false,
      message: err?.message || '无法解析本地文献引用。',
    }))
    if (cache.size > 160) {
      const oldest = cache.keys().next().value
      cache.delete(oldest)
    }
    cache.set(cacheKey, promise)
    return promise
  }

  function closeCard() {
    window.clearTimeout(dismissTimer)
    dismissTimer = null
    if (activeAnchor) {
      activeAnchor.removeAttribute('aria-describedby')
      activeAnchor.removeAttribute('data-cite-active')
    }
    activeAnchor = null
    anchorStartRect = null
    if (activeCard) {
      activeCard.remove()
      activeCard = null
    }
    window.removeEventListener('scroll', handleScroll, true)
    window.removeEventListener('resize', closeCard)
    window.removeEventListener('blur', closeCard)
    window.removeEventListener('keydown', handleEscape, true)
    document.removeEventListener('pointerdown', handleOutsidePointer, true)
  }

  function scheduleClose() {
    window.clearTimeout(dismissTimer)
    dismissTimer = window.setTimeout(closeCard, 180)
  }

  function handleEscape(e) {
    if (e.key === 'Escape' && activeCard) {
      e.preventDefault()
      closeCard()
    }
  }

  function handleOutsidePointer(e) {
    if (!withinNode(activeCard, e.target) && !withinNode(activeAnchor, e.target)) {
      closeCard()
    }
  }

  function handleScroll(e) {
    if (withinNode(activeCard, e.target)) return
    if (!activeAnchor || !anchorStartRect) {
      closeCard()
      return
    }
    const nowRect = activeAnchor.getBoundingClientRect()
    if (Math.abs(nowRect.top - anchorStartRect.top) > 3 || Math.abs(nowRect.left - anchorStartRect.left) > 3) {
      closeCard()
    }
  }

  function positionCard(anchor, card) {
    const vw = window.innerWidth
    const vh = window.innerHeight
    card.style.maxWidth = `${Math.max(220, Math.min(368, vw - 24))}px`
    const aRect = anchor.getBoundingClientRect()
    const cRect = card.getBoundingClientRect()
    anchorStartRect = { top: aRect.top, left: aRect.left }

    const left = Math.max(12, Math.min(aRect.left, vw - cRect.width - 12))
    const preferAbove = aRect.top > cRect.height + 18 || vh - aRect.bottom < cRect.height + 18
    const top = preferAbove
      ? Math.max(12, aRect.top - cRect.height - 8)
      : Math.min(vh - cRect.height - 12, aRect.bottom + 8)

    card.style.left = `${Math.round(left)}px`
    card.style.top = `${Math.round(top)}px`
  }

  async function jumpFromAnchor(anchor, parsed) {
    anchor.setAttribute('data-cite-busy', 'true')
    try {
      const resolved = await resolveCached(parsed)
      closeCard()
      if (!resolved?.found || !resolved.paper?.id) {
        // 未命中本地条目时在原位短暂提示，不阻断页面交互
        showPreview(anchor, parsed, true)
        return
      }
      await onOpenPaperReader?.(
        resolved.scope || 'auto',
        resolved.paper.id,
        resolved.projectPath || null,
        resolved.paper.title || '',
        resolved.page || parsed.page || 1,
        {
          rects: resolved.rects || [],
          quote: resolved.quote || parsed.quoteHint || '',
          blockId: resolved.blockId || parsed.blockId || '',
          annotationId: resolved.annotationId || parsed.annotationId || '',
        },
      )
    } finally {
      anchor.removeAttribute('data-cite-busy')
    }
  }

  async function showPreview(anchor, parsed, forceReload = false) {
    window.clearTimeout(dismissTimer)
    dismissTimer = null
    if (activeAnchor === anchor && activeCard && !forceReload) return

    closeCard()
    const mySeq = ++requestSeq
    activeAnchor = anchor
    anchor.setAttribute('data-cite-active', 'true')

    const resolved = await resolveCached(parsed)
    if (mySeq !== requestSeq || !anchor.isConnected) return

    const card = createDom(document, 'aside', 'jds-cite-preview')
    const cardId = `jds-cite-preview-${Math.random().toString(36).slice(2, 9)}`
    card.id = cardId
    card.setAttribute('role', 'tooltip')
    anchor.setAttribute('aria-describedby', cardId)

    card.addEventListener('mouseenter', () => {
      window.clearTimeout(dismissTimer)
      dismissTimer = null
    })
    card.addEventListener('mouseleave', scheduleClose)

    if (!resolved?.found) {
      const head = createDom(document, 'div', 'jds-cite-preview-head')
      head.append(createDom(document, 'span', 'jds-cite-preview-badge is-warn', '本地来源不可用'))
      card.append(
        head,
        createDom(document, 'p', 'jds-cite-preview-empty', resolved?.message || '未在本地文献库中找到该引用对应的论文。'),
      )
    } else {
      const head = createDom(document, 'div', 'jds-cite-preview-head')
      const precisionLabel = resolved.rects?.length
        ? (resolved.matchKind === 'annotation' ? '批注精确定位' : '原文段落定位')
        : '页码定位'
      head.append(
        createDom(document, 'span', 'jds-cite-preview-badge', `证据溯源 · 第 ${resolved.page} 页`),
        createDom(document, 'span', 'jds-cite-preview-precision', precisionLabel),
      )

      const titleEl = createDom(document, 'strong', 'jds-cite-preview-title', resolved.paper.title || '未命名文献')
      const authors = Array.isArray(resolved.paper.authors) && resolved.paper.authors.length > 0
        ? (resolved.paper.authors.length > 3
            ? `${resolved.paper.authors.slice(0, 3).join(', ')} et al.`
            : resolved.paper.authors.join(', '))
        : ''
      const metaText = [authors, resolved.paper.year, resolved.paper.venue].filter(Boolean).join(' · ')

      card.append(head, titleEl)
      if (metaText) {
        card.append(createDom(document, 'div', 'jds-cite-preview-meta', metaText))
      }
      if (resolved.quote) {
        const cleanExcerpt = resolved.quote.length > 260
          ? `${resolved.quote.slice(0, 260).trimEnd()}…`
          : resolved.quote
        card.append(createDom(document, 'blockquote', 'jds-cite-preview-quote', cleanExcerpt))
      }
      if (resolved.comment) {
        card.append(createDom(document, 'p', 'jds-cite-preview-comment', `批注：${resolved.comment}`))
      }

      const footBtn = createDom(
        document,
        'button',
        'jds-cite-preview-jump',
        resolved.paper.canReadPdf
          ? (resolved.rects?.length ? '点击前往 PDF 原文段落 →' : `点击打开 PDF 第 ${resolved.page} 页 →`)
          : '查看文献题录详情 →',
      )
      footBtn.type = 'button'
      footBtn.addEventListener('click', e => {
        e.preventDefault()
        e.stopPropagation()
        void jumpFromAnchor(anchor, parsed)
      })
      card.append(footBtn)
    }

    document.body.appendChild(card)
    activeCard = card
    positionCard(anchor, card)

    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', closeCard)
    window.addEventListener('blur', closeCard)
    window.addEventListener('keydown', handleEscape, true)
    document.addEventListener('pointerdown', handleOutsidePointer, true)
  }

  function findCitationAnchor(target) {
    if (!target || typeof target.closest !== 'function') return null
    const link = target.closest('a[href]')
    if (!link) return null
    const href = link.getAttribute('href') || ''
    if (!href.toLowerCase().startsWith(CITATION_PROTOCOL)) return null
    return link
  }

  function onMouseOver(e) {
    const link = findCitationAnchor(e.target)
    if (!link) return
    const parsed = parseCitationUrl(link.getAttribute('href') || '')
    if (!parsed) return
    void showPreview(link, parsed)
  }

  function onMouseOut(e) {
    const link = findCitationAnchor(e.target)
    if (!link) return
    if (withinNode(link, e.relatedTarget) || withinNode(activeCard, e.relatedTarget)) return
    scheduleClose()
  }

  function onFocusIn(e) {
    const link = findCitationAnchor(e.target)
    if (!link) return
    const parsed = parseCitationUrl(link.getAttribute('href') || '')
    if (!parsed) return
    void showPreview(link, parsed)
  }

  function onFocusOut(e) {
    const link = findCitationAnchor(e.target)
    if (!link) return
    if (withinNode(activeCard, e.relatedTarget)) return
    scheduleClose()
  }

  function onClick(e) {
    const link = findCitationAnchor(e.target)
    if (!link) return
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const parsed = parseCitationUrl(link.getAttribute('href') || '')
    if (!parsed) return
    e.preventDefault()
    e.stopPropagation()
    void jumpFromAnchor(link, parsed)
  }

  document.addEventListener('mouseover', onMouseOver)
  document.addEventListener('mouseout', onMouseOut)
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('focusout', onFocusOut)
  document.addEventListener('click', onClick, true)

  return () => {
    closeCard()
    window.removeEventListener(LIBRARY_CHANGED_EVENT, clearCache)
    document.removeEventListener('mouseover', onMouseOver)
    document.removeEventListener('mouseout', onMouseOut)
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', onFocusOut)
    document.removeEventListener('click', onClick, true)
  }
}
