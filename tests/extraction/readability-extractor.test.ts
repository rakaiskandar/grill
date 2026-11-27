import { it, expect, vi } from 'vitest'
import { Readability } from '@mozilla/readability'
import { formatCitation } from '../../src/storage/library'
import { extractPage, waitForPageText } from '../../src/extraction/readability-extractor'

it('reads arXiv HTML authors before excluding front matter and bibliography', () => {
  const doc = new DOMParser().parseFromString(
    `<article class="ltx_document">
    <h1 class="ltx_title_document">Learning policies</h1>
    <div class="ltx_authors"><span class="ltx_personname">Ada Researcher</span><p>University affiliation</p></div>
    <section><h2>Introduction</h2><p>Agents learn policies by maximizing rewards.</p></section>
    <section class="ltx_bibliography"><h2>References</h2><p>Other paper 2024.</p></section>
    </article>`,
    'text/html',
  )
  const result = extractPage(doc, 'https://arxiv.org/html/2401.00001')
  expect(result.metadata.authors).toEqual(['Ada Researcher'])
  expect(result.chunks.map(row => row.text)).toEqual([
    'Agents learn policies by maximizing rewards.',
  ])
  expect(doc.querySelector('.ltx_bibliography')).toBeTruthy()
})

it('never clones publisher handlers or resource attributes into the Readability document', () => {
  const doc = new DOMParser().parseFromString(
    '<article onclick="return false"><img src="https://paper.test/pixel" onerror="alert(1)"><p>Original claim.</p><script>alert(1)</script></article>',
    'text/html',
  )
  const originalClone = Document.prototype.cloneNode
  const clone = vi.spyOn(Document.prototype, 'cloneNode').mockImplementation(function (
    this: Document,
    deep?: boolean,
  ) {
    expect(this).not.toBe(doc)
    expect(this.querySelector('[onclick], [onerror], [src], script')).toBeNull()
    return originalClone.call(this, deep)
  })
  const parse = vi.spyOn(Readability.prototype, 'parse').mockImplementationOnce(() => {
    return null
  })
  try {
    expect(extractPage(doc).chunks[0].text).toBe('Original claim.')
    expect(doc.querySelector('[onclick]')).toBeTruthy()
    expect(doc.querySelector('img')?.getAttribute('src')).toBe('https://paper.test/pixel')
    expect(parse).toHaveBeenCalledOnce()
  } finally {
    parse.mockRestore()
    clone.mockRestore()
  }
})

it('preserves TeX once and reads academic metadata without changing the live DOM', () => {
  const doc = new DOMParser().parseFromString(
    `<html><head><title>Tab</title><meta name="citation_title" content="Energy">
    <meta name="citation_author" content="A. Author"><meta name="citation_author" content="B. Author">
    <meta name="dc.identifier" content="doi:10.1000/example"></head><body><nav>Menu</nav><article>
    <p>We measure <span class="katex"><math><annotation encoding="application/x-tex">x^2</annotation></math>
    <span>duplicate</span></span> and <span class="MathJax">rendered</span><script type="math/tex">y^3</script>.</p>
    </article></body></html>`,
    'text/html',
  )
  const result = extractPage(doc, 'https://arxiv.org/abs/2401.00001')
  expect(result.metadata).toMatchObject({
    title: 'Energy',
    authors: ['A. Author', 'B. Author'],
    doi: '10.1000/example',
    arxivId: '2401.00001',
  })
  expect(result.chunks.map(x => x.text).join(' ')).toContain('We measure x^2 and y^3.')
  expect(result.chunks.map(x => x.text).join(' ')).not.toMatch(/duplicate|Menu|rendered/)
  expect(doc.querySelector('.katex')).toBeTruthy()
})

it('keeps API section locators, language fences, and Markdown tables in docs', () => {
  const doc = new DOMParser().parseFromString(
    '<main><article class="markdown-body"><h1>SDK</h1><aside>Sidebar</aside><h2>Authentication</h2><p>Set a token.</p><pre><code class="language-ts">client.connect()</code><button>Copy code</button></pre><table><tr><th>Option</th><th>Type</th></tr><tr><td>token</td><td>string</td></tr></table><nav class="toc">On this page</nav></article></main>',
    'text/html',
  )
  const result = extractPage(doc, 'https://docs.example.test/sdk')
  expect(result.metadata).toMatchObject({ title: 'SDK', authors: ['docs.example.test'] })
  expect(result.chunks.map(chunk => chunk.locator.section)).toEqual([
    'Authentication',
    'Authentication',
    'Authentication',
  ])
  const text = result.chunks.map(chunk => chunk.text).join('\n')
  expect(text).toContain('~~~ts\nclient.connect()\n~~~')
  expect(text).toContain('| Option | Type |\n| --- | --- |\n| token | string |')
  expect(text).not.toMatch(/Sidebar|Copy code|On this page/)
})

it('extracts news metadata from Open Graph and JSON-LD and formats a web citation', () => {
  const doc = new DOMParser().parseFromString(
    '<html><head><meta property="og:title" content="News report"><meta property="article:modified_time" content="2024-04-05"><script type="application/ld+json">{"@graph":[{"author":{"name":"Ada Writer"},"publisher":{"name":"The Gazette"}}]}</script></head><body><nav>Menu</nav><article><h1>Headline</h1><h2>Field results</h2><p>A new field experiment showed that the intervention improved participation. The researchers explained the design and the results to the community and shared their methods for follow-up studies.</p></article></body></html>',
    'text/html',
  )
  const result = extractPage(doc, 'https://news.example.test/report')
  expect(result.metadata).toMatchObject({
    title: 'News report',
    authors: ['Ada Writer'],
    year: '2024',
  })
  expect(result.chunks[0]).toMatchObject({ locator: { section: 'Field results' } })
  expect(formatCitation(result.metadata, 'BibTeX')).toContain('@misc{Writer2024,')
})

it('waits for a sparse SPA body to hydrate', async () => {
  document.body.innerHTML = '<main>Loading</main>'
  const ready = waitForPageText(document)
  document.querySelector('main')!.textContent = 'Rendered documentation. '.repeat(20)
  await ready
  expect(extractPage(document, 'https://docs.example.test').chunks[0].text).toContain(
    'Rendered documentation.',
  )
})
