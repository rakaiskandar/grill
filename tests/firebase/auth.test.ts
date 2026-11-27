import { afterEach, expect, it, vi } from 'vitest'
import { signIn } from '../../src/firebase/auth'
const credential = vi.hoisted(() => vi.fn())
vi.mock('firebase/auth/web-extension', () => ({
  initializeAuth: vi.fn(),
  indexedDBLocalPersistence: {},
  GoogleAuthProvider: { credential },
  signInWithCredential: vi.fn(),
}))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: vi.fn() }))
vi.mock('../../src/firebase/app-check', () => ({ appCheck: vi.fn() }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
it('accepts only the original state and extension redirect', async () => {
  const redirect = 'https://test.chromiumapp.org/'
  vi.stubEnv('VITE_GOOGLE_OAUTH_CLIENT_ID', 'test-client')
  const flow = vi
    .fn()
    .mockImplementationOnce(
      async ({ url }) =>
        redirect + '#state=' + new URL(url).searchParams.get('state') + '&access_token=test',
    )
    .mockResolvedValueOnce(redirect + '#state=wrong&access_token=test')
    .mockImplementationOnce(
      async ({ url }) =>
        'https://other.test/#state=' +
        new URL(url).searchParams.get('state') +
        '&access_token=test',
    )
  vi.stubGlobal('chrome', { identity: { getRedirectURL: () => redirect, launchWebAuthFlow: flow } })
  await signIn()
  await expect(signIn()).rejects.toThrow('Invalid')
  await expect(signIn()).rejects.toThrow('Invalid')
  expect(credential).toHaveBeenCalledExactlyOnceWith(null, 'test')
})
