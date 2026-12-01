// 图层面板和模型检视共用分组目录。旧工程只在读取时匹配样例，从不重建用户的图层。
import { buildTemplateArtboard } from './plotfig-samples.js'
import { sampleCaptions } from './plotfig-sample-captions.js'

const kindNames = { shape: '图形', text: '文字', image: '图片', connector: '连接线' }
const sampleIndexes = new Map()

function originalSampleGroup(item, layer) {
  if (!Object.hasOwn(sampleCaptions, item.sampleTemplateId)) return null
  const prefix = item.id + '-' + layer.kind + '-'
  if (typeof layer.id !== 'string' || !layer.id.startsWith(prefix)) return null
  const ordinal = layer.id.slice(prefix.length)
  if (!/^[1-9]\d*$/.test(ordinal)) return null
  const language = item.sampleEdition === 'en' ? 'en' : 'zh'
  const key = item.sampleTemplateId + '/' + language
  if (!sampleIndexes.has(key)) {
    const sample = buildTemplateArtboard(item.sampleTemplateId, 'nature-jade', 'sample', undefined, language)
    sampleIndexes.set(key, sample.layers.map(({ kind, name, groupId, groupName }) => ({ kind, name, groupId, groupName })))
  }
  const original = sampleIndexes.get(key)[Number(ordinal) - 1]
  return original?.kind === layer.kind && original.name === layer.name ? original : null
}

/** 保留原图层对象和层序，优先使用作者分组，再识别旧样例；其他内容按类型浏览。 */
export function getFigureLayerGroups(item, layers = item?.layers || []) {
  const groups = new Map()
  for (const layer of layers) {
    const authored = typeof layer.groupId === 'string' && layer.groupId.trim() ? layer : originalSampleGroup(item, layer)
    const id = authored?.groupId || 'kind:' + layer.kind
    if (!groups.has(id)) {
      const label = typeof authored?.groupName === 'string' ? authored.groupName.trim() : ''
      const name = label || authored?.groupId || kindNames[layer.kind] || '其他图层'
      groups.set(id, { id, name, layers: [] })
    }
    groups.get(id).layers.push(layer)
  }
  return [...groups.values()]
}
