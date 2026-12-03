import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { parseLayeredSvg } from '../src/plotfig-svg-import.js'
import { serializeItemToEditableSvg } from '../src/plotfig-export.js'
import { createSolidPng } from '../src/plotfig-pixels.js'

async function importSvg(xml) {
  const assets = {}
  const board = await parseLayeredSvg(Buffer.from(xml), async buffer => {
    const id = String(Object.keys(assets).length)
    assets[id] = 'data:image/svg+xml;base64,' + buffer.toString('base64')
    return { id }
  })
  return { board: { ...board, kind: 'artboard' }, assets }
}

test('Matplotlib groups, internal use references and native SVG text remain individually editable', async () => {
  const xml = '<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="70">' +
    '<defs><style>*{stroke-linecap:butt}</style><clipPath id="plot"><rect width="90" height="60"/></clipPath><path id="tick" d="M0 0v2"/></defs>' +
    '<g id="figure_1"><g id="axes_1"><g id="measurement" transform="translate(3 4)"><path clip-path="url(#plot)" d="M2 6h20v10" style="fill:none;stroke:red"/>' +
    '<g clip-path="url(#plot)"><use xlink:href="#tick" x="10" y="10" stroke="black"/></g></g>' +
    '<g id="text_1"><text x="15" y="50" style="font-size:8px;text-anchor:middle">Power</text></g></g></g></svg>'
  const {board, assets} = await importSvg(xml)
  assert.equal(board.counts.native, 3)
  assert.deepEqual([...new Set(board.layers.map(l => l.groupName))], ['axes_1'])
  const [line, tick, label] = board.layers
  assert.equal(line.svgGroupPath, 'axes_1 / measurement')
  assert.deepEqual([line.x,line.y,line.width,line.height,tick.x,tick.y], [5,10,20,10,13,14])
  line.stroke = '#00aa77'
  label.text = 'Wavelength'
  const svg = serializeItemToEditableSvg(board, assets)
  assert.match(svg, /aria-label="axes_1"/)
  assert.match(svg, /stroke="#00aa77"/)
  assert.match(svg, /x="15" y="50"[^>]*>Wavelength<\/text>/)
  assert.equal((await importSvg(svg)).board.counts.native, 3)
})

test('translated gradient and overflowing clipped series preserve original pixels and vector resources on export', async () => {
  await initWasm(await readFile(new URL('../dist/resvg.wasm', import.meta.url)))
  const xml = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="5 10 80 50">' +
    '<defs><linearGradient id="tone"><stop stop-color="#260" offset="0"/><stop stop-color="#8fe" offset="1"/></linearGradient>' +
    '<clipPath id="boundary"><rect x="4" y="5" width="16" height="13"/></clipPath></defs>' +
    '<g aria-label="specimen" transform="translate(11 13)"><rect width="30" height="25" fill="url(#tone)"/>' +
    '<path d="M1 10H45" stroke-width="4" stroke="#f56" clip-path="url(#boundary)"/></g>' +
    '<rect x="73" y="52" width="2" height="2"/></svg>'
  const {board, assets} = await importSvg(xml)
  assert.deepEqual(board.counts, {native:1,vectorFragments:2,embeddedImages:0})
  const svg = serializeItemToEditableSvg(board, assets)
  assert.match(svg, /<linearGradient id="import-0-tone"/)
  assert.match(svg, /clip-path="url\(#import-1-boundary\)"/)
  const pixels = svg => {
    const r = new Resvg(svg), image = r.render()
    try { return Buffer.from(image.pixels) } finally { image.free(); r.free() }
  }
  assert.deepEqual(pixels(svg), pixels(xml))
  board.layers[0].x += 10
  assert.notDeepEqual(pixels(serializeItemToEditableSvg(board, assets)), pixels(xml))
})

test('reject flattened and active artwork without accepting raster-only SVGs as editable figures', async () => {
  const png = createSolidPng(3, 3, 80, 90, 100, 255).toString('base64')
  const image = '<image width="100" height="50" href="data:image/png;base64,' + png + '"/>'
  const svg = body => '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">' + body + '</svg>'
  await assert.rejects(importSvg(svg('<g id="whole">' + image + '</g>')), /缺少可独立编辑/)
  await assert.rejects(importSvg(svg(image + '<path display="none" d="M0 0H10"/>')), /缺少可独立编辑/)
  const mixed = (await importSvg(svg(image + '<text x="2" y="20">A</text>'))).board
  assert.deepEqual(mixed.counts, { native:1, vectorFragments:0, embeddedImages:1 })
  const hidden = (await importSvg(svg('<circle r="2"/><g display="none"><text x="1" y="8">note</text></g>'))).board.layers[1]
  assert.equal(hidden.kind, 'text')
  assert.equal(hidden.visible, false)
  for (const unsafe of ['<script/>','<image href="file:///a.png"/>','<g onclick="alert(1)"/>']) await assert.rejects(importSvg(svg(unsafe)))
})
