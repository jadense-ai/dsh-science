// Host 只从安装的字体目录和随包目录读取 OpenType 元数据。模型拿到字族、字形与来源，预览 Worker 单独拿文件路径。
import { execFile } from 'node:child_process'
import { open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { bundledFontFamily, bundledFontFiles, isFontPreset, PLOTFIG_FONT_STACKS } from './plotfig-typography.js'

const execFileAsync = promisify(execFile)
const distribution = fileURLToPath(new URL('../dist/', import.meta.url))
const fontExtension = /\.(?:[ot]tf|[ot]tc)$/i
const unicodeNames = new TextDecoder('utf-16be')
const romanNames = new TextDecoder('macintosh')
const fold = value => String(value || '').trim().toLowerCase()

/** 只读字体的目录、命名表和样式字段，大字库无需整份读入内存。异常文件只影响自身。 */
async function readFaces(path, source) {
  const file = await open(path, 'r')
  try {
    async function read(offset, length) {
      const bytes = Buffer.alloc(length)
      const { bytesRead } = await file.read(bytes, 0, length, offset)
      if (bytesRead !== length) throw new Error('字体元数据不完整')
      return bytes
    }
    const header = await read(0, 12)
    let offsets = [0]
    if (header.toString('ascii', 0, 4) === 'ttcf') {
      const count = header.readUInt32BE(8)
      if (count > 4096) return []
      const collection = await read(12, 4 * count)
      offsets = Array.from({ length: count }, (_, i) => collection.readUInt32BE(4 * i))
    }
    const faces = []
    for (const offset of offsets) {
      const face = offset ? await read(offset, 12) : header
      const directory = await read(offset + 12, 16 * face.readUInt16BE(4))
      const tables = new Map()
      for (let i = 0; i < directory.length; i += 16) {
        tables.set(directory.toString('ascii', i, i + 4), [directory.readUInt32BE(i + 8), directory.readUInt32BE(i + 12)])
      }
      const names = tables.get('name')
      if (!names || names[1] < 6 || names[1] > 2 ** 20) continue
      const bytes = await read(...names)
      const strings = bytes.readUInt16BE(4)
      const values = new Map()
      for (let i = 6; i < 6 + 12 * bytes.readUInt16BE(2) && i + 12 <= bytes.length; i += 12) {
        const id = bytes.readUInt16BE(i + 6)
        if (![1, 2, 16, 17].includes(id)) continue
        const platform = bytes.readUInt16BE(i)
        const encoding = bytes.readUInt16BE(i + 2)
        const language = bytes.readUInt16BE(i + 4)
        const decoder = platform === 0 || (platform === 3 && [0, 1, 10].includes(encoding)) ? unicodeNames
          : platform === 1 && encoding === 0 ? romanNames : null
        if (!decoder) continue
        const start = strings + bytes.readUInt16BE(i + 10)
        const name = decoder.decode(bytes.subarray(start, start + bytes.readUInt16BE(i + 8))).trim()
        if (!name || /[\x00-\x1f]/.test(name)) continue
        const english = platform === 3 ? (language & 1023) === 9 : language === 0
        const rank = (english ? 4 : 0) + (platform === 3 ? 2 : platform === 0 ? 1 : 0)
        const records = values.get(id) || []
        records.push({ name, rank })
        values.set(id, records)
      }
      const preferred = id => values.get(id)?.sort((a, b) => b.rank - a.rank)[0]?.name
      const family = preferred(16) || preferred(1)
      if (!family) continue
      const style = preferred(17) || preferred(2) || 'Regular'
      const aliases = (values.get(16) || values.get(1)).map(entry => entry.name)
      const legacyFamily = preferred(1)
      const legacyAliases = (values.get(1) || []).map(entry => entry.name)
      const os2 = tables.get('OS/2')
      const metrics = os2 && os2[1] >= 64 ? await read(os2[0], 64) : null
      const fontWeight = metrics?.readUInt16BE(4) || (/bold/i.test(style) ? 700 : 400)
      const italic = metrics ? Boolean(metrics.readUInt16BE(62) & 0x201) : /italic|oblique/i.test(style)
      const record = { family, aliases, legacyFamily, legacyAliases, style, fontWeight, italic, path, source }
      const variable = tables.get('fvar')
      if (variable && variable[1] >= 16 && variable[1] <= 2 ** 20) {
        const data = await read(...variable)
        const start = data.readUInt16BE(4), size = data.readUInt16BE(10), count = data.readUInt16BE(8)
        for (let i = 0; size >= 20 && i < count && start + (i + 1) * size <= data.length; i++) {
          const pos = start + i * size
          if (data.toString('ascii', pos, pos + 4) === 'wght') record.weightRange = [data.readInt32BE(pos + 4) / 65536, data.readInt32BE(pos + 12) / 65536]
        }
      }
      faces.push(record)
    }
    return faces
  } finally {
    await file.close()
  }
}

async function directoryFonts(dir) {
  const files = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await directoryFonts(path))
    else if (fontExtension.test(entry.name)) files.push(path)
  }
  return files
}

/** Windows、macOS 的系统及个人字体目录；Linux 优先采用 Fontconfig 实际配置。 */
async function installedFontPaths() {
  const home = homedir()
  let dirs
  if (process.platform === 'win32') {
    dirs = [join(process.env.SystemRoot || 'C:/Windows', 'Fonts'), join(process.env.LOCALAPPDATA || join(home, 'AppData/Local'), 'Microsoft/Windows/Fonts')]
    // Windows 也允许按绝对文件位置注册字体，例如通过快捷方式安装的字库。
    const registered = await Promise.all(['HKLM', 'HKCU'].map(async (hive, i) => {
      const key = hive + '\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'
      const reg = join(process.env.SystemRoot || 'C:/Windows', 'System32/reg.exe')
      const result = await execFileAsync(reg, ['query', key], { timeout: 3000, windowsHide: true }).catch(() => null)
      return [...(result?.stdout || '').matchAll(/\sREG_SZ\s+([^\r\n]+)/g)].map(match => match[1].trim())
        .filter(name => fontExtension.test(name) && !name.startsWith('\\\\')).map(name => isAbsolute(name) ? name : join(dirs[i], name))
    }))
    return [...(await Promise.all(dirs.map(directoryFonts))).flat(), ...registered.flat()]
  } else if (process.platform === 'darwin') {
    dirs = ['/System/Library/Fonts', '/Library/Fonts', join(home, 'Library/Fonts')]
  } else {
    const listed = await execFileAsync('fc-list', ['--format', '%{file}\\n'], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 }).catch(() => null)
    if (listed?.stdout.trim()) return listed.stdout.split(/\r?\n/).filter(path => isAbsolute(path) && fontExtension.test(path))
    const roots = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(delimiter)
    dirs = [...roots.map(root => join(root, 'fonts')), join(process.env.XDG_DATA_HOME || join(home, '.local/share'), 'fonts'), join(home, '.fonts')]
  }
  return (await Promise.all(dirs.map(directoryFonts))).flat()
}

/** 可注入已安装文件集进行离线验收。外部请求不提供扫描路径。 */
export async function discoverPlotfigFonts(systemPaths, bundledPaths = bundledFontFiles.map(name => join(distribution, name))) {
  const files = [...new Set(systemPaths ?? await installedFontPaths())].map(path => ({ path, source: 'system' }))
  files.push(...bundledPaths.map(path => ({ path, source: 'bundled' })))
  const families = new Map()
  const byName = new Map()
  function register(name, aliases, face) {
    const key = fold(name)
    const family = families.get(key) || { fontFamily: name, aliases: new Set(), faces: [] }
    family.faces.push(face)
    families.set(key, family)
    for (const alias of aliases) {
      family.aliases.add(fold(alias))
      byName.set(fold(alias), family)
    }
    byName.set(key, family)
  }
  for (let i = 0; i < files.length; i += 16) {
    const batch = await Promise.all(files.slice(i, i + 16).map(file => readFaces(file.path, file.source).catch(() => [])))
    for (const face of batch.flat()) {
      register(face.family, face.aliases, face)
      // 如 Arial Black 同时属于 Arial 的 Black 字形，单独指定旧字族名时也应得到正确字形。
      if (face.source === 'system' && face.legacyFamily && face.legacyFamily !== face.family) {
        register(face.legacyFamily, face.legacyAliases, face)
      }
    }
  }
  return { families: [...families.values()].sort((a, b) => a.fontFamily.localeCompare(b.fontFamily)), byName }
}

let cached, pending, expires = 0
export function getPlotfigFonts(refresh = false) {
  if (pending) return pending
  if (!refresh && cached && Date.now() < expires) return Promise.resolve(cached)
  pending = discoverPlotfigFonts().then(catalog => {
    cached = catalog
    expires = Date.now() + 60_000
    return catalog
  }).finally(() => { pending = null })
  return pending
}

/** 公开投影不携带路径，可按名字查找与分页，避免字体众多时占满模型上下文。 */
export function listPlotfigFonts(catalog, { query, offset, limit } = {}) {
  const term = fold(query)
  const matches = catalog.families.filter(f => [...f.aliases].some(name => name.includes(term)))
  const start = Math.max(0, Math.trunc(Number(offset) || 0))
  const end = start + Math.max(1, Math.min(200, Math.trunc(Number(limit) || 32)))
  const fonts = matches.slice(start, end).map(({ fontFamily, faces }) => ({
    fontFamily, faces: faces.map(({ style, fontWeight, italic, weightRange, source }) => ({ style, fontWeight, italic, ...(weightRange && { weightRange }), source })),
  }))
  return { fonts, total: matches.length, nextOffset: end < matches.length ? end : null }
}

export function matchFont(catalog, name) {
  const value = String(name || '').trim()
  return isFontPreset(value) ? value : catalog?.byName.get(fold(value))?.fontFamily
}

const genericFamilies = {
  'sans-serif': ['Segoe UI', 'Helvetica Neue', 'Liberation Sans', 'DejaVu Sans'],
  serif: ['Times New Roman', 'Times', 'Liberation Serif', 'DejaVu Serif'],
  monospace: ['Consolas', 'Menlo', 'Liberation Mono', 'DejaVu Sans Mono'],
}

/** 获取预设在本机的首选字族；具体字族优先精确匹配。 */
export function effectiveFont(catalog, name = 'sans') {
  if (!isFontPreset(name)) return matchFont(catalog, name) || null
  const stack = PLOTFIG_FONT_STACKS[name].split(',').map(part => part.trim().replaceAll('"', ''))
  return stack.flatMap(family => genericFamilies[family] || [family]).concat(bundledFontFamily)
    .map(family => catalog.byName.get(fold(family))?.fontFamily).find(Boolean) || null
}

export function missingFont(catalog, fontFamily) {
  const alternatives = new Set(['Arial', 'Helvetica', 'Liberation Sans', effectiveFont(catalog), bundledFontFamily,
    ...catalog.families.map(f => f.fontFamily)].map(name => catalog.byName.get(fold(name))?.fontFamily).filter(Boolean))
  return { fontFamily, alternatives: [...alternatives].slice(0, 5) }
}

/** 将可见原生标签和嵌套 SVG 实际使用的字族交给 WASM，普通图片不触发额外字库加载。 */
export function previewFontSelection(catalog, item, assets) {
  const sansSerifFamily = effectiveFont(catalog, 'sans')
  const serifFamily = effectiveFont(catalog, 'serif')
  const monospaceFamily = effectiveFont(catalog, 'mono')
  const names = new Set([bundledFontFamily, sansSerifFamily, serifFamily, monospaceFamily])
  for (const layer of item.layers || []) {
    if (layer.visible !== false && (layer.kind === 'text' || layer.label)) names.add(effectiveFont(catalog, layer.fontFamily))
  }
  for (const asset of assets) {
    if (asset.mime !== 'image/svg+xml') continue
    const svg = asset.bytes.toString('utf8')
    const declarations = new Set()
    for (const attr of svg.matchAll(/\bfont-family\s*=\s*(["'])(.*?)\1/gs)) declarations.add(fold(attr[2]))
    for (const css of svg.matchAll(/\bstyle\s*=\s*(["'])(.*?)\1|<style\b[^>]*>(.*?)<\/style\s*>/gs)) {
      for (const declaration of (css[2] || css[3] || '').matchAll(/(?:^|[;{])\s*font(?:-family)?\s*:\s*([^;}]+)/gi)) {
        declarations.add(fold(declaration[1]))
      }
    }
    for (const value of declarations) {
      for (const [alias, family] of catalog.byName) if (value.includes(alias)) names.add(family.fontFamily)
    }
  }
  const paths = new Set()
  for (const name of names) {
    for (const face of catalog.byName.get(fold(name))?.faces || []) paths.add(face.path)
  }
  return { paths: [...paths], defaultFontFamily: bundledFontFamily, sansSerifFamily, serifFamily, monospaceFamily }
}
