import { it, expect, vi } from 'vitest'
import { Readability } from '@mozilla/readability'
import { extractPage } from '../../src/extraction/readability-extractor'

it('removes publisher event attributes on the copy before Readability rewrites the DOM', () => {
  const doc = new DOMParser().parseFromString('<article onclick="return false"><p>Original claim.</p></article>', 'text/html')
  const copy = doc.cloneNode(true) as Document
  const clone = vi.spyOn(doc, 'cloneNode').mockReturnValue(copy)
  const parse = vi.spyOn(Readability.prototype, 'parse').mockImplementationOnce(() => {
    expect(copy.querySelector('[onclick]')).toBeNull()
    return null
  })
  try {
    expect(extractPage(doc).chunks[0].text).toBe('Original claim.')
    expect(doc.querySelector('[onclick]')).toBeTruthy()
    expect(parse).toHaveBeenCalledOnce()
  } finally { parse.mockRestore(); clone.mockRestore() }
})

it('preserves TeX once and reads academic metadata without changing the live DOM', () => {
  const doc = new DOMParser().parseFromString(`<html><head><title>Tab</title><meta name="citation_title" content="Energy">
    <meta name="citation_author" content="A. Author"><meta name="citation_author" content="B. Author">
    <meta name="dc.identifier" content="doi:10.1000/example"></head><body><nav>Menu</nav><article>
    <p>We measure <span class="katex"><math><annotation encoding="application/x-tex">x^2</annotation></math>
    <span>duplicate</span></span> and <span class="MathJax">rendered</span><script type="math/tex">y^3</script>.</p>
    </article></body></html>`, 'text/html')
  const result = extractPage(doc, 'https://arxiv.org/abs/2401.00001')
  expect(result.metadata).toMatchObject({ title: 'Energy', authors: ['A. Author', 'B. Author'],
    doi: '10.1000/example', arxivId: '2401.00001' })
  expect(result.chunks.map(x => x.text).join(' ')).toContain('We measure x^2 and y^3.')
  expect(result.chunks.map(x => x.text).join(' ')).not.toMatch(/duplicate|Menu|rendered/)
  expect(doc.querySelector('.katex')).toBeTruthy()
})
