// 验证学术 Word 文档中可编辑的数学与化学公式。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileLatexToOmml,
  expandMhchem,
  validateOmmlXml,
} from '../src/paper-omml.js'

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
    assert.match(res.ommlXml, /<w:sz w:val="44"\/>/)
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

test('Word 公式拒绝 DTD 和脚本', () => {
  assert.throws(
    () => compileLatexToOmml('<!DOCTYPE foo [<!ENTITY xxe "bar">]> x^2'),
    /XXE 防护/,
  )
  assert.equal(validateOmmlXml('<m:oMath><script>alert(1)</script></m:oMath>').valid, false)
})
