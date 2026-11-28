import { useEffect, useRef, useState } from 'react'
import { Cpu, Cloud, Sparkles, AlertCircle, ChevronDown } from 'lucide-react'
import { nanoAvailability } from '../ai/nano-client'
import { routingConfig } from '../firebase/remote-config'

export type EngineMode = 'auto' | 'nano' | 'cloud'

export function EngineBadge() {
  const [mode, setMode] = useState<EngineMode>('auto')
  const [nanoStatus, setNanoStatus] = useState<string>('checking')
  const [cloudModel, setCloudModel] = useState('Gemini 3.5 Flash-Lite')
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true

    // Load saved engine mode
    void chrome.storage.local
      .get('grill_engine_mode')
      .then(res => {
        if (active && res.grill_engine_mode) {
          setMode(res.grill_engine_mode as EngineMode)
        }
      })
      .catch(() => undefined)

    // Detect Nano availability and cloud model
    void Promise.all([nanoAvailability(), routingConfig()])
      .then(([availability, config]) => {
        if (!active) return
        setNanoStatus(availability)
        const model = config.cloud_model
        setCloudModel(
          model === 'gemini-3.5-flash-lite'
            ? 'Gemini 3.5 Flash-Lite'
            : model.replace(/^models\//, ''),
        )
      })
      .catch(() => {
        if (active) setNanoStatus('unavailable')
      })

    return () => {
      active = false
    }
  }, [])

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', handleClickOutside)
    return () => window.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  async function selectMode(next: EngineMode) {
    setMode(next)
    setOpen(false)
    await chrome.storage.local.set({ grill_engine_mode: next })
    window.dispatchEvent(new CustomEvent('grill-engine-changed', { detail: next }))
  }

  const nanoReady = nanoStatus === 'available'
  const nanoDownloading = nanoStatus === 'downloadable' || nanoStatus === 'downloading'
  const nanoUnavailable = !nanoReady && !nanoDownloading

  let badgeLabel = 'Auto'
  if (mode === 'auto') {
    badgeLabel = nanoReady ? 'Auto (Nano)' : 'Auto (Cloud)'
  } else if (mode === 'nano') {
    badgeLabel = nanoReady ? 'Nano (Local)' : nanoDownloading ? 'Nano (Setup)' : 'Nano (Unavailable)'
  } else {
    badgeLabel = 'Cloud Gemini'
  }

  return (
    <div
      className="engine-badge-container"
      ref={menuRef}
    >
      <button
        type="button"
        className="badge-pill engine-badge"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Select AI Inference Engine"
      >
        <i
          className={
            mode === 'nano' && nanoUnavailable
              ? 'dot-error'
              : nanoDownloading
                ? 'dot-warning'
                : 'dot-ready'
          }
        />
        <span>{badgeLabel}</span>
        <ChevronDown
          size={12}
          className={`engine-chevron ${open ? 'rotated' : ''}`}
        />
      </button>

      {open && (
        <div
          className="engine-popover surface"
          role="dialog"
          aria-label="Select Inference Engine"
        >
          <div className="engine-popover-header">
            <strong>Inference Engine</strong>
            <span className="meta">
              {nanoReady
                ? 'Device compatible with Nano'
                : nanoDownloading
                  ? 'Nano setup required'
                  : 'Device not compatible with Nano'}
            </span>
          </div>

          <div className="engine-options">
            <button
              type="button"
              className={`engine-option ${mode === 'auto' ? 'selected' : ''}`}
              onClick={() => void selectMode('auto')}
            >
              <div className="engine-option-icon">
                <Sparkles size={16} />
              </div>
              <div className="engine-option-text">
                <div className="engine-option-title">
                  <span>Auto (Hybrid)</span>
                  <span className="pill-mini">Recommended</span>
                </div>
                <p>
                  Uses on-device Nano when compatible; automatically falls back to Cloud Gemini.
                </p>
              </div>
            </button>

            <button
              type="button"
              className={`engine-option ${mode === 'nano' ? 'selected' : ''}`}
              onClick={() => void selectMode('nano')}
            >
              <div className="engine-option-icon">
                <Cpu size={16} />
              </div>
              <div className="engine-option-text">
                <div className="engine-option-title">
                  <span>On-Device Nano</span>
                  {nanoUnavailable && <span className="pill-mini error">Incompatible</span>}
                </div>
                <p>Strictly on-device execution. No prompt data leaves your machine.</p>
                {nanoUnavailable && (
                  <small className="engine-warning">
                    <AlertCircle size={11} /> Hardware or flags not ready. Check
                    chrome://on-device-internals
                  </small>
                )}
              </div>
            </button>

            <button
              type="button"
              className={`engine-option ${mode === 'cloud' ? 'selected' : ''}`}
              onClick={() => void selectMode('cloud')}
            >
              <div className="engine-option-icon">
                <Cloud size={16} />
              </div>
              <div className="engine-option-text">
                <div className="engine-option-title">
                  <span>Cloud Gemini</span>
                </div>
                <p>Direct inference using {cloudModel} with expanded context support.</p>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
