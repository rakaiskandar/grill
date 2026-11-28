import { useRef, useState } from 'react'
import type { GroundedCitation } from '../extraction/types'

export function useGrillReader() {
  const [sourceVisible, setSourceVisible] = useState(false)
  const [evidence, setEvidence] = useState<GroundedCitation>()
  const [navigationKey, setNavigationKey] = useState(0)
  const panel = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)

  function showSource(quote: GroundedCitation) {
    setEvidence(quote)
    setNavigationKey(key => key + 1)
    setSourceVisible(true)
    requestAnimationFrame(() => {
      if (back.current?.getClientRects().length) back.current.focus({ preventScroll: true })
    })
  }

  function backToQuestion() {
    setSourceVisible(false)
    requestAnimationFrame(() => {
      const field = panel.current?.querySelector<HTMLElement>('textarea:not(:disabled)')
      const source = panel.current?.querySelector<HTMLElement>('.show-evidence')
      const target = field ?? source
      target?.focus()
    })
  }

  function reset() {
    setSourceVisible(false)
    setEvidence(undefined)
  }

  return { sourceVisible, evidence, navigationKey, panel, back, showSource, backToQuestion, reset }
}
