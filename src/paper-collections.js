// 文献库树形收藏夹与多项目路径消歧纯逻辑工具（Node 后端与浏览器客户端共享，零平台依赖）：
// 1. 维护收藏夹节点标准化、孤儿/环路自愈、最大嵌套深度与同级重名校验；
// 2. 自动无损兼容旧版 meta.json 中扁平 collections 字符串数组，生成确定性节点 ID；
// 3. 构建嵌套目录树并按 paper.id 去重聚合子树文献计数（totalCount / directCount / unfiledCount）；
// 4. 为 20+ 项目工作区列表计算同名项目的最小路径消歧片段。

export const MAX_COLLECTION_DEPTH = 6
export const MAX_COLLECTION_NAME_LENGTH = 80
export const UNFILED_COLLECTION_ID = '__unfiled__'

/**
 * 纯 JS 双路 32-bit FNV-1a 哈希，用于为旧版扁平分组名生成稳定、跨端一致的确定性 ID。
 */
export function legacyCollectionId(name) {
  const normalized = String(name || '').trim().toLowerCase()
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i)
    h1 ^= ch & 0xff
    h1 = Math.imul(h1, 0x01000193)
    h1 ^= (ch >>> 8) & 0xff
    h1 = Math.imul(h1, 0x01000193)

    h2 ^= ch
    h2 = Math.imul(h2, 0x85ebca6b)
    h2 = (h2 << 13) | (h2 >>> 19)
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0')
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0').slice(0, 4)
  return `col_leg_${part1}${part2}`
}

/**
 * 清洗并校验收藏夹名称，拒绝空名与超长名称。
 */
export function validateCollectionName(rawName) {
  const cleaned = String(rawName ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) {
    throw new Error('收藏夹名称不能为空。')
  }
  if (cleaned.length > MAX_COLLECTION_NAME_LENGTH) {
    throw new Error(`收藏夹名称不能超过 ${MAX_COLLECTION_NAME_LENGTH} 个字符。`)
  }
  return cleaned
}

function compareNodes(a, b) {
  const ordA = Number.isFinite(Number(a.order)) ? Number(a.order) : 0
  const ordB = Number.isFinite(Number(b.order)) ? Number(b.order) : 0
  if (ordA !== ordB) return ordA - ordB
  const byName = String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN', { sensitivity: 'base' })
  if (byName !== 0) return byName
  return String(a.id || '').localeCompare(String(b.id || ''))
}

/**
 * 规范化原始收藏夹节点数组：去重、修复悬空 parentId 与潜在环路，返回拓扑安全的稳定数组。
 */
export function normalizeCollectionNodes(rawNodes = []) {
  const byId = new Map()
  for (const raw of Array.isArray(rawNodes) ? rawNodes : []) {
    if (!raw || typeof raw !== 'object') continue
    const id = String(raw.id || '').trim()
    const name = String(raw.name || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!id || !name) continue
    if (byId.has(id)) continue
    const rawParent = raw.parentId == null || raw.parentId === '' ? null : String(raw.parentId).trim()
    byId.set(id, {
      id,
      name,
      parentId: rawParent === id ? null : rawParent,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : byId.size,
      createdAt: raw.createdAt || null,
      updatedAt: raw.updatedAt || null,
      ...(raw.legacy ? { legacy: true } : {}),
    })
  }

  // 修复悬空父节点与循环引用（若某节点祖先链成环，将其安全提升为根节点）
  for (const node of byId.values()) {
    if (node.parentId && !byId.has(node.parentId)) {
      node.parentId = null
      continue
    }
    const seen = new Set([node.id])
    let cursor = node.parentId
    while (cursor) {
      if (seen.has(cursor)) {
        node.parentId = null
        break
      }
      seen.add(cursor)
      cursor = byId.get(cursor)?.parentId || null
    }
  }

  return [...byId.values()].sort(compareNodes)
}

/**
 * 返回以 rootId 为根（含自身）的全部后代收藏夹 ID 集合。
 */
export function collectDescendantIds(nodes = [], rootId) {
  const out = new Set()
  if (!rootId) return out
  const normalized = normalizeCollectionNodes(nodes)
  if (!normalized.some(n => n.id === rootId)) return out

  const childrenByParent = new Map()
  for (const node of normalized) {
    const key = node.parentId || null
    if (!childrenByParent.has(key)) childrenByParent.set(key, [])
    childrenByParent.get(key).push(node.id)
  }

  const stack = [rootId]
  while (stack.length > 0) {
    const cur = stack.pop()
    if (out.has(cur)) continue
    out.add(cur)
    const kids = childrenByParent.get(cur) || []
    for (const kid of kids) stack.push(kid)
  }
  return out
}

/**
 * 计算从顶层到当前节点的路径节点数组 [{ id, name }, ...]。
 */
export function getCollectionBreadcrumb(nodes = [], id) {
  if (!id) return []
  const byId = new Map(normalizeCollectionNodes(nodes).map(n => [n.id, n]))
  const chain = []
  const seen = new Set()
  let cursor = byId.get(id)
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    chain.push({ id: cursor.id, name: cursor.name })
    cursor = cursor.parentId ? byId.get(cursor.parentId) : null
  }
  return chain.reverse()
}

/**
 * 返回节点自身所处的 1-based 层级深度（顶层节点为 1）。
 */
export function getNodeDepth(nodes = [], id) {
  return getCollectionBreadcrumb(nodes, id).length
}

/**
 * 返回以 id 为根的子树高度（叶子节点为 1）。
 */
export function getSubtreeDepth(nodes = [], id) {
  const normalized = normalizeCollectionNodes(nodes)
  const childrenByParent = new Map()
  for (const node of normalized) {
    const key = node.parentId || null
    if (!childrenByParent.has(key)) childrenByParent.set(key, [])
    childrenByParent.get(key).push(node.id)
  }
  const visit = (nodeId, visited = new Set()) => {
    if (visited.has(nodeId)) return 0
    visited.add(nodeId)
    const kids = childrenByParent.get(nodeId) || []
    if (kids.length === 0) return 1
    let maxChild = 0
    for (const kid of kids) {
      const d = visit(kid, visited)
      if (d > maxChild) maxChild = d
    }
    return 1 + maxChild
  }
  if (!normalized.some(n => n.id === id)) return 0
  return visit(id)
}

/**
 * 检查同一父目录下是否已存在同名收藏夹（忽略大小写与首尾空白）。
 */
export function hasSiblingDuplicate(nodes = [], parentId, name, excludeId = null) {
  const targetParent = parentId || null
  const needle = String(name || '').trim().toLowerCase()
  if (!needle) return false
  return normalizeCollectionNodes(nodes).some(node => (
    node.id !== excludeId
    && (node.parentId || null) === targetParent
    && node.name.trim().toLowerCase() === needle
  ))
}

/**
 * 校验将收藏夹 id 移动到 targetParentId（null 表示顶层）的合法性：
 * 禁止移入自身或后代、禁止超过最大嵌套深度、禁止目标同级重名。
 */
export function canMoveCollection(nodes = [], id, targetParentId = null, maxDepth = MAX_COLLECTION_DEPTH) {
  const normalized = normalizeCollectionNodes(nodes)
  const byId = new Map(normalized.map(n => [n.id, n]))
  const node = byId.get(id)
  if (!node) return { ok: false, reason: '未找到要移动的收藏夹。' }

  const nextParent = targetParentId || null
  if (nextParent && !byId.has(nextParent)) {
    return { ok: false, reason: '目标父收藏夹不存在。' }
  }
  if (nextParent === (node.parentId || null)) {
    return { ok: true, noop: true }
  }

  const descendants = collectDescendantIds(normalized, id)
  if (nextParent && descendants.has(nextParent)) {
    return { ok: false, reason: '不能将收藏夹移动到自身或其子收藏夹内。' }
  }

  const parentDepth = nextParent ? getNodeDepth(normalized, nextParent) : 0
  const subDepth = getSubtreeDepth(normalized, id)
  if (parentDepth + subDepth > maxDepth) {
    return { ok: false, reason: `收藏夹最多支持 ${maxDepth} 级嵌套。` }
  }

  if (hasSiblingDuplicate(normalized, nextParent, node.name, id)) {
    return { ok: false, reason: `目标位置下已存在名为「${node.name}」的收藏夹。` }
  }

  return { ok: true }
}

/**
 * 融合持久化收藏夹节点与存量论文（仅对尚未含 collectionIds 的旧版 meta.json 执行名称回填映射）。
 * 返回规范节点列表、每篇论文的有效收藏夹映射，以及被合成的旧版节点列表。
 */
export function reconcileLegacyCollections(storedNodes = [], papers = []) {
  const baseNodes = normalizeCollectionNodes(storedNodes)
  const byId = new Map(baseNodes.map(n => [n.id, n]))
  const rootByLowerName = new Map()
  const anyByLowerName = new Map()
  for (const node of baseNodes) {
    const key = node.name.toLowerCase()
    if (!node.parentId && !rootByLowerName.has(key)) rootByLowerName.set(key, node)
    if (!anyByLowerName.has(key)) anyByLowerName.set(key, node)
  }

  const synthesized = []
  const paperCollectionMap = new Map()

  for (const paper of Array.isArray(papers) ? papers : []) {
    if (!paper?.id) continue
    const effectiveIds = []
    const seenIds = new Set()

    if (Array.isArray(paper.collectionIds)) {
      for (const rawId of paper.collectionIds) {
        const cid = String(rawId || '').trim()
        if (cid && byId.has(cid) && !seenIds.has(cid)) {
          seenIds.add(cid)
          effectiveIds.push(cid)
        }
      }
    } else if (Array.isArray(paper.collections) && paper.collections.length > 0) {
      // 仅对旧版 meta.json（无 collectionIds 字段）从扁平名称自动映射为确定性顶层节点
      for (const rawName of paper.collections) {
        const cleanName = String(rawName || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
        if (!cleanName) continue
        const key = cleanName.toLowerCase()
        let matched = rootByLowerName.get(key) || anyByLowerName.get(key) || null
        if (!matched) {
          const genId = legacyCollectionId(cleanName)
          matched = byId.get(genId) || {
            id: genId,
            name: cleanName,
            parentId: null,
            order: byId.size,
            createdAt: paper.createdAt || null,
            updatedAt: paper.updatedAt || null,
            legacy: true,
          }
          if (!byId.has(genId)) {
            byId.set(genId, matched)
            rootByLowerName.set(key, matched)
            anyByLowerName.set(key, matched)
            synthesized.push(matched)
          }
        }
        if (!seenIds.has(matched.id)) {
          seenIds.add(matched.id)
          effectiveIds.push(matched.id)
        }
      }
    }

    paperCollectionMap.set(paper.id, {
      collectionIds: effectiveIds,
      collections: effectiveIds.map(cid => byId.get(cid)?.name).filter(Boolean),
    })
  }

  const allNodes = normalizeCollectionNodes([...byId.values()])
  return {
    nodes: allNodes,
    synthesized,
    paperCollectionMap,
  }
}

/**
 * 构建带层深、路径、直属计数（directCount）与子树去重计数（totalCount）的嵌套收藏夹树与先序扁平列表。
 */
export function buildCollectionTree(storedNodes = [], papers = []) {
  const { nodes, synthesized, paperCollectionMap } = reconcileLegacyCollections(storedNodes, papers)
  const childrenByParent = new Map()
  for (const node of nodes) {
    const key = node.parentId || null
    if (!childrenByParent.has(key)) childrenByParent.set(key, [])
    childrenByParent.get(key).push(node)
  }

  // 直接归入每个节点的论文集合
  const directPapersByNode = new Map()
  let unfiledCount = 0
  for (const paper of Array.isArray(papers) ? papers : []) {
    if (!paper?.id) continue
    const mapped = paperCollectionMap.get(paper.id)
    const ids = mapped?.collectionIds || []
    if (ids.length === 0) {
      unfiledCount++
      continue
    }
    for (const cid of ids) {
      if (!directPapersByNode.has(cid)) directPapersByNode.set(cid, new Set())
      directPapersByNode.get(cid).add(paper.id)
    }
  }

  const flatNodes = []
  const nodeMetaById = new Map()

  const buildBranch = (parentId, pathNames, depth) => {
    const siblings = childrenByParent.get(parentId) || []
    const out = []
    for (const node of siblings) {
      const curPath = [...pathNames, node.name]
      const directSet = directPapersByNode.get(node.id) || new Set()
      const unionSet = new Set(directSet)
      const builtChildren = buildBranch(node.id, curPath, depth + 1)
      for (const child of builtChildren) {
        for (const pid of child._paperIdSet) unionSet.add(pid)
      }
      const enriched = {
        id: node.id,
        name: node.name,
        parentId: node.parentId || null,
        order: node.order,
        createdAt: node.createdAt || null,
        updatedAt: node.updatedAt || null,
        depth,
        pathNames: curPath,
        fullPath: curPath.join(' / '),
        directCount: directSet.size,
        totalCount: unionSet.size,
        children: builtChildren.map(({ _paperIdSet, ...rest }) => rest),
        _paperIdSet: unionSet,
      }
      out.push(enriched)
    }
    return out
  }

  const rawTree = buildBranch(null, [], 1)
  const stripInternal = list => list.map(({ _paperIdSet, children, ...rest }) => {
    const cleanNode = { ...rest, children: stripInternal(children) }
    nodeMetaById.set(cleanNode.id, cleanNode)
    return cleanNode
  })
  const tree = stripInternal(rawTree)

  const flattenDfs = list => {
    for (const item of list) {
      const { children, ...summary } = item
      flatNodes.push({ ...summary, childCount: children.length })
      if (children.length > 0) flattenDfs(children)
    }
  }
  flattenDfs(tree)

  // 回填每篇论文的收藏夹完整路径
  for (const [paperId, entry] of paperCollectionMap.entries()) {
    entry.collectionPaths = entry.collectionIds
      .map(cid => nodeMetaById.get(cid)?.fullPath)
      .filter(Boolean)
  }

  return {
    tree,
    flatNodes,
    unfiledCount,
    synthesized,
    paperCollectionMap,
  }
}

/**
 * 按关键词过滤收藏夹树：保留命中节点及其祖先链，并返回应自动展开的祖先 ID 集合。
 */
export function filterCollectionTree(tree = [], query = '') {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return { tree, autoExpandIds: new Set() }
  const autoExpandIds = new Set()

  const walk = nodes => {
    const out = []
    for (const node of nodes || []) {
      const selfMatch = String(node.name || '').toLowerCase().includes(needle)
        || String(node.fullPath || '').toLowerCase().includes(needle)
      const matchedChildren = walk(node.children || [])
      if (selfMatch || matchedChildren.length > 0) {
        if (matchedChildren.length > 0) autoExpandIds.add(node.id)
        out.push({
          ...node,
          children: selfMatch && matchedChildren.length === 0 ? (node.children || []) : matchedChildren,
        })
      }
    }
    return out
  }

  return { tree: walk(tree), autoExpandIds }
}

function splitPathSegments(rawPath) {
  return String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)
}

/**
 * 为多项目工作区计算简洁路径与同名目录消歧副标题（当多个项目同名时自动展示最小区分父目录）。
 */
export function buildProjectDisplayMeta(projects = []) {
  const list = Array.isArray(projects) ? projects : []
  const titleCounts = new Map()
  for (const proj of list) {
    const key = String(proj.title || '').trim().toLowerCase()
    if (key) titleCounts.set(key, (titleCounts.get(key) || 0) + 1)
  }

  // 对同名项目计算能区分彼此的最短尾部路径片段
  const groupsByTitle = new Map()
  for (const proj of list) {
    const key = String(proj.title || '').trim().toLowerCase()
    if ((titleCounts.get(key) || 0) > 1) {
      if (!groupsByTitle.has(key)) groupsByTitle.set(key, [])
      groupsByTitle.get(key).push(proj)
    }
  }

  const disambiguatorById = new Map()
  for (const group of groupsByTitle.values()) {
    const segsByProj = group.map(p => ({ id: p.id, segs: splitPathSegments(p.path) }))
    for (const item of segsByProj) {
      let depth = 2
      const maxLen = Math.max(2, item.segs.length)
      while (depth < maxLen) {
        const tail = item.segs.slice(-depth).join('/').toLowerCase()
        const collides = segsByProj.some(other => (
          other.id !== item.id && other.segs.slice(-depth).join('/').toLowerCase() === tail
        ))
        if (!collides) break
        depth++
      }
      const parentTail = item.segs.slice(-depth, -1)
      disambiguatorById.set(item.id, parentTail.length ? parentTail.join('/') : item.segs.join('/'))
    }
  }

  return list.map(proj => {
    const segs = splitPathSegments(proj.path)
    const shortPath = segs.length > 3 ? `…/${segs.slice(-3).join('/')}` : segs.join('/')
    const parentHint = segs.length >= 2 ? segs[segs.length - 2] : ''
    const disambiguator = disambiguatorById.get(proj.id) || ''
    return {
      ...proj,
      shortPath: proj.shortPath || shortPath,
      parentHint: proj.parentHint || parentHint,
      disambiguator,
    }
  })
}
