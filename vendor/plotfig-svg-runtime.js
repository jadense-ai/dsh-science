// Bundled for the standalone DSH plugin. The existing preview WASM also measures
// clipped paths, glyph outlines and filter regions without rasterizing them.
export { default as svgPath } from 'svgpath'
export { default as transformMatrix } from 'svgpath/lib/transform_parse.js'
export { initWasm, Resvg } from '@resvg/resvg-wasm'
export { collectItemAssetIds, serializeItemToEditableSvg } from '../src/plotfig-export.js'
