// 从 GitHub Pages 子路径验证真实发布文件，覆盖静态导航、同源矢量与 npm 制品边界。
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { copyFile, readFile, readdir, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { DOMParser } from '@xmldom/xmldom'
import { buildSite } from '../tools/build-site.mjs'
import { SCIENCE_COMMANDS } from '../src/science-commands.js'
import { SCHOLAR_SOURCES } from '../src/scholar-catalog.js'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const docs = join(repo, 'docs')
const baseUrl = 'https://jadense-ai.github.io/jadense-science/'
const basePath = new URL(baseUrl).pathname
const publicNpmSpec = '@jadense/science@1.0.4'
const publicArchive = 'jadense-science-1.0.4.tgz'
const publicDownloads = 'https://github.com/jadense-ai/jadense-science/releases/download/v1.0.4'
const editions = ['', 'en/']
const pages = editions.flatMap(prefix => ['index','features','install','guide'].map(page => `${prefix}${page}.html`))
const chapters = ['modes','search','library','reader','manuscript','figures','slides','workshop','account','migration','faq']
const source = (file, root = docs) => readFile(join(root, file), 'utf8')
const elements = (doc, tag) => Array.from(doc.getElementsByTagName(tag))

function parse(text, type) {
  const problems = []
  const doc = new DOMParser({onError: (level, message) => problems.push(`${level}: ${message}`)}).parseFromString(text, type)
  assert.deepEqual(problems, [])
  return doc
}

test('Bilingual HTML is complete, public, linked symmetrically and independent of external runtime assets', async () => {
  const documents = new Map()
  for (const page of pages) documents.set(page, parse(await source(page), 'text/html'))
  for (const [page, doc] of documents) {
    const english = page.startsWith('en/')
    assert.equal(doc.documentElement.getAttribute('lang'), english ? 'en' : 'zh-CN', page)
    assert.equal(elements(elements(doc, 'head')[0], 'title').length, 1, `${page} document title`)
    for (const name of ['h1', 'main', 'footer']) assert.equal(elements(doc, name).length, 1, `${page} ${name}`)
    const canonical = page.startsWith('en/') ? 'en/' : ''
    const file = page.split('/').at(-1)
    const links = elements(doc, 'link')
    const publicPath = file === 'index.html' ? '' : file
    const href = (lang) => links.find(link => link.getAttribute('hreflang') === lang)?.getAttribute('href')
    assert.equal(href('zh-CN'), baseUrl + publicPath)
    assert.equal(href('en'), baseUrl + 'en/' + publicPath)
    assert.equal(links.find(el => el.getAttribute('rel') === 'canonical')?.getAttribute('href'), baseUrl + canonical + publicPath)
    const all = elements(doc, '*')
    const ids = all.map(el => el.getAttribute('id')).filter(Boolean)
    assert.equal(new Set(ids).size, ids.length, `${page} contains duplicate ids`)
    const peer = all.find(el => el.hasAttribute('data-language'))
    assert.equal(new URL(peer.getAttribute('href'), baseUrl + page).href, baseUrl + (english ? '' : 'en/') + file)
    // 两种语言、四个入口都应在首次绘制前恢复发行页主题，并提供独立的键盘开关。
    const bootstrap = elements(doc, 'script').find(el => el.getAttribute('src')?.endsWith('/theme.js'))
    assert.ok(bootstrap && !bootstrap.hasAttribute('defer') && !bootstrap.hasAttribute('async'))
    assert.ok(all.indexOf(bootstrap) < all.indexOf(links.find(el => el.getAttribute('rel') === 'stylesheet')))
    const switches = elements(elements(doc, 'header')[0], 'button').filter(el => el.getAttribute('role') === 'switch')
    assert.equal(switches.length, 1)
    assert.equal(switches[0].getAttribute('aria-label'), english ? 'Dark theme' : '暗色主题')
    const metadata = elements(doc, 'script').find(el => el.getAttribute('type') === 'application/ld+json')
    assert.equal(JSON.parse(metadata.textContent)['@type'], 'SoftwareApplication')
    for (const element of all) {
      const name = element.localName
      const value = element.getAttribute('src') || element.getAttribute('href')
      if (!value) continue
      const url = new URL(value, baseUrl + page)
      const isRuntime = ['img','source','script'].includes(name) || (name === 'link' && ['stylesheet','icon','preload'].includes(element.getAttribute('rel')))
      if (isRuntime) assert.ok(url.href.startsWith(baseUrl), `${page} loads ${url.href}`)
      if (url.origin !== new URL(baseUrl).origin) continue
      assert.ok(url.href.startsWith(baseUrl), `${page} escapes project path: ${value}`)
      const relative = decodeURIComponent(url.pathname.slice(basePath.length)) + (url.pathname.endsWith('/') ? 'index.html' : '')
      assert.ok((await stat(join(docs, relative))).isFile(), `${page} → ${relative}`)
      if (url.hash && documents.has(relative)) {
        assert.ok(documents.get(relative).getElementById(decodeURIComponent(url.hash.slice(1))), `${page} → ${value}`)
      }
    }
    const rawHtml = await source(page)
    assert.doesNotMatch(rawHtml, /(?:file:\/\/\/|[A-Z]:[\\/](?:Users|jadense)[\\/]|\.env\.local)/i)
    if (file === 'guide.html') {
      for (const chapter of ['quickstart', ...chapters]) assert.ok(doc.getElementById(chapter), chapter)
      const mapEl = all.find(el => el.hasAttribute('data-workbench-map'))
      assert.ok(mapEl, `${page} missing interactive workbench map`)
      assert.equal(elements(mapEl, 'button').filter(el => el.hasAttribute('data-spot-trigger')).length, 6)
      for (const cmd of SCIENCE_COMMANDS) assert.ok(rawHtml.includes(cmd.slashTrigger), `${page} missing ${cmd.slashTrigger}`)
      for (const src of SCHOLAR_SOURCES) assert.ok(rawHtml.includes(src.name), `${page} missing scholar source ${src.name}`)
      assert.doesNotMatch(rawHtml, /绘图配置|新会话默认科研模式|六个学术来源|Search six academic sources|Image configuration/)
      const guideShots = new Set(elements(doc, 'img').map(img => img.getAttribute('src')).filter(src => src?.includes('screenshots/')))
      assert.equal(guideShots.size, 3, `${page} should only embed verified current screenshots`)
    }
    if (file === 'features.html') {
      assert.doesNotMatch(rawHtml, /绘图配置|九项受控 Agent 工具|Nine tools available|六个学术来源/)
      const toolRows = elements(doc.getElementById('agent-tools'), 'tbody')[0]
      assert.equal(elements(toolRows, 'tr').length, 10, `${page} should list all 10 controlled Agent tools`)
      assert.ok(toolRows.textContent.includes('jadense_plotfig_generate'))
      assert.ok(!toolRows.textContent.includes('jadense_plotfig_canvas'))
    }
    if (file === 'install.html') {
      assert.doesNotMatch(rawHtml, /选择「开启科研模式」|choose 开启科研模式|general-settings\.png/)
    }
  }
  for (const file of (await readdir(join(docs,'assets'))).filter(file => file.endsWith('.css'))) {
    for (const match of (await source('assets/'+file)).matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/g)) {
      if (match[1].startsWith('data:')) continue
      assert.doesNotMatch(match[1], /^(?:https?:|\/)/)
      assert.ok((await stat(resolve(docs, 'assets', match[1]))).isFile())
    }
  }
})

// 两种语言使用相同的章节与样张。未增强的 HTML 也应包含每一份内容。
for (const prefix of editions) {
  test(`The ${prefix || 'zh/'} home page retains its feature explanations and getting-started path`, async () => {
    const doc = parse(await source(prefix + 'index.html'), 'text/html')
    const all = elements(doc, '*')
    const hrefs = element => elements(element, 'a').map(link => link.getAttribute('href'))
    const sectionOf = element => {
      while (element && element.localName !== 'section') element = element.parentNode
      assert.ok(element, 'Expected the content within a home page section')
      return element
    }

    const toolbox = all.find(el => el.hasAttribute('data-showcase'))
    assert.ok(toolbox, 'Missing the research toolbox')
    const track = doc.getElementById('showcase-track')
    const previews = Array.from(track.childNodes).filter(el => el.localName === 'li')
    assert.deepEqual(previews.flatMap(hrefs), [
      '#compare-title', 'guide.html#library', 'guide.html#reader',
      '#manuscript-story', 'guide.html#figures',
    ])
    assert.ok(previews.every(card => elements(card, 'figcaption')[0]?.textContent.trim()))
    assert.ok(previews.every(card => card.getElementsByClassName('showcase-window').length === 1))

    for (const retired of ['showcase-jumps', 'home-compare', 'fs-story', 'feature-spread', 'spread-item', 'spread-art']) {
      assert.equal(doc.getElementsByClassName(retired).length, 0, 'Retired home content: ' + retired)
    }

    const featureChapters = [
      ['compare-title', /检索.*有据可查/, /search.*verify/i],
      ['manuscript-story', /论文写作.*Word/, /draft.*Word/i],
      ['figure-story', /科研配图.*可编辑图层/, /editable layers.*journal figures/i],
      ['slides-story', /在对话中规划.*演示稿/, /plan a research presentation in chat/i],
      ['research-workflow', /科研模式.*严谨/, /edits.*submission/i],
    ]
    const main = elements(doc, 'main')[0]
    const homeSections = Array.from(main.childNodes).filter(el => el.localName === 'section')
    assert.deepEqual(homeSections, [
      sectionOf(doc.getElementById('hero-title')), toolbox,
      ...featureChapters.map(([bookmark]) => doc.getElementById(bookmark)),
      sectionOf(doc.getElementById('overview-title')), doc.getElementById('start'),
    ])
    for (const [bookmark, chineseTopic, englishTopic] of featureChapters) {
      const feature = doc.getElementById(bookmark)
      assert.equal(feature?.localName, 'section', 'Bookmark should identify an independent section: ' + bookmark)
      assert.equal(feature.parentNode, main, 'Feature should be a top-level chapter: ' + bookmark)
      const headings = elements(feature, 'h2')
      assert.equal(headings.length, 1, 'Each chapter has its own heading: ' + bookmark)
      const title = headings[0].textContent.trim()
      assert.match(title, prefix ? englishTopic : chineseTopic)
    }

    const evidenceChapter = doc.getElementById('compare-title')
    const excerpts = elements(evidenceChapter, 'blockquote')
    assert.equal(excerpts.length, 1, 'One citation opens one verifiable passage')
    assert.equal(elements(excerpts[0], 'mark')[0]?.textContent, '100,000 steps or 12 hours')
    const originalPage = 'https://arxiv.org/pdf/1706.03762v7#page=7'
    const answer = doc.getElementById('trace-answer')
    assert.equal(sectionOf(answer), evidenceChapter)
    const reply = answer.getElementsByClassName('trace-reply')[0]
    assert.deepEqual(hrefs(reply), [originalPage], 'Without scripting, the inline citation opens the original page')
    assert.ok(hrefs(excerpts[0].parentNode).includes(originalPage), 'Read the original paper from the expanded passage')
    assert.ok(!doc.getElementById('evidence-training').hasAttribute('hidden'), 'The printed passage is readable offline without JavaScript')
    assert.match(evidenceChapter.textContent, /CNKI/)
    assert.match(evidenceChapter.textContent, /Web of Science/)

    function samplePanels(bookmark, count) {
      const section = doc.getElementById(bookmark)
      const controls = elements(section, '*').find(el => el.hasAttribute('data-tab-list'))
      assert.ok(controls.hasAttribute('hidden'), 'Only reveal tabs after progressive enhancement')
      const tabs = elements(controls, 'button')
      assert.equal(tabs.length, count)
      assert.equal(tabs.filter(tab => tab.hasAttribute('data-default')).length, 1)
      return tabs.map(tab => {
        assert.ok(tab.getAttribute('id') && tab.textContent.trim())
        const panel = doc.getElementById(tab.getAttribute('data-tab-target'))
        assert.equal(sectionOf(panel), section)
        assert.ok(panel.hasAttribute('data-tab-panel') && !panel.hasAttribute('hidden'))
        return panel
      })
    }
    const [audit, word] = samplePanels('manuscript-story', 2)
    for (const item of ['14', '22', '29', '3.5 cm', '35 mm', 'DOI']) assert.ok(audit.textContent.includes(item))
    assert.ok(elements(word, 'table').length && word.textContent.includes('(1)'))
    for (const style of ['GB/T 7714', 'Nature']) assert.ok(word.textContent.includes(style))
    const slideChapter = doc.getElementById('slides-story')
    assert.ok(slideChapter.textContent.includes('/jds-slides'))
    assert.match(slideChapter.textContent, prefix ? /local tools/i : /本地工具/)
    for (const ext of ['pptx', 'pdf']) assert.ok(slideChapter.textContent.toLowerCase().includes(ext))
    for (const tag of ['button', 'input', 'a']) assert.equal(elements(slideChapter, tag).length, 0)

    const figureChapter = doc.getElementById('figure-story')
    const methods = prefix ? ['Vector drawing', 'Data charts', 'AI image generation', 'Code-based drawing'] : ['矢量绘图', '数据图表', 'AI 生图', '代码绘图']
    assert.deepEqual(elements(figureChapter, 'li').map(li => li.textContent.trim()), methods, 'Four parallel ways to draw the figure')
    const stages = prefix ? ['AI combines drawing methods', 'Format for the journal'] : ['AI 按需组合绘图方式', '按期刊要求排版']
    const sources = figureChapter.getElementsByClassName('figure-sources')[0]
    assert.deepEqual(elements(sources, 'h3').map(h => h.textContent.trim()), stages, 'Journal layout follows the drawing methods in the same column')
    const sheet = figureChapter.getElementsByClassName('figure-sheet')[0]
    assert.equal(sheet.getElementsByClassName('figure-editor-tag')[0].textContent, prefix ? 'User is editing' : '用户正在编辑')
    assert.doesNotMatch(figureChapter.textContent, /栏宽 · 字体 · 字号|改标注 · 移箭头 · 换子图|Column width · Typeface · Type size|Edit labels · Move arrows · Replace panels/)
    assert.equal(elements(figureChapter, 'input').length, 0, 'The workflow is readable without editing a sample')

    const skillsChapter = doc.getElementById('research-workflow')
    const presets = samplePanels('research-workflow', 3)
    assert.deepEqual(presets.map(panel =>
      elements(panel, 'dd').map(check => check.getAttribute('data-check-state'))), [
      ['on', 'off', 'off', 'off', 'off', 'off'],
      ['on', 'auto', 'auto', 'auto', 'auto', 'auto'],
      ['on', 'on', 'on', 'on', 'on', 'on'],
    ])
    const defaultPreset = elements(skillsChapter, 'button').find(tab => tab.hasAttribute('data-default'))
    assert.equal(defaultPreset.getAttribute('data-tab-target'), presets[1].getAttribute('id'))
    assert.equal(elements(skillsChapter.getElementsByClassName('harness-rules')[0], 'li').length, 4)
    const skills = elements(skillsChapter, 'details')
    const groups = [
      ['jds-search', 'jds-library', 'jds-xray', 'jds-card', 'jds-exemplar'],
      ['jds-ideate', 'jds-proposal'],
      ['jds-write', 'jds-polish', 'jds-docx'],
      ['jds-refs', 'jds-audit', 'jds-review', 'jds-check', 'jds-rebuttal'],
      ['jds-figure', 'jds-slides'],
    ]
    assert.equal(skills.length, groups.length)
    for (const [index, commands] of groups.entries()) {
      assert.equal(skills[index].getAttribute('name'), 'harness-stage')
      assert.ok(elements(skills[index], 'summary')[0].textContent.trim())
      for (const command of commands) assert.ok(skills[index].textContent.includes('/' + command), command)
    }
    assert.match(skillsChapter.textContent, /\.dsh\/skills\//)

    const panorama = doc.getElementsByClassName('home-features')[0]
    assert.ok(panorama, 'Missing the feature panorama')
    const cards = Array.from(panorama.getElementsByClassName('home-feature'))
    assert.equal(cards.length, 4)
    const guideLinks = new Set(cards.flatMap(card => {
      assert.ok(elements(card, 'h3').some(title => title.textContent.trim()), 'Feature title')
      assert.ok(elements(card, 'p').some(body => body.textContent.trim()), 'Feature explanation')
      const lightbox = elements(card, 'a').find(el => el.hasAttribute('data-lightbox'))
      assert.ok(lightbox, 'Screenshot opens in the viewer')
      const screenshot = elements(lightbox, 'img')[0]
      assert.ok(screenshot.getAttribute('alt').trim())
      assert.equal(lightbox.getAttribute('href'), screenshot.getAttribute('src'))
      assert.match(lightbox.getAttribute('href'), /screenshots\/[^/]+\.png$/)
      assert.ok(!elements(toolbox, 'img').some(img => img.getAttribute('src') === lightbox.getAttribute('href')))
      return hrefs(card)
    }))
    for (const anchor of ['library', 'figures', 'workshop', 'migration']) {
      assert.ok(guideLinks.has('guide.html#' + anchor), 'Missing guide link for ' + anchor)
    }

    assert.ok(!doc.getElementById('vector-gallery'), 'The standalone gallery belongs on the features page')

    const start = doc.getElementById('start')
    assert.equal(start?.localName, 'section', 'Home start section has #start bookmark')
    assert.match(doc.getElementById('start-title').textContent, /DeepSeek Harness/)
    const tabs = elements(start, 'button').filter(btn => btn.getAttribute('role') === 'tab')
    assert.deepEqual(tabs.map(tab => tab.textContent.trim()), prefix ? ['Via npm', 'Via archive'] : ['通过 npm', '通过压缩包'])
    assert.deepEqual(tabs.map(tab => tab.getAttribute('aria-selected')), ['true', 'false'])

    const npmPanel = doc.getElementById('start-panel-npm')
    const archivePanel = doc.getElementById('start-panel-archive')
    assert.ok(npmPanel && archivePanel, 'Both npm and archive panels exist on home page')

    const npmSteps = elements(npmPanel.getElementsByClassName('home-steps')[0], 'li')
    assert.equal(npmSteps.length, 3, 'Three npm installation steps')
    assert.ok(npmSteps[0].textContent.includes(publicNpmSpec))
    const npmCopy = elements(npmPanel, 'button').find(button => button.hasAttribute('data-copy-pkg'))
    assert.equal(npmCopy?.getAttribute('data-copy-pkg'), publicNpmSpec)
    assert.match(npmSteps[1].textContent, prefix ? /Add plugin.*Enable now/ : /添加插件.*立即启用/)
    assert.match(npmSteps[2].textContent, prefix ? /Start a conversation.*research mode/i : /开启对话.*科研模式/)
    const npmActions = hrefs(npmPanel.getElementsByClassName('home-actions')[0])
    assert.deepEqual(npmActions, ['https://www.npmjs.com/package/@jadense/science', 'install.html'])

    const archiveSteps = elements(archivePanel.getElementsByClassName('home-steps')[0], 'li')
    assert.equal(archiveSteps.length, 3, 'Three archive installation steps')
    assert.match(archiveSteps[0].textContent, /\.tgz/)
    assert.match(archiveSteps[1].textContent, prefix ? /Add plugin.*Enable now/ : /添加插件.*立即启用/)
    assert.match(archiveSteps[2].textContent, prefix ? /Start a conversation.*research mode/i : /开启对话.*科研模式/)
    const archiveActions = hrefs(archivePanel.getElementsByClassName('home-actions')[0])
    assert.equal(archiveActions.length, 2)
    assert.equal(archiveActions[0], `${publicDownloads}/${publicArchive}`)
    assert.equal(archiveActions[1], 'install.html#archive')

    assert.doesNotMatch(start.textContent, /PowerShell|dsh plugin|终端/i)
    assert.match(start.textContent, /\$DSH_HOME\/jadense\//)
    assert.ok(hrefs(start).includes('guide.html#faq'), 'Link to local storage locations')

    const installPage = parse(await source(prefix + 'install.html'), 'text/html')
    const methodButtons = elements(installPage, 'button').filter(btn => btn.getAttribute('data-choice') === 'method')
    assert.deepEqual(methodButtons.map(btn => btn.textContent.trim()), prefix ? ['Via npm', 'Via archive'] : ['通过 npm', '通过压缩包'])
    const windowsNpm = installPage.getElementById('desktop-windows')
    const windowsArchive = installPage.getElementById('archive-desktop-windows')
    assert.match(windowsNpm.textContent, prefix ? /Add plugin/i : /添加插件/)
    assert.ok(windowsNpm.textContent.includes(publicNpmSpec))
    assert.doesNotMatch(windowsNpm.textContent, /dsh plugin --profile desktop add/)
    assert.match(windowsArchive.textContent, prefix ? /\.tgz.*Add plugin/is : /\.tgz.*添加插件/s)
    assert.doesNotMatch(windowsArchive.textContent, /dsh plugin --profile desktop add/)
    const macNpm = installPage.getElementById('desktop-macos')
    const macArchive = installPage.getElementById('archive-desktop-macos')
    assert.ok(macNpm.textContent.includes(`dsh plugin --profile desktop add ${publicNpmSpec}`))
    assert.doesNotMatch(macNpm.textContent, /\.tgz/)
    assert.ok(macArchive.textContent.includes(`dsh plugin --profile desktop add "$PWD/${publicArchive}"`))
    assert.ok(hrefs(installPage).includes(`${publicDownloads}/SHA256SUMS`))
    assert.ok(hrefs(installPage).includes('#upgrade'))
    const upgrade = installPage.getElementById('upgrade')
    assert.ok(upgrade.hasAttribute('open'))
    assert.deepEqual(elements(upgrade, 'pre').map(command => command.textContent), [
      'dsh plugin --profile desktop remove @jadense/dsh-science',
      'dsh plugin --profile web remove @jadense/dsh-science',
    ])
  })
}

test('Legacy bookmarks replace the home URL for either language and leave native guide anchors alone', async () => {
  const js = await source('assets/site.js')
  for (const prefix of editions) {
    for (const hash of ['install', ...chapters, 'top', 'vector-gallery']) {
      const url = new URL(baseUrl + prefix + '?from=readme#' + hash)
      let destination
      url.replace = value => { destination = value }
      const document = {body: {dataset: {page: 'home'}}, querySelector: () => null, getElementById: () => null}
      const context = {location: url, URL, document, window: {addEventListener() {}}}
      runInNewContext(js, context)
      if (hash === 'top') assert.equal(destination, undefined)
      else if (hash === 'vector-gallery') assert.equal(destination, baseUrl + prefix + 'features.html?from=readme#vector-gallery')
      else assert.equal(destination, baseUrl + prefix + (hash === 'install' ? 'install.html?from=readme' : `guide.html?from=readme#${hash}`))
      document.body.dataset.page = 'guide'
      destination = undefined
      runInNewContext(js, context)
      assert.equal(destination, undefined)
    }
  }
})

test('The committed pages, catalog and sixteen editable 183 mm SVG files reproduce offline', async t => {
  const output = await mkdtemp(join(tmpdir(), 'jadense-science-pages-'))
  t.after(() => rm(output, {recursive: true, force: true}))
  await buildSite(output)
  const catalog = JSON.parse(await source('samples/catalog.json'))
  assert.equal(catalog.length, 8)
  assert.equal(new Set(catalog.map(entry => entry.id)).size, 8)
  const figures = []
  for (const lang of ['zh','en']) {
    assert.equal((await readdir(join(docs,'samples',lang))).filter(name => name.endsWith('.svg')).length, 8)
    for (const entry of catalog) {
      const item = entry[lang]
      assert.ok(item.panels.length && item.title)
      assert.match(entry.reference.url, /^https:\/\//)
      assert.equal(item.svg, `samples/${lang}/${entry.id}.svg`)
      figures.push(item.svg)
      const svg = parse(await source(item.svg), 'image/svg+xml')
      assert.equal(svg.documentElement.getAttribute('width'), '183mm')
      assert.ok(elements(svg, 'path').length > 0 && elements(svg, 'text').length > 0)
      assert.equal(elements(svg, 'image').length, 0)
    }
  }
  for (const file of [...pages, 'assets/figure-terrain.js', 'assets/three-LICENSE.txt', 'samples/catalog.json', ...figures]) {
    assert.ok((await source(file)) === (await source(file, output)), `Regenerate ${file} with npm run docs:build`)
  }
})

function npmPackPaths(cwd) {
  const npmCli = process.env.npm_execpath
  // npm test 提供真实 npm CLI；单独 node --test 时使用 PATH 的 npm。
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts']
  let command = 'npm'
  let argv = args
  if (npmCli) {
    command = process.execPath
    argv = [npmCli, ...args]
  } else if (process.platform === 'win32') {
    command = 'cmd.exe'
    argv = ['/d', '/c', 'npm.cmd', ...args]
  }
  const text = execFileSync(command, argv, {cwd, encoding:'utf8'})
  const [{files}] = JSON.parse(text)
  return files.map(file => file.path)
}

test('npm packing includes the built plugin and excludes local archives and site sources', async t => {
  const manifest = await readFile(join(repo, 'package.json'), 'utf8')
  const runtimeFiles = JSON.parse(manifest).files.filter(file => file.startsWith('dist/'))
  const packedPaths = npmPackPaths(repo)
  assert.ok(packedPaths.includes('src/host.js'))
  assert.ok(packedPaths.includes('dist/client.js'))
  assert.deepEqual(packedPaths.filter(file => /^(?:src|dist)\/slides-/.test(file)), ['src/slides-skill.js'])
  assert.deepEqual(packedPaths.filter(file => file.startsWith('dist/')).sort(), runtimeFiles.sort())
  assert.ok(packedPaths.every(file => !/^(?:docs|tools|test|test-results|dev)\//.test(file)))

  const scratch = await mkdtemp(join(tmpdir(), 'jadense-science-pack-'))
  t.after(() => rm(scratch, {recursive: true, force: true}))
  await Promise.all([
    mkdir(join(scratch, 'dist')),
    mkdir(join(scratch, 'test-results')),
  ])
  const localFiles = [
    'dev-test.tgz',
    'dist/dev-test.tgz',
    'dist/dev-test.zip',
    'dist/dev-test.js',
    'test-results/dev-test.tgz',
  ]
  await Promise.all([
    copyFile(join(repo, '.gitignore'), join(scratch, '.gitignore')),
    writeFile(join(scratch, 'package.json'), manifest),
    writeFile(join(scratch, 'dist/client.js'), ''),
    ...localFiles.map(file => writeFile(join(scratch, file), 'local test fixture')),
  ])
  assert.deepEqual(npmPackPaths(scratch).sort(), ['dist/client.js', 'package.json'])
})
