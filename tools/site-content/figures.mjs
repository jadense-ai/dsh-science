// 发行站直接使用插件的图层、导出器和图注，网页与插件图库共享同一份科学内容。
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PLOTFIG_TEMPLATES } from '../../src/plotfig-templates.js'
import { buildTemplateArtboard } from '../../src/plotfig-samples.js'
import { sampleReferenceUrl } from '../../src/plotfig-sample-captions.js'
import { serializeDoubleColumnSample } from '../../src/plotfig-export.js'

const englishCategories = {
  'transport-section': 'Mechanism',
  'strategy-atlas': 'Comparison',
  'pipeline-3stage': 'Experiment',
  'ablation-compare': 'Quantitative results',
  'closed-loop': 'Optimization',
  'diffraction-workflow': 'Workflow',
  'terrain-architecture': 'Architecture',
  'thermal-storage-wheel': 'Review wheel',
}

const galleryCopy = {
  zh: {
    heading: '八幅可以拆开编辑的科研插图',
    homeHeading: '八幅科研图例，打开就能改',
    homeIntro: '从机理剖面到定量结果组合图，选择一种构图，放大查看标注与面板细节。在插件绘图库里选择同名样例，即可用自己的数据继续编辑。',
    intro: '这些图与插件绘图库使用同一组矢量图层。选一幅，切换语言，放大查看线条与排版。',
    types: '选择图型', edition: '图内文字', full: '放大查看', captions: '面板图注与数据说明',
    source: '图型参考', figure: '图', supplement: '补充图', synthetic: '原创示意与模拟数据',
    index: '图例', layers: '个可编辑图层', width: '双栏印刷宽度', cardTitle: '全部图例',
  },
  en: {
    heading: 'Eight figures you can take apart',
    homeHeading: 'Eight editable figures to start from',
    homeIntro: 'Pick a layout, from a mechanism diagram to a multi-panel results figure. Zoom in to inspect its labels and panels, then open the same example in the plugin gallery to edit it with your data.',
    intro: 'Each figure uses the same vector layers as the plugin gallery. Pick a figure, switch its language, or zoom in to inspect the artwork.',
    types: 'Choose a figure type', edition: 'Figure language', full: 'Enlarge figure', captions: 'Panel captions and data notes',
    source: 'Figure format reference', figure: 'Fig.', supplement: 'Supplementary Fig.', synthetic: 'Original schematics and simulated data',
    index: 'Figure', layers: 'editable layers', width: 'double-column print width', cardTitle: 'All eight figures',
  },
}

const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => escapeMap[char])

// 保留原始图注里的组合标签（b,c 或 c–e）。综述圆盘没有字母面板，沿用整图说明。
function panelCaptions(caption, lang) {
  const pattern = lang === 'zh'
    ? /(?:^|(?<=。))([a-f](?:[、–][a-f])?) (?=\S)/gu
    : /(?:^|(?<=\. ))([a-f](?:[,–][a-f])?), (?=\S)/gu
  const labels = []
  for (const match of caption.matchAll(pattern)) {
    // “c、d 共用色标”等对前序面板的回指是当前说明的一部分。
    if (!labels.length || match[1][0] > labels.at(-1)[1][0]) labels.push(match)
  }
  if (!labels.length) return [{ label: '', text: caption }]
  return labels.map((label, index) => ({
    label: label[1],
    text: caption.slice(label.index + label[0].length, labels[index + 1]?.index).trim(),
  }))
}

/** 在离线 Node 进程生成固定 ID 的双栏 SVG、按原序排列的目录及每幅图的真实图层数。 */
export async function buildFigures(docsDir) {
  const samplesDir = join(docsDir, 'samples')
  for (const lang of ['zh', 'en']) await mkdir(join(samplesDir, lang), { recursive: true })
  const catalog = []
  for (const template of PLOTFIG_TEMPLATES.filter((entry) => entry.reference)) {
    const { id, width, height, reference } = template
    const entry = { id, width, height, reference: { ...reference, url: sampleReferenceUrl(reference) } }
    for (const lang of ['zh', 'en']) {
      const item = buildTemplateArtboard(id, 'nature-jade', 'figure-' + id, undefined, lang)
      const svg = 'samples/' + lang + '/' + id + '.svg'
      await writeFile(join(docsDir, svg), serializeDoubleColumnSample(item), 'utf8')
      entry.layers = item.layers.length
      entry[lang] = {
        title: item.title,
        category: lang === 'zh' ? template.category : englishCategories[id],
        svg,
        panels: panelCaptions(item.sampleCaption, lang),
      }
    }
    catalog.push(entry)
  }
  await writeFile(join(samplesDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8')
  return catalog
}

const expandIcon = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8V3.5H8m4 0h4.5V8m0 4v4.5H12m-4 0H3.5V12"/></svg>'
const chevron = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 8 5 5 5-5"/></svg>'

export function renderGallery({ lang, root, catalog, page }) {
  const copy = galleryCopy[lang]
  const home = page === 'home'
  const reveal = home ? ' data-reveal' : ''
  const first = catalog[0]
  const artworkInfo = `<p><span>${copy.synthetic}</span><span aria-hidden="true"> · </span><span data-fig-layers>${first.layers}</span> ${copy.layers}</p>`
  const local = first[lang]
  const firstUrl = root + local.svg
  const ref = first.reference
  const refLabel = `${ref.journal} · ${ref.supplement ? copy.supplement : copy.figure} ${ref.figure}`
  // file:// 预览也能交互；HTTP 站点直接消费可独立复用的静态 catalog.json。
  const embedded = JSON.stringify(catalog).replace(/</g, '\\u003c')
  return `<section class="fg-section" id="vector-gallery" data-gallery data-root="${root}" data-lang="${lang}">
    <div class="fg-wrap">
      <header class="fg-heading"${reveal}><h2>${home ? copy.homeHeading : copy.heading}</h2><p>${home ? copy.homeIntro : copy.intro}</p></header>
      <nav class="fg-types"${reveal} aria-label="${copy.types}">${catalog.map((item, index) => `<a href="${root + item[lang].svg}" data-figure-id="${item.id}"${index === 0 ? ' aria-current="true"' : ''}>${item[lang].category}</a>`).join('')}</nav>
      <figure class="fg-exhibit"${reveal}>
        <div class="fg-toolbar">
          <span class="fg-number"><i aria-hidden="true"></i>${copy.index} <b data-fig-number>01</b><span> / ${String(catalog.length).padStart(2, '0')}</span></span>
          <div class="fg-editions" role="group" aria-label="${copy.edition}">${['zh','en'].map((edition) => `<a href="${root + first[edition].svg}" data-figure-lang="${edition}" lang="${edition}"${edition === lang ? ' aria-current="true"' : ''}>${edition === 'zh' ? '中文' : 'English'}</a>`).join('')}</div>
        </div>
        <div class="fg-paper"><a data-fig-zoom data-lightbox href="${firstUrl}" aria-label="${copy.full}" data-caption="${escapeHtml(local.title)}"><img data-fig-art src="${firstUrl}" alt="${escapeHtml(local.title)}" width="${first.width}" height="${first.height}" loading="lazy"></a></div>
        <figcaption class="fg-caption">
          <div><h3 data-fig-title>${escapeHtml(local.title)}</h3>${artworkInfo}</div>
          <a class="fg-expand" data-fig-zoom data-lightbox href="${firstUrl}" data-caption="${escapeHtml(local.title)}">${expandIcon}${copy.full}</a>
        </figcaption>
      </figure>
      <details class="fg-notes"${reveal}><summary>${copy.captions}${chevron}</summary>
        <div class="fg-notes-content"><ul data-fig-panels>${local.panels.map(({label,text}) => `<li>${label ? '<b>'+escapeHtml(label)+'</b>' : ''}<span>${escapeHtml(text)}</span></li>`).join('')}</ul>
        <p>${copy.source} <a data-fig-source data-normal="${copy.figure}" data-supplement="${copy.supplement}" href="${escapeHtml(ref.url)}">${escapeHtml(refLabel)}</a></p></div>
      </details>
      <script type="application/json" data-fig-catalog>${embedded}</script>
    </div>
  </section>`
}

/** 功能页同时列出八幅图，目录链接在关闭 JS 时仍直接打开对应原尺寸 SVG。 */
export function renderFigureIndex({ lang, root, catalog }) {
  return `<section class="fg-index fg-wrap"><h3>${galleryCopy[lang].cardTitle}</h3><div>${catalog.map((item) => {
    const local = item[lang]
    return `<a class="fg-tile" data-figure-pick="${item.id}" href="${root + local.svg}">
      <span class="fg-tile-art"><img loading="lazy" src="${root + local.svg}" width="${item.width}" height="${item.height}" alt=""></span>
      <span class="fg-tile-name"><small>${escapeHtml(local.category)}</small><strong>${escapeHtml(local.title)}</strong></span></a>`
  }).join('')}</div></section>`
}
