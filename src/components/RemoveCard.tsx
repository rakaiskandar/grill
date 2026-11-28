import { useEffect, useId, useRef, useState } from 'react'
import { removeCard } from '../storage/db'

export function RemoveCard({ id, onRemoved, disabled, onBusy }: {
  id: string
  onRemoved: () => void
  onBusy?: (value: boolean) => void
  disabled?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    if (confirming) dialog.current?.showModal()
  }, [confirming])

  function cancel() {
    dialog.current?.close()
    setConfirming(false)
    setError('')
  }

  async function remove() {
    setBusy(true)
    onBusy?.(true)
    setError('')
    try {
      await removeCard(id)
      onRemoved()
    } catch (cause) {
      setError(String(cause))
    } finally {
      setBusy(false)
      onBusy?.(false)
    }
  }

  return (
    <>
      <button type="button" disabled={disabled} onClick={() => setConfirming(true)}>
        Remove from deck
      </button>
      {confirming && (
        <dialog
          ref={dialog}
          className="remove-card-dialog"
          aria-labelledby={titleId}
          aria-busy={busy}
          onCancel={event => {
            event.preventDefault()
            if (!busy) cancel()
          }}
        >
          <h2 id={titleId}>Remove flashcard?</h2>
          <p>This removes the card and its review history from this device.</p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
            <button type="button" className="remove-confirm" disabled={busy || disabled} onClick={() => void remove()}>
              {busy ? 'Removing…' : 'Remove card'}
            </button>
          </div>
        </dialog>
      )}
    </>
  )
}
