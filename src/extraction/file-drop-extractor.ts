import { extractPdf } from './pdf-worker-bridge'

export async function extractFile(file: File) {
  const buffer = await file.arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))
  const fileHash = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
  const doc = await extractPdf(new Uint8Array(buffer), '', file.name)
  doc.metadata.fileHash = fileHash
  return doc
}
