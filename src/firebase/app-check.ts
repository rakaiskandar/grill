import { CustomProvider, initializeAppCheck, getToken } from 'firebase/app-check'
import { firebaseApp } from './config'

let instance: ReturnType<typeof initializeAppCheck> | undefined

export function appCheck() {
  if (instance) return instance
  const development = import.meta.env.DEV || import.meta.env.MODE === 'development'
  const debug = development && import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN
  if (debug) Object.assign(globalThis, { FIREBASE_APPCHECK_DEBUG_TOKEN: debug === 'true' || debug })
  instance = initializeAppCheck(firebaseApp(), {
    isTokenAutoRefreshEnabled: true,
    provider: new CustomProvider({
      async getToken() {
        const endpoint = import.meta.env.VITE_FIREBASE_APPCHECK_ENDPOINT
        if (!endpoint || new URL(endpoint).protocol !== 'https:')
          throw new Error(
            'Cloud AI needs App Check verification. For local Chrome testing, set VITE_FIREBASE_APPCHECK_DEBUG_TOKEN to a registered Firebase debug token, run npm run build:unpacked, and reload the extension. Production builds require VITE_FIREBASE_APPCHECK_ENDPOINT.',
          )
        const response = await fetch(endpoint, { method: 'POST', credentials: 'include' })
        if (!response.ok) throw new Error('App Check attestation failed.')
        const { token, expireTimeMillis } = await response.json()
        if (!token || !Number.isFinite(expireTimeMillis) || expireTimeMillis <= Date.now())
          throw new Error('Invalid App Check token.')
        return { token, expireTimeMillis }
      },
    }),
  })
  return instance
}

export async function verifyAppCheck() {
  const result = await getToken(appCheck())
  if (!result.token) throw new Error('Cloud access requires App Check verification.')
}
