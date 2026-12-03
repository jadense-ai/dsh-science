// 在隔离的官方宿主中经绘图库、保活画布和真实 RPC 验证删除、撤销与重开后的状态。
import assert from 'node:assert/strict'
import { createSolidPng } from '../src/plotfig-pixels.js'

const plotfig = (page, payload) => page.evaluate(async input => {
  const method = 'jadenseResearch/plotfig'
  const response = await fetch('/api/' + method, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, rpcId: crypto.randomUUID(), payload: input }),
  })
  const { result } = await response.json()
  if (!result?.ok) throw new Error(result?.error?.message || '绘图 RPC 失败')
  return result.value
}, payload)

export async function verifyPlotfigDeletion(page, origin) {
  const title = '底图删除验收'
  const dataUrl = 'data:image/png;base64,' + createSolidPng(220, 160, 42, 140, 90, 255).toString('base64')
  const { canvas: board } = await plotfig(page, { action: 'createCanvas', title: '底图原画布' })
  const upload = await plotfig(page, { action: 'uploadAsset', canvasId: board.id, title, dataUrl })
  const bitmap = upload.canvas.items[0]
  await plotfig(page, { action: 'saveProvider', provider: { id: 'deletion', name: 'Deletion fixture',
    protocol: 'openai-images', baseUrl: origin + '/v1', apiKey: 'local-image-fixture', setAsDefault: true,
    models: [{ id: 'fixture', name: 'Fixture' }] } })
  const heartbeat = page.waitForRequest(req => req.url().endsWith('/api/jadenseResearch/plotfig')
    && req.method() === 'POST' && req.postDataJSON()?.payload?.action === 'getLocks')
  await page.getByRole('button', { name: '科研绘图侧栏', exact: true }).last().click()
  const { sessionId } = (await heartbeat).postDataJSON().payload
  assert.ok(sessionId)
  await plotfig(page, { action: 'attachFigure', sessionId, figureId: bitmap.id })
  await plotfig(page, { action: 'setSessionState', sessionId, enabled: true })
  const libraryButton = page.getByRole('button', { name: '绘图库', exact: true }).first()
  await libraryButton.click()
  const library = page.getByRole('region', { name: '可编辑科研绘图库', exact: true })
  const card = library.getByRole('article').filter({ hasText: title })
  await card.dblclick()
  const editor = page.getByRole('region', { name: '科研绘图侧边面板', exact: true }).first()
  const tab = editor.getByRole('tab').filter({ hasText: title })
  await tab.waitFor()
  const record = (await plotfig(page, { action: 'listRecords' })).records.find(r => r.figureId === bitmap.id)
  const sessionCanvas = record.attachments.find(a => a.kind === 'session')
  assert.ok(sessionCanvas, '打开绘图库底图后应关联会话')
  const savedItem = async () => (await plotfig(page, { action: 'getCanvas', canvasId: sessionCanvas.canvasId })).canvas.items.find(i => i.id === bitmap.id)
  const waitSaved = async count => {
    for (let n = 0; n < 80; n++) {
      const item = await savedItem()
      if (item.layers.length === count) return item
      await page.waitForTimeout(100)
    }
    throw new Error('预期画板保存 ' + count + ' 层')
  }
  const inspector = editor.getByRole('complementary', { name: '图层与尺寸人工微调面板' })
  if (!await inspector.isVisible()) await editor.getByTitle('展开当前插图图层与微调栏').click()
  await inspector.getByRole('option').first().click()
  await inspector.getByRole('button', { name: '删除层', exact: true }).click()
  await editor.getByRole('tab').filter({ hasText: '0层' }).waitFor()
  const blank = await waitSaved(0)
  assert.equal(blank.kind, 'artboard')
  assert.deepEqual([blank.width, blank.height], [bitmap.width, bitmap.height])
  assert.ok(!blank.assetId && !blank.originalAssetId)
  assert.ok(await editor.locator('.jds-pf-stage').evaluate(el => el === document.activeElement))
  await page.keyboard.press('Control+z')
  assert.deepEqual((await waitSaved(1)).layers, bitmap.layers, '删除按钮消失后，快捷键一次撤销恢复原始位图图层')
  if (await editor.getByRole('button', { name: '收起图层与微调栏', exact: true }).isVisible())
    await editor.getByRole('button', { name: '收起图层与微调栏', exact: true }).click()

  const menu = editor.getByRole('button', { name: '管理插图《' + title + '》', exact: true })
  await menu.click()
  await page.getByRole('menuitem', { name: '删除插图', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '删除插图', exact: true })
  assert.match(await dialog.innerText(), /底图删除验收.*全部版本.*所有关联对话/)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await tab.waitFor()
  await editor.getByRole('button', { name: 'AI 生图' }).click()
  await editor.getByLabel('输入科研插图构图提示词').fill(title)
  await editor.getByRole('button', { name: '原位重生成新版本' }).click()
  await editor.getByText('v2 / 2', { exact: true }).waitFor({ timeout: 45000 })
  assert.equal((await plotfig(page, { action: 'getCanvas', canvasId: board.id })).canvas.items.length, 2)
  await menu.click()
  await page.getByRole('menuitem', { name: '从本对话移除', exact: true }).click()
  await tab.waitFor({ state: 'detached' })
  assert.equal((await plotfig(page, { action: 'getCanvas', canvasId: board.id })).canvas.items.length, 2)
  await plotfig(page, { action: 'attachFigure', sessionId, figureId: bitmap.id })
  await libraryButton.click()
  await card.click()
  await library.getByRole('button', { name: '选择继续编辑的对话' }).click()
  const newAttachment = page.waitForResponse(response => {
    if (!response.url().endsWith('/api/jadenseResearch/plotfig') || response.request().method() !== 'POST') return false
    const input = response.request().postDataJSON()?.payload
    return input?.action === 'attachFigure' && input.figureId === bitmap.id && input.sessionId !== sessionId
  })
  await page.getByRole('menuitem', { name: '在新对话继续', exact: true }).click()
  assert.ok((await (await newAttachment).json()).result.ok)
  await tab.waitFor()
  const shared = (await plotfig(page, { action: 'listRecords' })).records.find(r => r.figureId === bitmap.id)
  const sessions = shared.attachments.filter(a => a.kind === 'session')
  assert.equal(sessions.length, 2)
  assert.equal(shared.versionCount, 2)
  // 由画布永久删除，共享原画布的引用也须消失。
  await menu.click()
  await page.getByRole('menuitem', { name: '删除插图', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await tab.waitFor({ state: 'detached' })
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await plotfig(page, { action: 'getCanvas', canvasId: board.id })).canvas.items.length, 0)
  for (const { canvasId } of sessions) assert.equal((await plotfig(page, { action: 'getCanvas', canvasId })).canvas.items.length, 0)
  assert.equal((await plotfig(page, { action: 'listRecords' })).records.length, 0)

  // 未关联的副本通过记录自身菜单删除，即使详情面板收起也可使用。
  const source = await plotfig(page, { action: 'uploadAsset', canvasId: board.id, title, dataUrl })
  const duplicate = await plotfig(page, { action: 'duplicateRecord', figureId: source.canvas.activeFigureId, itemId: source.canvas.activeFigureId })
  await libraryButton.click()
  await library.getByRole('button', { name: '管理插图《' + duplicate.item.title + '》', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除插图', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual((await plotfig(page, { action: 'listRecords' })).records.map(r => r.figureId), [source.canvas.activeFigureId])
  await page.reload()
  await libraryButton.click()
  await library.getByRole('article').filter({ hasText: title }).waitFor()
  assert.equal(await library.getByRole('article').count(), 1)
}
