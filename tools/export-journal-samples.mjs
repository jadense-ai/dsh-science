// 从插件真实模板导出双栏图、可编辑文字、逐图图注和同源数据。运行 node tools/export-journal-samples.mjs <输出目录>。
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'
import { zipSync, strToU8 } from 'fflate'
import { PLOTFIG_TEMPLATES } from '../src/plotfig-templates.js'
import { buildTemplateArtboard } from '../src/plotfig-samples.js'
import { serializeDoubleColumnSample } from '../src/plotfig-export.js'
import { sampleReferenceUrl } from '../src/plotfig-sample-captions.js'
import { wettingHeight, roofTemperature } from '../src/plotfig-review-figures.js'
import { scanObservation } from '../src/plotfig-measurement-figure.js'
import { columnStudy } from '../src/plotfig-hydrology-figure.js'
import { alignmentStudy } from '../src/plotfig-optimization-figure.js'
import { diffractionStudy } from '../src/plotfig-diffraction-workflow.js'
import { terrainStudy } from '../src/plotfig-terrain-architecture.js'

const out = resolve(process.argv[2] || 'journal-samples')
const files = {}
const seq = (n) => Array.from({ length: n }, (_, i) => i)
function csv(name, columns, rows) {
  const content =
    [
      columns.join(','),
      ...rows.map((r) => r.map((v) => (typeof v === 'number' ? Number(v.toFixed(7)) : v)).join(',')),
    ].join('\r\n') + '\r\n'
  files['data/' + name + '.csv'] = strToU8(content)
}
csv(
  '01-wetting-front',
  ['time_s', 'K_mm2_s', 'height_mm'],
  [0.36, 0.16].flatMap((k) => [0, 2, 8, 16, 24, 36, 48, 60, 64].map((t) => [t, k, wettingHeight(t, k)])),
)
const climates = [
  [1, 1, 1],
  [1, 0.3, 1],
  [1, 1, 0.25],
]
csv(
  '02-roof-temperature',
  ['scenario', 'strategy', 'local_hour', 'surface_degC'],
  climates.flatMap((c, j) =>
    ['baseline', 'shade', 'air_gap', 'evaporation'].flatMap((name, s) =>
      seq(97).map((i) => [
        ['base', 'weak_airflow', 'limited_water'][j],
        name,
        i / 4,
        roofTemperature(i / 4, s, ...c),
      ]),
    ),
  ),
)
const scan = scanObservation()
csv(
  '03-film-scan',
  [
    'row_1based',
    'column_1based',
    'sample_in_row_acquisition_order',
    'x_um',
    'y_um_top_down',
    'truth_nm',
    'raw_nm',
    'corrected_nm',
    'residual_nm',
  ],
  scan.truth.flatMap((row, j) =>
    row.map((v, i) => [
      j + 1,
      i + 1,
      j % 2 ? 49 - i : i + 1,
      i / 6,
      j / 6,
      v,
      scan.raw[j][i],
      scan.corrected[j][i],
      scan.residual[j][i],
    ]),
  ),
)
const soil = columnStudy()
csv(
  '04-soil-water-raw',
  ['pair_1based', 'days', 'treatment', 'x_cm', 'depth_cm', 'volumetric_water_percent'],
  soil.readings.flatMap((pair, k) =>
    pair.flatMap((day, t) =>
      day.flatMap((g, i) =>
        g.flatMap((row, j) =>
          row.map((v, x) => [k + 1, soil.days[t], i ? 'covered' : 'bare', (x * soil.widthCm) / 26, j, v]),
        ),
      ),
    ),
  ),
)
csv(
  '04-soil-water-pairs',
  ['pair_1based', 'days', 'bare_mean_percent', 'covered_mean_percent'],
  soil.totals.flatMap((p, k) => p.map((v, i) => [k + 1, soil.days[i], ...v])),
)
const opt = alignmentStudy(),
  snap = opt.snapshot
csv(
  '05-alignment-search',
  ['measurement', 'theta_x_mrad', 'theta_y_mrad', 'adaptive_power', 'fixed_power'],
  opt.points.map((p, i) => [i + 1, ...p, opt.values[i], opt.baseline[i]]),
)
csv(
  '05-alignment-posterior',
  ['theta_x_mrad', 'theta_y_mrad', 'mean', 'sd', 'ucb'],
  seq(33).flatMap((j) =>
    seq(33).map((i) => {
      const x = (i * 6) / 32 - 3,
        y = 3 - (j * 6) / 32,
        o = snap.predict([x, y])
      return [x, y, o.mu, o.sigma, o.ucb]
    }),
  ),
)
const diffraction = diffractionStudy()
csv(
  '06-diffraction-profile',
  ['two_theta_deg', 'observed_au', 'fit_au', 'residual_au'],
  diffraction.x.map((x, i) => [x, diffraction.observation[i], diffraction.fit[i], diffraction.residual[i]]),
)
csv(
  '06-bragg-reflections',
  ['h', 'k', 'l', 'two_theta_deg', 'a_angstrom', 'fwhm_deg'],
  diffraction.hkl.map((h, i) => [...h, diffraction.peaks[i], diffraction.a, diffraction.width]),
)
const terrain = terrainStudy()
csv(
  '07-terrain-field',
  ['row', 'column', 'reference_normalized', 'mask', 'predicted_normalized', 'output_normalized'],
  terrain.observed.flatMap((r, j) =>
    r.map((v, i) => [j, i, v, terrain.mask[j][i], terrain.predicted[j][i], terrain.output[j][i]]),
  ),
)

const browser = await chromium.launch({ channel: process.env.DSH_SAMPLE_BROWSER || 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1140, height: 1200 }, deviceScaleFactor: 2 })
  for (const language of ['zh', 'en']) {
    const dir = join(out, language)
    await mkdir(dir, { recursive: true })
    const plates = [],
      captions = []
    for (const t of PLOTFIG_TEMPLATES.filter((t) => t.reference)) {
      const item = buildTemplateArtboard(t.id, 'nature-jade', 'figure-' + t.id, undefined, language)
      const svg = serializeDoubleColumnSample(item)
      const xml = svg.replace(/<\?xml[^>]*\?>\s*/, '')
      const file = t.id + '.svg'
      await writeFile(join(dir, file), svg)
      files[language + '/' + file] = strToU8(svg)
      // 放大后的 SVG 由浏览器按照实际字体排版，PNG 像素宽 2200，相当于 183 mm 上的 305 dpi。
      await page.setContent(
        '<html lang="' +
          language +
          '"><meta charset="utf-8"><style>body{margin:0}svg{display:block;width:1100px;height:auto}</style>' +
          xml +
          '</html>',
      )
      await page.evaluate(() => document.fonts.ready)
      const png = await page.locator('body>svg').screenshot({ path: join(dir, t.id + '.png') })
      files[language + '/' + t.id + '.png'] = png
      plates.push({ xml, height: Number(((183 * t.height) / t.width).toFixed(4)) })
      const ref = t.reference,
        fig = (ref.supplement ? 'Supplementary Fig. ' : 'Fig. ') + ref.figure
      captions.push(
        plates.length +
          '. ' +
          item.title +
          '\n' +
          item.sampleCaption +
          '\n' +
          ref.journal +
          ' (' +
          ref.year +
          '), ' +
          fig +
          '  ' +
          sampleReferenceUrl(ref),
      )
    }
    const captionsText = captions.join('\n\n') + '\n'
    await writeFile(join(dir, 'captions.txt'), captionsText)
    files[language + '/captions.txt'] = strToU8(captionsText)
    const css = plates
      .map(
        (p, i) =>
          '@page plate' +
          i +
          '{size:183mm ' +
          p.height +
          'mm;margin:0} section:nth-child(' +
          (i + 1) +
          '){page:plate' +
          i +
          '}',
      )
      .join('')
    await page.setContent(
      '<html lang="' +
        language +
        '"><meta charset="utf-8"><title>DSH · ' +
        (language === 'en' ? 'Scientific figures' : '论文图例') +
        '</title><style>' +
        css +
        'html,body{margin:0;padding:0}section{width:183mm;break-after:page}section:last-child{break-after:auto}img{display:block;width:183mm;height:auto}</style><body>' +
        // 每张 SVG 独立解析，防止同一汇编中的其他页借用其箭头、裁切或弧形文字路径。
        plates.map((p) => '<section><img src="data:image/svg+xml;base64,' + Buffer.from(p.xml).toString('base64') + '"></section>').join('') +
        '</body></html>',
    )
    await page.evaluate(async () => {
      await Promise.all(Array.from(document.images, (img) => img.decode()))
      await document.fonts.ready
    })
    const pdf = await page.pdf({
      path: join(out, 'figures-' + language + '.pdf'),
      preferCSSPageSize: true,
      printBackground: true,
    })
    files['figures-' + language + '.pdf'] = pdf
  }
  await writeFile(join(out, 'dsh-journal-figures.zip'), zipSync(files, { level: 6 }))
} finally {
  await browser.close()
}
