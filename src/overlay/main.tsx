import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { Brand } from '../components/Brand'
import { GrillSession } from '../components/GrillSession'
import { canRead, captureSource, sourceFromTab } from '../shared/active-source'
import { getReaderLaunch } from '../shared/grill-launch'
import { extractRemotePdf } from '../extraction/remote-pdf-streamer'
import { openGrillDB, type StoredDocument } from '../storage/db'
import { ingest, rankCitations, searchCitations, type RankedCitation } from '../storage/library'
import { SourceReader } from '../workspace/SourceReader'
import '../shared/theme.css'

const token = location.hash.slice(1)
const standalone = parent === window && token.startsWith('reader-')

function Overlay() {
  const [claims, setClaims] = useState<RankedCitation[]>()
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [authorized, setAuthorized] = useState(false)
  const [reader, setReader] = useState<StoredDocument>()
  const [open, setOpen] = useState(true)
  useEffect(() => {
    let active = true
    async function load() {
      if (standalone) {
        setAuthorized(true)
        const launch = await getReaderLaunch(token.slice('reader-'.length))
        if (!launch)
          throw new Error('Open Grill Me from the original source tab to start this reader.')
        if (!(await canRead(launch.source)))
          throw new Error('Enable file URL access in Chrome extension settings to read this PDF.')
        const db = await openGrillDB()
        let documentId = launch.documentId
        let source = documentId ? await db.get('documents', documentId) : undefined
        if (!source) {
          const doc = await extractRemotePdf(launch.source.url, async () => null)
          if (!doc?.chunks.length)
            throw new Error(
              'Chrome blocked the overlay and Grill could not read the original source.',
            )
          documentId = (await ingest(doc)).documentId
          source = await db.get('documents', documentId)
        }
        if (!source) throw new Error('The captured source is unavailable.')
        const ranked = rankCitations(await searchCitations('', source.id))
        if (active) {
          setReader(source)
          setTitle(source.title)
          setClaims(ranked)
        }
        return
      }
      if (!token || parent === window) return
      const tab = await chrome.runtime.sendMessage({ type: 'OVERLAY_SOURCE', token })
      const source = sourceFromTab(tab)
      if (!source || !active) return
      const origin = new URL(source.url).origin
      setAuthorized(true)
      parent.postMessage({ type: 'GRILL_OVERLAY_READY' }, origin)
      const doc = await captureSource(source)
      const result = await ingest(doc)
      if (active) {
        setTitle(doc.metadata.title)
        setClaims(result.claims)
      }
    }
    void load().catch(e => {
      if (active) setError(e instanceof Error ? e.message : String(e))
    })
    return () => {
      active = false
    }
  }, [])
  function close() {
    if (standalone) {
      setOpen(false)
      return
    }
    // The isolated content script checks this frame and its extension origin.
    parent.postMessage({ type: 'GRILL_OVERLAY_CLOSE' }, '*')
  }
  if (!authorized) return null
  const session = (
    <aside
      className={standalone ? 'overlay surface reader-overlay' : 'overlay surface'}
      aria-label="Grill session"
    >
      <header className="topline">
        <Brand />
        <button
          className="icon-button"
          aria-label="Close grill"
          onClick={close}
        >
          <X size={19} />
        </button>
      </header>
      {title && (
        <p
          className="overlay-title"
          title={title}
        >
          {title}
        </p>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : claims ? (
        <GrillSession
          claims={claims}
          active
        />
      ) : (
        <p role="status">Reading this page…</p>
      )}
    </aside>
  )
  if (!standalone) return session
  return (
    <main className="standalone-reader">
      <div className="actions">
        <button onClick={() => history.back()}>Back to source</button>
        {!open && <button onClick={() => setOpen(true)}>Grill Me</button>}
      </div>
      {reader && (
        <SourceReader
          source={reader}
          matches={[]}
        />
      )}
      {open && session}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Overlay />)
