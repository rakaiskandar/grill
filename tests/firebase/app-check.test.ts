import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({ initialize: vi.fn(), getToken: vi.fn() }))
vi.mock('firebase/app-check', () => ({
  CustomProvider: class {
    constructor(public options: { getToken: () => Promise<unknown> }) {}
  },
  initializeAppCheck: sdk.initialize,
  getToken: sdk.getToken,
}))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: () => ({ name: 'grill' }) }))

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  sdk.initialize.mockReturnValue({ app: 'grill' })
  vi.stubEnv('VITE_FIREBASE_APPCHECK_ENDPOINT', '')
  vi.stubEnv('VITE_FIREBASE_APPCHECK_DEBUG_TOKEN', 'registered-test-token')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('enables the configured debug provider before initialization for unpacked development builds', async () => {
  vi.stubEnv('DEV', false)
  vi.stubEnv('MODE', 'development')
  vi.stubGlobal('FIREBASE_APPCHECK_DEBUG_TOKEN', undefined)
  sdk.initialize.mockImplementation(() => {
    expect(Reflect.get(globalThis, 'FIREBASE_APPCHECK_DEBUG_TOKEN')).toBe('registered-test-token')
    return { app: 'grill' }
  })
  sdk.getToken.mockResolvedValue({ token: 'verified-app-check-token' })
  const { appCheck, verifyAppCheck } = await import('../../src/firebase/app-check')
  appCheck()
  await verifyAppCheck()
  expect(sdk.initialize).toHaveBeenCalledOnce()
  expect(sdk.getToken).toHaveBeenCalledWith({ app: 'grill' })
})

it('ignores debug tokens in production and explains how to configure the correct build', async () => {
  vi.stubEnv('DEV', false)
  vi.stubEnv('MODE', 'production')
  vi.stubGlobal('FIREBASE_APPCHECK_DEBUG_TOKEN', undefined)
  const { appCheck } = await import('../../src/firebase/app-check')
  appCheck()
  expect(Reflect.get(globalThis, 'FIREBASE_APPCHECK_DEBUG_TOKEN')).toBeUndefined()
  const provider = sdk.initialize.mock.calls[0][1].provider
  await expect(provider.options.getToken()).rejects.toThrow('npm run build:unpacked')
})

it('requires a verified App Check token even in a development build', async () => {
  vi.stubEnv('DEV', true)
  vi.stubGlobal('FIREBASE_APPCHECK_DEBUG_TOKEN', undefined)
  sdk.getToken.mockResolvedValue({ token: '' })
  const { verifyAppCheck } = await import('../../src/firebase/app-check')
  await expect(verifyAppCheck()).rejects.toThrow('Cloud access requires App Check verification')
})
