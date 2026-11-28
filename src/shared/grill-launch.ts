import type { Paper } from '../extraction/types'
import { ingest } from '../storage/library'
import { canRead, captureSource, sendToPage, sourceFromTab, workspaceUrl, type TabSource } from './active-source'
import { randomId } from './id'

interface ReaderLaunch {
  token: string
  source: TabSource
  documentId?: string
}
const readerKey = (tabId: number) => 'grill-reader-' + tabId

export async function launchGrill(source: TabSource, savedDocumentId?: string) {
  if (!(await canRead(source)))
    throw new Error('Enable file URL access in Chrome extension settings to grill this PDF.')
  const type = source.url.startsWith('file:')
    ? null
    : await sendToPage<string>(source, 'GET_CONTENT_TYPE')
  const webpage = !!type && type !== 'application/pdf'
  if (webpage && (await sendToPage<boolean>(source, 'OPEN_OVERLAY'))) return

  let documentId = savedDocumentId
  // Preserve the source before navigating, including when content-type detection failed.
  if (!documentId) documentId = (await ingest(await captureSource(source))).documentId
  if ((await chrome.tabs.get(source.tabId)).url !== source.url) {
    throw new Error('The source tab has moved. Reopen Grill Me from the source.')
  }
  const token = randomId()
  const launch: ReaderLaunch = { token, source, documentId }
  const url = chrome.runtime.getURL('src/overlay/index.html') + '#reader-' + token
  await chrome.storage.session.set({ [readerKey(source.tabId)]: launch })
  await chrome.tabs.update(source.tabId, { url })
}

export async function getReaderLaunch(token: string) {
  const tab = await chrome.tabs.getCurrent()
  if (tab?.id === undefined) return
  const key = readerKey(tab.id)
  const launch = (await chrome.storage.session.get(key))[key] as ReaderLaunch | undefined
  if (launch?.token === token && launch.source.tabId === tab.id) return launch
}

function waitForSource(tabId: number): Promise<chrome.tabs.Tab> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.tabs.onRemoved.removeListener(removed)
    }
    const done = (tab: chrome.tabs.Tab) => {
      if (tab.status !== 'complete' || tab.pendingUrl) return
      stop()
      resolve(tab)
    }
    const fail = (error: unknown) => {
      stop()
      reject(error)
    }
    const updated = (id: number, _change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (id === tabId) done(tab)
    }
    const removed = (id: number) => {
      if (id === tabId) fail(new Error('The source tab was closed.'))
    }
    const timer = setTimeout(() => fail(new Error('The source tab is still loading.')), 15000)
    chrome.tabs.onUpdated.addListener(updated)
    chrome.tabs.onRemoved.addListener(removed)
    void chrome.tabs.get(tabId).then(done, fail)
  })
}

export async function grillOnSource(paper: Paper) {
  const address = (url?: string) => url?.split('#', 1)[0]
  const matches = (await chrome.tabs.query({ currentWindow: true })).find(
    tab => address(tab.pendingUrl || tab.url) === address(paper.sourceUrl),
  )
  const tab = matches ?? (await chrome.tabs.create({ url: paper.sourceUrl, active: false }))
  if (tab.id === undefined) throw new Error('The source tab could not be opened.')
  const source = sourceFromTab(await waitForSource(tab.id))
  if (!source) throw new Error('Grill could not read the original source tab.')
  await launchGrill(source, address(source.url) === address(paper.sourceUrl) ? paper.id : undefined)
  await chrome.tabs.update(tab.id, { active: true })
}

export async function returnToWorkspace() {
  const path = chrome.runtime.getURL('src/workspace/index.html')
  const tabs = await chrome.tabs.query({ currentWindow: true })
  const workspace = tabs.filter(tab => tab.url?.split(/[?#]/, 1)[0] === path)
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0]
  if (workspace?.id !== undefined) await chrome.tabs.update(workspace.id, { active: true })
  else await chrome.tabs.create({ url: workspaceUrl('deck') })
}
