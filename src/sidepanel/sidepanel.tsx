import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { arxivId } from '../extraction/metadata-parser'
import { extractRemotePdf } from '../extraction/remote-pdf-streamer'
import { extractFile } from '../extraction/file-drop-extractor'
import type { RawDocument } from '../extraction/types'
import { openGrillDB, saveDocument } from '../storage/db'
import './index.css'

function App() {
  const [paper, setPaper] = useState<RawDocument | null>(null)
  const [status, setStatus] = useState('No paper loaded.')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void openGrillDB().catch(() => setStatus('Local storage is unavailable.')) }, [])

  async function load(file?: File) {
    if (busy) return
    setBusy(true)
    setPaper(null)
    try {
      let doc: RawDocument | null
      if (file) doc = await extractFile(file)
      else {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
        if (!tab?.id || !tab.url) throw new Error('Open a paper or choose a local PDF.')
        const id = tab.id
        const capture = (): Promise<RawDocument | null> => chrome.tabs.sendMessage(id, { type: 'EXTRACT_PAGE' }).catch(() => null)
        const mime = await chrome.tabs.sendMessage(id, { type: 'GET_CONTENT_TYPE' }).catch(() => null)
        doc = mime === 'application/pdf' || /\.pdf(?:[?#]|$)/i.test(tab.url) || arxivId(tab.url)
          ? (await extractRemotePdf(tab.url, capture)).document : await capture()
      }
      if (!doc?.chunks.length) { setStatus('No readable text found. Choose a local PDF.'); return }
      await saveDocument(doc)
      setPaper(doc)
      setStatus('')
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not load the paper.') }
    finally { setBusy(false) }
  }
  return (
    <main className="space-y-3 p-5" onDragOver={event => event.preventDefault()}
      onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void load(file) }}>
      <h1 className="text-2xl font-semibold">grill</h1>
      <button disabled={busy} onClick={() => void load()}>Read active tab</button>
      <label className="block rounded border p-3">Drop or choose a PDF
        <input className="block w-full" disabled={busy} type="file" accept=".pdf,application/pdf"
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file) }} />
      </label>
      <p role="status">{busy ? 'Reading paper…' : status}</p>
      {paper && <article><h2>{paper.metadata.title}</h2>{paper.chunks.map((chunk, index) =>
        <p className="mb-2 whitespace-pre-line" key={index}>{chunk.text}</p>)}</article>}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)
