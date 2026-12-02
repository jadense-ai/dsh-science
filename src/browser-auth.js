// 原生应用授权与受检外链/文件打开：PKCE verifier 留在 Host，临时 loopback 只接收本次 state 的授权码。
import { createServer } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { join } from 'node:path'

export const SOURCE = 'jadense-in-dsh'
export function validInstallSession(session) {
  return typeof session?.accessToken === 'string' && session.accessToken.startsWith('jdx_ext_install_') &&
    Date.parse(session.expiresAt) > Date.now()
}
const CALLBACK = '/jadense/oauth/callback'

function spawnDetached(executable, args, failMessage) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: 'ignore', windowsHide: true })
    const timer = setTimeout(() => { child.unref(); reject(new Error(failMessage)) }, 10000)
    child.once('error', () => { clearTimeout(timer); reject(new Error(failMessage)) })
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(failMessage)) })
  })
}

/** 只打开已验证的 HTTP(S) 外链，不通过 shell 拼接命令。 */
export function openSystemBrowser(url) {
  let parsed
  try { parsed = new URL(url) } catch { return Promise.reject(new Error('无效的链接地址。')) }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return Promise.reject(new Error('仅允许打开无凭据的 HTTP(S) 链接。'))
  }
  const executable = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe')
    : process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open'
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', parsed.href] : [parsed.href]
  return spawnDetached(executable, args, '未能打开浏览器，请重试。')
}

// 本机回调页独立于宿主界面，CSP 通过哈希仅允许此处的固定样式。
const CALLBACK_STYLE = `
  :root {
    color-scheme: light dark;
    background: #fff;
    color: #202122;
    font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
    --hint-color: #555e6b;
    --success-color: #0a8257;
    --success-background: #e3fbf1;
  }

  body {
    box-sizing: border-box;
    display: grid;
    min-height: 100vh;
    min-height: 100dvh;
    margin: 0;
    padding: 1.5rem;
    place-items: center;
  }

  main {
    width: min(100%, 30rem);
    text-align: center;
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0;
    font-size: clamp(1.5rem, 1.125rem + 1vw, 2rem);
    font-weight: 650;
    line-height: 1.35;
    text-wrap: balance;
  }

  p {
    margin: 0.5rem 0 0;
    color: var(--hint-color);
    line-height: 1.65;
    text-wrap: balance;
  }

  .return-instruction {
    display: inline-block;
    max-width: 100%;
  }

  .success-mark {
    display: grid;
    width: 3.5rem;
    height: 3.5rem;
    margin: 0 auto 1.25rem;
    place-items: center;
    border-radius: 50%;
    background: var(--success-background);
    color: var(--success-color);
  }

  .success-mark::before {
    content: "";
    width: 1.125rem;
    height: 0.5625rem;
    border: solid currentColor;
    border-width: 0 0 3px 3px;
    transform: translateY(-2px) rotate(-45deg);
  }

  ::selection {
    background: #c5f7e2;
    color: #0b3b29;
  }

  @media (prefers-color-scheme: dark) {
    :root {
      background: #13151a;
      color: #efefef;
      --hint-color: #aeb7c5;
      --success-color: #4ce2ad;
      --success-background: #153328;
    }
  }
`
const CALLBACK_STYLE_HASH = createHash('sha256').update(CALLBACK_STYLE).digest('base64')

/** 将本模块的固定提示文案渲染为回调结果页。 */
function reply(res, status, message) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${CALLBACK_STYLE_HASH}'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff', Connection: 'close',
  })
  res.end(`<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>攻玉科研授权</title>
    <style>${CALLBACK_STYLE}</style>
  </head>
  <body>
    <main>
      ${status === 200 ? '<span class="success-mark" aria-hidden="true"></span>' : ''}
      <h1>${message}</h1>
      <p><span class="return-instruction">请返回 <span lang="en">DeepSeek Harness</span>，</span>可关闭此页面。</p>
    </main>
  </body>
</html>`)
}

export class BrowserAuthorization {
  constructor(request = fetch, open = openSystemBrowser, timeout = 5 * 60 * 1000) {
    this.request = request
    this.open = open
    this.timeout = timeout
    this.attempt = null
  }
  view() {
    const attempt = this.attempt
    return attempt ? { status: attempt.status, message: attempt.message || null } : null
  }
  stop(attempt) {
    clearTimeout(attempt?.timer)
    attempt?.server.close()
    attempt?.server.closeIdleConnections()
  }
  cancel() {
    const attempt = this.attempt
    this.attempt = null
    if (attempt) { attempt.status = 'cancelled'; this.stop(attempt) }
  }
  async reopen() {
    if (!this.attempt || this.attempt.status !== 'waiting') throw new Error('授权已结束，请重新发起登录。')
    await this.open(this.attempt.url)
  }
  async start(origin, installId, accept) {
    this.cancel()
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(32).toString('base64url')
    const attempt = { status: 'waiting', server: null, origin, verifier, state }
    const server = createServer(async (req, res) => {
      let url
      try { url = new URL(req.url, attempt.redirectUri) } catch { reply(res, 400, '无效的授权回调'); return }
      if (req.method !== 'GET' || req.headers.host !== new URL(attempt.redirectUri).host || url.pathname !== CALLBACK) {
        reply(res, 404, '未找到授权回调'); return
      }
      const received = Buffer.from(url.searchParams.get('state') || '')
      const expected = Buffer.from(state)
      if (url.searchParams.getAll('state').length !== 1 || received.length !== expected.length || !timingSafeEqual(received, expected)) {
        reply(res, 400, '授权请求不匹配，请从插件重新登录'); return
      }
      if (this.attempt !== attempt || attempt.status !== 'waiting') { reply(res, 409, '此授权请求已结束'); return }
      if (url.searchParams.has('error')) {
        attempt.status = 'failed'; attempt.message = '已取消浏览器授权，可重新登录。'
        reply(res, 400, '未完成授权'); this.stop(attempt); return
      }
      const code = url.searchParams.get('code')
      if (!code || url.searchParams.getAll('code').length !== 1) { reply(res, 400, '缺少授权码'); return }
      attempt.status = 'exchanging'
      try {
        const response = await this.request(origin + '/api/extension/link/token', {
          method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ source: SOURCE, redirectUri: attempt.redirectUri, code, codeVerifier: verifier }),
        })
        if (!response.ok) throw new Error('授权交换失败，请重新发起浏览器登录。')
        const token = await response.json()
        if (!validInstallSession(token)) {
          throw new Error('授权结果无效，请重新登录。')
        }
        if (this.attempt !== attempt || attempt.status !== 'exchanging') throw new Error('此授权请求已结束。')
        await accept(token, () => this.attempt === attempt && attempt.status === 'exchanging')
        if (this.attempt !== attempt || attempt.status !== 'exchanging') throw new Error('此授权请求已结束。')
        attempt.status = 'complete'
        reply(res, 200, '已连接攻玉科研')
      } catch (error) {
        if (this.attempt === attempt && attempt.status === 'exchanging') {
          attempt.status = 'failed'
          attempt.message = error.message?.startsWith('授权') ? error.message : '未能完成授权，请返回插件重试。'
        }
        reply(res, 400, '未能完成授权')
      } finally { this.stop(attempt) }
    })
    attempt.server = server
    server.requestTimeout = 10000
    server.maxConnections = 8
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    attempt.redirectUri = 'http://127.0.0.1:' + server.address().port + CALLBACK
    const url = new URL('/account/link', origin)
    url.search = new URLSearchParams({ source: SOURCE, redirect_uri: attempt.redirectUri, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', install_id: installId }).toString()
    attempt.url = url.href
    this.attempt = attempt
    attempt.timer = setTimeout(() => {
      if (this.attempt === attempt && ['waiting', 'exchanging'].includes(attempt.status)) {
        attempt.status = 'failed'; attempt.message = '授权已超时，请重新登录。'; this.stop(attempt)
      }
    }, this.timeout)
    attempt.timer.unref()
    try { await this.reopen() } catch { attempt.message = '未能自动打开浏览器，请点击“重新打开浏览器”。' }
    return this.view()
  }
}
