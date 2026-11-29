import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, Layers3, ScanSearch } from 'lucide-react'
import { Brand } from '../components/Brand'
import { DeckReview } from '../components/DeckReview'
import { LoadingStatus } from '../components/LoadingStatus'
import { References, ResearchCitations } from '../components/ResearchCitations'
import { captureSource, sourceFromTab, workspaceUrl } from '../shared/active-source'
import { ingest } from '../storage/library'
import '../shared/theme.css'

const params = new URLSearchParams(location.search)
const initialView = params.get('tab')
const sourceTab = params.get('sourceTab')
const sourceUrl = params.get('sourceUrl')
const originalUrl = sourceUrl && URL.canParse(sourceUrl) &&
  /^(https?|file):$/.test(new URL(sourceUrl).protocol) ? sourceUrl : undefined
const DeckSync = lazy(() =>
  import('../components/DeckSync').then(module => ({ default: module.DeckSync })),
)
const syncConfigured = !!(
  import.meta.env.VITE_FIREBASE_PROJECT_ID &&
  import.meta.env.VITE_FIREBASE_API_KEY &&
  import.meta.env.VITE_FIREBASE_APP_ID
)
const tabs = [
  { id: 'deck', label: 'Deck', Icon: Layers3 },
  { id: 'references', label: 'References', Icon: BookOpen },
  { id: 'deep-dive', label: 'Deep Dive', Icon: ScanSearch },
] as const

function Workspace() {
  const [view, setView] = useState(
    initialView === 'references' || initialView === 'deep-dive' ? initialView : 'deck',
  )
  const [documentId, setDocumentId] = useState<string>()
  const [loading, setLoading] = useState(!!sourceTab && !!sourceUrl)
  const [error, setError] = useState('')
  const launch = useRef(false)

  useEffect(() => {
    const tab = tabs.find(tab => tab.id === view)
    document.title = (tab?.label ?? 'Workspace') + ' | Grill'
  }, [view])

  useEffect(() => {
    if (!sourceTab || !sourceUrl || launch.current) return
    launch.current = true
    async function read() {
      const tab = await chrome.tabs.get(Number(sourceTab))
      const source = sourceFromTab(tab)
      if (!source || source.url !== sourceUrl)
        throw new Error('The source tab has moved. Open grill from the source tab again.')
      setDocumentId((await ingest(await captureSource(source))).documentId)
    }
    void read()
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    function navigate() {
      const next = new URLSearchParams(window.location.search).get('tab')
      setView(next === 'references' || next === 'deep-dive' ? next : 'deck')
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])

  return (
    <div className="workspace">
      <header className="workspace-sidebar surface">
        <Brand />
        <nav aria-label="Workspace">
          {tabs.map(({ id, label, Icon }) => (
            <a
              key={id}
              href={workspaceUrl(id)}
              aria-current={view === id ? 'page' : undefined}
              onClick={e => {
                if (
                  e.button !== 0 ||
                  e.ctrlKey ||
                  e.metaKey ||
                  e.shiftKey ||
                  e.altKey ||
                  id === view
                )
                  return
                e.preventDefault()
                const next = new URL(location.href)
                next.searchParams.set('tab', id)
                history.pushState(null, '', next)
                setView(id)
              }}
            >
              <Icon size={17} />
              {label}
            </a>
          ))}
        </nav>
        {syncConfigured && (
          <div className="workspace-sync">
            <Suspense>
              <DeckSync />
            </Suspense>
          </div>
        )}
      </header>
      <main className="workspace-content">
        {loading && view !== 'deep-dive' && <LoadingStatus message="Reading source…" />}
        {error && <p className="capture-banner" role="alert">{error}{originalUrl && (
          <> <a href={originalUrl} target="_blank" rel="noreferrer">Open original</a></>
        )}</p>}
        {view === 'deck' && <DeckReview />}
        {view === 'references' && <References key={documentId} />}
        {view === 'deep-dive' && (
          <ResearchCitations documentId={documentId} loadingSource={loading} />
        )}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Workspace />)
