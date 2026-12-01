// 隔离验收只将本机合成授权地址交给测试的 Edge 实例，避免打开开发者的默认浏览器。
const childProcess = require('node:child_process')
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { syncBuiltinESMExports } = require('node:module')
const { basename, join } = require('node:path')

const spawn = childProcess.spawn
childProcess.spawn = (executable, args, options) => {
  if (basename(executable).toLowerCase() !== 'rundll32.exe' || args?.[0] !== 'url.dll,FileProtocolHandler')
    return spawn(executable, args, options)
  const port = readFileSync(join(process.env.DSH_HOME, 'scholar-fixture-port'), 'utf8').trim()
  const origin = 'http://127.0.0.1:' + port
  const url = new URL(args[1])
  if (url.origin !== origin || url.pathname !== '/account/link') throw new Error('隔离浏览器仅打开本次合成授权回调')
  const child = new EventEmitter()
  child.unref = () => {}
  fetch(origin + '/open-test-browser', { method: 'POST', body: url.href })
    .then(res => child.emit('exit', res.ok ? 0 : 1), error => child.emit('error', error))
  return child
}
syncBuiltinESMExports()
