// 攻玉科研胶囊 Toast 状态与动作按钮组协议层（零外部运行时依赖）：
// 上游接收各面板与工具视图的 showToast / toast.* 调用；下游驱动挂载于 shell.overlay 的 ToastViewport 渲染圆角胶囊。
// 遵循开放边界原则：规范化提取提示文案、语义色调、生命周期与可配置按钮组，忽略未知附加字段。

export const DEFAULT_TOAST_DURATION_MS = 3600
export const ACTION_TOAST_DURATION_MS = 5200
export const ERROR_TOAST_DURATION_MS = 5600
export const TOAST_EXIT_MS = 180
export const MAX_VISIBLE_TOASTS = 3

const VALID_TONES = new Set(['success', 'info', 'warning', 'error'])
const VALID_VARIANTS = new Set(['primary', 'accent', 'subtle', 'ghost', 'danger'])

let nextToastSeq = 1
let toastItems = []
const toastListeners = new Set()
const pendingRemovals = new Map()

function emitToastChange() {
  const snapshot = toastItems.slice()
  for (const listener of toastListeners) {
    try {
      listener(snapshot)
    } catch {
      // 单个订阅异常不影响其余挂载视图
    }
  }
}

export function subscribeToasts(listener) {
  if (typeof listener !== 'function') return () => {}
  toastListeners.add(listener)
  return () => {
    toastListeners.delete(listener)
  }
}

export function getToastSnapshot() {
  return toastItems.slice()
}

function resolveDefaultDuration(tone, hasActions) {
  if (tone === 'error' || tone === 'warning') return ERROR_TOAST_DURATION_MS
  if (hasActions) return ACTION_TOAST_DURATION_MS
  return DEFAULT_TOAST_DURATION_MS
}

export function normalizeToastAction(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null
  const kind = raw.kind === 'navigate' || raw.kind === 'dismiss' ? raw.kind : 'custom'
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  if (!label && !raw.icon) return null
  const rawVariant = typeof raw.variant === 'string' && VALID_VARIANTS.has(raw.variant)
    ? raw.variant
    : (kind === 'navigate' ? 'primary' : kind === 'dismiss' ? 'ghost' : 'subtle')
  const variant = rawVariant === 'accent' ? 'primary' : rawVariant
  return {
    id: raw.id ? String(raw.id) : `act-${index}-${label || kind}`,
    kind,
    label,
    ariaLabel: typeof raw.ariaLabel === 'string' && raw.ariaLabel.trim() ? raw.ariaLabel.trim() : undefined,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined,
    icon: raw.icon ?? null,
    trailingIcon: raw.trailingIcon ?? (kind === 'navigate' ? 'arrow' : null),
    variant,
    dismissOnClick: raw.dismissOnClick !== false,
    onClick: typeof raw.onClick === 'function' ? raw.onClick : null,
  }
}

export function normalizeToastInput(input, fallbackTone = 'success') {
  if (typeof input === 'string') {
    const text = input.trim()
    if (!text) return null
    const safeTone = VALID_TONES.has(fallbackTone) ? fallbackTone : 'success'
    return {
      dedupeKey: '',
      text,
      tone: safeTone,
      icon: null,
      actions: [],
      dismissible: true,
      persistent: false,
      duration: resolveDefaultDuration(safeTone, false),
      anchor: null,
      onClose: null,
    }
  }
  if (!input || typeof input !== 'object') return null
  const rawText = typeof input.text === 'string'
    ? input.text
    : typeof input.message === 'string'
      ? input.message
      : ''
  const text = rawText.trim()
  if (!text) return null

  const inferredTone = input.isError
    ? 'error'
    : (typeof input.tone === 'string' && VALID_TONES.has(input.tone) ? input.tone : fallbackTone)
  const tone = VALID_TONES.has(inferredTone) ? inferredTone : 'success'
  const actions = Array.isArray(input.actions)
    ? input.actions.map((item, i) => normalizeToastAction(item, i)).filter(Boolean)
    : []

  const rawDuration = input.duration ?? input.holdMs
  const persistent = Boolean(input.persistent) || rawDuration === 0 || rawDuration === Infinity
  const duration = persistent
    ? 0
    : (typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.max(800, Math.round(rawDuration))
        : resolveDefaultDuration(tone, actions.length > 0))

  const hasExplicitDismissAction = actions.some(
    a => a.kind === 'dismiss' || (!a.onClick && /^(关闭|取消|知道了)$/.test(a.label)),
  )
  const dismissible = input.dismissible === undefined ? !hasExplicitDismissAction : Boolean(input.dismissible)

  return {
    dedupeKey: input.id ? String(input.id) : '',
    text,
    tone,
    icon: input.icon ?? null,
    actions,
    dismissible,
    persistent,
    duration,
    anchor: input.anchor ?? null,
    onClose: typeof input.onClose === 'function' ? input.onClose : null,
  }
}

function removeToastImmediately(id) {
  const timer = pendingRemovals.get(id)
  if (timer) {
    clearTimeout(timer)
    pendingRemovals.delete(id)
  }
  const target = toastItems.find(item => item.id === id)
  if (!target) return
  toastItems = toastItems.filter(item => item.id !== id)
  emitToastChange()
  try {
    target.onClose?.()
  } catch {
    // 忽略关闭回调异常
  }
}

function scheduleFinalRemove(id) {
  if (pendingRemovals.has(id)) return
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  if (reduced || TOAST_EXIT_MS <= 0) {
    removeToastImmediately(id)
    return
  }
  const timer = setTimeout(() => {
    pendingRemovals.delete(id)
    removeToastImmediately(id)
  }, TOAST_EXIT_MS)
  pendingRemovals.set(id, timer)
}

/**
 * 触发一条具有寿命的胶囊 Toast。相同 id（或当前仍展示的完全相同文案与语义）将原位刷新寿命而不重复堆叠。
 */
export function showToast(input, fallbackTone = 'success') {
  const normalized = normalizeToastInput(input, fallbackTone)
  if (!normalized) return null

  const seq = nextToastSeq++
  const now = Date.now()
  const existingIdx = toastItems.findIndex(item =>
    !item.leaving && (
      (normalized.dedupeKey && item.dedupeKey === normalized.dedupeKey)
      || (!normalized.dedupeKey && !item.dedupeKey && item.text === normalized.text && item.tone === normalized.tone)
    ),
  )

  let toastId
  if (existingIdx !== -1) {
    const prev = toastItems[existingIdx]
    toastId = prev.id
    const updated = {
      ...prev,
      ...normalized,
      id: toastId,
      seq,
      createdAt: now,
      leaving: false,
    }
    toastItems = [
      ...toastItems.slice(0, existingIdx),
      ...toastItems.slice(existingIdx + 1),
      updated,
    ]
  } else {
    toastId = normalized.dedupeKey || `jds-toast-${seq}`
    const created = {
      ...normalized,
      id: toastId,
      seq,
      createdAt: now,
      leaving: false,
    }
    const nextList = [...toastItems, created]
    const activeVisible = nextList.filter(item => !item.leaving)
    if (activeVisible.length > MAX_VISIBLE_TOASTS) {
      const evictCandidate = nextList.find(item => !item.leaving && !item.persistent) || nextList.find(item => !item.leaving)
      if (evictCandidate && evictCandidate.id !== toastId) {
        evictCandidate.leaving = true
        scheduleFinalRemove(evictCandidate.id)
      }
    }
    toastItems = nextList
  }

  emitToastChange()
  return toastId
}

export function dismissToast(id, options = {}) {
  if (!id) return
  const target = toastItems.find(item => item.id === id)
  if (!target) return
  if (options.immediate) {
    removeToastImmediately(id)
    return
  }
  if (target.leaving) return
  toastItems = toastItems.map(item => (item.id === id ? { ...item, leaving: true } : item))
  emitToastChange()
  scheduleFinalRemove(id)
}

export function clearToasts() {
  for (const timer of pendingRemovals.values()) clearTimeout(timer)
  pendingRemovals.clear()
  if (!toastItems.length) return
  toastItems = []
  emitToastChange()
}

export const toast = {
  show: (input) => showToast(input, 'success'),
  success: (input) => showToast(input, 'success'),
  info: (input) => showToast(input, 'info'),
  warning: (input) => showToast(input, 'warning'),
  error: (input) => showToast(input, 'error'),
  dismiss: dismissToast,
  clear: clearToasts,
}

/** 构建语义化「前往 / 跳转」胶囊动作按钮（默认附带玉绿主强调样式与右上前进箭头图标）。 */
export function createNavigateAction(label = '前往', onClick, extra = {}) {
  return {
    kind: 'navigate',
    label,
    variant: 'primary',
    ...extra,
    onClick,
  }
}

/** 构建显式文字型「关闭」胶囊动作按钮。 */
export function createDismissAction(label = '关闭', extra = {}) {
  return {
    kind: 'dismiss',
    label,
    variant: 'ghost',
    ...extra,
  }
}

/** 将焦点平滑移入当前可见的 DeepSeek 对话输入框，供引用入框后的「前往输入」动作调用。 */
export function focusComposerInput() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return false
  const candidates = Array.from(document.querySelectorAll('[data-composer-input="true"], [data-composer-card] [contenteditable="true"], [data-composer-card] textarea'))
  const visible = candidates.filter(el => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  })
  const target = visible.at(-1) || candidates.at(-1)
  if (!target || typeof target.focus !== 'function') return false
  target.scrollIntoView?.({ block: 'nearest' })
  target.focus()
  return true
}
