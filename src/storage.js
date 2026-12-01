// Windows 使用当前用户的 DPAPI 密封刷新凭据，其他平台保持运行期会话；提供按 DSH profile 隔离的数据目录辅助函数。
import { execFile } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

function protect(value, decrypt = false) {
  const operation = decrypt ? 'Unprotect' : 'Protect'
  const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $out=[Security.Cryptography.ProtectedData]::${operation}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($out))`
  const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
  return new Promise((resolve, reject) => {
    const child = execFile(executable, ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 10000 }, (error, stdout) =>
        error ? reject(new Error('系统凭据存储不可用。')) : resolve(Buffer.from(stdout.trim(), 'base64')))
    child.stdin.on('error', reject)
    child.stdin.end(value.toString('base64'))
  })
}

export function pluginProfileKey(profile = process.env.DSH_USER_AGENT_SUFFIX || 'desktop') {
  return createHash('sha256').update(profile).digest('hex')
}

export function pluginDataRoot(root = process.env.DSH_HOME || join(homedir(), '.dsh'), profile = process.env.DSH_USER_AGENT_SUFFIX || 'desktop') {
  return join(root, 'jadense-in-dsh', pluginProfileKey(profile))
}

export class AccountStorage {
  constructor(root = process.env.DSH_HOME || join(homedir(), '.dsh'), profile = process.env.DSH_USER_AGENT_SUFFIX || 'desktop') {
    const key = pluginProfileKey(profile)
    this.root = root
    this.profile = profile
    this.dataRoot = join(root, 'jadense-in-dsh', key)
    // 旧格式记录在恢复时清理。安装标识单独保存，重连和升级继续使用。
    this.file = join(root, 'jadense-in-dsh', key + '.json')
  }
  installationId() {
    // 文件系统无法持久化时也允许完成本次 OAuth，会话仍按宿主现有的存储能力保存。
    this.installId ??= this.loadInstallationId().catch(() => randomUUID())
    return this.installId
  }
  async loadInstallationId() {
    const file = join(this.dataRoot, 'oauth-install-id')
    try { return await readFile(file, 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error }
    await mkdir(this.dataRoot, { recursive: true })
    const id = randomUUID()
    const temporary = file + '.' + id
    await writeFile(temporary, id, { flag: 'wx', mode: 0o600 })
    try {
      // 多个宿主共享 profile 时仅第一个进程发布标识，其他进程读取相同值。
      try { await link(temporary, file) } catch (error) { if (error.code !== 'EEXIST') throw error }
      return await readFile(file, 'utf8')
    } finally { await rm(temporary, { force: true }) }
  }
  async read() {
    try {
      const saved = JSON.parse(await readFile(this.file, 'utf8'))
      if (process.platform !== 'win32' || !saved.encrypted) return null
      return JSON.parse((await protect(Buffer.from(saved.encrypted, 'base64'), true)).toString('utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw new Error('无法恢复本机登录，请重新连接。')
    }
  }
  async save(record) {
    if (process.platform !== 'win32') return false
    const encrypted = (await protect(Buffer.from(JSON.stringify(record)))).toString('base64')
    await mkdir(dirname(this.file), { recursive: true })
    const temporary = this.file + '.' + randomUUID()
    try {
      await writeFile(temporary, JSON.stringify({ encrypted }), { mode: 0o600 })
      await rename(temporary, this.file)
    } finally { await rm(temporary, { force: true }) }
    return true
  }
  clear() { return rm(this.file, { force: true }) }
}
