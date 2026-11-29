import { getApps, initializeApp } from 'firebase/app'

export function firebaseApp() {
  const env = import.meta.env
  if (!env.VITE_FIREBASE_PROJECT_ID || !env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_APP_ID) {
    throw new Error('Configure the Firebase web app to use inference and cloud services.')
  }

  return (
    getApps().find(app => app.name === 'grill') ??
    initializeApp(
      {
        apiKey: env.VITE_FIREBASE_API_KEY,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        appId: env.VITE_FIREBASE_APP_ID,
      },
      'grill',
    )
  )
}
