// 测试工作区中的科研脚本。误差带由表格计算，轴测线框与中行剖线共同读取一份高程矩阵。
import { readFile, writeFile } from 'node:fs/promises'

const [mode, inputPath, ...outputs] = process.argv.slice(2)
const csv = (await readFile(inputPath, 'utf8')).trim().split(/\r?\n/).map(line => line.split(','))
const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64">${body}</svg>`

if (mode === 'band') {
  const tickFamily = 'Times New Roman'
  const tickSize = 5
  const rows = csv.slice(1).map(row => row.map(Number))
  const point = (x, y) => [8 + x * 38, 54 - 2 * y].join(',')
  const upper = rows.map(([x, mean, error]) => point(x, mean + error))
  const lower = rows.map(([x, mean, error]) => point(x, mean - error)).reverse()
  const line = rows.map(([x, mean]) => point(x, mean))
  const ticks = rows.map(([x]) => `<text x="${8 + x * 38}" y="61" text-anchor="middle">${x}</text>`).join('')
  const yTicks = [0, 10, 20].map(y => `<text x="6" y="${54 - 2 * y + tickSize / 3}" text-anchor="end">${y}</text>`).join('')
  const axes = '<path d="M8 5V54H85" stroke="#56626a" stroke-width="0.35" fill="none"/>'
  await writeFile(outputs[0], svg(`${axes}<polygon points="${upper.concat(lower).join(' ')}" fill="#8ccaaa"/><polyline points="${line.join(' ')}" fill="none" stroke="#225544" stroke-width="0.8"/><g font-family="${tickFamily}" font-size="${tickSize}">${ticks}${yTicks}</g>`))
} else if (mode === 'terrain') {
  const { encodePngRgba } = await import('./plotfig-pixels.mjs')
  const matrix = csv.map(row => row.map(Number))
  const rgba = Buffer.alloc(96 * 64 * 4)
  const project = (column, row) => [48 + (column - row) * 12, 30 + (row + column) * 6 - matrix[row][column]]
  function drawEdge([x0, y0], [x1, y1]) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(x0 + (x1 - x0) * step / steps)
      const y = Math.round(y0 + (y1 - y0) * step / steps)
      rgba.set([18, 110, 94, 255], 4 * (96 * y + x))
    }
  }
  for (let row = 0; row < matrix.length; row++) {
    for (let column = 0; column < matrix[row].length; column++) {
      const vertex = project(column, row)
      if (column > 0) drawEdge(project(column - 1, row), vertex)
      if (row > 0) drawEdge(project(column, row - 1), vertex)
    }
  }
  const profile = matrix[1].map((height, column) => [8 + column * 38, 50 - height * 2].join(',')).join(' ')
  await writeFile(outputs[0], encodePngRgba(96, 64, rgba))
  await writeFile(outputs[1], svg(`<polyline points="${profile}" stroke="#126e5e" stroke-width="3" fill="none"/>`))
} else throw new Error('脚本需要 band 或 terrain 参数。')
