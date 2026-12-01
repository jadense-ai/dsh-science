// 生成符合 PDF 1.4 交叉引用表规范的双页测试学术论文 PDF：
// 第 1 页包含论文标题、DOI、章节标题、可检索实验数据、标准学术三线表（Table 1: booktabs 边线 + 多列对齐单元格）与矢量实验插图（Figure 1: 坐标轴 + 柱状图谱 + 图注）；
// 第 2 页模拟纯扫描无文字层页（供验证 missingTextPages 诚实上报与原页扫描裁图）。
export function createSampleAcademicPdf({
  title = 'Quantum Exciton Dynamics in 2D Heterostructures',
  author = '',
  venue = 'Physical Review X',
  doi = '10.1234/jadense.2026.01',
  bodyLine = 'Room-temperature exciton lifetime reaches 420 ps under hBN encapsulation.',
} = {}) {
  const esc = s => String(s).replace(/([()\\])/g, '\\$1')
  const page1Stream = [
    // 顶部题录与两节正文
    'BT',
    '/F1 9 Tf',
    '54 796 Td',
    `(${esc(venue.toUpperCase())} 16, 011001 (2026)) Tj`,
    '/F1 16 Tf',
    '0 -48 Td',
    `(${esc(title)}) Tj`,
    '/F1 11 Tf',
    '0 -22 Td',
    `(Y. Lin, H. Zhang - 2026 - DOI: ${esc(doi)}) Tj`,
    '0 -28 Td',
    '/F1 13 Tf',
    '(1 Introduction) Tj',
    '/F1 11 Tf',
    '0 -20 Td',
    `(${esc(bodyLine)}) Tj`,
    '0 -22 Td',
    '/F1 13 Tf',
    '(2 Experimental Methods) Tj',
    '/F1 11 Tf',
    '0 -20 Td',
    '(Pump-probe fluence was fixed at 12 uJ/cm2 across all samples.) Tj',
    'ET',

    // Table 1 表题 + LaTeX booktabs 三线表（\toprule, \midrule, \bottomrule）+ 三列对齐数据
    'BT',
    '/F1 10 Tf',
    '54 596 Td',
    '(Table 1: Exciton lifetime and PL linewidth comparison across samples.) Tj',
    'ET',
    'q',
    '0.12 0.14 0.13 rg',
    '54 584 468 1.3 re f',
    '54 562 468 0.7 re f',
    '54 516 468 1.3 re f',
    'Q',
    'BT',
    '/F1 10 Tf',
    '1 0 0 1 62 569 Tm (Sample Structure) Tj',
    '1 0 0 1 258 569 Tm (Lifetime \\(ps\\)) Tj',
    '1 0 0 1 398 569 Tm (Linewidth \\(meV\\)) Tj',
    '1 0 0 1 62 545 Tm (Bare MoS2 Monolayer) Tj',
    '1 0 0 1 286 545 Tm (48) Tj',
    '1 0 0 1 434 545 Tm (6.4) Tj',
    '1 0 0 1 62 525 Tm (hBN Heterostructure) Tj',
    '1 0 0 1 281 525 Tm (420) Tj',
    '1 0 0 1 434 525 Tm (1.8) Tj',
    'ET',

    // Figure 1 矢量实验柱状/衰减对比图（外框 + 坐标轴 + 三组彩色柱条 + 刻度标签 + 底部 Figure 1 图注）
    'q',
    '0.96 0.98 0.97 rg 72 346 432 134 re f',
    '0.22 0.26 0.24 RG 1 w',
    '112 372 m 472 372 l S',
    '112 372 m 112 464 l S',
    '0.62 0.68 0.66 rg 148 372 44 26 re f',
    '0.23 0.51 0.96 rg 248 372 44 54 re f',
    '0.09 0.81 0.55 rg 348 372 44 82 re f',
    'Q',
    'BT',
    '/F1 8.5 Tf',
    '1 0 0 1 152 358 Tm (Bare) Tj',
    '1 0 0 1 246 358 Tm (Annealed) Tj',
    '1 0 0 1 344 358 Tm (hBN-Encap) Tj',
    '/F1 10 Tf',
    '1 0 0 1 54 324 Tm (Figure 1: Room-temperature photoluminescence intensity across heterostructures.) Tj',
    'ET',
  ].join('\n')

  const page2Stream = 'q\n0.92 0.94 0.93 rg\n72 520 450 180 re\nf\nQ'

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> /Contents 7 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(page1Stream, 'latin1')} >>\nstream\n${page1Stream}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${Buffer.byteLength(page2Stream, 'latin1')} >>\nstream\n${page2Stream}\nendstream\nendobj\n`,
    ...(author ? [`8 0 obj\n<< /Author (${esc(author)}) >>\nendobj\n`] : []),
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += obj
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  const infoRef = author ? ' /Info 8 0 R' : ''
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
