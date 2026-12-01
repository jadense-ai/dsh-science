// Host 纯文本提取无需画布光栅化，预先提供最小几何对象桩以消除 PDF.js 在无 GUI Node 进程中的无害告警。
globalThis.DOMMatrix ??= class DOMMatrix {}
globalThis.ImageData ??= class ImageData {}
globalThis.Path2D ??= class Path2D {}
