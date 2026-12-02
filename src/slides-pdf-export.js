// 纯本地离线多页 .pdf 导出器（基于 plotfig-pixels + dist/zip.js zlibSync，零外部二进制依赖）
// 与单文件离线可播放 .html 演讲台导出器（16:9/4:3 锁屏舞台 + P 键提词计时 + jadense-cite:// 脚注展示）。

import { zlibSync } from '../dist/zip.js'
import { decodePngRgba } from './plotfig-pixels.js'
import { estimateSpeakingTimeSec } from './slides-typography.js'

function encodePdfUtf16Title(title) {
  const s = String(title || 'Jadense Slides')
  let hex = 'FEFF'
  for (let i = 0; i < s.length; i++) {
    hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')
  }
  return `<${hex}>`
}

/**
 * 将多张幻灯片 PNG 字节无损打包为标准多页 PDF-1.7 文档（零 LibreOffice / 零 Chromium 依赖）。
 */
export function buildMultiPagePdfFromPngs(pngBuffers, { title = 'Jadense Slides' } = {}) {
  if (!Array.isArray(pngBuffers) || !pngBuffers.length) {
    throw new Error('缺少可导出为 PDF 的幻灯片渲染页。')
  }

  const encoder = new TextEncoder()
  const chunks = []
  let byteOffset = 0
  const offsets = [0]

  const pushText = str => {
    const b = encoder.encode(str)
    chunks.push(b)
    byteOffset += b.byteLength
  }
  const pushBytes = b => {
    chunks.push(b)
    byteOffset += b.byteLength
  }
  const startObj = id => {
    offsets[id] = byteOffset
    pushText(`${id} 0 obj\n`)
  }
  const endObj = () => pushText('\nendobj\n')

  pushText('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')

  // 对象 ID 分配：1=Catalog, 2=Pages, 每页占用 3 个对象 (Page, ContentStream, ImageXObject)
  const pageCount = pngBuffers.length
  const pageObjIds = Array.from({ length: pageCount }, (_, i) => 3 + i * 3)
  const infoObjId = 3 + pageCount * 3

  startObj(1)
  pushText('<< /Type /Catalog /Pages 2 0 R >>')
  endObj()

  startObj(2)
  pushText(`<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`)
  endObj()

  for (let i = 0; i < pageCount; i++) {
    const { width: w, height: h, data: rgba } = decodePngRgba(pngBuffers[i])
    const rgbRaw = new Uint8Array(w * h * 3)
    for (let p = 0; p < w * h; p++) {
      const a = rgba[p * 4 + 3] / 255
      // 与纯白纸面预混，避免打印透明通道变黑
      rgbRaw[p * 3] = Math.round(rgba[p * 4] * a + 255 * (1 - a))
      rgbRaw[p * 3 + 1] = Math.round(rgba[p * 4 + 1] * a + 255 * (1 - a))
      rgbRaw[p * 3 + 2] = Math.round(rgba[p * 4 + 2] * a + 255 * (1 - a))
    }
    const rgbCompressed = zlibSync(rgbRaw, { level: 6 })
    const pagePtW = Number((w * 0.75).toFixed(2))
    const pagePtH = Number((h * 0.75).toFixed(2))

    const pageId = 3 + i * 3
    const contentId = pageId + 1
    const imgId = pageId + 2

    startObj(pageId)
    pushText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePtW} ${pagePtH}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`)
    endObj()

    const stream = `q\n${pagePtW} 0 0 ${pagePtH} 0 0 cm\n/Im0 Do\nQ\n`
    const streamBytes = encoder.encode(stream)
    startObj(contentId)
    pushText(`<< /Length ${streamBytes.byteLength} >>\nstream\n`)
    pushBytes(streamBytes)
    pushText('endstream')
    endObj()

    startObj(imgId)
    pushText(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgbCompressed.byteLength} >>\nstream\n`)
    pushBytes(rgbCompressed)
    pushText('\nendstream')
    endObj()
  }

  startObj(infoObjId)
  pushText(`<< /Title ${encodePdfUtf16Title(title)} /Producer (Jadense Science Slides Engine) >>`)
  endObj()

  const totalObjects = infoObjId
  const xrefStart = byteOffset
  pushText(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= totalObjects; id++) {
    pushText(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  }
  pushText(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info ${infoObjId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  const out = new Uint8Array(byteOffset)
  let cursor = 0
  for (const c of chunks) {
    out.set(c, cursor)
    cursor += c.byteLength
  }
  return out
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 构建单文件 100% 离线可播放 HTML 演讲台：
 * - 固定原模板宽高比舞台（16:9 / 4:3）
 * - 支持方向键/空格翻页、F 键全屏、P 键切换演讲提词与倒计时面板、打印导出 PDF
 */
export function buildOfflinePresenterHtml(deck, slideSvgs, { profile = null } = {}) {
  const slideSize = profile?.slideSize || { widthPx: 1280, heightPx: 720 }
  const slides = Array.isArray(deck?.slides) ? deck.slides : []
  const payload = slides.map((s, idx) => ({
    index: idx + 1,
    id: s.id,
    title: s.title || `第 ${idx + 1} 页`,
    notes: s.notes || '',
    citations: Array.isArray(s.citations) ? s.citations : [],
    sec: estimateSpeakingTimeSec(s.notes || '').seconds,
    svg: slideSvgs[idx] || '',
  }))
  const encodedData = JSON.stringify(payload).replace(/<\/script/gi, '<\\/script')
  const durationMin = Number(deck?.durationMin || 15)

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(deck?.title || 'Jadense Science Presentation')}</title>
<style>
  :root { --bg: #0f172a; --panel: #1e293b; --ink: #f8fafc; --muted: #94a3b8; --jade: #16cf8c; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: var(--bg); color: var(--ink); font-family: "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif; overflow: hidden; }
  .shell { display: flex; flex-direction: column; height: 100%; }
  .main { flex: 1; display: flex; min-height: 0; }
  .stage-wrap { flex: 1; display: flex; align-items: center; justify-content: center; padding: 20px; min-width: 0; }
  .stage { width: 100%; max-width: calc((100vh - 96px) * ${slideSize.widthPx} / ${slideSize.heightPx}); aspect-ratio: ${slideSize.widthPx} / ${slideSize.heightPx}; background: #fff; border-radius: 6px; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
  .stage svg { width: 100%; height: 100%; display: block; }
  .presenter { width: 340px; background: var(--panel); border-left: 1px solid rgba(255,255,255,0.1); padding: 16px; display: none; flex-direction: column; gap: 12px; overflow-y: auto; }
  .presenter.open { display: flex; }
  .presenter h3 { margin: 0; font-size: 14px; color: var(--jade); }
  .notes { white-space: pre-wrap; line-height: 1.65; font-size: 14px; color: var(--ink); }
  .cites { font-size: 12px; color: var(--muted); border-top: 1px solid rgba(255,255,255,0.08); padding-top: 10px; }
  .bar { height: 48px; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; background: rgba(15,23,42,0.92); border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; }
  .bar-group { display: flex; align-items: center; gap: 8px; }
  button { background: rgba(255,255,255,0.08); color: var(--ink); border: 1px solid rgba(255,255,255,0.14); border-radius: 6px; padding: 5px 11px; cursor: pointer; font-size: 12px; }
  button:hover { background: rgba(22,207,140,0.2); border-color: var(--jade); }
  .timer { font-variant-numeric: tabular-nums; color: var(--jade); font-weight: 600; }
  @media print {
    html, body { background: #fff; overflow: visible; height: auto; }
    .bar, .presenter, .stage-wrap { display: none !important; }
    .print-deck { display: block !important; }
    .print-page { page-break-after: always; width: 100vw; aspect-ratio: ${slideSize.widthPx} / ${slideSize.heightPx}; }
    .print-page svg { width: 100%; height: 100%; display: block; }
  }
  .print-deck { display: none; }
</style>
</head>
<body>
<div class="shell">
  <div class="main">
    <div class="stage-wrap"><div class="stage" id="stage"></div></div>
    <aside class="presenter" id="presenter">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3>演讲者提词台 (P)</h3>
        <span class="timer" id="timer">00:00 / ${String(durationMin).padStart(2, '0')}:00</span>
      </div>
      <div id="slideMeta" style="font-size:12px;color:var(--muted);"></div>
      <div class="notes" id="notes"></div>
      <div class="cites" id="cites"></div>
    </aside>
  </div>
  <footer class="bar">
    <div class="bar-group">
      <strong>${escapeHtml(deck?.title || '科研PPT')}</strong>
      <span id="counter" style="color:var(--muted);"></span>
    </div>
    <div class="bar-group">
      <button onclick="go(-1)">← 上一页</button>
      <button onclick="go(1)">下一页 →</button>
      <button onclick="togglePresenter()">提词台 (P)</button>
      <button onclick="toggleTimer()">计时开始/暂停</button>
      <button onclick="window.print()">打印 / 存 PDF</button>
    </div>
  </footer>
</div>
<div class="print-deck" id="printDeck"></div>
<script>
const SLIDES = ${encodedData};
let idx = 0, running = false, elapsed = 0, handle = null;
const stage = document.getElementById('stage');
const notes = document.getElementById('notes');
const cites = document.getElementById('cites');
const counter = document.getElementById('counter');
const slideMeta = document.getElementById('slideMeta');
const timerEl = document.getElementById('timer');
const presenter = document.getElementById('presenter');
const printDeck = document.getElementById('printDeck');
printDeck.innerHTML = SLIDES.map(s => '<div class="print-page">' + s.svg + '</div>').join('');
function render() {
  const s = SLIDES[idx] || SLIDES[0];
  if (!s) return;
  stage.innerHTML = s.svg;
  counter.textContent = (idx + 1) + ' / ' + SLIDES.length + ' · ' + s.title;
  slideMeta.textContent = '本页预计讲述 ' + (s.sec || 30) + ' 秒';
  notes.textContent = s.notes || '（本页暂无演讲提词备注）';
  cites.innerHTML = s.citations.length
    ? '<strong>文献证据溯源</strong><br/>' + s.citations.map(c => (c.label || c.title || c.paperId || '') + (c.page ? ' p.' + c.page : '')).join('<br/>')
    : '';
}
function go(d) { idx = Math.max(0, Math.min(SLIDES.length - 1, idx + d)); render(); }
function togglePresenter() { presenter.classList.toggle('open'); }
function fmt(sec) { const m = Math.floor(sec/60), s = sec%60; return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0'); }
function toggleTimer() {
  running = !running;
  if (running) {
    handle = setInterval(() => { elapsed += 1; timerEl.textContent = fmt(elapsed) + ' / ${String(durationMin).padStart(2, '0')}:00'; }, 1000);
  } else { clearInterval(handle); }
}
document.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
  else if (e.key === 'Home') { idx = 0; render(); }
  else if (e.key === 'End') { idx = SLIDES.length - 1; render(); }
  else if (e.key === 'p' || e.key === 'P') { togglePresenter(); }
});
render();
</script>
</body>
</html>`
}
