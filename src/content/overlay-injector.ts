import { randomId } from '../shared/id'

let mounted:
  | {
      host: HTMLElement
      token: string
      url: string
      controller: AbortController
      ready: Promise<boolean>
    }
  | undefined

function pageUrl() {
  return location.href.split('#', 1)[0]
}

export function validOverlayToken(token: unknown) {
  return !!mounted?.host.isConnected && mounted.url === pageUrl() && token === mounted.token
}

export function mountOverlay() {
  const sourceUrl = pageUrl()
  if (mounted?.host.isConnected && mounted.url === sourceUrl) return mounted.ready
  mounted?.controller.abort()
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'closed' })
  for (const [property, value] of Object.entries({
    all: 'initial',
    display: 'block',
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    width: 'min(420px, calc(100vw - 32px))',
    height: 'min(620px, calc(100dvh - 32px))',
    'z-index': '2147483647',
    'border-radius': '17px',
    'backdrop-filter': 'blur(20px) saturate(180%)',
  }))
    host.style.setProperty(property, value, 'important')
  const token = randomId()
  const frame = document.createElement('iframe')
  const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '')
  const url = new URL(chrome.runtime.getURL('src/overlay/index.html'))
  url.hash = token
  frame.src = url.href
  frame.title = 'grill session'
  frame.allow = "language-model 'src'"
  frame.style.cssText = 'width:100%;height:100%;border:0;display:block;color-scheme:light'
  shadow.append(frame)
  const controller = new AbortController()
  const ready = new Promise<boolean>(resolve => {
    const timer = setTimeout(() => controller.abort(), 3500)
    controller.signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        host.remove()
        resolve(false)
      },
      { once: true },
    )
    function receive(event: MessageEvent) {
      if (event.source !== frame.contentWindow || event.origin !== extensionOrigin) return
      if (event.data?.type === 'GRILL_OVERLAY_READY') {
        clearTimeout(timer)
        resolve(true)
      }
      if (event.data?.type === 'GRILL_OVERLAY_CLOSE') controller.abort()
    }
    window.addEventListener('message', receive, { signal: controller.signal })
  })
  mounted = { token, host, url: sourceUrl, controller, ready }
  document.documentElement.append(host)
  return ready
}
