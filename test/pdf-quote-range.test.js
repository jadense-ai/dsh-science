// 输入与 PDF.js 单页文字层一致，记录 DOM Range 接收到的原始节点和 UTF-16 边界。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPdfQuoteIndex, findUniquePdfQuoteRange } from '../src/pdf-quote-range.js'

function textDivs(...strings) {
  const ownerDocument = {
    createRange() {
      return {
        setStart(node, offset) {
          this.startContainer = node
          this.startOffset = offset
        },
        setEnd(node, offset) {
          this.endContainer = node
          this.endOffset = offset
        },
      }
    },
  }
  return strings.map(data => ({ firstChild: { nodeType: 3, data, ownerDocument } }))
}

test('旧批注的折行空白可有可无，末行选至半个单词时还原原始边界', () => {
  const divs = textDivs('请看 Evidence due to', '', 'their broad  capabilities', '  Of them. We verify.')
  const index = createPdfQuoteIndex(divs)
  for (const quote of ['due totheir broad capabilitiesOf them. We ver', 'due to their broad capabilities\nOf them. We ver']) {
    const range = findUniquePdfQuoteRange(index, quote)
    assert.equal(range.startContainer, divs[0].firstChild)
    assert.equal(range.startOffset, divs[0].firstChild.data.indexOf('due'))
    assert.equal(range.endContainer, divs[3].firstChild)
    assert.equal(range.endOffset, divs[3].firstChild.data.indexOf('ify'))
  }
})

test('保留代理对、排版空白和整段选文的 DOM UTF-16 偏移', () => {
  const divs = textDivs('👩‍💻\u00a0  📚甲\t乙\u2003🔍', ' 丙')
  const index = createPdfQuoteIndex(divs)
  const range = findUniquePdfQuoteRange(index, '📚 甲乙 🔍')
  assert.equal(range.startContainer, divs[0].firstChild)
  assert.equal(range.startOffset, divs[0].firstChild.data.indexOf('📚'))
  assert.equal(range.endContainer, divs[0].firstChild)
  assert.equal(range.endOffset, divs[0].firstChild.data.length)
})

test('在同页重复、重叠匹配、空引文和前缀相同但正文不匹配时回退', () => {
  const repeated = 'repeat this exact prefix '.repeat(5)
  const index = createPdfQuoteIndex([...textDivs('aaa ', repeated + 'end', repeated + 'later'), { firstChild: null }])
  for (const quote of [null, ' \n\t', 'aa', 'repeat this exact prefix', repeated + 'missing']) {
    assert.equal(findUniquePdfQuoteRange(index, quote), null)
  }
  assert.ok(findUniquePdfQuoteRange(index, repeated + 'end'))
  assert.equal(findUniquePdfQuoteRange(createPdfQuoteIndex([]), 'missing'), null)
})
