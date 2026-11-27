import {
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithCredential,
} from 'firebase/auth/web-extension'
import { appCheck } from './app-check'
import { firebaseApp } from './config'

export function firebaseAuth() {
  appCheck()
  return initializeAuth(firebaseApp(), { persistence: indexedDBLocalPersistence })
}

export async function signIn() {
  const clientId = import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID
  if (!clientId) throw new Error('Configure the Google OAuth client ID.')
  const auth = firebaseAuth()
  const redirect = chrome.identity.getRedirectURL()
  const state = crypto.randomUUID()
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'token',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  }).toString()
  const response = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true })
  if (!response) throw new Error('Sign-in cancelled.')
  const callback = new URL(response)
  const params = new URLSearchParams(callback.hash.slice(1))
  const token = params.get('access_token')
  callback.hash = ''
  if (callback.href !== redirect || params.get('state') !== state || !token)
    throw new Error('Invalid sign-in response.')
  return signInWithCredential(auth, GoogleAuthProvider.credential(null, token))
}
