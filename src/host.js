// 注册账号、边缘服务、双模科研提示词装配、本地结构化文献库 RPC 与阅读器原件二进制流。
import { Account } from './account.js'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bundledFontFamily, bundledFontFiles, embedPlotfigFonts } from './plotfig-typography.js'
import { AccountStorage } from './storage.js'
import { NativeModels } from './native-models.js'
import { Services, registerTools, sidebarMethods } from './services.js'

function registerRpcGroup(ctx, prefix, methods, dispatch, errorCode) {
  for (const method of methods) {
    ctx.connection.fetch.register({
      path: `${prefix}/${method}`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const { rpcId, payload } = await request.json()
        let result
        try {
          result = { ok: true, value: await dispatch(method, payload, request.signal) }
        } catch (error) {
          result = {
            ok: false,
            error: {
              code: error?.code || errorCode,
              message: error?.message || '操作未完成，请稍后重试。',
              details: error?.status ? { status: error.status } : {},
            },
          }
        }
        return Response.json(
          { type: 'server-response', rpcId, result },
          { headers: { 'Cache-Control': 'no-store' } },
        )
      },
    })
  }
}

export const name = 'dsh-science'
export const inject = ['connection', 'credentials', 'settings', 'tools', 'sessions', 'workspaceRegistry']
export function apply(ctx) {
  const storage = new AccountStorage()
  const account = new Account(storage)
  const services = new Services(ctx, account, storage.root, storage.dataRoot)
  const models = new NativeModels(ctx, account)
  services.installHarness()

  const sync = async () => {
    try {
      await models.sync()
      account.modelError = null
    } catch (error) {
      account.modelError = error.message
    }
  }
  const unsubscribe = account.onChange(() => {
    void sync()
  })
  ctx.effect(() => () => {
    unsubscribe()
    account.dispose()
  })
  registerTools(ctx, services)
  registerRpcGroup(
    ctx,
    '/api/jadenseAccount',
    ['status', 'logout', 'startBrowser', 'openBrowser', 'cancelBrowser', 'checkInStatus', 'checkIn'],
    async (method, input) => {
      const view = await account.run(method, input)
      if (method === 'checkInStatus' || method === 'checkIn' || view.browser?.status === 'superseded') return view
      await sync()
      return { ...view, modelError: account.modelError }
    },
    'account-error',
  )
  registerRpcGroup(
    ctx,
    '/api/jadenseResearch',
    sidebarMethods,
    async (method, input = {}, signal) => {
      let session
      if (input.sessionId)
        session = ctx.sessions.get?.(input.sessionId) ?? (await ctx.sessions.open?.(input.sessionId))
      return services.run(method, input, session, signal)
    },
    'research-error',
  )

  // 向客户端原生学术阅读器流式返回经目录边界核验的本地 PDF 二进制字节。
  ctx.connection.fetch.register({
    path: '/api/jadensePaper/pdf',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const body = await request.json()
        let session = null
        if (body?.sessionId) {
          session = ctx.sessions.get?.(body.sessionId) ?? (await ctx.sessions.open?.(body.sessionId))
        }
        const projectPath = body?.projectPath
          ? await services.authorizeWorkspacePath(body.projectPath, session)
          : null
        const { bytes, filename } = await services.paperStore.readPdfBytes({
          scope: body?.scope || 'auto',
          session,
          projectPath,
          id: body?.id,
        })
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Cache-Control': 'no-store',
            'X-Jadense-Filename': encodeURIComponent(filename || 'paper.pdf'),
          },
        })
      } catch (error) {
        return Response.json(
          { error: error?.message || '无法读取论文 PDF 原件。' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    },
  })

  // 浏览器可按需载入随包的两种 OFL 字形。系统字体文件只在 Host 本地用于预览。
  ctx.connection.fetch.register({
    path: '/api/jadensePlotfig/font',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const weight = new URL(request.url, 'http://127.0.0.1').searchParams.get('weight')
      const filename = bundledFontFiles[weight === '700' ? 1 : 0]
      const bytes = await readFile(new URL('../dist/' + filename, import.meta.url))
      return new Response(bytes, { headers: { 'Content-Type': 'font/otf', 'Cache-Control': 'private, max-age=86400' } })
    },
  })

  // 向科研绘图无限画布返回本地不可变图像资产字节（支持强缓存与 CSP 沙箱隔离）。
  ctx.connection.fetch.register({
    path: '/api/jadensePlotfig/asset',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        let canvasId = ''
        let figureId = ''
        let assetId = ''
        let renderFonts = false
        if (request.method === 'GET') {
          const u = new URL(request.url, 'http://127.0.0.1')
          canvasId = u.searchParams.get('canvasId') || ''
          figureId = u.searchParams.get('figureId') || ''
          assetId = u.searchParams.get('assetId') || ''
          renderFonts = u.searchParams.get('renderFonts') === '1'
        } else {
          const body = await request.json()
          canvasId = body?.canvasId || ''
          figureId = body?.figureId || ''
          assetId = body?.assetId || ''
        }
        const { bytes, mime, filename } = await services.plotfig.store.readAssetBytes(canvasId, assetId, figureId)
        let content = bytes
        let csp = "default-src 'none'; sandbox"
        if (renderFonts && mime === 'image/svg+xml') {
          const svg = bytes.toString('utf8')
          if (svg.toLowerCase().includes(bundledFontFamily.toLowerCase()) && /<text[\s>]/.test(svg)) {
            // img 与导出的内嵌子图都看不到编辑台的 @font-face，资产池内保存的原件仍可重绘。
            content = await embedPlotfigFonts(svg, new Set([400, 700]), async file => {
              const font = await readFile(new URL('../dist/' + file, import.meta.url))
              return 'data:font/otf;base64,' + font.toString('base64')
            })
            csp = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; sandbox"
          }
        }
        return new Response(content, {
          status: 200,
          headers: {
            'Content-Type': mime || 'image/png',
            'Cache-Control': 'private, max-age=31536000, immutable',
            'Content-Security-Policy': csp,
            'X-Jadense-Filename': encodeURIComponent(filename || 'asset.png'),
          },
        })
      } catch (error) {
        return Response.json(
          { error: error?.message || '无法读取科研绘图资产。' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    },
  })

  // 向科研演示面板返回模板媒体图、安全区样张或演示文稿资产字节（CSP 沙箱隔离）。
  ctx.connection.fetch.register({
    path: '/api/jadenseSlides/asset',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const u = new URL(request.url, 'http://127.0.0.1')
        const templateId = u.searchParams.get('templateId') || ''
        const preview = u.searchParams.get('preview') || ''
        const file = u.searchParams.get('file') || ''
        const deckId = u.searchParams.get('deckId') || ''
        const assetId = u.searchParams.get('assetId') || ''

        if (templateId && preview) {
          const kind = preview === 'cover' ? 'cover.png' : 'content.png'
          const previewPath = join(services.slides.store.templateDir(templateId), 'previews', kind)
          const bytes = await readFile(previewPath)
          return new Response(bytes, {
            status: 200,
            headers: {
              'Content-Type': 'image/png',
              'Cache-Control': 'private, max-age=300',
              'Content-Security-Policy': "default-src 'none'; sandbox",
            },
          })
        }
        if (templateId && file) {
          const loaded = await services.slides.store.readTemplateMediaAsset(templateId, file)
          return new Response(loaded.bytes, {
            status: 200,
            headers: {
              'Content-Type': loaded.mime || 'image/png',
              'Cache-Control': 'private, max-age=86400',
              'Content-Security-Policy': "default-src 'none'; sandbox",
              'X-Jadense-Filename': encodeURIComponent(loaded.filename || 'media.png'),
            },
          })
        }
        if (deckId && assetId) {
          const loaded = await services.slides.store.readDeckAssetBytes(deckId, assetId)
          return new Response(loaded.bytes, {
            status: 200,
            headers: {
              'Content-Type': loaded.mime || 'image/png',
              'Cache-Control': 'private, max-age=31536000, immutable',
              'Content-Security-Policy': "default-src 'none'; sandbox",
              'X-Jadense-Filename': encodeURIComponent(loaded.filename || 'asset.png'),
            },
          })
        }
        return Response.json({ error: '缺少演示资产参数。' }, { status: 400 })
      } catch (error) {
        return Response.json(
          { error: error?.message || '无法读取科研PPT资产。' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    },
  })

  // 流式下载导出的原生可编辑 .pptx / 离线 .pdf / 离线 .html 演示文稿。
  ctx.connection.fetch.register({
    path: '/api/jadenseSlides/export',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const u = new URL(request.url, 'http://127.0.0.1')
        const deckId = u.searchParams.get('deckId') || ''
        const file = u.searchParams.get('file') || ''
        const loaded = await services.slides.store.readExportArtifact(deckId, file)
        return new Response(loaded.bytes, {
          status: 200,
          headers: {
            'Content-Type': loaded.mime,
            'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(loaded.filename)}`,
            'X-Jadense-Filename': encodeURIComponent(loaded.filename),
          },
        })
      } catch (error) {
        return Response.json(
          { error: error?.message || '无法读取导出文件。' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    },
  })

  void account
    .run('status')
    .then(sync)
    .catch(() => {})
}
