import { useEffect, useRef, useState } from 'react'

export function useTransientStatus() {
  const [status, setStatus] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  function announce(message: string) {
    clearTimeout(timer.current)
    setStatus(message)
    if (message) timer.current = setTimeout(() => setStatus(''), 4000)
  }
  return [status, announce] as const
}
