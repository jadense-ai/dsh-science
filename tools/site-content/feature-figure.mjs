// 一张原创的地形图稿贯穿绘图方法、期刊排版及编辑状态。等高线、立体地表及剖面共享同一解析曲面。
import { icon } from './shared.mjs'
import { elevation } from './figure-surface.mjs'
import { renderFigureTypesetting } from './figure-typesetting.mjs'

const copy = {
  zh: {
    title: '<span>从科研配图</span><span>到可编辑图层</span>', guide: '查看绘图指南', prompt: 'AI 按需组合绘图方式', routes: '绘图方式',
    intro: '先按图型规划栏宽、面板与字体，再在工作区生成分层 SVG。从最终回复打开成品，直接改标注或移动部件。数据更新时，让 AI 重跑生成脚本即可。',
    methods: ['矢量绘图', '数据图表', 'AI 生图', '代码绘图'], editing: '用户正在编辑',
    plate: '地表形态与剖面', map: '等高线', relief: '立体地形', section: '沿 A–A′ 的剖面',
    alt: '同一处示意地形的等高线和立体形貌。沿橙色取样线绘出的剖面作为独立图层保留在图版中。',
  },
  en: {
    title: 'Editable layers in your journal figures', guide: 'Read the figure guide', prompt: 'AI combines drawing methods', routes: 'Drawing methods',
    intro: 'Plan the column width, panels and type before generating a layered SVG in the workspace. Open the figure from the final reply to edit a label or move a part. Ask the AI to rerun the script when the data changes.',
    methods: ['Vector drawing', 'Data charts', 'AI image generation', 'Code-based drawing'], editing: 'User is editing',
    plate: 'Surface topography', map: 'Contour map', relief: 'Shaded relief', section: 'Section along A–A′',
    alt: 'Contours and shaded relief show one illustrative landform. The editable profile follows the orange transect through the map.',
  },
}

const bandColors = ['#d4e3d7', '#bcdbd0', '#a3cbbf', '#82b5ad', '#699e9c', '#548a8d', '#487583', '#386370', '#2e5265', '#263f55']
const xy = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`
const line = points => 'M' + points.map(([x, y]) => xy(x, y)).join('L')
const samples = (count, f) => Array.from({length: count + 1}, (_, i) => f(i / count))

/** Marching squares 将高度场的峰和鞍部提取为多个闭合等值圈，不假定单中心或同心形态。 */
function contours() {
  const cols = 47, rows = 33, step = 4
  const grid = Array.from({length: rows * cols}, (_, i) => {
    const column = i % cols, row = Math.floor(i / cols)
    const x = column * step - 12, y = row * step - 14
    const border = !column || column === cols-1 || !row || row === rows-1
    return {x, y, z: border ? 0 : elevation((x-80)/59, (50-y)/55)}
  })
  return bandColors.map((_, band) => {
    const level = .045 + band * .099
    const edges = new Map()
    function intersection(a, b) {
      const key = a < b ? a * grid.length + b : b * grid.length + a
      if (!edges.has(key)) {
        const p = grid[a], q = grid[b], fraction = (level - p.z) / (q.z - p.z)
        edges.set(key, {point: [p.x + (q.x-p.x)*fraction, p.y + (q.y-p.y)*fraction], neighbors: []})
      }
      return key
    }
    function join(a,b) { edges.get(a).neighbors.push(b); edges.get(b).neighbors.push(a) }
    for (let row = 0; row < rows-1; row++) for (let column = 0; column < cols-1; column++) {
      const k = row*cols+column
      const corners = [k,k+1,k+cols+1,k+cols]
      const hits = []
      for (let side = 0; side < 4; side++) {
        const a = corners[side], b = corners[(side+1)%4]
        if ((grid[a].z >= level) !== (grid[b].z >= level)) hits.push(intersection(a,b))
      }
      if (hits.length === 2) join(hits[0],hits[1])
      if (hits.length === 4) {
        const centerHigh = corners.reduce((sum,corner)=>sum+grid[corner].z,0)/4 >= level
        if (centerHigh === (grid[k].z >= level)) { join(hits[0],hits[1]); join(hits[2],hits[3]) }
        else { join(hits[0],hits[3]); join(hits[1],hits[2]) }
      }
    }
    const loops = [], visited = new Set()
    for (const origin of edges.keys()) {
      if (visited.has(origin)) continue
      let key = origin, previous = -1
      const points = []
      while (!visited.has(key)) {
        visited.add(key)
        const edge = edges.get(key)
        points.push(edge.point)
        const next = edge.neighbors.find(neighbor => neighbor !== previous)
        previous = key
        key = next
      }
      loops.push(line(points)+'Z')
    }
    return `<path id="plate-band-${band}" pathLength="1" fill-rule="evenodd" d="${loops.join('')}"/>`
  }).join('')
}

function reliefPoint(x, y) {
  return [82 + 38 * x + 20 * y, 72 + 8 * x - 13 * y - 57 * elevation(x, y)]
}

const reliefRows = 23

function reliefStrips() {
  const strips = []
  // 按前后关系绘制四边面片，让迎光面偏暖、背光面偏蓝；每个色块都来自对应处的坡度。
  const nx = 32
  for (let row = 0; row < reliefRows; row++) {
    const paths = []
    const y = 1.05 - row * 2.1 / reliefRows
    const nextY = y - 2.1 / reliefRows
    for (let col = 0; col < nx; col++) {
      const x = -1.35 + col * 2.7 / nx
      const nextX = x + 2.7 / nx
      const z = elevation((x + nextX) / 2, (y + nextY) / 2)
      const light = Math.max(0, Math.min(1, .52 + (elevation(nextX, y) - elevation(x, nextY)) * 2.3))
      const warm = Math.min(1, z * .68 + light * .62)
      const rgb = [0, 1, 2].map(i => Math.round([50, 88, 98][i] * (1 - warm) + [247, 211, 145][i] * warm))
      const color = '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('')
      paths.push(`<path fill="${color}" stroke="${color}" stroke-width=".32" d="${line([reliefPoint(x, y), reliefPoint(nextX, y), reliefPoint(nextX, nextY), reliefPoint(x, nextY)])}Z"/>`)
    }
    strips.push(`<g id="plate-relief-row-${row}">${paths.join('')}</g>`)
  }
  return strips.join('')
}

function profile() {
  const points = samples(70, t => [10 + 140 * t, 80 - 60 * elevation((t * 2 - 1) * 1.18, .06)])
  return `<path class="plate-profile-fill" fill="#dae7df" d="${line(points)}L150 83H10Z"/>
    <path fill="none" class="figure-profile-line" pathLength="1" stroke="#265866" stroke-width="1.9" d="${line(points)}"/>`
}

/** 代码绘图小样和成稿复用同一组等高线。 */
function mapBands() {
  return `<rect width="160" height="100" fill="#e3e9db"/>${bandColors.map((color, i) =>
    `<use class="plate-contour" style="--band:${i}" fill="${color}" stroke="#f4f6e9" stroke-width=".6" href="#plate-band-${i}"/>`).join('')}`
}

function artwork() {
  return `<svg class="figure-defs" width="0" height="0" aria-hidden="true"><defs>
    <clipPath id="plate-map-clip"><rect width="160" height="100"/></clipPath>
    ${contours()}<g id="plate-map" clip-path="url(#plate-map-clip)">${mapBands()}</g>
    ${reliefStrips()}<g id="plate-relief">${Array.from({length: reliefRows}, (_, i) => `<use href="#plate-relief-row-${i}"/>`).join('')}</g>
  </defs></svg>`
}

/** 四种方法分别显出曲线构造、点与拟合、成像扫描行、抽取的等值圈。可见图元直接承接入场时钟。 */
function methodArt(method) {
  if (method === 'map') {
    return `<g class="method-map-ink" clip-path="url(#plate-map-clip)" fill="none" stroke-linejoin="round">
      ${bandColors.slice(1).map((_, i) => `<use class="method-isoline" href="#plate-band-${i + 1}" stroke="${i % 3 ? '#5e8a83' : '#315e62'}" stroke-width="${i % 3 ? .86 : 1.35}" style="--ink-delay:${i * 37}ms"/>`).join('')}</g>`
  }
  if (method === 'relief') {
    return Array.from({length: reliefRows}, (_, i) => `<use class="method-scan-row" href="#plate-relief-row-${i}" style="--ink-delay:${i * 22}ms"/>`).join('')
  }
  if (method === 'vector') {
    return `<g fill="none" stroke-linecap="round">
      <path class="method-stroke" pathLength="1" d="M17 77C37 77 48 29 66 29S92 81 120 56l19-18" stroke="#235766" stroke-width="3"/>
      ${[[17,77,37,77],[66,29,48,29],[66,29,84,29],[120,56,92,81]].map(([ax,ay,bx,by],i) => `<g style="--ink-delay:${i * 105}ms">
        <path class="method-tangent" pathLength="1" stroke="#77958e" d="M${ax} ${ay}L${bx} ${by}"/>
        <circle class="method-point" fill="#55797d" cx="${bx}" cy="${by}" r="2.6"/></g>`).join('')}
      ${[[17,77],[66,29],[120,56]].map(([x,y],i) => `<rect class="method-point" x="${x-3.5}" y="${y-3.5}" width="7" height="7" fill="#fffef8" stroke="#346f78" stroke-width="1.6" style="--ink-delay:${i * 180}ms"/>`).join('')}</g>`
  }
  const measurements = samples(20, t => {
    const x = 12 + t * 136
    const y = 80 - 60 * elevation((t * 2 - 1) * 1.18, .06)
    return [x, y]
  })
  const ribbon = [...measurements.map(([x,y],i)=>[x,y-5-3*Math.sin(i)]), ...measurements.map(([x,y],i)=>[x,y+5+3*Math.cos(i)]).reverse()]
  return `<path class="method-axis" pathLength="1" d="M11 20v65h138" fill="none" stroke="#849a92"/>
    <path class="method-ribbon" fill="#a9c9c2" d="${line(ribbon)}Z"/>
    <path class="method-stroke" pathLength="1" d="${line(measurements)}" stroke="#345d66" stroke-width="2.2" fill="none" style="--ink-delay:170ms"/>
    ${measurements.map(([x,y],i)=>`<circle class="method-point" cx="${x.toFixed(1)}" cy="${(y+5*Math.sin(i*2.6)).toFixed(1)}" r="2" fill="#a35236" style="--ink-delay:${50 + i * 21}ms"/>`).join('')}`
}

function journalPlate(c) {
  return `<svg class="figure-publication" viewBox="0 0 540 364" role="img" aria-label="${c.alt}">
    <text class="plate-title" x="23" y="37">${c.plate}</text><text class="plate-equation" x="517" y="36" text-anchor="end">z = f (x, y)</text>
    <g class="plate-panel plate-panel--map"><text class="plate-label" x="24" y="74">${c.map}</text>
      <svg class="figure-map-art" x="24" y="83" width="179" height="128" viewBox="0 0 160 100" preserveAspectRatio="none"><g clip-path="url(#plate-map-clip)">${mapBands()}</g>
        <path class="plate-transect" pathLength="1" d="M10.4 46.7H149.6"/>
        <g class="plate-point"><circle cx="10.4" cy="46.7" r="2"/><circle cx="149.6" cy="46.7" r="2"/></g>
        <g class="plate-transect-label"><text x="7" y="42">A</text><text x="146" y="42">A′</text></g></svg>
    </g>
    <text class="plate-label plate-panel--relief" x="219" y="74">${c.relief}</text>
    <g class="plate-panel plate-panel--profile" transform="translate(0 24)"><text class="plate-label" x="24" y="246">${c.section}</text>
      <svg x="24" y="250" width="492" height="61" viewBox="7 14 146 72" preserveAspectRatio="none">${profile()}</svg>
      <path class="plate-baseline" d="M34 309H506m-472-3v6m472-6v6"/><g class="plate-axis"><text x="29" y="324">A</text><text x="498" y="324">A′</text></g>
      <g class="plate-selection"><rect x="19" y="230" width="502" height="98" fill="none"/>
        ${[[19,230],[521,230],[19,328],[521,328]].map(([x,y])=>`<rect x="${x-2.7}" y="${y-2.7}" width="5.4" height="5.4" fill="#fff"/>`).join('')}</g>
    </g>
    <path class="plate-projection" pathLength="1" d="M35.6 142.8H16Q10 142.8 10 150V325Q10 333 17 333H34"/>
  </svg>`
}

export function renderFigureFeature({lang}) {
  const c = copy[lang]
  const sources = ['vector', 'data', 'relief', 'map']
  const transect = line(samples(100, t => reliefPoint((2 * t - 1) * 1.18, .06)))
  return `<section id="figure-story" class="figure-feature" aria-labelledby="figure-feature-title"><div class="figure-feature-inner">
    <header class="figure-feature-heading"><h2 id="figure-feature-title">${c.title}</h2>
      <a class="inline-action" href="guide.html#figures">${c.guide} ${icon('arrow')}</a></header>
    <p class="figure-feature-intro">${c.intro}</p>
    <div class="figure-flow">${artwork()}
      <div class="figure-sources"><h3>${c.prompt}</h3>
        <ul class="figure-methods" data-reveal aria-label="${c.routes}">${c.methods.map((name,i)=>`<li class="figure-method figure-method--${sources[i]}">
          <svg viewBox="0 0 160 100" aria-hidden="true">${methodArt(sources[i])}</svg><span>${name}</span></li>`).join('')}</ul>
        ${renderFigureTypesetting(lang)}
      </div>
      <div class="figure-press">
        <span class="figure-flow-trigger" data-figure-sequence data-reveal aria-hidden="true"></span>
        <div class="figure-sheet">${journalPlate(c)}<div class="figure-terrain-slot" data-figure-terrain aria-hidden="true">
          <svg class="plate-relief-fallback" viewBox="0 0 160 100"><use href="#plate-relief"/>
            <g class="plate-transect"><path d="${transect}" pathLength="1" stroke="#fff7d8" stroke-width="2.25"/><path d="${transect}" pathLength="1" stroke="#a84924" stroke-width="1.05"/></g>
          </svg></div>
          <span class="figure-editor-tag">${c.editing}</span>
        </div>
      </div>
    </div>
  </div></section>`
}
