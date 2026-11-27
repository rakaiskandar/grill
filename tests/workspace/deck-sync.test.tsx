import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { DeckSync } from '../../src/components/DeckSync'

const sdk = vi.hoisted(() => ({
  loaded: vi.fn(),
  start: vi.fn(),
  listen: vi.fn(),
  stop: vi.fn(),
  auth: { currentUser: null as { uid: string } | null },
}))
vi.mock('firebase/auth/web-extension', () => ({ onAuthStateChanged: sdk.listen, signOut: vi.fn() }))
vi.mock('../../src/firebase/auth', () => ({ firebaseAuth: () => sdk.auth, signIn: vi.fn() }))
vi.mock('../../src/firebase/remote-config', () => ({ refreshRoutingConfig: async () => undefined }))
vi.mock('../../src/firebase/sync-engine', () => {
  sdk.loaded()
  return { startSync: sdk.start }
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('loads sync only after sign-in and skips a pending connection after sign-out', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  for (const key of ['VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_APP_ID'])
    vi.stubEnv(key, 'test')
  let authChanged!: (user: { uid: string } | null) => void
  sdk.listen.mockImplementation((_auth, callback) => {
    authChanged = user => {
      sdk.auth.currentUser = user
      callback(user)
    }
    authChanged(null)
    return sdk.stop
  })
  sdk.start.mockResolvedValue(undefined)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  let unmounted = false
  try {
    await act(async () => {
      root.render(<DeckSync />)
    })
    expect(sdk.loaded).not.toHaveBeenCalled()
    expect(sdk.start).not.toHaveBeenCalled()
    await act(async () => {
      authChanged({ uid: 'stale-user' })
      authChanged(null)
    })
    await vi.waitFor(() => expect(sdk.loaded).toHaveBeenCalledOnce())
    expect(sdk.start).not.toHaveBeenCalled()
    await act(async () => {
      authChanged({ uid: 'current-user' })
    })
    await vi.waitFor(() => expect(sdk.start).toHaveBeenCalledOnce())
    const [uid, signal] = sdk.start.mock.calls[0]
    expect(uid).toBe('current-user')
    expect(signal.aborted).toBe(false)
    await act(async () => {
      root.unmount()
    })
    unmounted = true
    expect(signal.aborted).toBe(true)
    expect(sdk.stop).toHaveBeenCalledOnce()
  } finally {
    if (!unmounted)
      await act(async () => {
        root.unmount()
      })
    container.remove()
  }
})
