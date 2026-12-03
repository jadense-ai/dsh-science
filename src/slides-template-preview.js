// 模板底图重建（Backdrop SVG）、Deck IR 统一版式布局求解器与整页矢量 SVG 合成器。
// 离屏预览与 PowerPoint 导出共用页面选择和布局。

import { escapeXml, renderFillAttr, renderSourceLayerText } from './slides-svg.js'
export { renderFillAttr } from './slides-svg.js'
import { getSlideDefaults, normalizeHex, resolveLayoutSlots, SLIDES_LAYOUT_REGISTRY } from './slides-theme.js'
import { PT_TO_PX, resolveSlideFonts, wrapTextKinsoku } from './slides-typography.js'

const DEFAULT_LAYOUT_BY_ROLE = {
  cover: 'cover',
  section: 'section-divider',
  ending: 'conclusions-qa',
  appendix: 'appendix-backup',
  content: 'bullets-visual',
}

/** 根据幻灯片角色（cover/section/ending/content/appendix）取出模板对应的角色版式配置 */
export function resolveRoleLayout(profile, role = 'content') {
  const rl = profile?.roleLayouts || {}
  return rl[role] || rl.content || rl.cover || {
    role: 'content',
    bg: { kind: 'solid', color: '#FFFFFF', alpha: 1 },
    chrome: [],
    titlePlaceholder: {
      phType: 'title', phIdx: '0',
      box: { x: 56, y: 34, w: 1168, h: 64 },
      fontSizePt: 26, color: '#15202B', align: 'left', bold: true,
    },
    safeRect: { x: 56, y: 118, w: 1168, h: 554 },
    footerGuards: [],
    watermarkRegions: [],
  }
}

export function resolveSlideRole(slide) {
  return slide?.role || SLIDES_LAYOUT_REGISTRY[slide?.layout]?.role || 'content'
}

/** 模板页码取 PowerPoint 实际播放顺序；原生版式路径单独寻址，不能代入使用它的样页。 */
export function resolveTemplateSource(profile, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source) ||
      Object.hasOwn(source, 'slideIndex') === Object.hasOwn(source, 'layoutPath')) {
    throw new Error('templateSource 必须指定 slideIndex 或 layoutPath 中的一项。')
  }
  if (Object.hasOwn(source, 'layoutPath')) {
    const layout = profile?.nativeLayouts?.find(item => item.layoutPath === source.layoutPath)
    if (!layout || typeof source.layoutPath !== 'string' || !source.layoutPath) {
      throw new Error(`模板中找不到原生版式 layoutPath：${source.layoutPath}`)
    }
    return layout
  }
  if (!Number.isSafeInteger(source.slideIndex) || source.slideIndex < 1) {
    throw new Error('templateSource.slideIndex 必须是从 1 开始的原稿页码。')
  }
  const sample = profile?.sampleSlides?.find(page => page.slideIndex === source.slideIndex)
  const layout = sample && profile.roleLayoutVariants?.[sample.inferredRole]?.find(item => item.sampleSlidePath === sample.path)
  if (!layout) throw new Error(`模板中找不到原稿第 ${source.slideIndex} 页。`)
  const inheritedChrome = sample.hideMasterShapes ? [] : profile.nativeLayouts?.find(item => item.layoutPath === sample.layoutPath)?.chrome || []
  return { ...layout, cloneSample: true, textSlots: sample.textSlots, sourceLayers: sample.sourceLayers, inheritedChrome }
}

export function resolveSlideTemplateLayout(deck, slide, profile) {
  const keeps = slide?.keepShapeIds
  if (keeps != null && (!Array.isArray(keeps) || !slide?.templateSource?.slideIndex)) {
    throw new Error('keepShapeIds 必须是通过 templateSource.slideIndex 所选原稿页的顶层对象 ID 数组。')
  }
  if (slide?.templateSource == null && !deck?.templateId && slide?.slotFills != null &&
      (typeof slide.slotFills !== 'object' || Array.isArray(slide.slotFills) || Object.keys(slide.slotFills).length)) {
    throw new Error('slotFills 需要通过 templateSource.slideIndex 选择原稿页。')
  }
  if (slide?.templateSource != null) {
    const selected = resolveTemplateSource(profile, slide.templateSource)
    const fills = slide.slotFills ?? {}
    if (typeof fills !== 'object' || Array.isArray(fills)) throw new Error('slotFills 必须是 shapeId 到文本的映射。')
    const ids = Object.keys(fills)
    if (ids.length && !selected.sampleSlidePath) throw new Error('slotFills 需要通过 templateSource.slideIndex 选择原稿页。')
    const filledSlots = (selected.textSlots || []).filter(slot => Object.hasOwn(fills, slot.shapeId))
    if (filledSlots.length !== ids.length) throw new Error('slotFills 含有所选原稿页中不可填写的 shapeId。')
    if (ids.some(id => typeof fills[id] !== 'string')) throw new Error('slotFills 中的值必须是文本。')
    if (keeps == null && (!ids.length || !selected.sourceLayers)) return { ...selected, filledSlots }
    const layers = selected.sourceLayers || []
    const availableIds = new Set(layers.map(layer => layer.shapeId))
    for (const id of keeps || []) {
      if (!((typeof id === 'string' && /^\d+$/.test(id)) || Number.isSafeInteger(id)) || !availableIds.has(String(id))) {
        throw new Error('keepShapeIds 含有所选原稿页中不存在的顶层 shapeId。')
      }
    }
    const sampleChromeShapeIds = keeps == null ? selected.sampleChromeShapeIds : keeps.map(String)
    const retained = new Set([...sampleChromeShapeIds, ...ids])
    return { ...selected, filledSlots, chrome: selected.inheritedChrome, sampleChromeShapeIds,
      keptSourceLayers: layers.filter(layer => retained.has(layer.shapeId)),
    }
  }
  const role = resolveSlideRole(slide)
  if (deck?.sourceId) {
    // A source-backed draft stays plain until the model chooses an actual page or layout.
    const { fonts, palette } = getSlideDefaults(deck.brandHex)
    const { widthPx = 1280, heightPx = 720 } = profile?.slideSize || {}
    return {
      role, bg: { kind: 'solid', color: palette.surface }, chrome: [],
      theme: { fonts, derivedPalette: palette },
      safeRect: { x: 56, y: 118, w: widthPx - 112, h: heightPx - 166 },
    }
  }
  const variants = profile?.roleLayoutVariants
  // 没有专用附录版式时，附录按正文页的出现次序继续使用正文版式。
  const variantRole = r => r === 'appendix' && !variants?.appendix?.length ? 'content' : r
  const key = variantRole(role)
  const candidates = variants?.[key]
  if (!candidates?.length) return resolveRoleLayout(profile, key)
  if (candidates.length === 1) return candidates[0]

  let occurrence = 0
  for (const page of deck?.slides || []) {
    if (page === slide || (slide?.id && page?.id === slide.id)) return candidates[occurrence % candidates.length]
    if (variantRole(resolveSlideRole(page)) === key) occurrence++
  }
  return candidates[0]
}

export function resolveDeckPalette(deck, profile, roleLayout) {
  const palette = roleLayout?.theme?.derivedPalette || profile?.theme?.derivedPalette
  if (palette) return palette
  return getSlideDefaults(deck?.brandHex || null).palette
}

/**
 * 将高阶结构化 Slide（含 layout + bullets/table/chart/formula/image/kpis/steps/columns）
 * 与显式 elements 统一求解为严格位于 Safe Content Rect 内的标准图元坐标集合，
 * 供 SVG 预览与原生 .pptx 编译器共用，杜绝预览与导出坐标漂移。
 */
export function resolveSlideRenderModel(deck, slide, profile) {
  const slideSize = profile?.slideSize || { cx: 12192000, cy: 6858000, widthPx: 1280, heightPx: 720, aspect: '16:9' }
  const role = resolveSlideRole(slide)
  // 旧版 upsert 可能给章节页写入正文版式，章节标题仍需要 section-divider 的槽位。
  const layoutId = role === 'section' ? 'section-divider' : (slide?.layout || DEFAULT_LAYOUT_BY_ROLE[role] || 'bullets-visual')
  const roleLayout = resolveSlideTemplateLayout(deck, slide, profile)
  const palette = resolveDeckPalette(deck, profile, roleLayout)
  const fonts = roleLayout.theme?.fonts || profile?.theme?.fonts || {}
  const safeRect = roleLayout.safeRect || { x: 56, y: 118, w: slideSize.widthPx - 112, h: slideSize.heightPx - 166 }
  const { slots } = resolveLayoutSlots(layoutId, safeRect)

  // 原生封面与节标题也按母版占位符定位。显式编排的封面/章节仍由 elements 自行绘制。
  const hasExplicit = Array.isArray(slide?.elements) && slide.elements.length > 0
  const hasSlotContent = Boolean(roleLayout.filledSlots?.length)
  const tplTitle = roleLayout.titlePlaceholder
  const nativeLayout = profile?.mode === 'layout-native' || roleLayout.cloneSample === false
  const intro = role === 'cover' || role === 'section'
  const titleBlock = hasSlotContent || (intro && (hasExplicit || !nativeLayout || !tplTitle?.box))
    ? null
    : {
        text: String(slide?.title || (role === 'cover' ? deck?.title || '科研汇报演示文稿' : '')).trim(),
        box: tplTitle?.box || { x: safeRect.x, y: Math.max(24, safeRect.y - 76), w: safeRect.w, h: 58 },
        fontSizePt: tplTitle?.fontSizePt || 26,
        color: tplTitle?.color || palette.accentDark,
        align: tplTitle?.align || 'left',
        valign: tplTitle?.valign || 'top',
        bold: tplTitle?.bold !== false,
        fontLatin: tplTitle?.fontLatin || fonts.majorLatin,
        fontEa: tplTitle?.fontEa || fonts.majorEa,
        phType: tplTitle?.phType || 'title',
        phIdx: tplTitle?.phIdx ?? '0',
        useNativePlaceholder: Boolean(tplTitle && nativeLayout),
      }
  const coverMeta = Array.isArray(slide?.meta) ? slide.meta : [slide?.meta]
  const tplSubtitle = role === 'cover' ? roleLayout.subtitlePlaceholder : roleLayout.bodyPlaceholder
  const subtitleBlock = intro && !hasExplicit && nativeLayout && tplSubtitle?.box ? {
    ...tplSubtitle,
    text: (role === 'cover' ? [slide?.subtitle, ...coverMeta] : [slide?.sectionLabel, slide?.subtitle]).filter(Boolean).join('\n'),
    fontSizePt: tplSubtitle.fontSizePt || 18,
    fontLatin: tplSubtitle.fontLatin || fonts.minorLatin,
    fontEa: tplSubtitle.fontEa || fonts.minorEa,
    color: tplSubtitle.color || palette.textSecondary,
    useNativePlaceholder: true,
  } : null

  const elements = []
  let autoIdx = 0
  const nextId = prefix => `${slide?.id || 's'}-${prefix}-${++autoIdx}`

  // 2. 若幻灯片提供高阶结构化字段且未完全由 elements 接管，则按声明式版式自动排布进 Safe Content Rect
  if (!hasExplicit) {
    if (role === 'cover') {
      const tSlot = slots.title || { x: safeRect.x + 24, y: safeRect.y + 60, w: safeRect.w - 48, h: 150 }
      const subSlot = slots.subtitle || { x: tSlot.x, y: tSlot.y + tSlot.h + 14, w: tSlot.w, h: 72 }
      const metaSlot = slots.meta || { x: tSlot.x, y: subSlot.y + subSlot.h + 28, w: tSlot.w, h: 110 }
      if (!titleBlock && !hasSlotContent) elements.push({
        id: nextId('cover-title'), kind: 'text', role: 'cover-title',
        x: tSlot.x, y: tSlot.y, w: tSlot.w, h: tSlot.h,
        text: String(slide?.title || deck?.title || '科研汇报演示文稿'),
        fontSizePt: 36, bold: true, color: tplTitle?.color || palette.accentDark,
        align: tplTitle?.align || 'left', valign: 'middle',
      })
      if (slide?.subtitle && !subtitleBlock) {
        elements.push({
          id: nextId('cover-sub'), kind: 'text', role: 'subtitle',
          x: subSlot.x, y: subSlot.y, w: subSlot.w, h: subSlot.h,
          text: String(slide.subtitle),
          fontSizePt: 20, bold: false, color: palette.textSecondary,
          align: tplTitle?.align || 'left', valign: 'top',
        })
      }
      if (!subtitleBlock && coverMeta.some(Boolean)) {
        elements.push({
          id: nextId('cover-meta'), kind: 'text', role: 'meta',
          x: metaSlot.x, y: metaSlot.y, w: metaSlot.w, h: metaSlot.h,
          text: coverMeta.filter(Boolean).join('\n'),
          fontSizePt: 16, bold: false, color: palette.textMuted,
          align: tplTitle?.align || 'left', valign: 'top',
        })
      }
    } else if (role === 'section') {
      const badge = slots.badge
      const heading = slots.heading
      const summary = slots.summary
      if (slide?.sectionLabel && !subtitleBlock) {
        elements.push({
          id: nextId('sec-badge'), kind: 'shape', shape: 'roundRect',
          x: badge.x, y: badge.y, w: Math.min(220, badge.w), h: 42,
          fill: palette.accentSoft, stroke: palette.accent, strokeWidth: 1.5,
          text: String(slide.sectionLabel), fontSizePt: 16, bold: true, color: palette.accentText, align: 'center',
        })
      }
      if (!titleBlock && !hasSlotContent) elements.push({
        id: nextId('sec-title'), kind: 'text', role: 'section-title',
        x: heading.x, y: heading.y, w: heading.w, h: heading.h,
        text: String(slide?.title || ''), fontSizePt: 34, bold: true, color: palette.accentDark, align: 'left',
      })
      if (slide?.subtitle && !subtitleBlock) {
        elements.push({
          id: nextId('sec-desc'), kind: 'text', role: 'body',
          x: summary.x, y: summary.y, w: summary.w, h: summary.h,
          text: String(slide.subtitle), fontSizePt: 18, color: palette.textSecondary, align: 'left',
        })
      }
    } else if (layoutId === 'kpi-hero' && Array.isArray(slide?.kpis) && slide.kpis.length) {
      const kSlot = slots.kpis
      const count = Math.min(4, slide.kpis.length)
      const gap = 18
      const cardW = Math.floor((kSlot.w - gap * (count - 1)) / count)
      slide.kpis.slice(0, count).forEach((kpi, idx) => {
        const cx = kSlot.x + idx * (cardW + gap)
        elements.push({
          id: nextId('kpi-card'), kind: 'shape', shape: 'roundRect',
          x: cx, y: kSlot.y, w: cardW, h: kSlot.h,
          fill: palette.surface, stroke: palette.border, strokeWidth: 1.2,
        })
        elements.push({
          id: nextId('kpi-val'), kind: 'text', role: 'kpi-value',
          x: cx + 14, y: kSlot.y + 18, w: cardW - 28, h: Math.round(kSlot.h * 0.48),
          text: String(kpi.value ?? ''), fontSizePt: 30, bold: true, color: palette.accent, align: 'center',
        })
        elements.push({
          id: nextId('kpi-lbl'), kind: 'text', role: 'kpi-label',
          x: cx + 14, y: kSlot.y + Math.round(kSlot.h * 0.56), w: cardW - 28, h: Math.round(kSlot.h * 0.36),
          text: [kpi.label, kpi.delta].filter(Boolean).join('\n'),
          fontSizePt: 14, color: palette.textSecondary, align: 'center',
        })
      })
      if (Array.isArray(slide?.bullets) && slide.bullets.length) {
        const dSlot = slots.detail
        elements.push({
          id: nextId('kpi-bullets'), kind: 'text', role: 'body',
          x: dSlot.x, y: dSlot.y, w: dSlot.w, h: dSlot.h,
          bullets: slide.bullets, fontSizePt: 18, color: palette.textPrimary,
        })
      }
    } else if (layoutId === 'process-flow' && Array.isArray(slide?.steps) && slide.steps.length) {
      const sSlot = slots.steps
      const count = Math.min(5, slide.steps.length)
      const arrowGap = 32
      const boxW = Math.floor((sSlot.w - arrowGap * (count - 1)) / count)
      slide.steps.slice(0, count).forEach((st, idx) => {
        const bx = sSlot.x + idx * (boxW + arrowGap)
        elements.push({
          id: nextId('step-card'), kind: 'shape', shape: 'roundRect',
          x: bx, y: sSlot.y, w: boxW, h: sSlot.h,
          fill: idx === count - 1 ? palette.accentSoft : palette.surface,
          stroke: idx === count - 1 ? palette.accent : palette.border, strokeWidth: 1.5,
        })
        elements.push({
          id: nextId('step-num'), kind: 'text', role: 'label',
          x: bx + 12, y: sSlot.y + 12, w: boxW - 24, h: 30,
          text: `0${idx + 1} · ${st.title || ''}`, fontSizePt: 15, bold: true, color: palette.accentDark,
        })
        elements.push({
          id: nextId('step-desc'), kind: 'text', role: 'body',
          x: bx + 12, y: sSlot.y + 46, w: boxW - 24, h: sSlot.h - 58,
          text: String(st.desc || ''), fontSizePt: 14, color: palette.textSecondary,
        })
        if (idx < count - 1) {
          elements.push({
            id: nextId('step-arrow'), kind: 'connector',
            x: bx + boxW + 4, y: Math.round(sSlot.y + sSlot.h / 2),
            x2: bx + boxW + arrowGap - 4, y2: Math.round(sSlot.y + sSlot.h / 2),
            stroke: palette.accent, strokeWidth: 2.2, arrowEnd: true,
          })
        }
      })
      if (slide?.takeaway || (slide?.bullets && slide.bullets.length)) {
        const nSlot = slots.notes
        elements.push({
          id: nextId('step-notes'), kind: 'text', role: 'body',
          x: nSlot.x, y: nSlot.y, w: nSlot.w, h: nSlot.h,
          ...(slide.bullets?.length ? { bullets: slide.bullets } : { text: String(slide.takeaway) }),
          fontSizePt: 16, color: palette.textPrimary,
        })
      }
    } else if (layoutId === 'two-column' && Array.isArray(slide?.columns) && slide.columns.length >= 2) {
      const pairs = [
        [slots.left, slide.columns[0]],
        [slots.right, slide.columns[1]],
      ]
      for (const [slot, col] of pairs) {
        elements.push({
          id: nextId('col-bg'), kind: 'shape', shape: 'roundRect',
          x: slot.x, y: slot.y, w: slot.w, h: slot.h,
          fill: palette.surface, stroke: palette.border, strokeWidth: 1.2,
        })
        if (col.heading) {
          elements.push({
            id: nextId('col-hd'), kind: 'text', role: 'subheading',
            x: slot.x + 18, y: slot.y + 14, w: slot.w - 36, h: 50,
            text: String(col.heading), fontSizePt: 20, bold: true, color: palette.accentDark,
          })
        }
        const topOff = col.heading ? 68 : 18
        elements.push({
          id: nextId('col-body'), kind: 'text', role: 'body',
          x: slot.x + 18, y: slot.y + topOff, w: slot.w - 36, h: slot.h - topOff - 16,
          ...(Array.isArray(col.bullets) ? { bullets: col.bullets } : { text: String(col.text || '') }),
          fontSizePt: 18, color: palette.textPrimary,
        })
      }
    } else if (layoutId === 'equation-derivation') {
      const fSlot = slots.formula
      const eSlot = slots.explanation
      if (slide?.formula?.latex) {
        elements.push({
          id: nextId('eq-card'), kind: 'shape', shape: 'roundRect',
          x: fSlot.x, y: fSlot.y, w: fSlot.w, h: fSlot.h,
          fill: palette.surface, stroke: palette.border, strokeWidth: 1.2,
        })
        elements.push({
          id: nextId('eq-math'), kind: 'formula',
          x: fSlot.x + 20, y: fSlot.y + 14, w: fSlot.w - 40, h: fSlot.h - 28,
          latex: slide.formula.latex, display: true,
          fontSizePt: slide.formula.fontSizePt || 24, color: palette.textPrimary,
          caption: slide.formula.caption || '',
        })
      }
      if (slide?.bullets?.length || slide?.body) {
        elements.push({
          id: nextId('eq-exp'), kind: 'text', role: 'body',
          x: eSlot.x, y: eSlot.y, w: eSlot.w, h: eSlot.h,
          ...(slide.bullets?.length ? { bullets: slide.bullets } : { text: String(slide.body) }),
          fontSizePt: 18, color: palette.textPrimary,
        })
      }
    } else if (layoutId === 'comparison-table' && slide?.table) {
      const tSlot = slots.table
      elements.push({
        id: nextId('tbl'), kind: 'table',
        x: tSlot.x, y: tSlot.y, w: tSlot.w, h: tSlot.h,
        ...slide.table,
      })
      if (slide?.takeaway) {
        const tk = slots.takeaway
        elements.push({
          id: nextId('tk-bg'), kind: 'shape', shape: 'roundRect',
          x: tk.x, y: tk.y, w: tk.w, h: tk.h,
          fill: palette.accentSoft, stroke: palette.accent, strokeWidth: 1.2,
          text: String(slide.takeaway), fontSizePt: 16, bold: true, color: palette.accentText, align: 'left',
        })
      }
    } else if (layoutId === 'ablation-matrix') {
      if (slide?.table) {
        elements.push({ id: nextId('abl-tbl'), kind: 'table', ...slots.table, ...slide.table })
      }
      if (slide?.chart) {
        elements.push({ id: nextId('abl-chart'), kind: 'chart', ...slots.chart, ...slide.chart })
      }
    } else if (layoutId === 'conclusions-qa' && !hasSlotContent) {
      const cSlot = slots.conclusions
      const qSlot = slots.qaBox
      elements.push({
        id: nextId('conc-body'), kind: 'text', role: 'body',
        x: cSlot.x, y: cSlot.y, w: cSlot.w, h: cSlot.h,
        ...(slide?.bullets?.length ? { bullets: slide.bullets } : { text: String(slide?.body || '') }),
        fontSizePt: 18, color: palette.textPrimary,
      })
      elements.push({
        id: nextId('qa-card'), kind: 'shape', shape: 'roundRect',
        x: qSlot.x, y: qSlot.y, w: qSlot.w, h: qSlot.h,
        fill: palette.accentSoft, stroke: palette.accent, strokeWidth: 1.5,
      })
      elements.push({
        id: nextId('qa-heading'), kind: 'text', role: 'subheading',
        x: qSlot.x + 18, y: qSlot.y + 18, w: qSlot.w - 36, h: 52,
        text: slide?.qaHeading || 'Q & A · 欢迎指正',
        fontSizePt: 20, bold: true, color: palette.accentDark, align: 'left',
      })
      elements.push({
        id: nextId('qa-meta'), kind: 'text', role: 'body',
        x: qSlot.x + 18, y: qSlot.y + 76, w: qSlot.w - 36, h: Math.max(80, qSlot.h - 94),
        text: String(slide?.qaDetails || slide?.subtitle || '感谢各位评审专家聆听！\n核心结论保留供提问核对。'),
        fontSizePt: 15, color: palette.textSecondary, align: 'left',
      })
    } else {
      // 通用内容页（bullets-visual / figure-left-notes-right / full-figure / toc / references / appendix）
      const visualSlot = slots.visual || slots.diagram || slots.chart || slots.main || slots.refs || safeRect
      const bodySlot = slots.body || slots.notes || slots.highlights || slots.cards || slots.refs || slots.main || safeRect
      const hasVisual = Boolean(slide?.image || slide?.chart || slide?.table || slide?.formula)

      if (slide?.bullets?.length || slide?.body) {
        const useFull = !hasVisual && (layoutId === 'bullets-visual' || layoutId === 'figure-left-notes-right')
        const placeholder = slide.templateSource?.layoutPath && !hasVisual && useFull ? roleLayout.bodyPlaceholder : null
        const target = placeholder?.box || (useFull ? safeRect : bodySlot)
        elements.push({
          id: nextId('body'), kind: 'text', role: 'body',
          x: target.x, y: target.y, w: target.w, h: target.h,
          ...(slide.bullets?.length ? { bullets: slide.bullets } : { text: String(slide.body || '') }),
          fontSizePt: placeholder?.fontSizePt || (layoutId === 'references' ? 13 : 18),
          color: placeholder?.color || palette.textPrimary,
          ...(placeholder?.box ? { nativePlaceholder: placeholder, align: placeholder.align, valign: placeholder.valign } : {}),
        })
      }
      if (slide?.image) {
        elements.push({ id: nextId('img'), kind: 'image', ...visualSlot, ...slide.image })
      } else if (slide?.chart) {
        elements.push({ id: nextId('chart'), kind: 'chart', ...visualSlot, ...slide.chart })
      } else if (slide?.table) {
        elements.push({ id: nextId('tbl'), kind: 'table', ...visualSlot, ...slide.table })
      } else if (slide?.formula?.latex) {
        elements.push({ id: nextId('math'), kind: 'formula', ...visualSlot, ...slide.formula })
      }
      if (slide?.takeaway && slots.takeaway) {
        elements.push({
          id: nextId('takeaway'), kind: 'shape', shape: 'roundRect',
          ...slots.takeaway,
          fill: palette.accentSoft, stroke: palette.accent, strokeWidth: 1.2,
          text: String(slide.takeaway), fontSizePt: 16, bold: true, color: palette.accentText,
        })
      }
    }
  } else {
    // 显式 elements 规范化（支持相对 safeRect 的 relCoords 或绝对画布 px 坐标）
    for (const raw of slide.elements) {
      if (!raw || typeof raw !== 'object') continue
      const rel = raw.relativeToSafeRect === true
      const x = rel ? Math.round(safeRect.x + Number(raw.x || 0) * safeRect.w) : Math.round(Number(raw.x || 0))
      const y = rel ? Math.round(safeRect.y + Number(raw.y || 0) * safeRect.h) : Math.round(Number(raw.y || 0))
      const w = rel ? Math.round(Number(raw.w || raw.width || 0.3) * safeRect.w) : Math.round(Number(raw.w || raw.width || 240))
      const h = rel ? Math.round(Number(raw.h || raw.height || 0.2) * safeRect.h) : Math.round(Number(raw.h || raw.height || 80))
      elements.push({ ...raw, id: raw.id || nextId(raw.kind || 'el'), x, y, w, h })
    }
  }

  // 3. Appendix 双向跳转按钮（当存在 backLinkSlideId 时在安全区右上角渲染紧凑回跳徽标）
  if (slide?.backLinkSlideId) {
    elements.push({
      id: nextId('back-link'), kind: 'shape', shape: 'roundRect',
      x: safeRect.x + safeRect.w - 138, y: Math.max(18, safeRect.y - 44), w: 132, h: 30,
      fill: palette.accentSoft, stroke: palette.accent, strokeWidth: 1.2,
      text: slide.backLinkLabel || '↩ 返回主答辩页', fontSizePt: 11, bold: true, color: palette.accentText, align: 'center',
      linkSlideId: slide.backLinkSlideId,
    })
  }

  // 4. 左下安全带紧凑学术出处脚注（自动避让母版页码占位符）
  const footerText = String(slide?.footerCitation || '').trim()
  const footerBlock = footerText
    ? {
        text: footerText,
        box: {
          x: safeRect.x,
          y: Math.min(slideSize.heightPx - 30, safeRect.y + safeRect.h + 8),
          w: Math.max(240, safeRect.w - 110),
          h: 22,
        },
        fontSizePt: 10.5,
        color: palette.textMuted,
      }
    : null

  return {
    slideSize,
    role,
    layoutId,
    roleLayout,
    palette,
    fonts,
    safeRect,
    titleBlock,
    subtitleBlock,
    elements,
    footerBlock,
  }
}

/**
 * 将高校/机构模板的锁定机构外壳（底色/渐变/横幅图/校徽/水印/分隔线）重建为可叠底的 SVG 片段与 defs。
 */
export function buildTemplateBackdropParts(profile, role = 'content', mediaUrlByPath = {}, roleLayout = resolveRoleLayout(profile, role)) {
  const slideSize = profile?.slideSize || { widthPx: 1280, heightPx: 720 }
  const W = slideSize.widthPx
  const H = slideSize.heightPx
  const defs = []
  const layers = []
  let gradSeq = 0

  // 1. 背景层
  const bg = roleLayout.bg
  if (bg?.kind === 'image' && mediaUrlByPath[bg.mediaPath]) {
    layers.push(`<image href="${escapeXml(mediaUrlByPath[bg.mediaPath])}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" />`)
  } else if (bg) {
    const fill = renderFillAttr(bg, `tpl-bg-${++gradSeq}`, defs)
    layers.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${fill}" />`)
  } else {
    layers.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF" />`)
  }

  // 2. 锁定 Chrome 元素（横幅、校徽、水印、装饰条、分割线）
  for (const ch of roleLayout.chrome || []) {
    const b = ch?.box
    if (!b) continue
    const opAttr = ch.opacity != null && ch.opacity < 1 ? ` opacity="${ch.opacity}"` : ''
    const rotAttr = b.rotation ? ` transform="rotate(${b.rotation} ${b.x + b.w / 2} ${b.y + b.h / 2})"` : ''
    if (ch.kind === 'pic') {
      const href = mediaUrlByPath[ch.mediaPath]
      if (href) {
        layers.push(`<image href="${escapeXml(href)}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none"${opAttr}${rotAttr} />`)
      } else {
        // EMF/WMF 等预览简化占位提示（导出 .pptx 100% 原始字节保留）
        layers.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#CBD5E1" stroke-dasharray="4 3" stroke-width="1"${opAttr}${rotAttr} />`)
      }
    } else if (ch.kind === 'line') {
      layers.push(`<line x1="${b.x}" y1="${b.y}" x2="${b.x + b.w}" y2="${b.y + b.h}" stroke="${escapeXml(ch.stroke || '#CBD5E1')}" stroke-width="${ch.strokeWidthPx || 1.25}"${opAttr} />`)
    } else if (ch.kind === 'sp') {
      const fill = ch.fill ? renderFillAttr(ch.fill, `tpl-ch-${++gradSeq}`, defs) : 'none'
      const stroke = ch.stroke ? escapeXml(ch.stroke) : 'none'
      const sw = ch.strokeWidthPx || 0
      const rx = ch.geom === 'roundRect' ? Math.min(12, Math.min(b.w, b.h) * 0.2) : 0
      if (fill !== 'none' || stroke !== 'none') {
        layers.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${opAttr}${rotAttr} />`)
      }
    }
  }

  return { widthPx: W, heightPx: H, defs, layers, roleLayout }
}

/** 生成完整独立的模板底图 Backdrop SVG 字符串 */
export function buildTemplateBackdropSvg(profile, role = 'content', mediaUrlByPath = {}, { showSafeRect = false } = {}) {
  const { widthPx, heightPx, defs, layers, roleLayout } = buildTemplateBackdropParts(profile, role, mediaUrlByPath)
  const guide = showSafeRect && roleLayout.safeRect
    ? `<rect x="${roleLayout.safeRect.x}" y="${roleLayout.safeRect.y}" width="${roleLayout.safeRect.w}" height="${roleLayout.safeRect.h}" fill="rgba(22,207,140,0.06)" stroke="#16CF8C" stroke-width="1.5" stroke-dasharray="6 4" />`
    : ''
  const defsXml = defs.length ? `<defs>${defs.join('')}</defs>` : ''
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPx} ${heightPx}" width="${widthPx}" height="${heightPx}">`,
    defsXml,
    ...layers,
    guide,
    '</svg>',
  ].join('\n')
}

function renderSvgTextBlock({ x, y, w, h, text, bullets, fontSizePt = 18, bold = false, color = '#15202B', align = 'left', valign = 'top', fontStack }) {
  const fontSizePx = Math.max(9, Number(fontSizePt) * PT_TO_PX)
  const lineHeight = fontSizePx * 1.36
  const padX = 8
  const padY = 6
  const innerW = Math.max(20, w - padX * 2)
  const maxEm = Math.max(4, innerW / fontSizePx)
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
  const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w - padX : x + padX
  const fw = bold ? 700 : 400

  const rawItems = Array.isArray(bullets) && bullets.length
    ? bullets.map(b => `•  ${typeof b === 'string' ? b : (b?.text || '')}`)
    : [String(text || '')]

  const lines = []
  for (const item of rawItems) {
    const wrapped = wrapTextKinsoku(item, maxEm)
    lines.push(...wrapped)
  }

  const maxVisibleLines = Math.max(1, Math.floor((h - padY * 2 + fontSizePx * 0.3) / lineHeight))
  const clipped = lines.slice(0, maxVisibleLines)
  const extraHeight = Math.max(0, h - 2 * padY - fontSizePx - (clipped.length - 1) * lineHeight)
  const offsetY = valign === 'bottom' ? extraHeight : valign === 'middle' ? extraHeight / 2 : 0
  const tspans = clipped.map((line, i) => {
    const cy = Math.round(y + padY + offsetY + fontSizePx * 0.92 + i * lineHeight)
    return `<tspan x="${Math.round(tx)}" y="${cy}">${escapeXml(line || ' ')}</tspan>`
  }).join('')

  return `<text font-family="${escapeXml(fontStack)}" font-size="${fontSizePx.toFixed(1)}" font-weight="${fw}" fill="${escapeXml(color)}" text-anchor="${anchor}">${tspans}</text>`
}

function renderSvgTable(el, palette, fontStack) {
  const headers = Array.isArray(el.headers) ? el.headers : []
  const rows = Array.isArray(el.rows) ? el.rows : []
  const colCount = Math.max(1, headers.length || (rows[0]?.length || 1))
  const totalRows = (headers.length ? 1 : 0) + rows.length
  if (!totalRows) return ''
  const colW = el.w / colCount
  const rowH = Math.min(44, Math.max(26, el.h / totalRows))
  const isThreeLine = el.style !== 'banded'
  const out = []

  // 三线表顶线
  out.push(`<line x1="${el.x}" y1="${el.y}" x2="${el.x + el.w}" y2="${el.y}" stroke="${escapeXml(palette.textPrimary)}" stroke-width="2" />`)

  let curY = el.y
  if (headers.length) {
    if (!isThreeLine) {
      out.push(`<rect x="${el.x}" y="${curY}" width="${el.w}" height="${rowH}" fill="${escapeXml(palette.accent)}" />`)
    } else {
      out.push(`<rect x="${el.x}" y="${curY}" width="${el.w}" height="${rowH}" fill="${escapeXml(palette.surface)}" />`)
    }
    headers.forEach((hText, ci) => {
      const cx = el.x + ci * colW + (ci === 0 ? 10 : colW / 2)
      const anchor = ci === 0 ? 'start' : 'middle'
      const fill = isThreeLine ? palette.textPrimary : '#FFFFFF'
      out.push(`<text x="${Math.round(cx)}" y="${Math.round(curY + rowH * 0.65)}" font-family="${escapeXml(fontStack)}" font-size="14" font-weight="700" fill="${escapeXml(fill)}" text-anchor="${anchor}">${escapeXml(String(hText ?? ''))}</text>`)
    })
    curY += rowH
    out.push(`<line x1="${el.x}" y1="${curY}" x2="${el.x + el.w}" y2="${curY}" stroke="${escapeXml(palette.textPrimary)}" stroke-width="1.2" />`)
  }

  rows.forEach((row, ri) => {
    if (ri % 2 === 1) {
      out.push(`<rect x="${el.x}" y="${curY}" width="${el.w}" height="${rowH}" fill="${escapeXml(palette.surface)}" opacity="0.7" />`)
    }
    const cells = Array.isArray(row) ? row : []
    cells.slice(0, colCount).forEach((cell, ci) => {
      const text = typeof cell === 'object' && cell !== null ? String(cell.text ?? '') : String(cell ?? '')
      const isHighlight = typeof cell === 'object' && cell !== null && cell.highlight
      const cx = el.x + ci * colW + (ci === 0 ? 10 : colW / 2)
      const anchor = ci === 0 ? 'start' : 'middle'
      out.push(`<text x="${Math.round(cx)}" y="${Math.round(curY + rowH * 0.65)}" font-family="${escapeXml(fontStack)}" font-size="13.5" font-weight="${isHighlight ? 700 : 400}" fill="${escapeXml(isHighlight ? palette.accent : palette.textPrimary)}" text-anchor="${anchor}">${escapeXml(text)}</text>`)
    })
    curY += rowH
  })

  // 三线表底线
  out.push(`<line x1="${el.x}" y1="${curY}" x2="${el.x + el.w}" y2="${curY}" stroke="${escapeXml(palette.textPrimary)}" stroke-width="2" />`)
  return `<g>${out.join('')}</g>`
}

function renderSvgChart(el, palette, fontStack) {
  const categories = Array.isArray(el.categories) ? el.categories : []
  const series = Array.isArray(el.series) ? el.series : []
  if (!categories.length || !series.length) return ''

  const padL = 54
  const padR = 20
  const padT = el.title ? 44 : 24
  const padB = 46
  const plotX = el.x + padL
  const plotY = el.y + padT
  const plotW = Math.max(60, el.w - padL - padR)
  const plotH = Math.max(60, el.h - padT - padB)

  const allVals = series.flatMap(s => (Array.isArray(s.values) ? s.values.map(Number).filter(Number.isFinite) : []))
  const maxVal = Math.max(1e-6, ...allVals, 1)
  const minVal = Math.min(0, ...allVals)
  const span = Math.max(1e-6, maxVal - minVal)
  const yOf = v => plotY + plotH - ((v - minVal) / span) * plotH
  const out = []

  out.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="8" fill="${escapeXml(palette.surface)}" stroke="${escapeXml(palette.border)}" stroke-width="1" />`)
  if (el.title) {
    out.push(`<text x="${Math.round(el.x + el.w / 2)}" y="${Math.round(el.y + 24)}" font-family="${escapeXml(fontStack)}" font-size="15" font-weight="700" fill="${escapeXml(palette.textPrimary)}" text-anchor="middle">${escapeXml(el.title)}</text>`)
  }
  // 网格线与纵轴刻度
  for (let i = 0; i <= 4; i++) {
    const val = minVal + (span * i) / 4
    const gy = yOf(val)
    out.push(`<line x1="${plotX}" y1="${gy.toFixed(1)}" x2="${plotX + plotW}" y2="${gy.toFixed(1)}" stroke="${escapeXml(palette.divider)}" stroke-width="1" />`)
    out.push(`<text x="${plotX - 8}" y="${(gy + 4).toFixed(1)}" font-family="${escapeXml(fontStack)}" font-size="11" fill="${escapeXml(palette.textMuted)}" text-anchor="end">${Number(val.toFixed(1))}</text>`)
  }
  out.push(`<line x1="${plotX}" y1="${plotY}" x2="${plotX}" y2="${plotY + plotH}" stroke="${escapeXml(palette.textMuted)}" stroke-width="1.2" />`)
  out.push(`<line x1="${plotX}" y1="${plotY + plotH}" x2="${plotX + plotW}" y2="${plotY + plotH}" stroke="${escapeXml(palette.textMuted)}" stroke-width="1.2" />`)

  const groupW = plotW / categories.length
  const chartType = el.chartType || el.type || 'col'

  if (chartType === 'line') {
    series.forEach((s, si) => {
      const col = s.color || palette.chartSeries[si % palette.chartSeries.length]
      const pts = categories.map((_, ci) => {
        const val = Number(s.values?.[ci] ?? 0)
        return [plotX + (ci + 0.5) * groupW, yOf(val)]
      })
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
      out.push(`<path d="${d}" fill="none" stroke="${escapeXml(col)}" stroke-width="2.6" stroke-linejoin="round" />`)
      for (const [px, py] of pts) {
        out.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="${escapeXml(col)}" stroke="#FFFFFF" stroke-width="1.2" />`)
      }
    })
  } else {
    const barGap = 4
    const barW = Math.max(8, (groupW * 0.72 - barGap * (series.length - 1)) / Math.max(1, series.length))
    series.forEach((s, si) => {
      const col = s.color || palette.chartSeries[si % palette.chartSeries.length]
      categories.forEach((_, ci) => {
        const val = Number(s.values?.[ci] ?? 0)
        const bx = plotX + ci * groupW + groupW * 0.14 + si * (barW + barGap)
        const by = yOf(Math.max(0, val))
        const bh = Math.max(1, Math.abs(yOf(0) - yOf(val)))
        out.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${escapeXml(col)}" />`)
      })
    })
  }

  categories.forEach((cat, ci) => {
    const cx = plotX + (ci + 0.5) * groupW
    out.push(`<text x="${cx.toFixed(1)}" y="${(plotY + plotH + 18).toFixed(1)}" font-family="${escapeXml(fontStack)}" font-size="11.5" fill="${escapeXml(palette.textSecondary)}" text-anchor="middle">${escapeXml(String(cat))}</text>`)
  })
  // 紧凑图例
  if (series.length > 1) {
    series.forEach((s, si) => {
      const col = s.color || palette.chartSeries[si % palette.chartSeries.length]
      const lx = plotX + si * Math.min(130, plotW / series.length)
      const ly = el.y + el.h - 12
      out.push(`<rect x="${lx}" y="${ly - 8}" width="10" height="10" rx="2" fill="${escapeXml(col)}" />`)
      out.push(`<text x="${lx + 14}" y="${ly}" font-family="${escapeXml(fontStack)}" font-size="11" fill="${escapeXml(palette.textSecondary)}">${escapeXml(String(s.name || `Series ${si + 1}`))}</text>`)
    })
  }
  return `<g>${out.join('')}</g>`
}

/**
 * 将单张幻灯片（锁定模板底图 + 标题 + 内容图元 + 离线公式 SVG + plotfig/本地资产 + 脚注）合成为标准矢量 SVG。
 */
export function renderSlideToSvg(deck, slide, {
  profile = null,
  mediaUrlByPath = {},
  assetUrlById = {},
  mathSvgByLatex = {},
  showSafeRect = false,
  slideNumber = null,
  totalSlides = null,
  warnings,
} = {}) {
  const model = resolveSlideRenderModel(deck, slide, profile)
  const selected = model.roleLayout
  const filledSlots = selected.filledSlots || []
  const slotChrome = (selected.keptSourceLayers ? [] : filledSlots).filter(slot => !selected.sampleChromeShapeIds?.includes(slot.shapeId))
    .map(slot => ({ ...slot, kind: 'sp' }))
  const backdrop = slotChrome.length ? { ...selected, chrome: [...selected.chrome, ...slotChrome] } : selected
  const { widthPx, heightPx, defs, layers } = buildTemplateBackdropParts(profile, model.role, mediaUrlByPath, backdrop)
  const resolvedFonts = resolveSlideFonts(model.fonts)
  const headingFont = resolvedFonts.preview.headingStack
  const bodyFont = resolvedFonts.preview.bodyStack
  const palette = model.palette

  let markerSeq = 0
  const content = []

  const renderFilledSlot = slot => {
    if (!slot.box) return ''
    const style = slot.style || {}
    const fontStack = resolveSlideFonts({ minorLatin: style.fontLatin || model.fonts.minorLatin, minorEa: style.fontEa || model.fonts.minorEa }).preview.bodyStack
    return renderSvgTextBlock({
      ...slot.box, ...style, text: slide.slotFills[slot.shapeId],
      fontSizePt: slot.fontSizePt || 18, color: style.color || palette.textPrimary, fontStack,
    })
  }
  if (selected.keptSourceLayers) {
    const media = new Map(Object.entries(mediaUrlByPath).map(([path, url]) => [escapeXml(path), url]))
    const embedMedia = svg => svg.replace(/\bhref="([^"]*)"/g, (_, path) => `href="${escapeXml(media.get(path) || '')}"`)
    const slots = new Map(filledSlots.map(slot => [slot.shapeId, slot]))
    for (const layer of selected.keptSourceLayers) {
      for (const warning of layer.warnings) warnings?.add(`原稿第 ${slide.templateSource.slideIndex} 页对象 ${layer.shapeId}：${warning}`)
      defs.push(...layer.defs.map(embedMedia))
      const slot = slots.get(layer.shapeId)
      if (slot) {
        const replacement = layer.textStyle ? renderSourceLayerText(layer, slide.slotFills[slot.shapeId]) : renderFilledSlot(slot)
        content.push(embedMedia(layer.shapeSvg ?? layer.svg), replacement)
      } else {
        content.push(embedMedia(layer.svg))
      }
    }
  } else {
    content.push(...filledSlots.map(renderFilledSlot))
  }

  // 1. 标题层
  for (const tb of [model.titleBlock, model.subtitleBlock]) {
    if (!tb?.text) continue
    const fontStack = resolveSlideFonts({ majorLatin: tb.fontLatin, majorEa: tb.fontEa }).preview.headingStack
    content.push(
      renderSvgTextBlock({
        x: tb.box.x, y: tb.box.y, w: tb.box.w, h: tb.box.h,
        text: tb.text, fontSizePt: tb.fontSizePt, bold: tb.bold,
        color: tb.color, align: tb.align, valign: tb.valign, fontStack,
      }),
    )
  }

  // 2. 正文与可视化图元层
  for (const el of model.elements) {
    if (el.kind === 'shape') {
      const fill = el.fill ? escapeXml(normalizeHex(el.fill, palette.surface)) : 'none'
      const stroke = el.stroke ? escapeXml(normalizeHex(el.stroke, palette.border)) : 'none'
      const sw = el.strokeWidth ?? 1.2
      const rx = el.shape === 'roundRect' ? (el.radius ?? 10) : el.shape === 'pill' ? Math.min(el.w, el.h) / 2 : 0
      if (el.shape === 'ellipse') {
        content.push(`<ellipse cx="${el.x + el.w / 2}" cy="${el.y + el.h / 2}" rx="${el.w / 2}" ry="${el.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`)
      } else {
        content.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`)
      }
      if (el.text) {
        content.push(renderSvgTextBlock({
          x: el.x + 6, y: el.y + 4, w: el.w - 12, h: el.h - 8,
          text: el.text, fontSizePt: el.fontSizePt || 15, bold: Boolean(el.bold),
          color: el.color || palette.textPrimary, align: el.align || 'center', fontStack: bodyFont,
        }))
      }
    } else if (el.kind === 'connector') {
      const x1 = Number(el.x || 0)
      const y1 = Number(el.y || 0)
      const x2 = Number(el.x2 ?? (x1 + (el.w || 40)))
      const y2 = Number(el.y2 ?? y1)
      const stroke = escapeXml(el.stroke || palette.accent)
      let markerAttr = ''
      if (el.arrowEnd !== false) {
        const mid = `slide-arr-${++markerSeq}`
        defs.push(`<marker id="${mid}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="${stroke}" /></marker>`)
        markerAttr = ` marker-end="url(#${mid})"`
      }
      content.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${el.strokeWidth || 2}" stroke-linecap="round"${markerAttr} />`)
    } else if (el.kind === 'text') {
      content.push(renderSvgTextBlock({
        x: el.x, y: el.y, w: el.w, h: el.h,
        text: el.text, bullets: el.bullets,
        fontSizePt: el.fontSizePt || 18, bold: Boolean(el.bold),
        color: el.color || palette.textPrimary, align: el.align || 'left', valign: el.valign,
        fontStack: el.role === 'cover-title' || el.role === 'section-title' || el.role === 'subheading' ? headingFont : bodyFont,
      }))
    } else if (el.kind === 'table') {
      content.push(renderSvgTable(el, palette, bodyFont))
    } else if (el.kind === 'chart') {
      content.push(renderSvgChart(el, palette, bodyFont))
    } else if (el.kind === 'formula') {
      const mathEntry = mathSvgByLatex[el.latex]
      if (mathEntry?.dataUrl) {
        const mw = Math.min(el.w, mathEntry.widthPx || el.w)
        const mh = Math.min(el.h, mathEntry.heightPx || el.h)
        const mx = Math.round(el.x + (el.w - mw) / 2)
        const my = Math.round(el.y + (el.h - mh) / 2)
        content.push(`<image href="${escapeXml(mathEntry.dataUrl)}" x="${mx}" y="${my}" width="${mw}" height="${mh}" preserveAspectRatio="xMidYMid meet" />`)
      } else {
        content.push(renderSvgTextBlock({
          x: el.x, y: el.y, w: el.w, h: el.h,
          text: String(el.latex || ''), fontSizePt: el.fontSizePt || 20, bold: false,
          color: el.color || palette.textPrimary, align: 'center', fontStack: resolvedFonts.preview.monoStack,
        }))
      }
    } else if (el.kind === 'image') {
      const href = el.dataUrl || assetUrlById[el.assetId] || ''
      if (href) {
        content.push(`<image href="${escapeXml(href)}" x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" preserveAspectRatio="xMidYMid meet" />`)
      } else {
        content.push(`<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="8" fill="${escapeXml(palette.surface)}" stroke="${escapeXml(palette.border)}" stroke-dasharray="6 4" />`)
        content.push(renderSvgTextBlock({
          x: el.x + 12, y: el.y + el.h / 2 - 20, w: el.w - 24, h: 40,
          text: el.caption || el.figureId || '插图占位', fontSizePt: 14, color: palette.textMuted, align: 'center', fontStack: bodyFont,
        }))
      }
      if (el.caption) {
        content.push(renderSvgTextBlock({
          x: el.x, y: el.y + el.h - 24, w: el.w, h: 24,
          text: el.caption, fontSizePt: 11, color: palette.textMuted, align: 'center', fontStack: bodyFont,
        }))
      }
    }
  }

  // 3. 左下安全脚注与页码
  if (model.footerBlock) {
    content.push(renderSvgTextBlock({
      x: model.footerBlock.box.x, y: model.footerBlock.box.y, w: model.footerBlock.box.w, h: model.footerBlock.box.h,
      text: model.footerBlock.text, fontSizePt: model.footerBlock.fontSizePt,
      color: model.footerBlock.color, align: 'left', fontStack: bodyFont,
    }))
  }
  if (slideNumber != null && profile?.mode === 'theme-shell' && model.role !== 'cover') {
    const label = totalSlides ? `${slideNumber} / ${totalSlides}` : String(slideNumber)
    content.push(`<text x="${widthPx - 48}" y="${heightPx - 18}" font-family="${escapeXml(bodyFont)}" font-size="12" fill="${escapeXml(palette.textMuted)}" text-anchor="end">${escapeXml(label)}</text>`)
  }

  const safeGuide = showSafeRect
    ? `<rect x="${model.safeRect.x}" y="${model.safeRect.y}" width="${model.safeRect.w}" height="${model.safeRect.h}" fill="none" stroke="#16CF8C" stroke-width="1.5" stroke-dasharray="6 4" />`
    : ''

  const defsXml = defs.length ? `<defs>${defs.join('')}</defs>` : ''
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${widthPx} ${heightPx}" width="${widthPx}" height="${heightPx}">`,
    defsXml,
    ...layers,
    ...content,
    safeGuide,
    '</svg>',
  ].join('\n')
}
