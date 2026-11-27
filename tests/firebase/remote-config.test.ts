import { afterEach, expect, it, vi } from 'vitest'
import { defaults, refreshRoutingConfig, routingConfig } from '../../src/firebase/remote-config'

const sdk = vi.hoisted(() => ({ fetch: vi.fn(), read: vi.fn() }))
vi.mock('firebase/remote-config', () => ({
  getRemoteConfig: () => ({}),
  fetchAndActivate: sdk.fetch,
  getString: sdk.read,
}))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: vi.fn() }))
vi.mock('../../src/firebase/app-check', () => ({ appCheck: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())
it.each(['gemini-2.5-flash', 'models/gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.8-flash'])(
  'migrates %s to Flash-Lite in cached and freshly fetched policies',
  async model => {
    const legacy = { cloud_model: model, max_local_tokens: 777 }
    const local = { get: async () => ({ routing_config: legacy }), set: vi.fn() }
    vi.stubGlobal('chrome', { storage: { local } })
    const migrated = { ...defaults, max_local_tokens: 777, cloud_model: 'gemini-3.5-flash-lite' }
    expect(await routingConfig()).toEqual(migrated)
    sdk.read.mockReturnValueOnce(JSON.stringify(legacy))
    await refreshRoutingConfig()
    expect(local.set).toHaveBeenCalledWith({ routing_config: migrated })
  },
)
it('uses cached defaults offline and preserves the last valid remote policy', async () => {
  const local = { get: vi.fn(), set: vi.fn() }
  vi.stubGlobal('chrome', { storage: { local } })
  local.get
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ routing_config: { local_enabled: false } })
    .mockResolvedValueOnce({ routing_config: { max_local_tokens: -1 } })
  expect(await routingConfig()).toEqual(defaults)
  expect(await routingConfig()).toEqual({ ...defaults, local_enabled: false })
  expect(await routingConfig()).toEqual(defaults)
  sdk.read.mockReturnValueOnce('{"max_local_tokens":400}').mockReturnValueOnce('broken')
  await refreshRoutingConfig()
  expect(local.set).toHaveBeenCalledWith({ routing_config: { ...defaults, max_local_tokens: 400 } })
  await expect(refreshRoutingConfig()).rejects.toThrow()
  expect(local.set).toHaveBeenCalledTimes(1)
})
