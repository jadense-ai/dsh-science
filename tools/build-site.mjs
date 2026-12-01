// 从独立仓的包元数据、双语内容与 Plotfig 引擎离线生成 GitHub Pages 文件。
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import zh from './site-content/zh.mjs'
import en from './site-content/en.mjs'
import { routes } from './site-content/shared.mjs'
import { documentPage } from './site-content/templates.mjs'
import { buildFigures } from './site-content/figures.mjs'
import { renderFeatures } from './site-content/features.mjs'
import { renderHome } from './site-content/home.mjs'
import { renderInstall, renderGuide } from './site-content/manual.mjs'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const pages = { home: renderHome, features: renderFeatures, install: renderInstall, guide: renderGuide }

export async function buildSite(output = join(repo, 'docs')) {
  const {version} = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
  const catalog = await buildFigures(output)
  for (const [lang, copy] of Object.entries({zh, en})) {
    const dir = lang === 'zh' ? output : join(output, 'en')
    await mkdir(dir, {recursive: true})
    for (const [page, render] of Object.entries(pages)) {
      const context = {lang, copy, version, page, catalog, root: lang === 'zh' ? '' : '../'}
      const html = documentPage({...context, content: render(context)})
      await writeFile(join(dir, routes[page]), html.replace(/[ \t]+$/gm, ''))
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await buildSite()
  console.log('Built the bilingual release site in docs/.')
}
