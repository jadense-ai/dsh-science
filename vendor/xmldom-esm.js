// 静态打包入口（esbuild -> dist/xmldom.js）：显式重导出具名 ESM 接口，避免 CJS 包装丢失具名导出。
export { DOMParser, XMLSerializer } from '@xmldom/xmldom'
