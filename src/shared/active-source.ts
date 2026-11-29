import type { RawDocument } from '../extraction/types'
import { extractRemotePdf } from '../extraction/remote-pdf-streamer'
import { arxivId } from '../extraction/metadata-parser'
import { gateCopy, gateSelector } from '../extraction/html-visibility'

const captureIssueMessage = {
  'article-unavailable': 'The article is unavailable to read in the source tab. Open the original and try again when the article is readable.',
  'article-index': 'Open an individual article from this page to read it in Grill.',
} as const

export interface TabSource {
  tabId: number
  url: string
  title: string
}

export function sourceFromTab(tab?: chrome.tabs.Tab): TabSource | null {
  if (tab?.id === undefined || !tab.url || !URL.canParse(tab.url)) return null
  const url = new URL(tab.url)
  if (
    !['http:', 'https:'].includes(url.protocol) &&
    !(url.protocol === 'file:' && isPdfUrl(tab.url))
  )
    return null
  return {
    tabId: tab.id,
    url: tab.url,
    title: tab.title || url.hostname || decodePathName(url.pathname),
  }
}

function decodePathName(pathname: string) {
  const filename = pathname.split('/').at(-1) ?? ''
  try {
    return decodeURIComponent(filename)
  } catch {
    return filename
  }
}

export function isPdfUrl(value: string) {
  return /\.pdf$/i.test(new URL(value).pathname)
}

export async function canRead(source: TabSource) {
  return !source.url.startsWith('file:') || chrome.extension.isAllowedFileSchemeAccess()
}

export async function sendToPage<T>(source: TabSource, type: string): Promise<T | null> {
  const send = () =>
    chrome.tabs.sendMessage(source.tabId, { type, url: source.url }, { frameId: 0 }) as Promise<T>
  try {
    const result = await send()
    if (result !== undefined && result !== null) return result
  } catch {
    /* Retry after ensuring the content script is present. */
  }
  // Existing tabs may predate installation or extension reload.
  const files = chrome.runtime.getManifest().content_scripts?.[0]?.js
  if (!files?.length || (await chrome.tabs.get(source.tabId).catch(() => null))?.url !== source.url)
    return null
  try {
    await chrome.scripting.executeScript({ target: { tabId: source.tabId }, files })
    // CRXJS's injected loader registers its message listener asynchronously.
    for (let attempt = 0; attempt < 16; attempt++) {
      try {
        const result = await send()
        if (result !== undefined && result !== null) return result
      } catch {
        /* The loader may still be importing its bundled module. */
      }
      if (attempt < 15) await new Promise(resolve => setTimeout(resolve, 100))
    }
    return null
  } catch {
    return null
  }
}

export async function captureSource(source: TabSource) {
  if (!(await canRead(source)))
    throw new Error('Enable file URL access in Chrome extension settings to read this PDF.')
  const capturePage = async (): Promise<RawDocument | null> => {
    const captured = await sendToPage<RawDocument>(source, 'EXTRACT_PAGE')
    if (captured?.captureIssue || captured?.htmlReader?.truncated ||
      captured?.chunks.some(chunk => chunk.text.trim())) return captured
    // Recover visible text even when the bundled content-script loader failed.
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: source.tabId },
        args: [source.url, gateSelector, gateCopy.source],
        func: (expectedUrl: string, gates: string, promptPattern: string) => {
          if (location.href !== expectedUrl || document.contentType === 'application/pdf')
            return null
          const body = document.querySelector<HTMLElement>('main, article, [role="main"]')
          const issue = (captureIssue: 'article-unavailable' | 'article-index') =>
            ({ text: '', title: document.title, captureIssue })
          const prompt = new RegExp(promptPattern, 'i')
          const visibleControls = document.querySelectorAll<HTMLElement>(gates + ',main button,article button')
          for (const control of visibleControls) {
            const text = control.innerText?.trim() ?? ''
            if (text && text.length <= 3500 && prompt.test(text) && control.getClientRects().length)
              return issue('article-unavailable')
          }
          if (document.querySelector('[data-access="denied"],.cf-challenge,#challenge-form,.consent-wall') ||
              [...document.querySelectorAll('script[type="application/ld+json"]')].some(node =>
                /"isAccessibleForFree"\s*:\s*(?:false|"false")/.test(node.textContent ?? '')))
            return issue('article-unavailable')
          const root = body ?? document.body
          if (!root || getComputedStyle(root).display === 'none' || getComputedStyle(root).visibility === 'hidden')
            return issue('article-unavailable')
          if (root?.querySelectorAll('article').length >= 3 ||
              (document.querySelector('meta[property="og:type"][content="website"]') &&
                root?.querySelectorAll('h2 a,h3 a,h4 a,a > h2,a > h3,a > h4').length >= 3))
            return issue('article-index')
          if (root && [root, ...root.querySelectorAll('div,section,article,p')].some(node => {
            const style = getComputedStyle(node)
            return parseInt(style.getPropertyValue('-webkit-line-clamp'), 10) > 0 ||
              /^(?:hidden|clip)$/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2
          })) return issue('article-unavailable')
          const text = (body?.innerText || document.body?.innerText || '').trim()
          return text ? { text, title: document.title } : null
        },
      })
      if (!result?.result) return null
      return {
        metadata: {
          id: crypto.randomUUID(),
          sourceUrl: source.url,
          title: result.result.title || source.title,
          authors: [],
        },
        chunks: result.result.text ? [{ text: result.result.text, locator: { paragraph: 1 } }] : [],
        captureIssue: 'captureIssue' in result.result ? result.result.captureIssue : undefined,
      }
    } catch {
      return null
    }
  }
  const type =
    source.url.startsWith('file:') || isPdfUrl(source.url)
      ? null
      : await sendToPage<string>(source, 'GET_CONTENT_TYPE')
  const pdf = type === 'application/pdf' || isPdfUrl(source.url) || !!arxivId(source.url)
  let doc = pdf ? await extractRemotePdf(source.url, capturePage) : await capturePage()
  if (!doc && !type && !pdf) doc = await extractRemotePdf(source.url, async () => null)
  if (doc?.captureIssue) throw new Error(captureIssueMessage[doc.captureIssue])
  if (!doc || (!doc.chunks.length && !doc.htmlReader?.truncated))
    throw new Error('No readable text was available on this tab.')
  if (
    !source.url.startsWith('file:') &&
    doc.pdfUrl &&
    (!doc.metadata.title || /(?:\.pdf|^\d{4}\.\d+)$/.test(doc.metadata.title)) &&
    source.title
  ) {
    doc.metadata.title = source.title
  }
  return doc
}

export function workspaceUrl(view: 'deck' | 'references' | 'deep-dive', source?: TabSource) {
  const url = new URL(chrome.runtime.getURL('src/workspace/index.html'))
  url.searchParams.set('tab', view)
  if (source) {
    url.searchParams.set('sourceTab', String(source.tabId))
    url.searchParams.set('sourceUrl', source.url)
  }
  return url.href
}
