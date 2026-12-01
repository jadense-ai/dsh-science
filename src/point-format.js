// 设置页按三端约定显示积分余额，缺失值保留占位。
const balanceFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

export function formatPointBalance(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? balanceFormatter.format(value).replace(/^-0$/, '0')
    : '—'
}
