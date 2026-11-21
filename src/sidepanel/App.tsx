import { useEffect, useRef, useState } from 'react'
import { BookOpen, Layers, Search, Settings, ScanText } from 'lucide-react'
import { Header } from '../components/Header'
import { FileDropZone } from '../components/FileDropZone'
import { GrillSession } from '../components/GrillSession'
import { DeckReview } from '../components/DeckReview'
import { ResearchCitations } from '../components/ResearchCitations'
import { arxivId } from '../extraction/metadata-parser'
import { extractRemotePdf } from '../extraction/remote-pdf-streamer'
import { extractFile } from '../extraction/file-drop-extractor'
import type { RawDocument } from '../extraction/types'
import { destroyNanoSession } from '../ai/nano-client'
import { ingest, type RankedCitation } from './library'
import { DeckSync } from './DeckSync'

const tabs = [['Session', BookOpen], ['Deck', Layers], ['Research', Search], ['Settings', Settings]] as const
type Tab = typeof tabs[number][0]

export function App() {
  const [tab, setTab] = useState<Tab>('Session')
  const [researchOpened, setResearchOpened] = useState(false)
  const [paper, setPaper] = useState<RawDocument>()
  const [claims, setClaims] = useState<RankedCitation[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const lock = useRef(false)
  useEffect(() => {
    let live = true
    let version = 0
    const refresh = () => {
      const id = ++version
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([current]) => {
        if (live && id === version) setTitle(current?.title || '')
      }).catch(() => {})
    }
    const updated = (_id: number, change: chrome.tabs.OnUpdatedInfo) => { if (change.title) refresh() }
    refresh()
    chrome.tabs.onActivated.addListener(refresh)
    chrome.tabs.onUpdated.addListener(updated)
    window.addEventListener('pagehide', destroyNanoSession)
    return () => {
      live = false
      chrome.tabs.onActivated.removeListener(refresh)
      chrome.tabs.onUpdated.removeListener(updated)
      window.removeEventListener('pagehide', destroyNanoSession)
      destroyNanoSession()
    }
  }, [])
  async function load(file?: File) {
    if (lock.current) return
    lock.current = true; setBusy(true); setStatus('')
    try {
      let doc: RawDocument | null
      if (file) doc = await extractFile(file)
      else {
        const [current] = await chrome.tabs.query({ active: true, currentWindow: true })
        if (!current?.id || !current.url) throw new Error('Open a paper or choose a local PDF.')
        const id = current.id
        const capture = (): Promise<RawDocument | null> => chrome.tabs.sendMessage(id, { type: 'EXTRACT_PAGE' }).catch(() => null)
        const mime = await chrome.tabs.sendMessage(id, { type: 'GET_CONTENT_TYPE' }).catch(() => null)
        doc = mime === 'application/pdf' || /\.pdf(?:[?#]|$)/i.test(current.url) || arxivId(current.url)
          ? (await extractRemotePdf(current.url, capture)).document : await capture()
      }
      if (!doc?.chunks.length) throw new Error('No readable text found. Choose a local PDF.')
      const quotes = await ingest(doc)
      setPaper(doc); setClaims(quotes)
    } catch (e) { setStatus(e instanceof Error ? e.message : 'Could not load the paper.') }
    finally { lock.current = false; setBusy(false) }
  }
  return <><Header title={title}/>
    <nav aria-label="Workspace">{tabs.map(([name, Icon]) => <button key={name} aria-current={name === tab ? 'page' : undefined}
      onClick={() => { setTab(name); if (name === 'Research') setResearchOpened(true) }}><Icon size={17}/>{name}</button>)}</nav>
    <main><div hidden={tab !== 'Session'}>
      <section className="sheet import"><h2>Read a paper</h2><button className="primary" disabled={busy} onClick={() => void load()}>
        <ScanText size={18}/>Read active tab</button><FileDropZone busy={busy} onFile={file => void load(file)}/>
        {(busy || status) && <p role="status">{busy ? 'Reading paper…' : status}</p>}
      </section>
      {paper && <><h2 className="paper-heading">{paper.metadata.title}</h2>
        <GrillSession key={paper.metadata.id} claims={claims} active={tab === 'Session'}/>
        <details><summary>Extracted text</summary>{paper.chunks.map((chunk, i) => <p key={i}>{chunk.text}</p>)}</details></>}
    </div>
    {tab === 'Deck' && <DeckReview/>}
    {researchOpened && <div hidden={tab !== 'Research'}><ResearchCitations key={paper?.metadata.id}/></div>}
    <section hidden={tab !== 'Settings'}><h2>Settings</h2><div className="sheet"><h3>Deck sync</h3><DeckSync/></div></section>
    </main></>
}
