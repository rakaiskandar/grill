import { useEffect, useState } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth/web-extension'
import { firebaseAuth, signIn } from '../firebase/auth'
import { refreshRoutingConfig } from '../firebase/remote-config'

export function DeckSync() {
  const [signedIn, setSignedIn] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (
      !import.meta.env.VITE_FIREBASE_PROJECT_ID ||
      !import.meta.env.VITE_FIREBASE_API_KEY ||
      !import.meta.env.VITE_FIREBASE_APP_ID
    )
      return
    void refreshRoutingConfig().catch(() => undefined)
    let controller: AbortController | undefined
    const auth = firebaseAuth()
    const connect = (user: typeof auth.currentUser) => {
      controller?.abort()
      const next = new AbortController()
      controller = next
      setSignedIn(!!user)
      setError('')
      const report = (e: Error) => {
        if (!next.signal.aborted) setError(e.message)
      }
      if (user)
        void import('../firebase/sync-engine')
          .then(({ startSync }) => {
            if (!next.signal.aborted) return startSync(user.uid, next.signal, report)
          })
          .catch(report)
    }
    const stop = onAuthStateChanged(auth, connect)
    const online = () => connect(auth.currentUser)
    window.addEventListener('online', online)
    return () => {
      controller?.abort()
      stop()
      window.removeEventListener('online', online)
    }
  }, [])
  return (
    <div className="flex justify-center items-center">
      <button
        onClick={() =>
          void (signedIn ? signOut(firebaseAuth()) : signIn()).catch(e => setError(String(e)))
        }
      >
        {signedIn ? 'Sign out of deck sync' : 'Sign in to sync deck'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
