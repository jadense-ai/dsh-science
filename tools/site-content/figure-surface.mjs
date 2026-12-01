// 发布页的等高线、三维地表和取样剖面共享同一解析地形。x、y 为示意图内的平面坐标。
const lobe = (x, y, exponent) => Math.exp(-(Math.abs(x) ** exponent + Math.abs(y) ** exponent))
export function elevation(x, y) {
  const u = x + .05 * Math.sin(5 * y + .35) + .045 * Math.sin(10 * y - .56)
  const foot = .105 * lobe((x + .03) / 1.16, (y + .02) / .79, 2)
  const saddle = .285 * lobe((x + .03) / 1.04, (y - .08 - .115 * Math.sin(4 * x)) / .28, 1.8)
  const main = .63 * lobe((u + .49) / .38, (y + .025 - .57 * (u + .49)) / .43, 1.70)
  const secondary = .535 * lobe((u - .51) / .30, (y - .15 + .74 * (u - .51)) / .39, 1.63)
  const spurs = .21 * lobe((u + .22) / .25, (y - .46 + .95 * (u + .22)) / .33, 1.76)
    + .19 * lobe((u - .03) / .36, (y + .36 - .52 * u) / .20, 1.75)
    + .12 * lobe((u + .86) / .28, (y + .28 - .59 * (u + .86)) / .18, 1.75)
  const folds = 1 + .045 * Math.sin(12 * x - 8 * y + .7 * Math.sin(9 * y)) + .022 * Math.sin(19 * x + 12 * y)
  // 两组支沟沿侧坡汇入谷地；取样线上的双峰与鞍部仍可在俯视图中逐一辨认。
  const flank = Math.min(1, Math.abs(y - .06) * 4.2)
  const gully = Math.abs(Math.sin(12 * x - 7 * y + 1.9 * Math.sin(5.3 * y + 2.4 * x)))
  const branch = Math.abs(Math.sin(23 * x + 14 * y + 1.1 * Math.sin(8 * y - 3 * x)))
  return (foot + saddle + main + secondary + spurs) * folds * (1 - flank * (.22 * gully + .075 * branch))
}
