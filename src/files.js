// 文件传输从 DSH 会话解析工作目录，按真实路径限制读写范围。下载成功才发布完整文件。
import { openAsBlob, createWriteStream } from 'node:fs'
import { link, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { unzipSync } from '../dist/zip.js'

const API = '/api/extension/dsh/service/'
const MAX_ARCHIVE = 96 * 1024 * 1024
function safePart(value) {
  if (
    !value ||
    /[\\/:*?"<>|\x00-\x1f]/.test(value) ||
    /[. ]$/.test(value) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(value)
  )
    throw new Error('无效文件名。')
  return value
}
function inside(root, path) {
  const rel = relative(root, path)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('路径超出工作目录。')
  return path
}
export async function locations(ctx, session) {
  const header = session?.header
  const raw = header?.cwd || session?.cwd
  if (!raw || !isAbsolute(raw)) throw new Error('请先在 DSH 会话中打开工作目录。')
  const cwd = await realpath(raw)
  const workspace = ctx.workspaceRegistry?.list?.().find((w) => w.sessionIds?.includes(session.id))
  const project = workspace?.path ? await realpath(workspace.path) : cwd
  let skillProject = cwd
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (
      await stat(join(dir, '.git')).then(
        () => true,
        () => false,
      )
    ) {
      skillProject = dir
      break
    }
    if (dirname(dir) === dir) break
  }
  return { cwd, project, skillProject }
}

export async function localFiles(root, path = '') {
  const dir = inside(root, await realpath(resolve(root, path)))
  return (await readdir(dir, { withFileTypes: true }))
    .filter((row) => row.isFile() || row.isDirectory())
    .map((row) => ({
      name: row.name,
      path: relative(root, join(dir, row.name)),
      directory: row.isDirectory(),
    }))
}

/** 原生 Workspace 各自只有一个 path；以会话归属决定默认根，其余注册项目可由用户手动选择。 */
export function paperRoots(ctx, session) {
  if (!session) throw new Error('请先打开一个 DSH 会话。')
  const workspaces = ctx.workspaceRegistry?.list?.() ?? []
  const project = workspaces.find(workspace => workspace.sessionIds?.includes(session.id))
  const cwd = ctx.get?.('workingDirectory')?.get(session) || session.header?.cwd || session.cwd
  const primary = project?.path || cwd
  if (!primary || !isAbsolute(primary)) throw new Error('请先在 DSH 会话中打开工作目录。')
  const roots = [{ id: 'project', label: project?.title || (project ? '当前项目' : '对话工作目录'), path: primary }]
  if (cwd && isAbsolute(cwd) && relative(primary, cwd))
    roots.push({ id: 'cwd', label: '对话工作目录', path: cwd })
  for (const workspace of workspaces) {
    if (workspace.id && isAbsolute(workspace.path) && roots.every(root => relative(root.path, workspace.path)))
      roots.push({ id: 'workspace:' + workspace.id, label: workspace.title, path: workspace.path })
  }
  return { roots, owner: project ?? session }
}

/** 逐级确认真实目录仍在选定根内；遇到指向根外的连接时，不能在其下创建任何目录或文件。 */
export async function paperDirectory(rootPath, directory, create = false) {
  const root = await realpath(rootPath)
  const target = inside(root, resolve(root, directory))
  let current = root
  const subpath = relative(root, target)
  for (const part of subpath ? subpath.split(sep) : []) {
    const next = join(current, safePart(part))
    if (create) await mkdir(next).catch(error => { if (error.code !== 'EEXIST') throw error })
    current = inside(root, await realpath(next))
  }
  if (!(await stat(current)).isDirectory()) throw new Error('请选择目录；该路径是文件。')
  return current
}
export async function transfer(account, input, roots, signal) {
  const root = input.target === 'project' ? roots.project : roots.cwd
  const query = new URLSearchParams()
  if (input.folderId) query.set('folderId', input.folderId)
  if (input.action === 'upload') {
    const path = inside(root, await realpath(resolve(root, input.path)))
    if (!(await stat(path)).isFile()) throw new Error('请选择普通文件。')
    query.set('requestId', input.requestId || randomUUID())
    const body = new FormData()
    body.set('file', await openAsBlob(path), basename(path))
    return (
      await account.authorizedFetch(API + 'files?' + query, { method: 'POST', body, signal }, 'files:write')
    ).json()
  }
  if (input.action === 'list') {
    if (input.query) query.set('q', input.query)
    return (await account.authorizedFetch(API + 'files?' + query, { signal }, 'files:read')).json()
  }
  if (input.action !== 'download') throw new Error('未知云文件操作。')
  query.set('id', input.id)
  const source = await (
    await account.authorizedFetch(API + 'files?' + query, { signal }, 'files:read')
  ).json()
  return downloadSource(account, root, source, signal)
}

/** 将云文件或收藏论文的签名原件下载到选定目录，完成后才发布且始终另存同名文件。 */
export async function downloadSource(account, root, source, signal, verifyDirectory) {
  if (!source.expiresAt || !source.url) throw new Error('此文件没有托管原件。')
  const filename = safePart(source.filename)
  const temp = join(root, '.jadense-download-' + randomUUID())
  try {
    const response = await account.request(source.url, { signal, redirect: 'error' })
    if (!response.ok || !response.body) throw new Error('云文件下载失败。')
    await verifyDirectory?.()
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temp, { flags: 'wx' }), { signal })
    if (source.bytes != null && (await stat(temp)).size !== Number(source.bytes))
      throw new Error('下载文件的字节数不一致。')
    const dot = filename.lastIndexOf('.')
    for (let n = 0; ; n++) {
      const name = n
        ? (dot > 0 ? filename.slice(0, dot) : filename) +
          ' (' +
          n +
          ')' +
          (dot > 0 ? filename.slice(dot) : '')
        : filename
      try {
        await verifyDirectory?.()
        await link(temp, join(root, name))
        return { path: join(root, name) }
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
  } finally {
    // 等待网络期间目录若被替换，不能到替换后的外部目录执行清理。
    if (!verifyDirectory || await verifyDirectory().then(() => true, () => false)) await rm(temp, { force: true })
  }
}

async function archiveBytes(response) {
  if (!response.ok || !response.body) throw new Error('技能下载失败。')
  let length = 0
  const parts = []
  for await (const part of response.body) {
    length += part.length
    if (length > MAX_ARCHIVE) throw new Error('安装包超出可处理大小。')
    parts.push(part)
  }
  return Buffer.concat(parts)
}
export async function installSkill({ root, source = 'github', descriptor, confirm, approveOverwrite, signal, request = fetch }) {
  const name = safePart(descriptor.name)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error('技能名称不符合 DSH 安装格式。')
  await mkdir(root, { recursive: true })
  const target = join(root, name)
  const lock = join(root, '.install-' + name)
  await mkdir(lock).catch((error) => {
    if (error.code === 'EEXIST') throw new Error('此技能正在安装。')
    throw error
  })
  let stage, backup
  try {
    const existing = await lstat(target).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (existing && !confirm) {
      if (!approveOverwrite) return { needsConfirmation: true, path: target }
      if (!(await approveOverwrite(target))) return { installed: false, path: target, reason: '未获准替换已有技能。' }
    }
    const timeout = AbortSignal.timeout(120000)
    const downloadSignal = signal ? AbortSignal.any([timeout, signal]) : timeout
    const bytes = await archiveBytes(
      await request(descriptor.url, { redirect: 'error', credentials: 'omit', signal: downloadSignal }),
    )
    // 会员包为当前版本的独立 ZIP，必须在解压及替换本地技能前核对权威收据。
    if (source === 'cdn' && (descriptor.layout !== 'skill-root' || descriptor.sizeBytes !== bytes.length ||
      createHash('sha256').update(bytes).digest('hex') !== descriptor.sha256)) {
      throw new Error('会员技能包校验失败，请重新获取该版本。')
    }
    let total = 0
    const files = unzipSync(bytes, {
      filter(entry) {
        total += entry.originalSize
        if (total > MAX_ARCHIVE * 3) throw new Error('技能解压大小超限。')
        return !entry.name.endsWith('/')
      },
    })
    const paths = Object.keys(files)
    const top = paths[0]?.split('/')[0]
    const prefix = source === 'cdn' ? '' : [top, descriptor.root].filter(Boolean).join('/') + '/'
    if (!files[prefix + 'SKILL.md']) throw new Error('该版本缺少 SKILL.md。')
    stage = await mkdtemp(join(root, '.stage-'))
    for (const path of paths.filter((p) => p.startsWith(prefix))) {
      signal?.throwIfAborted()
      const segments = path.slice(prefix.length).split('/').map(safePart)
      const dest = inside(stage, join(stage, ...segments))
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, files[path], { flag: 'wx' })
    }
    signal?.throwIfAborted()
    if (existing) {
      backup = join(root, '.previous-' + randomUUID())
      await rename(target, backup)
    }
    try {
      await rename(stage, target)
    } catch (error) {
      if (backup) await rename(backup, target)
      throw error
    }
    if (backup) await rm(backup, { recursive: true, force: true })
    return { installed: true, path: target }
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true })
    await rm(lock, { recursive: true, force: true })
  }
}
