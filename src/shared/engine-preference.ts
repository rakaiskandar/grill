import { useEffect, useRef, useState } from 'react'
import type { EngineMode } from '../ai/hybrid-router'

export function engineMode(value: unknown): EngineMode {
  return value === undefined ? 'auto' : value === 'auto' || value === 'cloud' ? value : 'nano'
}

export async function readEngineMode(): Promise<EngineMode> {
  try {
    return engineMode((await chrome.storage.local.get('grill_engine_mode')).grill_engine_mode)
  } catch {
    return 'nano'
  }
}

export function useEngineMode(onChange?: () => void) {
  const [mode, setMode] = useState<EngineMode>('nano')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const change = useRef(onChange)
  change.current = onChange
  useEffect(() => {
    let active = true
    let revision = 0
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.grill_engine_mode) return
      revision++
      change.current?.()
      setMode(engineMode(changes.grill_engine_mode.newValue))
      setReady(true)
    }
    const storage = typeof chrome === 'undefined' ? undefined : chrome.storage?.onChanged
    storage?.addListener(listener)
    const initialRevision = revision
    void readEngineMode().then(saved => {
      if (active && initialRevision === revision) {
        setMode(saved)
        setReady(true)
      }
    })
    return () => { active = false; storage?.removeListener(listener) }
  }, [])
  async function selectMode(next: EngineMode) {
    try {
      await chrome.storage.local.set({ grill_engine_mode: next })
      change.current?.()
      setMode(next)
      setReady(true)
      setError('')
    } catch {
      setError('Could not save the engine preference. Try again.')
    }
  }
  return { mode, ready, selectMode, error }
}
