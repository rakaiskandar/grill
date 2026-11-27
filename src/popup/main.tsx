import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Flame as FlameIcon,
  Layers3,
  ScanSearch,
} from 'lucide-react'
import { Brand } from '../components/Brand'
import { nanoAvailability } from '../ai/nano-client'
import { refreshRoutingConfig, routingConfig } from '../firebase/remote-config'
import {
  canRead,
  isPdfUrl,
  sendToPage,
  sourceFromTab,
  workspaceUrl,
  type TabSource,
} from '../shared/active-source'
import { launchGrill } from '../shared/grill-launch'
import { openGrillDB } from '../storage/db'
import '../shared/theme.css'

function Popup() {
  const [source, setSource] = useState<TabSource | null>()
  const [fileBlocked, setFileBlocked] = useState(false)
  const [route, setRoute] = useState('Checking AI')
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [isPdf, setIsPdf] = useState(false)

  useEffect(() => {
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        const next = sourceFromTab(tab)
        if (!next) {
          setSource(null)
          return
        }
        const allowed = await canRead(next)
        setFileBlocked(!allowed)
        setIsPdf(isPdfUrl(next.url))
        setSource(next)
        if (allowed && !isPdfUrl(next.url)) {
          const type = await sendToPage<string>(next, 'GET_CONTENT_TYPE')
          if (type === 'application/pdf') setIsPdf(true)
        }
      })
      .catch(e => {
        setSource(null)
        setError(String(e))
      })
    void refreshRoutingConfig().catch(() => undefined)
    void Promise.all([nanoAvailability(), routingConfig()])
      .then(([availability, config]) => {
        const model = config.cloud_model
        setRoute(
          config.local_enabled && availability === 'available'
            ? 'Nano'
            : model === 'gemini-3.5-flash-lite'
              ? 'Cloud Gemini 3.5 Flash-Lite'
              : model,
        )
      })
      .catch(() => setRoute('Cloud Gemini'))
    void openGrillDB()
      .then(db => db.getAll('cards'))
      .then(cards => setCount(cards.filter(card => !card.archived).length))
      .catch(e => setError(String(e)))
  }, [])

  async function open(mode: 'grill' | 'deep-dive' | 'deck') {
    setBusy(true)
    setError('')
    try {
      if (mode === 'grill' && source) await launchGrill(source)
      else
        await chrome.tabs.create({
          url:
            mode === 'deck'
              ? workspaceUrl('deck')
              : workspaceUrl('deep-dive', fileBlocked ? undefined : (source ?? undefined)),
        })
      window.close()
    } catch (e) {
      setError(String(e))
      setBusy(false)
    }
  }

  return (
    <main className="popup surface">
      <header className="topline">
        <Brand />
        <span
          className="badge"
          title={route}
        >
          <i />
          <span>{route}</span>
        </span>
      </header>
      <section className="tab-summary">
        <span className="eyebrow">
          <BookOpen size={13} />
          {source ? (isPdf ? 'ACTIVE PDF' : 'ACTIVE TAB') : 'SOURCE'}
        </span>
        <h1 title={source?.title}>
          {source?.title ?? (source === undefined ? 'Detecting tab' : 'No readable tab')}
        </h1>
        {source && (
          <p>{source.url.startsWith('file:') ? 'Local file' : new URL(source.url).hostname}</p>
        )}
      </section>
      {fileBlocked && (
        <div className="callout">
          <p>Allow access to file URLs to read local PDFs.</p>
          <button
            onClick={() =>
              void chrome.tabs
                .create({ url: 'chrome://extensions/?id=' + chrome.runtime.id })
                .catch(e => setError(String(e)))
            }
          >
            Open extension settings <ArrowUpRight size={14} />
          </button>
        </div>
      )}
      <div className="popup-modes">
        <button
          className="mode mode-grill"
          disabled={busy || !source || fileBlocked}
          onClick={() => void open('grill')}
        >
          <span className="mode-icon">
            <FlameIcon size={18} />
          </span>
          <ArrowDownRight
            size={15}
            className="mode-arrow"
          />
          <strong>Grill Me</strong>
          <span>Test your understanding</span>
        </button>
        <button
          className="mode"
          disabled={busy}
          onClick={() => void open('deep-dive')}
        >
          <span className="mode-icon">
            <ScanSearch size={18} />
          </span>
          <ArrowUpRight
            size={15}
            className="mode-arrow"
          />
          <strong>Deep Dive</strong>
          <span>Explore the source</span>
        </button>
      </div>
      <button
        className="deck-launch"
        disabled={busy}
        onClick={() => void open('deck')}
      >
        <Layers3 size={17} /> Deck &amp; References ({count}) <ArrowUpRight size={15} />
      </button>
      {busy && (
        <p
          role="status"
          className="meta"
        >
          Opening grill…
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Popup />)
