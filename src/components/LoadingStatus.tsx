import { LoaderCircle } from 'lucide-react'

export function LoadingStatus({ message }: { message: string }) {
  return (
    <p
      className="flex items-center gap-3 rounded-xl border border-grill-line bg-(--tint) px-3 py-2.5 text-grill-accent"
      role="status"
    >
      <LoaderCircle size={18} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
      <strong>{message}</strong>
    </p>
  )
}
