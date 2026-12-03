// Run with node --test test/docs-home-motion-browser.mjs against the built, offline home page.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const home = new URL('../docs/index.html', import.meta.url).href
const mobileHome = new URL('../docs/en/index.html', import.meta.url).href
let browser
before(async () => {
  browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
})
after(async () => { await browser?.close() })

async function openHome(t, { url = home, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options })
  t.after(() => page.close())
  await page.goto(url)
  return page
}

async function showStage(page, center = true) {
  await page.locator('.trace-stage').evaluate((stage, center) => {
    if (center) stage.scrollIntoView({ block: 'center', behavior: 'instant' })
    else {
      const bounds = stage.getBoundingClientRect()
      scrollBy({ top: bounds.top - innerHeight + bounds.height / 3, behavior: 'instant' })
    }
  }, center)
}

const openState = page => page.locator('.trace-cite').getAttribute('aria-expanded')
const dwellMs = 800

test('A glimpse and a fast pass never run the preview; a sustained second visit opens once in place', async t => {
  const page = await openHome(t, { url: mobileHome, viewport: { width: 390, height: 844 } })
  await showStage(page, false)
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
  await showStage(page)
  await page.waitForTimeout(dwellMs / 2)
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
  await showStage(page)
  await page.waitForTimeout(dwellMs / 2)
  assert.equal(await openState(page), 'false')
  const position = await page.evaluate(() => scrollY)
  await page.waitForSelector('.trace-stage.is-open', { timeout: dwellMs })
  assert.equal(await page.evaluate(() => scrollY), position)
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true)
  assert.equal(page.url(), mobileHome)
  await page.locator('.trace-cite').click()
  await showStage(page)
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
})

test('The original passage rests fully open before the evidence highlight begins', async t => {
  const page = await openHome(t, { reducedMotion: 'no-preference' })
  const pauseMs = await page.locator('.trace-stage').evaluate(async stage => {
    const cite = stage.querySelector('.trace-cite')
    cite.focus()
    await Promise.allSettled(stage.getAnimations({ subtree: true }).map(animation => animation.finished))
    await new Promise(requestAnimationFrame)
    cite.click()
    await new Promise(requestAnimationFrame)
    const opening = stage.querySelector('.trace-clip').getAnimations()
      .find(animation => animation.transitionProperty === 'clip-path')
    const highlight = stage.querySelector('mark').getAnimations()
      .find(animation => animation.transitionProperty === 'background-size')
    return highlight.effect.getTiming().delay - opening.effect.getComputedTiming().endTime
  })
  assert.ok(pauseMs >= 600, `Expected a reading pause of at least 600ms, got ${pauseMs}ms`)
})

test('Keyboard focus takes over before autoplay; Enter, Escape and Space still work', async t => {
  const page = await openHome(t)
  await showStage(page)
  const citation = page.locator('.trace-cite')
  await citation.focus()
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
  await page.keyboard.press('Enter')
  assert.equal(await openState(page), 'true')
  await page.keyboard.press('Escape')
  assert.equal(await openState(page), 'false')
  await page.keyboard.press('Space')
  assert.equal(await openState(page), 'true')
})

test('Backgrounding restarts the dwell and a live reduced-motion preference cancels it', async t => {
  const page = await openHome(t)
  await showStage(page)
  await page.waitForTimeout(dwellMs / 2)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(dwellMs / 2)
  assert.equal(await openState(page), 'false')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(dwellMs + 250)
  assert.equal(await openState(page), 'false')
  await page.locator('.trace-cite').click()
  assert.equal(await openState(page), 'true')
})

test('Deep links open immediately and the original passage and link are readable without scripts', async t => {
  const page = await openHome(t, { url: home + '#evidence-training', reducedMotion: 'reduce' })
  assert.equal(await openState(page), 'true')
  await page.locator('.trace-cite').click()
  assert.equal(await openState(page), 'false')
  const staticPage = await openHome(t, { javaScriptEnabled: false })
  assert.equal(await staticPage.locator('.trace-paper mark').isVisible(), true)
  assert.equal(await staticPage.locator('.trace-cite').getAttribute('href'), 'https://arxiv.org/pdf/1706.03762v7#page=7')
})

test('A keyboard user can reverse a page transition and keep focus on the selected tab', async t => {
  const page = await openHome(t, { reducedMotion: 'no-preference' })
  await page.locator('#manuscript-audit-tab').focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('#manuscript-word').getAnimations().some(a => a.transitionProperty === 'opacity'))
  await page.keyboard.press('Home')
  await page.keyboard.press('End')
  const state = () => page.locator('.manuscript-stage').evaluate(stage => ({
    focus: document.activeElement.id,
    selected: stage.querySelector('[aria-selected="true"]').id,
    available: [...stage.querySelectorAll('[role="tabpanel"]:not([inert])')].map(panel => panel.id),
  }))
  assert.deepEqual(await state(), { focus: 'manuscript-word-tab', selected: 'manuscript-word-tab', available: ['manuscript-word'] })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.keyboard.press('ArrowLeft')
  assert.deepEqual(await state(), { focus: 'manuscript-audit-tab', selected: 'manuscript-audit-tab', available: ['manuscript-audit'] })
  assert.equal(await page.locator('#manuscript-word').isVisible(), false)
  assert.equal(await page.locator('.feature-tab-pages').first().evaluate(pages => pages.getAnimations({subtree: true}).length), 0)
})

test('Increasing desktop viewport height leaves the feature chapter heights content-driven', async t => {
  const page = await openHome(t, { viewport: {width: 1920, height: 900}, reducedMotion: 'reduce' })
  await page.evaluate(() => document.fonts.ready)
  const chapters = page.locator('.showcase, #compare-title, #manuscript-story, #figure-story, #slides-story, #research-workflow, .panorama')
  const heights = () => chapters.evaluateAll(sections => sections.map(section => section.offsetHeight))
  const original = await heights()
  assert.equal(original.length, 7)
  await page.setViewportSize({width: 1920, height: 1440})
  assert.deepEqual(await heights(), original)
})

test('Switching manuscript samples keeps the paper edges and following chapter in place', async t => {
  for (const url of [home, mobileHome]) {
    const page = await openHome(t, { url, reducedMotion: 'reduce' })
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.locator('#manuscript-audit-tab').scrollIntoViewIfNeeded()
      await page.evaluate(() => document.fonts.ready)
      const bounds = sample => page.locator(`#manuscript-${sample} .manuscript-leaf`).evaluate(leaf => {
        const paper = leaf.getBoundingClientRect()
        return {
          top: paper.top + scrollY,
          bottom: paper.bottom + scrollY,
          nextChapter: document.querySelector('#figure-story').getBoundingClientRect().top + scrollY,
        }
      })
      const original = await bounds('audit')
      for (const sample of ['word', 'audit']) {
        await page.locator(`#manuscript-${sample}-tab`).click()
        assert.deepEqual(await bounds(sample), original, `${url} at ${width}px: ${sample}`)
      }
    }
  }
})
