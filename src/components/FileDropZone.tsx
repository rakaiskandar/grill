import { useState } from 'react'
import { FileUp } from 'lucide-react'

export function FileDropZone({ busy, onFile }: { busy: boolean; onFile: (file: File) => void }) {
  const [dragging, setDragging] = useState(false)
  return <label className={'dropzone' + (dragging ? ' dragging' : '')}
    onDragOver={e => { e.preventDefault(); setDragging(true) }}
    onDragLeave={() => setDragging(false)}
    onDrop={e => { e.preventDefault(); setDragging(false); const file = e.dataTransfer.files[0]; if (file && !busy) onFile(file) }}>
    <FileUp aria-hidden="true"/><span>Drop a PDF here <span className="choose">or choose file</span></span>
    <input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file)
    }}/>
  </label>
}
