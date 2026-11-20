import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

function App() {
  return (
    <main className="p-5">
      <h1 className="text-2xl font-semibold">grill</h1>
      <p className="mt-3">No paper loaded.</p>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)
