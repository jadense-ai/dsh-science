// 技能卡片双途径（CDN / GitHub）状态判定、菜单项构建与 AI 下载指令生成纯函数；上游接收 skill-catalog 条目，下游供 skill-library.jsx 与单测消费。

export const INSTALL_TARGETS = [
  { id: 'project', label: '当前项目', hint: '.dsh/skills' },
  { id: 'global', label: 'DSH 全局', hint: '$DSH_HOME/skills' },
]

/** 判断目录条目是否已就绪 CDN 镜像来源，容忍缺失或未知附加来源字段。 */
export function hasCdnSource(row) {
  return Array.isArray(row?.sources) && row.sources.includes('cdn')
}

/** 按指定下载途径（cdn | github）与安装目标（project | global）生成驱动 DSH Agent 单轮直装的自然语言指令。 */
export function buildSkillInstallPrompt(row, source = 'github', target = 'project') {
  const normalizedSource = source === 'cdn' ? 'cdn' : 'github'
  const normalizedTarget = target === 'global' ? 'global' : 'project'
  const channel = normalizedSource === 'cdn' ? '通过 CDN ' : '从 GitHub '
  const destination = normalizedTarget === 'global' ? 'DSH 全局' : '当前项目'
  const name = row?.displayName || row?.skillName || '该科研技能'
  const meta = [
    row?.skillName ? `skill: ${row.skillName}` : null,
    row?.latestVersionId ? `versionId: ${row.latestVersionId}` : null,
    `source: ${normalizedSource}`,
    ...(normalizedTarget === 'global' ? ['target: global'] : []),
  ].filter(Boolean).join(', ')
  return `请${channel}下载并安装攻玉技能「${name}」（${meta}）到${destination}。`
}

/** 构建「直接下载」或「让 AI 帮忙下载」下拉菜单的双途径选项；无就绪 CDN 镜像时保留入口并置灰说明原因。 */
export function buildSkillMenuOptions(row, mode = 'download') {
  const cdnReady = hasCdnSource(row)
  const isCopy = mode === 'copy'
  return [
    {
      id: 'cdn',
      title: isCopy ? '复制 CDN 下载指令' : 'CDN 下载',
      badge: cdnReady ? '订阅可用' : '暂未生成 CDN 镜像',
      disabled: !cdnReady,
      disabledReason: cdnReady ? '' : '该版本暂未生成 CDN 镜像，可选择 GitHub 下载',
    },
    {
      id: 'github',
      title: isCopy ? '复制 GitHub 下载指令' : 'GitHub 下载',
      badge: '',
      disabled: false,
      disabledReason: '',
    },
  ]
}
