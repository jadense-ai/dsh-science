// 打包供 Host Node 端离线运行的 PDF.js 提取入口：内置几何桩与 WorkerMessageHandler 避免运行时外部路径解析失败。
import './pdf-polyfills.js'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs'

if (!globalThis.pdfjsWorker) {
  globalThis.pdfjsWorker = pdfjsWorker
}

export { pdfjsLib }
