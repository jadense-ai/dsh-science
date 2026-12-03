// 离线幻灯片预览与公式回退图生成模块：
// 1. 调用静态打包的 dist/slides-math-svg.js（mathjax-full 离线子集）把公式转为纯路径 SVG；
// 2. 通过 Node Worker（dist/slides-preview-worker.js + resvg.wasm + NotoSansHans）离线光栅化单页预览、
//    2×2 接触表，原子写盘并返回 file_path 供模型 read_image 真实看图复核。

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { paperDirectory } from './files.js'
import { getPlotfigFonts } from './plotfig-font-catalog.js'
import { bundledFontFamily } from './plotfig-typography.js'
import {
  renderSlideToSvg,
  resolveSlideRenderModel,
  resolveSlideTemplateLayout,
} from './slides-template-preview.js'
import { renderLatexToSvg } from '../dist/slides-math-svg.js'

function collectFontSelectionForSlides(catalog, extraFamilies = []) {
  const paths = []
  const seenPath = new Set()
  const addPath = p => {
    if (p && !seenPath.has(p)) {
      seenPath.add(p)
      paths.push(p)
    }
  }
  const wanted = new Set([
    bundledFontFamily.toLowerCase(),
    ...extraFamilies.map(f => String(f || '').trim().toLowerCase()).filter(Boolean),
    'microsoft yahei',
    'pingfang sc',
    'arial',
    'segoe ui',
    'georgia',
    'simsun',
    'kaiti',
  ])

  // getPlotfigFonts 按字族及其别名索引，先装入当前页实际用到的字体。
  for (const name of wanted) {
    for (const face of catalog?.byName?.get(name)?.faces || []) addPath(face.path)
  }
  for (const face of catalog?.faces || []) {
    if (face.source === 'bundled') {
      addPath(face.path)
      continue
    }
    const fam = String(face.family || '').toLowerCase()
    const aliases = (face.aliases || []).map(a => String(a).toLowerCase())
    if (wanted.has(fam) || aliases.some(a => wanted.has(a))) {
      addPath(face.path)
    }
  }
  return {
    paths: paths.slice(0, 24),
    loadSystemFonts: false,
    defaultFontFamily: bundledFontFamily,
    sansSerifFamily: bundledFontFamily,
  }
}

export function getSlideFontFamilies(deck, slides, profile) {
  const families = new Set()
  for (const slide of slides) {
    const layout = resolveSlideTemplateLayout(deck, slide, profile)
    const fonts = layout.theme?.fonts || profile?.theme?.fonts || {}
    for (const family of Object.values(fonts)) {
      if (family) families.add(family)
    }
    for (const placeholder of [layout.titlePlaceholder, layout.subtitlePlaceholder, layout.bodyPlaceholder]) {
      if (placeholder?.fontLatin) families.add(placeholder.fontLatin)
      if (placeholder?.fontEa) families.add(placeholder.fontEa)
    }
    for (const slot of layout.filledSlots || []) {
      if (slot.style?.fontLatin) families.add(slot.style.fontLatin)
      if (slot.style?.fontEa) families.add(slot.style.fontEa)
    }
    for (const layer of layout.keptSourceLayers || []) {
      for (const family of layer.families || []) families.add(family)
    }
  }
  return [...families]
}

/** 启动离屏 Worker 批量将 SVG 字符串光栅化为 PNG Uint8Array */
export async function renderSvgsToPngs(svgs, { maxWidth = 1280, catalog = null, extraFamilies = [] } = {}) {
  if (!Array.isArray(svgs) || !svgs.length) return []
  const resolvedCatalog = catalog ?? await getPlotfigFonts()
  const fonts = collectFontSelectionForSlides(resolvedCatalog, extraFamilies)
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../dist/slides-preview-worker.js', import.meta.url), {
      workerData: { mode: 'render-svgs', svgs, maxWidth, fonts },
      execArgv: [],
    })
    worker.once('message', msg => resolve(Array.isArray(msg) ? msg.map(b => Buffer.from(b)) : []))
    worker.once('error', reject)
    worker.once('exit', code => {
      if (code !== 0) reject(new Error(`幻灯片离线渲染器异常退出（退出码 ${code}）。`))
    })
  })
}

/** 离屏将 plotfig 画板/插图序列化为真矢量 SVG 并同步生成高分 PNG 回退图（零 Host 外部依赖） */
export async function renderPlotfigToSvgAndPng(item, assetDataUrls = {}, { maxWidth = 1600, catalog = null } = {}) {
  const resolvedCatalog = catalog ?? await getPlotfigFonts()
  const fonts = collectFontSelectionForSlides(resolvedCatalog, [])
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../dist/slides-preview-worker.js', import.meta.url), {
      workerData: { mode: 'render-plotfig', item, assetDataUrls, maxWidth, fonts },
      execArgv: [],
    })
    worker.once('message', msg => resolve({ svg: msg?.svg || '', png: msg?.png ? Buffer.from(msg.png) : null }))
    worker.once('error', reject)
    worker.once('exit', code => {
      if (code !== 0) reject(new Error(`插图渲染器异常退出（退出码 ${code}）。`))
    })
  })
}

/** 为一组幻灯片中的所有公式离线生成纯路径 SVG 映射（及可选 PNG 回退字节供 .pptx <mc:Fallback> 使用） */
export async function buildMathSvgMapForSlides(deck, slides, profile, { includePngFallback = false, catalog = null } = {}) {
  const latexSet = new Map()
  for (const slide of slides) {
    const model = resolveSlideRenderModel(deck, slide, profile)
    for (const el of model.elements) {
      if (el.kind === 'formula' && el.latex && !latexSet.has(el.latex)) {
        latexSet.set(el.latex, {
          display: el.display !== false,
          color: el.color || model.palette.textPrimary,
          fontSizePx: Math.round((Number(el.fontSizePt) || 22) * (96 / 72)),
        })
      }
    }
  }

  const mathSvgByLatex = {}
  const pendingPngKeys = []
  const pendingPngSvgs = []

  for (const [latex, opts] of latexSet.entries()) {
    const rendered = renderLatexToSvg(latex, opts)
    if (rendered.svg) {
      const svgBytes = Buffer.from(rendered.svg, 'utf8')
      mathSvgByLatex[latex] = {
        ...rendered,
        svgBytes,
        dataUrl: `data:image/svg+xml;base64,${svgBytes.toString('base64')}`,
        pngBytes: null,
      }
      if (includePngFallback) {
        pendingPngKeys.push(latex)
        pendingPngSvgs.push(rendered.svg)
      }
    }
  }

  if (includePngFallback && pendingPngSvgs.length) {
    const pngs = await renderSvgsToPngs(pendingPngSvgs, { maxWidth: 960, catalog }).catch(() => [])
    pendingPngKeys.forEach((latex, idx) => {
      if (pngs[idx] && mathSvgByLatex[latex]) {
        mathSvgByLatex[latex].pngBytes = pngs[idx]
      }
    })
  }
  return mathSvgByLatex
}

/** 构造 2×2 缩略图接触表 SVG（让 AI 一次 read_image 即可核验最多 4 页的整体节奏与对齐） */
function buildContactSheetSvg(slidePngs, widthPx = 1280, heightPx = 720, labels = []) {
  const cols = slidePngs.length <= 1 ? 1 : 2
  const rows = Math.ceil(slidePngs.length / cols)
  const pad = 20
  const cellW = Math.round(widthPx * 0.5)
  const cellH = Math.round(heightPx * 0.5)
  const totalW = cols * cellW + (cols + 1) * pad
  const totalH = rows * (cellH + 26) + (rows + 1) * pad

  const items = slidePngs.map((pngBuf, i) => {
    const c = i % cols
    const r = Math.floor(i / cols)
    const x = pad + c * (cellW + pad)
    const y = pad + r * (cellH + 26 + pad)
    const href = `data:image/png;base64,${Buffer.from(pngBuf).toString('base64')}`
    const lbl = labels[i] || `Slide ${i + 1}`
    return [
      `<rect x="${x - 1}" y="${y - 1}" width="${cellW + 2}" height="${cellH + 2}" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />`,
      `<image href="${href}" x="${x}" y="${y}" width="${cellW}" height="${cellH}" preserveAspectRatio="none" />`,
      `<text x="${x}" y="${y + cellH + 18}" font-family="${bundledFontFamily}, sans-serif" font-size="13" fill="#334155">${lbl.replace(/[<>&"]/g, '')}</text>`,
    ].join('')
  })

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}">`,
    `<rect width="${totalW}" height="${totalH}" fill="#F1F5F9" />`,
    ...items,
    '</svg>',
  ].join('\n')
}

export async function atomicPublishPng(filePath, pngBuf) {
  const dir = join(filePath, '..')
  await mkdir(dir, { recursive: true })
  const tmp = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(tmp, pngBuf, { flag: 'wx', mode: 0o600 })
    await rename(tmp, filePath)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

/**
 * 渲染单页或 2×2 接触表预览 PNG 并落盘至工作区 `.jadense/slides-previews/<deckId>/`，返回供 read_image 读取的 file_path。
 */
export async function writeSlidePreview({
  deck,
  slideIndices = [0],
  profile,
  mediaUrlByPath = {},
  assetsById = {},
  cwd,
  contactSheet = false,
  showSafeRect = false,
  catalog = null,
}) {
  if (!cwd || !isAbsolute(cwd)) throw new Error('当前会话缺少可存放演示预览的工作目录。')
  const slides = Array.isArray(deck?.slides) ? deck.slides : []
  if (!slides.length) throw new Error('演示文稿为空，无法生成预览。')

  const limit = contactSheet ? 4 : 1
  if (!Array.isArray(slideIndices) || !slideIndices.length || slideIndices.length > limit) {
    throw new Error(`当前预览需选择 1 至 ${limit} 页。`)
  }
  if (slideIndices.some(i => !Number.isSafeInteger(i) || i < 0 || i >= slides.length)) {
    throw new Error(`预览页索引必须是 0 到 ${slides.length - 1} 之间的整数。`)
  }
  const targetIndices = slideIndices
  const targetSlides = targetIndices.map(i => slides[i])

  const assetUrlById = {}
  for (const [aid, meta] of Object.entries(assetsById || {})) {
    if (meta?.bytes) {
      assetUrlById[aid] = `data:${meta.mime || 'image/png'};base64,${Buffer.from(meta.bytes).toString('base64')}`
    }
  }
  const mathSvgByLatex = await buildMathSvgMapForSlides(deck, targetSlides, profile)
  const extraFamilies = getSlideFontFamilies(deck, targetSlides, profile)
  const warnings = new Set()

  const svgs = targetSlides.map((slide, k) =>
    renderSlideToSvg(deck, slide, {
      profile,
      mediaUrlByPath,
      assetUrlById,
      mathSvgByLatex,
      showSafeRect,
      slideNumber: targetIndices[k] + 1,
      totalSlides: slides.length,
      warnings,
    }),
  )

  const pngs = await renderSvgsToPngs(svgs, {
    maxWidth: contactSheet ? 800 : 1280,
    catalog,
    extraFamilies,
  })

  let finalPng = pngs[0]
  if (contactSheet && pngs.length > 1) {
    const labels = targetIndices.map(i => `#${i + 1} ${slides[i].title || ''}`.slice(0, 42))
    const sheetSvg = buildContactSheetSvg(
      pngs,
      profile?.slideSize?.widthPx || 1280,
      profile?.slideSize?.heightPx || 720,
      labels,
    )
    const [sheetPng] = await renderSvgsToPngs([sheetSvg], { maxWidth: 1400, catalog })
    finalPng = sheetPng || finalPng
  }

  const dir = await paperDirectory(cwd, join('.jadense', 'slides-previews', deck.id), true)
  const digest = createHash('sha256').update(deck.id).update(finalPng).digest('hex').slice(0, 20)
  const tag = contactSheet ? `sheet-${targetIndices.map(i => i + 1).join('_')}` : `s${targetIndices[0] + 1}`
  const filePath = join(dir, `${tag}-${digest}-r${deck.deckRevision || 1}.png`)
  await atomicPublishPng(filePath, finalPng)

  return {
    deckId: deck.id,
    deckRevision: deck.deckRevision || 1,
    slideIndices: targetIndices,
    slideIds: targetSlides.map(s => s.id),
    contactSheet: Boolean(contactSheet),
    file_path: filePath,
    ...(warnings.size ? { warnings: [...warnings] } : {}),
  }
}
