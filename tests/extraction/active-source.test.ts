import { afterEach, expect, it, vi } from 'vitest'
import { canRead, captureSource, sendToPage, sourceFromTab } from '../../src/shared/active-source'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('identifies a local PDF but gates capture until Chrome grants file URL access', async () => {
  const permission = vi
    .fn()
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true)
  const fetcher = vi.fn()
  vi.stubGlobal('chrome', { extension: { isAllowedFileSchemeAccess: permission } })
  vi.stubGlobal('fetch', fetcher)
  const source = sourceFromTab({
    id: 7,
    url: 'file:///sample.pdf',
    title: 'sample.pdf',
  } as chrome.tabs.Tab)
  expect(source).toEqual({ tabId: 7, url: 'file:///sample.pdf', title: 'sample.pdf' })
  expect(await canRead(source!)).toBe(false)
  await expect(captureSource(source!)).rejects.toThrow('Enable file URL access')
  expect(fetcher).not.toHaveBeenCalled()
  expect(await canRead(source!)).toBe(true)
})

it('waits for a slowly loaded content script and retries empty replies', async () => {
  vi.useFakeTimers()
  const source = { tabId: 7, url: 'https://paper.test/article', title: 'Article' }
  const sendMessage = vi.fn().mockResolvedValueOnce(undefined)
  for (let attempt = 0; attempt < 5; attempt++)
    sendMessage.mockRejectedValueOnce(new Error('No receiver'))
  sendMessage.mockResolvedValue('text/html')
  const executeScript = vi.fn().mockResolvedValue([])
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({ content_scripts: [{ js: ['content-loader.js'] }] }) },
    tabs: { sendMessage, get: vi.fn().mockResolvedValue({ url: source.url }) },
    scripting: { executeScript },
  })
  const result = sendToPage(source, 'GET_CONTENT_TYPE')
  await vi.runAllTimersAsync()
  await expect(result).resolves.toBe('text/html')
  expect(executeScript).toHaveBeenCalledExactlyOnceWith({
    target: { tabId: 7 },
    files: ['content-loader.js'],
  })
})

it('preserves a valid false reply without reinjecting the content script', async () => {
  const executeScript = vi.fn()
  vi.stubGlobal('chrome', {
    tabs: { sendMessage: vi.fn().mockResolvedValue(false) },
    scripting: { executeScript },
  })
  await expect(
    sendToPage({ tabId: 7, url: 'https://paper.test', title: 'Paper' }, 'OPEN_OVERLAY'),
  ).resolves.toBe(false)
  expect(executeScript).not.toHaveBeenCalled()
})

it('stops retrying when the content script never becomes available', async () => {
  vi.useFakeTimers()
  const source = { tabId: 7, url: 'https://paper.test/article', title: 'Article' }
  const sendMessage = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({ content_scripts: [{ js: ['content-loader.js'] }] }) },
    tabs: { sendMessage, get: vi.fn().mockResolvedValue({ url: source.url }) },
    scripting: { executeScript: vi.fn().mockResolvedValue([]) },
  })
  const result = sendToPage(source, 'GET_CONTENT_TYPE')
  await vi.runAllTimersAsync()
  await expect(result).resolves.toBeNull()
  expect(sendMessage).toHaveBeenCalledTimes(17)
})

it('recovers visible DOM text when the content-script capture is unavailable', async () => {
  const source = { tabId: 7, url: 'https://paper.test/article', title: 'Article' }
  vi.stubGlobal('location', { href: source.url })
  const main = document.createElement('main')
  main.innerText = 'The visible article explains a mechanism with source evidence.'
  document.body.append(main)
  const executeScript = vi.fn(
    async ({ func, args }: { func: (url: string) => unknown; args: [string] }) => [
      { result: func(...args) },
    ],
  )
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({}) },
    tabs: {
      sendMessage: vi.fn(async (_id, message) =>
        message.type === 'GET_CONTENT_TYPE' ? 'text/html' : undefined,
      ),
    },
    scripting: { executeScript },
  })
  try {
    const result = await captureSource(source)
    expect(result.chunks).toEqual([{ text: main.innerText, locator: { paragraph: 1 } }])
    expect(result.metadata.sourceUrl).toBe(source.url)
    expect(executeScript).toHaveBeenCalledOnce()
    vi.stubGlobal('location', { href: 'https://paper.test/another-article' })
    await expect(captureSource(source)).rejects.toThrow('No readable text')
  } finally {
    main.remove()
  }
})

it('keeps structured content-script extraction when it contains readable passages', async () => {
  const source = { tabId: 7, url: 'https://paper.test/article', title: 'Article' }
  const captured = {
    metadata: { id: 'doc', sourceUrl: source.url, title: source.title, authors: ['Author'] },
    chunks: [{ text: 'Article evidence.', locator: { section: 'Results' } }],
  }
  const executeScript = vi.fn()
  vi.stubGlobal('chrome', {
    tabs: {
      sendMessage: vi.fn(async (_id, message) =>
        message.type === 'GET_CONTENT_TYPE' ? 'text/html' : captured,
      ),
    },
    scripting: { executeScript },
  })
  expect(await captureSource(source)).toBe(captured)
  expect(executeScript).not.toHaveBeenCalled()
})

it('does not call the broad text fallback after an article gate or index is identified', async () => {
  const source = { tabId: 7, url: 'https://paper.test/article', title: 'Article' }
  const executeScript = vi.fn()
  const captureIssue = 'article-unavailable'
  vi.stubGlobal('chrome', {
    tabs: {
      sendMessage: vi.fn(async (_id, message) =>
        message.type === 'GET_CONTENT_TYPE' ? 'text/html' : { chunks: [], captureIssue },
      ),
    },
    scripting: { executeScript },
  })
  await expect(captureSource(source)).rejects.toThrow('The article is unavailable')
  expect(executeScript).not.toHaveBeenCalled()
})
