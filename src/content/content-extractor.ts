import { extractPage, extractSelection } from '../extraction/readability-extractor'

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type === 'GET_CONTENT_TYPE') reply(document.contentType)
  if (message?.type === 'EXTRACT_PAGE') reply(extractPage(document))
  if (message?.type === 'GET_SELECTION') reply(extractSelection(document))
})
