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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
