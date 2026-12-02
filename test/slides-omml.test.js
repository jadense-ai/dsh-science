// 验证纯 Node 离线 LaTeX / mhchem 化学式 → 原生可编辑 OOXML OMML 编译器、
// 纵高包络估算、XXE 防护、<mc:AlternateContent> 双保险封装与 dist/slides-math-svg.js 纯路径 SVG 渲染。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildAlternateContentMathXml,
  compileLatexToOmml,
  estimateFormulaExtent,
  expandMhchem,
  validateOmmlXml,
} from '../src/slides-omml.js'
import { renderLatexToSvg } from '../dist/slides-math-svg.js'

test('LaTeX 分式、根号、求和积分限、矩阵、cases 与希腊字母离线编译为合法原生 OMML', () => {
  const cases = [
    String.raw`E = mc^2 + \frac{\hbar \omega}{\sqrt[3]{1 + \alpha^2}}`,
    String.raw`\sum_{i=1}^{N} \int_{0}^{\infty} x_i^2 e^{-\lambda x} \, dx`,
    String.raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`,
    String.raw`f(x) = \begin{cases} x^2 & x \ge 0 \\ -x & x < 0 \end{cases}`,
    String.raw`\nabla \times \vec{E} = -\frac{\partial \vec{B}}{\partial t}`,
  ]

  for (const tex of cases) {
    const res = compileLatexToOmml(tex, { display: true, fontSizePt: 22, colorHex: '#14365D' })
    assert.match(res.ommlXml, /<m:oMathPara\b/)
    assert.match(res.ommlXml, /Cambria Math/)
    assert.match(res.ommlXml, /noProof="1"/)
    const check = validateOmmlXml(res.ommlXml)
    assert.equal(check.valid, true, `公式 ${tex} OMML 校验应通过: ${check.errors.join('; ')}`)
  }

  const fracRes = compileLatexToOmml(String.raw`\frac{a+b}{c-d}`, { display: false })
  assert.match(fracRes.ommlXml, /<m:f>.*<m:num>.*<m:den>/s)
  assert.doesNotMatch(fracRes.ommlXml, /<m:oMathPara\b/, '行内公式不包裹 m:oMathPara')

  const naryRes = compileLatexToOmml(String.raw`\sum_{k=1}^{n} k^2`)
  assert.match(naryRes.ommlXml, /<m:nary>/)
  assert.match(naryRes.ommlXml, /∑/)

  const matRes = compileLatexToOmml(String.raw`\begin{bmatrix} 1 & 0 \\ 0 & 1 \end{bmatrix}`)
  assert.match(matRes.ommlXml, /<m:m>.*<m:mr>.*<m:mr>/s)
})

test('mhchem 化学式离线展开与编译（水分子、酸碱反应与带电离子）', () => {
  const exp = expandMhchem(String.raw`\ce{CO2 + H2O <=> H2CO3}`)
  assert.match(exp, /\\rightleftharpoons/)
  assert.match(exp, /_\{2\}/)

  const omml = compileLatexToOmml(String.raw`\ce{2H2O + Fe^{2+} -> Fe(OH)2 + 2H+}`)
  assert.equal(validateOmmlXml(omml.ommlXml).valid, true)
  assert.match(omml.ommlXml, /→/)
  assert.match(omml.ommlXml, /<m:sSub>/)
  assert.match(omml.ommlXml, /<m:sSup>/)
})

test('公式纵高包络估算、XXE 安全阻断与 <mc:AlternateContent> 双分支结构完整', () => {
  const simple = estimateFormulaExtent('a + b = c', 20)
  const tall = estimateFormulaExtent(String.raw`\begin{pmatrix} 1 & 2 \\ 3 & 4 \\ 5 & 6 \end{pmatrix}`, 20)
  assert.ok(tall.heightPx > simple.heightPx * 2, '三行矩阵纵高包络应显著高于单行公式')

  assert.throws(
    () => compileLatexToOmml('<!DOCTYPE foo [<!ENTITY xxe "bar">]> x^2'),
    /XXE 防护/,
  )
  assert.equal(validateOmmlXml('<m:oMath><script>alert(1)</script></m:oMath>').valid, false)

  const compiled = compileLatexToOmml(String.raw`\frac{1}{2}`)
  const alt = buildAlternateContentMathXml({ ommlXml: compiled.ommlXml, fallbackText: '1/2' })
  assert.match(alt, /<mc:AlternateContent\b/)
  assert.match(alt, /<mc:Choice[^>]+Requires="a14">/)
  assert.match(alt, /<a14:m>/)
  assert.match(alt, /<mc:Fallback>/)
})

test('静态打包的 dist/slides-math-svg.js 可纯离线渲染数学与化学式为自包含纯路径 SVG', () => {
  const mathSvg = renderLatexToSvg(String.raw`\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}`, {
    display: true,
    color: '#0B6E5B',
    fontSizePx: 24,
  })
  assert.equal(mathSvg.error, null)
  assert.match(mathSvg.svg, /^<svg\b/)
  assert.match(mathSvg.svg, /#0B6E5B/)
  assert.ok(mathSvg.widthPx > 40 && mathSvg.heightPx > 16)

  const chemSvg = renderLatexToSvg(String.raw`\ce{CO2 + H2O -> H2CO3}`, { display: true })
  assert.equal(chemSvg.error, null)
  assert.match(chemSvg.svg, /<path\b/)
})
