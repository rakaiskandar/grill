import { afterEach, expect, it, vi } from 'vitest'
import { canRead, captureSource, sourceFromTab } from '../../src/shared/active-source'

afterEach(() => vi.unstubAllGlobals())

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
