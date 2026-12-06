import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { UpdateToast } from './components/UpdateToast'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <>
      <App />
      <UpdateToast />
    </>
  </StrictMode>,
)

// Sin conexión: el service worker solo en producción (en desarrollo estorbaría a la recarga en caliente).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then(async (reg) => {
        await navigator.serviceWorker.ready
        const worker = reg.active ?? navigator.serviceWorker.controller
        const send = (urls: string[]) => worker?.postMessage({ type: 'cache-urls', urls })
        send([location.href.split('#')[0]])
        // Guarda también lo cargado antes de que el worker tomara el control (incluidas las
        // muestras, que se descargan al abrir): las entradas pasadas y las que vayan llegando.
        new PerformanceObserver((list) => send(list.getEntries().map((e) => e.name))).observe({ type: 'resource', buffered: true })
      })
      .catch(() => {})
  })
}
