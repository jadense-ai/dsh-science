// 确定性零 LLM 科研与竞赛质检引擎 + SHA-256 证据防篡改账本：
// 1. Stage-1 大纲学术实质门禁：Ghost Deck 行动标题核验、open_ledger 防越界、结论驻留页/参考文献页/竞赛要素、版式节奏；
// 2. 成稿硬核校验：数值溯源（含中文万/亿与科学计数法）、preserve_asset SHA-256 原图锁与纵横比误差 < 1%、
//    Safe Content Rect 碰撞检测、CJK 视觉溢出与反省略号检测、字号底线、水印前景对比度、Q&A 双向回跳与双语语速估算；

import { createHash } from 'node:crypto'
import { estimateFormulaExtent } from './slides-omml.js'
import { resolveSlideRenderModel } from './slides-template-preview.js'
import { contrastRatio, getScenarioPreset } from './slides-theme.js'
import {
  detectTruncationAntiPatterns,
  estimateSpeakingTimeSec,
  estimateTextLayout,
} from './slides-typography.js'

const GENERIC_NON_ASSERTION_TITLES = [
  /^(?:研究)?(?:背景|引言|绪论|概述|简介|动机)$/,
  /^(?:研究)?(?:方法|方案|技术路线|系统架构|模型结构|模型设计)$/,
  /^(?:实验)?(?:结果|分析|评估|对比|消融实验|测试结果)$/,
  /^(?:总结|结论|展望|未来工作|致谢|谢谢|感谢聆听)$/,
  /^(?:introduction|background|motivation|overview|related\s+work|method(?:s|ology)?|approach|architecture|experiments?|results?|evaluation|discussion|conclusion(?:s)?|summary|future\s+work|thank\s+you|thanks|q\s*&\s*a)$/i,
]

const AI_CLICHE_PATTERNS = [
  { re: /深度赋能|全面赋能|多维赋能|生态闭环|底层逻辑|抓手|组合拳/g, label: '空洞互联网/AI 腔套话' },
]

const PROMPT_LEAK_RE = /(?:negative\s*prompt\s*:|--ar\s+\d+:\d+|masterpiece,\s*best\s*quality|Prompt\s*:\s*draw|生成提示词\s*[:：])/i

/** 从文本中提取有意义的定量数值（包含中文万/亿、百分号、科学计数法、p 值） */
export function extractNumericTokens(text) {
  const s = String(text || '')
  const re = /(?:\b\d+(?:\.\d+)?(?:\s*[×xX*]\s*10\^?[-+]?[0-9⁰¹²³⁴⁵⁶⁷⁸⁹]+|\s*[eE][-+]?\d+)?\s*(?:%|‰|万|亿|倍|ms|μs|ns|s|Hz|kHz|MHz|GHz|nm|μm|mm|cm|m|km|mg|g|kg|K|℃|eV|meV|dB|W|mW|V|mV|A|mA|Pa|MPa|GPa|GB|MB|TB|FPS|FLOPs)?|\bp\s*[<≤=]\s*0\.\d+)/g
  const tokens = []
  let m
  while ((m = re.exec(s)) !== null) {
    const raw = m[0].trim()
    // 排除纯年份 1900..2099 与单字序号 1..9
    if (/^(?:19|20)\d{2}$/.test(raw)) continue
    if (/^[0-9]$/.test(raw)) continue
    tokens.push(raw)
  }
  return [...new Set(tokens)]
}

function normalizeNumForLookup(tok) {
  return String(tok || '')
    .replace(/\s+/g, '')
    .replace(/[×xX*]/g, 'x')
    .toLowerCase()
}

function collectSlidePlainText(slide) {
  const parts = [slide?.title || '', slide?.subtitle || '', slide?.body || '', slide?.takeaway || '']
  if (slide?.slotFills) parts.push(...Object.values(slide.slotFills))
  if (Array.isArray(slide?.bullets)) {
    for (const b of slide.bullets) parts.push(typeof b === 'string' ? b : (b?.text || ''))
  }
  if (Array.isArray(slide?.columns)) {
    for (const c of slide.columns) {
      parts.push(c?.heading || '', c?.text || '', ...(Array.isArray(c?.bullets) ? c.bullets : []))
    }
  }
  if (Array.isArray(slide?.kpis)) {
    for (const k of slide.kpis) parts.push(String(k?.value ?? ''), String(k?.label ?? ''), String(k?.delta ?? ''))
  }
  if (Array.isArray(slide?.steps)) {
    for (const st of slide.steps) parts.push(String(st?.title ?? ''), String(st?.desc ?? ''))
  }
  if (slide?.table) {
    parts.push(...(slide.table.headers || []).map(String))
    for (const r of slide.table.rows || []) {
      for (const c of r || []) parts.push(typeof c === 'object' ? String(c?.text ?? '') : String(c ?? ''))
    }
  }
  if (Array.isArray(slide?.elements)) {
    for (const el of slide.elements) {
      if (el?.text) parts.push(String(el.text))
      if (Array.isArray(el?.bullets)) parts.push(...el.bullets.map(b => (typeof b === 'string' ? b : (b?.text || ''))))
    }
  }
  return parts.filter(Boolean).join('\n')
}

function rectIntersects(a, b) {
  if (!a || !b) return false
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

/**
 * Stage 1：大纲学术实质门禁（Ghost Deck Test、open_ledger、结论驻留页、场景必选要素、版式节奏）。
 */
export function validateDeckOutline(deck) {
  const blockers = []
  const warnings = []
  const slides = Array.isArray(deck?.slides) ? deck.slides : []
  const scenario = getScenarioPreset(deck?.scenario || 'defense')
  const followsSource = slides.some(s => s.templateSource != null)

  if (!slides.length) {
    blockers.push({ code: 'EMPTY_DECK', message: '演示文稿尚未包含任何幻灯片。' })
    return { ok: false, blockers, warnings }
  }

  // 1. Ghost Deck Test：检查常规内容页标题是否为完整陈述结论的行动标题
  let genericTitleCount = 0
  slides.forEach((s, idx) => {
    if (s.templateSource != null) return
    const role = s.role || (s.layout === 'cover' ? 'cover' : s.layout === 'section-divider' ? 'section' : 'content')
    const layout = s.layout || ''
    if (['cover', 'section', 'appendix'].includes(role) || ['toc', 'references', 'section-divider', 'cover'].includes(layout)) return
    const t = String(s.title || '').trim()
    if (!t) {
      blockers.push({ code: 'MISSING_TITLE', slideId: s.id, slideIndex: idx + 1, message: `第 ${idx + 1} 页缺少标题。` })
      return
    }
    if (scenario.requireActionTitles && GENERIC_NON_ASSERTION_TITLES.some(re => re.test(t))) {
      genericTitleCount += 1
      warnings.push({
        code: 'GHOST_DECK_GENERIC_TITLE',
        slideId: s.id,
        slideIndex: idx + 1,
        message: `第 ${idx + 1} 页标题「${t}」过于泛化（未通过 Ghost Deck 行动标题检验），建议改写为直接陈述核心发现或主张的短句。`,
      })
    }
  })
  if (genericTitleCount >= 3) {
    blockers.push({
      code: 'GHOST_DECK_FAILED',
      message: `共有 ${genericTitleCount} 页使用泛化标签标题（如“实验结果/方法介绍”），请改写为完整行动标题（Action Title）。`,
    })
  }

  // 2. 结论驻留页与参考文献页核验（拒绝空白 Thank You 结尾）
  const hasConclusionsQa = slides.some(s => s.layout === 'conclusions-qa' || s.role === 'ending')
  const lastMainSlide = [...slides].reverse().find(s => s.role !== 'appendix' && s.layout !== 'appendix-backup')
  const isEmptyThankYouEnding = lastMainSlide &&
    /^(?:thank\s*you|thanks|谢谢|感谢聆听|致谢)\s*[!！.]?$/i.test(String(lastMainSlide.title || '').trim()) &&
    !(lastMainSlide.bullets?.length >= 2) &&
    !(lastMainSlide.elements?.length >= 3)

  if (isEmptyThankYouEnding && lastMainSlide.templateSource == null) {
    blockers.push({
      code: 'EMPTY_THANK_YOU_ENDING',
      slideId: lastMainSlide.id,
      message: '禁止以空白 “Thank You / 谢谢” 页作为答辩收尾，请改为结论驻留页（conclusions-qa）保留 3 条核心结论供评委提问核对。',
    })
  } else if (!followsSource && scenario.requireConclusionsQa && !hasConclusionsQa) {
    warnings.push({
      code: 'MISSING_CONCLUSIONS_QA',
      message: `当前场景（${scenario.label}）建议包含结论驻留与 Q&A 页（layout: "conclusions-qa"）。`,
    })
  }

  if (!followsSource && scenario.requireReferences) {
    const hasRefs = slides.some(s => s.layout === 'references' || /参考文献|references/i.test(String(s.title || '')))
    if (!hasRefs) {
      warnings.push({
        code: 'MISSING_REFERENCES',
        message: `${scenario.label}建议补充参考文献页（layout: "references"）或确保每页左下角附带完整学术出处。`,
      })
    }
  }

  // 3. open_ledger 防越界核验：未验证/局限条目严禁作为已证实结论写入结论页
  const openLedger = Array.isArray(deck?.openLedger) ? deck.openLedger : []
  if (openLedger.length) {
    const conclusionSlides = slides.filter(s => s.layout === 'conclusions-qa' || s.role === 'ending' || /结论|conclusion/i.test(s.title || ''))
    for (const entry of openLedger) {
      const claim = typeof entry === 'string' ? entry : String(entry?.claim || entry?.text || '').trim()
      if (!claim || claim.length < 4) continue
      const keyPhrase = claim.slice(0, Math.min(claim.length, 14))
      for (const cs of conclusionSlides) {
        const txt = collectSlidePlainText(cs)
        const markedAsLimit = /(?:局限|不足|未来|待验证|尚未|limitation|future\s+work)/i.test(txt)
        if (txt.includes(keyPhrase) && !markedAsLimit) {
          blockers.push({
            code: 'OPEN_LEDGER_LEAK_TO_CONCLUSION',
            slideId: cs.id,
            message: `未验证/局限台账条目「${keyPhrase}」未经局限声明直接出现在结论页，存在学术夸大风险。`,
          })
        }
      }
    }
  }

  // 4. 竞赛 / 基金申报场景核心议题覆盖校验
  if (!followsSource && Array.isArray(scenario.requiredTopics) && scenario.requiredTopics.length) {
    const fullOutlineText = slides.map(collectSlidePlainText).join('\n')
    const missing = scenario.requiredTopics.filter(topic => !fullOutlineText.includes(topic))
    if (missing.length > 0) {
      warnings.push({
        code: 'SCENARIO_TOPICS_MISSING',
        message: `${scenario.label}大纲尚未显式覆盖以下评委关注维度：${missing.join('、')}。`,
      })
    }
  }

  // 5. 版式节奏校验：禁止连续 3 页采用完全相同的正文版式
  let streak = 1
  for (let i = 1; i < slides.length; i++) {
    const prev = slides[i - 1].layout || 'bullets-visual'
    const cur = slides[i].layout || 'bullets-visual'
    if (slides[i].templateSource == null && slides[i - 1].templateSource == null &&
        cur === prev && !['appendix-backup', 'section-divider'].includes(cur)) {
      streak += 1
      if (streak === 3) {
        warnings.push({
          code: 'MONOTONOUS_LAYOUT_STREAK',
          slideId: slides[i].id,
          slideIndex: i + 1,
          message: `第 ${i - 1}–${i + 1} 页连续 3 页使用相同版式（${cur}），建议穿插图表/表格/双栏/流程版式提升视觉节奏。`,
        })
      }
    } else {
      streak = 1
    }
  }

  return { ok: blockers.length === 0, blockers, warnings }
}

/**
 * 校验整份演示稿并生成 SHA-256 证据账本。
 */
export function validateDeck(deck, {
  profile = null,
  sourceTexts = [],
  assetHashes = {},
  assetDimensions = {},
  qaAttempt = 1,
} = {}) {
  const outlineCheck = validateDeckOutline(deck)
  const blockers = [...outlineCheck.blockers]
  const warnings = [...outlineCheck.warnings]
  const slides = Array.isArray(deck?.slides) ? deck.slides : []
  const scenario = getScenarioPreset(deck?.scenario || 'defense')
  const slideIdSet = new Set(slides.map(s => s?.id).filter(Boolean))

  // 构造用于数值溯源比对的权威源语料索引
  const evidencePool = [
    ...(Array.isArray(sourceTexts) ? sourceTexts : []),
    ...(Array.isArray(deck?.evidenceLedger) ? deck.evidenceLedger.map(e => JSON.stringify(e)) : []),
  ].join('\n')
  const hasEvidenceSource = evidencePool.trim().length > 0
  const normalizedPool = normalizeNumForLookup(evidencePool)

  let totalSpeakingSec = 0
  let checkedNumericCount = 0
  let ungroundedNumericCount = 0
  let checkedAssetsCount = 0

  slides.forEach((slide, idx) => {
    const slideNum = idx + 1
    const model = resolveSlideRenderModel(deck, slide, profile)
    const { safeRect, roleLayout, elements, titleBlock } = model
    const slideText = collectSlidePlainText(slide)

    // A. AI 腔与占位词/省略号检查
    for (const pat of AI_CLICHE_PATTERNS) {
      if (pat.re.test(slideText)) {
        warnings.push({
          code: 'AI_CLICHE',
          slideId: slide.id,
          slideIndex: slideNum,
          message: `第 ${slideNum} 页含${pat.label}，建议改用具体科研数据与机制表述。`,
        })
      }
      pat.re.lastIndex = 0
    }
    for (const anti of detectTruncationAntiPatterns(slideText)) {
      const target = anti.code === 'PLACEHOLDER_RESIDUE' ? blockers : warnings
      target.push({ code: anti.code, slideId: slide.id, slideIndex: slideNum, message: `第 ${slideNum} 页：${anti.message}` })
    }

    // B. 数值溯源 sourceCheck（当提供了论文/数据语料或证据台账时严格核对）
    if (hasEvidenceSource && model.role !== 'cover' && slide.layout !== 'references') {
      const nums = extractNumericTokens(slideText)
      for (const tok of nums) {
        checkedNumericCount += 1
        const normTok = normalizeNumForLookup(tok)
        const baseDigits = normTok.replace(/[^0-9.]/g, '')
        const matched = normalizedPool.includes(normTok) || (baseDigits.length >= 2 && normalizedPool.includes(baseDigits))
        const isDeclaredDerived = Array.isArray(slide.derivedNumbers) && slide.derivedNumbers.map(String).includes(tok)
        if (!matched && !isDeclaredDerived) {
          ungroundedNumericCount += 1
          warnings.push({
            code: 'UNGROUNDED_NUMBER',
            slideId: slide.id,
            slideIndex: slideNum,
            token: tok,
            message: `第 ${slideNum} 页出现数值「${tok}」未在输入文献/证据台账中检出，请核实来源或补充至 derivedNumbers。`,
          })
        }
      }
    }

    // C. Safe Content Rect 越界检查、CJK 溢出检查、字号底线检查、原图保真锁检查
    const safeRight = safeRect.x + safeRect.w
    const safeBottom = safeRect.y + safeRect.h
    for (const el of elements) {
      // 允许回跳徽标挂在安全区上方边带
      const isBackBadge = Boolean(el.linkSlideId) && el.h <= 36
      if (!isBackBadge && el.kind !== 'connector') {
        const tol = 10
        if (
          el.x < safeRect.x - tol ||
          el.y < safeRect.y - tol ||
          el.x + el.w > safeRight + tol ||
          el.y + el.h > safeBottom + tol
        ) {
          blockers.push({
            code: 'SAFE_RECT_OVERFLOW',
            slideId: slide.id,
            slideIndex: slideNum,
            elementId: el.id,
            message: `第 ${slideNum} 页元素 ${el.id} 超出模板安全内容区（Safe Content Rect），可能遮挡校徽/页眉横幅或页脚。`,
          })
        }
      }

      if (el.kind === 'text') {
        const fontPt = Number(el.fontSizePt || 18)
        const isLabelOrRef = ['label', 'kpi-label', 'meta'].includes(el.role) || slide.layout === 'references'
        const minPt = isLabelOrRef ? scenario.minLabelFontPt : scenario.minBodyFontPt
        if (fontPt < minPt) {
          warnings.push({
            code: 'FONT_BELOW_FLOOR',
            slideId: slide.id,
            slideIndex: slideNum,
            elementId: el.id,
            message: `第 ${slideNum} 页字号 ${fontPt}pt 低于场景底线（${minPt}pt），远排观众可能难以辨认。`,
          })
        }
        const joined = Array.isArray(el.bullets)
          ? el.bullets.map(b => `• ${typeof b === 'string' ? b : (b?.text || '')}`).join('\n')
          : String(el.text || '')
        const layoutEst = estimateTextLayout(joined, { boxWidthPx: el.w, boxHeightPx: el.h, fontSizePt: fontPt })
        if (layoutEst.overflowY && layoutEst.overflowRatio > 1.18) {
          blockers.push({
            code: 'CJK_TEXT_OVERFLOW',
            slideId: slide.id,
            slideIndex: slideNum,
            elementId: el.id,
            recommendedFontSizePt: layoutEst.recommendedFontSizePt,
            message: `第 ${slideNum} 页文本框 ${el.id} 内容纵向溢出（倍率 ${layoutEst.overflowRatio}×），建议精简文字或调至 ${layoutEst.recommendedFontSizePt}pt。`,
          })
        }
        // 水印重叠区对比度检查
        for (const wm of roleLayout.watermarkRegions || []) {
          if (rectIntersects(el, wm)) {
            const bg = model.palette.bg || '#FFFFFF'
            const cr = contrastRatio(el.color || model.palette.textPrimary, bg)
            if (cr < 4.5) {
              warnings.push({
                code: 'WATERMARK_LOW_CONTRAST',
                slideId: slide.id,
                slideIndex: slideNum,
                message: `第 ${slideNum} 页文字覆盖模板水印区且对比度仅 ${cr}:1（要求 ≥ 4.5:1）。`,
              })
            }
          }
        }
      }

      if (el.kind === 'formula' && el.latex) {
        const ext = estimateFormulaExtent(el.latex, el.fontSizePt || 22)
        if (ext.heightPx > el.h * 1.25) {
          warnings.push({
            code: 'FORMULA_HEIGHT_TIGHT',
            slideId: slide.id,
            slideIndex: slideNum,
            elementId: el.id,
            message: `第 ${slideNum} 页公式估算高度（${ext.heightPx}px）超出容器高度（${el.h}px），可能发生上下裁切。`,
          })
        }
      }

      if (el.kind === 'image' && el.assetId) {
        checkedAssetsCount += 1
        if (el.preserveAsset && el.expectedSha256 && assetHashes[el.assetId]) {
          if (assetHashes[el.assetId] !== el.expectedSha256) {
            blockers.push({
              code: 'PRESERVE_ASSET_HASH_MISMATCH',
              slideId: slide.id,
              slideIndex: slideNum,
              assetId: el.assetId,
              message: `第 ${slideNum} 页实验原图 ${el.assetId} SHA-256 哈希与登记原件不一致（preserve_asset 锁触发）。`,
            })
          }
        }
        const dims = assetDimensions[el.assetId]
        if (dims && dims.width > 0 && dims.height > 0 && el.stretchToFill === true) {
          const natAr = dims.width / dims.height
          const boxAr = el.w / Math.max(1, el.h)
          const distortion = Math.abs(natAr - boxAr) / natAr
          if (distortion > 0.01) {
            blockers.push({
              code: 'IMAGE_ASPECT_DISTORTION',
              slideId: slide.id,
              slideIndex: slideNum,
              assetId: el.assetId,
              message: `第 ${slideNum} 页图片 ${el.assetId} 纵横比畸变 ${(distortion * 100).toFixed(1)}%（严禁超过 1%）。`,
            })
          }
        }
      }
    }

    // D. 标题防超框检查
    if (titleBlock && titleBlock.text) {
      const tEst = estimateTextLayout(titleBlock.text, {
        boxWidthPx: titleBlock.box.w,
        boxHeightPx: titleBlock.box.h,
        fontSizePt: titleBlock.fontSizePt,
        lineHeight: 1.22,
      })
      if (tEst.lineCount > 2) {
        warnings.push({
          code: 'TITLE_TOO_LONG',
          slideId: slide.id,
          slideIndex: slideNum,
          message: `第 ${slideNum} 页标题预计折行 ${tEst.lineCount} 行，可能撑破模板标题分割线，请控制在 1–2 行内。`,
        })
      }
    }

    // E. Appendix Q&A 双向回跳链接校验
    if (model.role === 'appendix' || slide.layout === 'appendix-backup') {
      if (!slide.backLinkSlideId || !slideIdSet.has(slide.backLinkSlideId)) {
        warnings.push({
          code: 'APPENDIX_MISSING_BACKLINK',
          slideId: slide.id,
          slideIndex: slideNum,
          message: `第 ${slideNum} 页为 Q&A 备用页，但缺少有效的返回主答辩页链接（backLinkSlideId）。`,
        })
      }
    }

    // F. 演讲者备注语速估算与 Prompt 泄漏拦截
    if (slide.notes) {
      if (PROMPT_LEAK_RE.test(slide.notes)) {
        blockers.push({
          code: 'SPEAKER_NOTES_PROMPT_LEAK',
          slideId: slide.id,
          slideIndex: slideNum,
          message: `第 ${slideNum} 页演讲者备注检测到疑似生图 Prompt 泄漏，请清理后再导出。`,
        })
      }
      if (model.role !== 'appendix') {
        totalSpeakingSec += estimateSpeakingTimeSec(slide.notes).seconds
      }
    }
  })

  // G. 整场汇报时长核验（建议主片演讲时长 <= 目标时长的 90%）
  const targetDurationMin = Number(deck?.durationMin || scenario.defaultDurationMin || 15)
  const targetBudgetSec = Math.round(targetDurationMin * 60 * 0.9)
  if (totalSpeakingSec > targetBudgetSec * 1.15) {
    warnings.push({
      code: 'SPEAKING_TIME_OVERRUN',
      estimatedMin: Number((totalSpeakingSec / 60).toFixed(1)),
      targetMin: targetDurationMin,
      message: `预计主片演讲时长约 ${(totalSpeakingSec / 60).toFixed(1)} 分钟，超过 ${targetDurationMin} 分钟汇报的 90% 留白预算，建议精简备注或将细节移入 Appendix 备用页。`,
    })
  }

  // H. 计算本轮证据账本的 SHA-256 摘要
  const attempt = Math.max(1, Number(qaAttempt) || 1)
  const ledgerDigest = createHash('sha256')
    .update(JSON.stringify({
      deckId: deck?.id || '',
      revision: deck?.deckRevision || 1,
      templateSha256: profile?.sha256 || profile?.templateId || '',
      slideIds: slides.map(s => s?.id),
      assetHashes,
    }))
    .digest('hex')

  return {
    ok: blockers.length === 0,
    qaAttempt: attempt,
    blockers,
    warnings,
    metrics: {
      slideCount: slides.length,
      checkedNumericCount,
      ungroundedNumericCount,
      checkedAssetsCount,
      estimatedSpeakingSec: totalSpeakingSec,
      estimatedSpeakingMin: Number((totalSpeakingSec / 60).toFixed(1)),
      targetDurationMin,
    },
    qaReceipt: {
      verifiedAt: new Date().toISOString(),
      ledgerSha256: ledgerDigest,
      templateMode: profile?.mode || 'theme-shell',
      status: blockers.length === 0 ? 'passed' : 'retry_needed',
    },
  }
}
