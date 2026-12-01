// 仅由隔离烟测载入。保留真实 Host 发出的 HTTP 连接，将测试检索源映射到记录端点。
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const direct = globalThis.fetch
globalThis.fetch = (input,init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const providers = ['api.openalex.org','api.crossref.org','serpapi.com']
  if (!providers.includes(url.hostname) && !url.pathname.endsWith('/scholar/search')) return direct(input,init)
  const port = Number(readFileSync(join(process.env.DSH_HOME,'scholar-fixture-port'),'utf8'))
  const destination = new URL('http://127.0.0.1:'+port)
  destination.pathname = '/fixture/'+url.hostname+url.pathname
  destination.search = url.search
  return direct(destination,init)
}

