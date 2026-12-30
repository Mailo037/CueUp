import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/big-shoulders-display'
import '@fontsource-variable/manrope'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/dm-sans'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles/app.css'
import { App } from './App'
import { t } from './copy'
import { loadSession, saveSession } from './lib/storage'
import { Guard } from './ui/Crash'
import { applyDesign } from './ui/design'
import { listenForInstall } from './ui/install'

document.documentElement.lang = t.lang
applyDesign()
listenForInstall()

// Lets the header turn into frosted glass once the page scrolls.
const onScroll = () => document.documentElement.toggleAttribute('data-scrolled', scrollY > 4)
addEventListener('scroll', onScroll, { passive: true })
onScroll()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

// After a release the old build files are gone. A page that is still open gets the new ones by reloading, once.
addEventListener('vite:preloadError', (e) => {
  const last = Number(loadSession('cueup.reloaded')) || 0
  if (Date.now() - last < 60_000) return
  e.preventDefault()
  saveSession('cueup.reloaded', String(Date.now()))
  location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guard>
      <App />
    </Guard>
  </StrictMode>,
)
