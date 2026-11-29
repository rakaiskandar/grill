import { createPortal } from 'react-dom'

export function ActionToast({ message }: { message: string }) {
  return createPortal(<div className="action-toast" role="status">{message}</div>, document.body)
}
