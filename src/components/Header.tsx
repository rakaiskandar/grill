import { useEffect, useState } from 'react'
import { BookOpen, Cloud, Cpu } from 'lucide-react'
import { nanoAvailability, prepareNano } from '../ai/nano-client'

export function Header({ title }: { title: string }) {
  const [route, setRoute] = useState('Local only')
  const [availability, setAvailability] = useState('')
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    function refresh() {
      void nanoAvailability().then(value => { if (live) setAvailability(value) }).catch(() => {})
    }
    const routed = (e: Event) => setRoute((e as CustomEvent<string>).detail)
    const loading = (e: Event) => { setError(''); setProgress((e as CustomEvent<number>).detail) }
    const ready = () => { setProgress(undefined); refresh() }
    refresh()
    window.addEventListener('grill-inference-route', routed)
    window.addEventListener('grill-model-download', loading)
    window.addEventListener('grill-model-ready', ready)
    return () => {
      live = false
      window.removeEventListener('grill-inference-route', routed)
      window.removeEventListener('grill-model-download', loading)
      window.removeEventListener('grill-model-ready', ready)
    }
  }, [])
  const cloud = route === 'Cloud Gemini'
  return <header className="mast">
    <div className="mast-line"><h1><BookOpen aria-hidden="true" />grill</h1>
      <span className={'privacy' + (cloud ? ' cloud' : '')} title="Most recent inference route" role="status">
        {cloud ? <Cloud size={14}/> : <Cpu size={14}/>} {route === 'Local only' && availability === 'available' ? 'Local Nano' : route}
      </span></div>
    {title && <p className="paper-title" title={title}>{title}</p>}
    {(progress !== undefined || availability === 'downloading') && <p role="status">Downloading Gemini Nano {progress !== undefined && progress + '%'} <progress value={progress} max={100}/></p>}
    {availability === 'downloadable' && progress === undefined && <button onClick={() => {
      setProgress(0); setError('')
      void prepareNano().catch(e => { setProgress(undefined); setError(String(e)) })
    }}>Download Gemini Nano</button>}
    {error && <p role="alert">{error}</p>}
  </header>
}
