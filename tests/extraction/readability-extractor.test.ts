import { it, expect, vi } from 'vitest'
import { Readability } from '@mozilla/readability'
import { formatCitation } from '../../src/storage/library'
import { extractPage, waitForPageText } from '../../src/extraction/readability-extractor'
import { readerText } from '../../src/extraction/html-reader'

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

function page(html: string) {
  return extractPage(new DOMParser().parseFromString(html, 'text/html'), 'https://example.test/news/story')
}

it('separates nested endpoint labels, HTTP methods, and paths without splitting inline words', () => {
  const result = page(`<main><article class="markdown-body"><h1>API</h1>
    <h3>Authenticate</h3><h4 class="action-heading"><div class="name">Authenticate</div><a class="method post" href="#authenticate">POST</a><code class="uri">/authenticate</code></h4>
    <p>Use <span>auth</span><span>entication</span> to check a token.</p>
    <div><span class="method">GET</span><code>/status</code></div></article></main>`)
  const heading = result.htmlReader!.blocks.find(block => block.element.tag === 'h4')!
  expect(readerText(heading.element).trim()).toBe('Authenticate\nPOST /authenticate')
  expect(result.chunks[0].text).toBe('Use authentication to check a token.')
  expect(result.chunks[0].locator.section?.trim()).toBe('Authenticate\nPOST /authenticate')
  expect(result.chunks[1].text).toBe('GET /status')
})

it('preserves a legacy API document in source order with list numbering, code, and table spans', () => {
  const result = page(`<div class="nav"><ul><li><a href="#auth">Site menu</a></li></ul></div>
    <div class="content"><h1>API docs</h1><h2 id="auth">Authentication<a class="permalink" href="#auth">¶</a></h2>
    <p>Use <code>token</code> in the header. Jump to <a href="#request">requests</a>.</p>
    <ol start="4"><li>First<ol><li>Nested example</li></ol>End</li><li value="8">Next example</li></ol>
    <h3 id="request">Requests</h3><p><a class="method" role="button" href="/requests">POST</a> <code>/requests</code></p>
    <pre><code class="language-json">{\n  "request": true\n}</code></pre>
    <pre><code>  Indented response</code></pre>
    <table><caption>Fields</caption><tr><th scope="col" colspan="2">Name</th></tr><tr><td>request</td><td>Boolean</td></tr></table></div>`)
  const { blocks, headline } = result.htmlReader!
  expect(headline).toBe('API docs')
  expect(blocks.map(block => block.element.tag)).toEqual(['h2', 'p', 'ol', 'h3', 'p', 'pre', 'pre', 'table'])
  expect(blocks[0]).toMatchObject({ anchor: 'auth' })
  expect(readerText(blocks[0].element)).toBe('Authentication')
  expect(blocks[2].element).toMatchObject({ start: 4, children: [{ tag: 'li' }, { tag: 'li', value: 8 }] })
  expect(blocks[5].element).toMatchObject({ language: 'json', children: ['{\n  "request": true\n}'] })
  expect(JSON.stringify(blocks[7])).toContain('"colSpan":2')
  expect(result.chunks[2]).toMatchObject({ text: 'POST /requests', locator: { section: 'Requests' }, blockIds: [blocks[4].id] })
  expect(JSON.stringify(blocks)).not.toContain('Site menu')
})

it('preserves encyclopedia prose and headings, keeps facts optional, and excludes references from study evidence', () => {
  const result = page(`<h1>City newspaper</h1><div class="mw-parser-output">
    <table class="infobox"><tr><th>Founded</th><td>1851</td></tr></table>
    <p>The newspaper started in a small office.<sup><a href="#cite_note-1">[1]</a></sup></p>
    <div class="mw-heading" id="History"><h2>History</h2><span class="mw-editsection">edit</span></div>
    <h3 id="Early_years">Early years</h3><p>The first issue was published on a Thursday.</p>
    <h2 id="References">References</h2><ol class="references"><li id="cite_note-1">Historical directory</li></ol>
    <table class="navbox"><tr><td>Other publishers</td></tr></table></div>`)
  const reader = result.htmlReader!
  expect(reader.blocks[0].supplemental).toBe('facts')
  expect(reader.blocks[2]).toMatchObject({ anchor: 'History' })
  expect(reader.blocks.filter(block => block.supplemental === 'references')).toHaveLength(2)
  expect(result.chunks.map(chunk => chunk.text)).toEqual([
    'The newspaper started in a small office.[1]', 'The first issue was published on a Thursday.',
  ])
  expect(JSON.stringify(reader.blocks)).not.toMatch(/>edit|Other publishers/)
})

it('extracts visible news metadata and keeps body order across related-story modules', () => {
  const result = page(`<meta property="og:type" content="article"><main><article>
    <h1>Library renovation announced</h1><h2>Library renovation announced</h2>
    <p class="standfirst">The council published its plans.</p><span class="byline">By Ada Writer</span>
    <time datetime="2026-11-29">November 29, 2026</time><p>The council will reopen the library next April.</p>
    <div class="related-stories"><p>Unrelated story about trains in the city.</p></div>
    <h2>Next steps</h2><p>Residents can respond to <a href="../plan">the proposal</a>.</p>
    <p>Read <a href="javascript:alert(1)">unsafe link text</a>.</p></article></main>`)
  expect(result.htmlReader).toMatchObject({ headline: 'Library renovation announced', standfirst: 'The council published its plans.', byline: 'By Ada Writer', published: { label: 'November 29, 2026', datetime: '2026-11-29' } })
  expect(result.htmlReader?.blocks.map(block => readerText(block.element))).toEqual([
    'The council will reopen the library next April.', 'Next steps', 'Residents can respond to the proposal.', 'Read unsafe link text.',
  ])
  const serialized = JSON.stringify(result.htmlReader)
  expect(serialized).toContain('https://example.test/plan')
  expect(serialized).not.toContain('javascript:')
})

it('captures a visible teaser without hidden or post-gate article paragraphs', () => {
  const result = page(`<meta property="og:type" content="article"><article><h1>Library renovation</h1>
    <p>The library will receive its first major renovation in years.</p>
    <p style="display:none">Hidden inline continuation.</p>
    <div hidden><p>Hidden attribute continuation.</p></div>
    <div class="paywall"><button>Subscribe to continue</button></div>
    <p>Body text after the publisher gate.</p></article>`)
  expect(result.htmlReader?.preview).toBe(true)
  expect(result.chunks.map(chunk => chunk.text)).toEqual(['The library will receive its first major renovation in years.'])
})

it('withholds article evidence behind a blocking modal and from a news index', () => {
  const gated = page(`<article><p>Story body behind a fixed registration modal.</p></article>
    <dialog open><p>Sign in to continue reading this article.</p></dialog>`)
  expect(gated).toMatchObject({ captureIssue: 'article-unavailable', chunks: [] })
  const index = page(`<meta property="og:type" content="website"><main>
    <h2><a href="/one">One headline</a></h2><h2><a href="/two">Another headline</a></h2>
    <h2><a href="/three">Third headline</a></h2></main>`)
  expect(index).toMatchObject({ captureIssue: 'article-index', chunks: [] })
})

it('captures an already readable subscriber article and keeps only complete reader blocks within the byte cap', () => {
  const result = page(`<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}</script>
    <article><h1>Short report</h1><p>The library reopened yesterday.</p><p>${'文'.repeat(180_000)}</p>
    <p>This paragraph is beyond the capture cap.</p></article>`)
  expect(result.htmlReader?.preview).toBeUndefined()
  expect(result.htmlReader?.truncated).toBe(true)
  expect(result.chunks.map(chunk => chunk.text)).toEqual(['The library reopened yesterday.'])
  expect(new TextEncoder().encode(JSON.stringify(result.htmlReader)).length).toBeLessThanOrEqual(512 * 1024)
})
