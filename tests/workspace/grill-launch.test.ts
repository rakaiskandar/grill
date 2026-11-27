import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getReaderLaunch, grillOnSource, launchGrill } from '../../src/shared/grill-launch'

const page = { tabId: 17, url: 'https://paper.test/study', title: 'Study' }
const pdf = { ...page, url: 'https://paper.test/study.pdf' }
const sdk = vi.hoisted(() => ({ send: vi.fn(), canRead: vi.fn() }))
vi.mock('../../src/shared/active-source', async original => ({
  ...(await original<typeof import('../../src/shared/active-source')>()),
  canRead: sdk.canRead,
  sendToPage: sdk.send,
}))

function mockChrome(url: string) {
  const tab = { id: 17, url, title: 'Study', status: 'complete' }
  const records: Record<string, unknown> = {}
  const event = { addListener: vi.fn(), removeListener: vi.fn() }
  const api = {
    runtime: { getURL: (path: string) => 'chrome-extension://grill/' + path },
    storage: {
      session: {
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(records, items)
        }),
        get: async () => records,
      },
    },
    tabs: {
      get: vi.fn().mockResolvedValue(tab),
      getCurrent: vi.fn().mockResolvedValue(tab),
      update: vi.fn(),
      create: vi.fn(),
      query: vi.fn().mockResolvedValue([tab]),
      onUpdated: event,
      onRemoved: event,
    },
  }
  vi.stubGlobal('chrome', api)
  return api
}

beforeEach(() => {
  sdk.send.mockReset()
  sdk.canRead.mockReset().mockResolvedValue(true)
})
afterEach(() => vi.unstubAllGlobals())

it('opens the overlay in the original webpage without navigating or opening another tab', async () => {
  const api = mockChrome(page.url)
  sdk.send.mockResolvedValueOnce('text/html').mockResolvedValueOnce(true)
  await launchGrill(page)
  expect(sdk.send).toHaveBeenNthCalledWith(2, page, 'OPEN_OVERLAY')
  expect(api.tabs.update).not.toHaveBeenCalled()
  expect(api.tabs.create).not.toHaveBeenCalled()
})

it('uses a tab-bound standalone reader for a native PDF', async () => {
  const api = mockChrome(pdf.url)
  sdk.send.mockResolvedValue('application/pdf')
  await launchGrill(pdf)
  const [tabId, update] = api.tabs.update.mock.calls[0]
  expect(tabId).toBe(pdf.tabId)
  expect(update.url).toMatch(/^chrome-extension:\/\/grill\/src\/overlay\/index\.html#reader-/)
  expect(api.tabs.create).not.toHaveBeenCalled()
  const token = update.url.split('#reader-')[1]
  await expect(getReaderLaunch(token)).resolves.toMatchObject({ source: pdf })
  await expect(getReaderLaunch('wrong-token')).resolves.toBeUndefined()
  api.tabs.getCurrent.mockResolvedValue({ id: 999 })
  await expect(getReaderLaunch(token)).resolves.toBeUndefined()
})

it('focuses the original tab when Grill is launched from a saved document', async () => {
  const api = mockChrome(page.url)
  sdk.send.mockResolvedValueOnce('text/html').mockResolvedValueOnce(true)
  await grillOnSource({
    id: 'doc',
    sourceUrl: page.url + '#introduction',
    title: page.title,
    authors: [],
  })
  expect(sdk.send).toHaveBeenLastCalledWith(page, 'OPEN_OVERLAY')
  expect(api.tabs.update).toHaveBeenCalledExactlyOnceWith(page.tabId, { active: true })
  expect(api.tabs.create).not.toHaveBeenCalled()
})
