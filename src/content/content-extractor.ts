import { extractPage, extractSelection, waitForPageText } from '../extraction/readability-extractor'
import { mountOverlay, validOverlayToken } from './overlay-injector'

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || (message?.url && message.url !== location.href)) return
  if (message?.type === 'VALIDATE_OVERLAY') reply(validOverlayToken(message.token))
  if (message?.type === 'GET_CONTENT_TYPE') reply(document.contentType)
  if (message?.type === 'GET_SELECTION') reply(extractSelection(document))
  if (message?.type === 'EXTRACT_PAGE') {
    void waitForPageText(document)
      .then(() => reply(message.url === location.href ? extractPage(document) : null))
      .catch(() => reply(null))
    return true
  }
  if (message?.type === 'OPEN_OVERLAY') {
    if (document.contentType === 'application/pdf') {
      reply(false)
      return
    }
    void mountOverlay().then(reply, () => reply(false))
    return true
  }
})
