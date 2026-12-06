import { useEffect, useRef, useState } from 'react'

export function UpdateToast() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const reloadAfterUpdate = useRef(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    let registration: ServiceWorkerRegistration | null = null
    let disposed = false
    let installingWorker: ServiceWorker | null = null
    const check = () => {
      if (!disposed && registration?.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting)
    }
    const onUpdateFound = () => {
      installingWorker = registration?.installing ?? null
      installingWorker?.addEventListener('statechange', check)
    }
    const onControllerChange = () => { if (reloadAfterUpdate.current) window.location.reload() }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    void navigator.serviceWorker.ready.then((ready) => {
      if (disposed) return
      registration = ready
      check()
      ready.addEventListener('updatefound', onUpdateFound)
    }).catch(() => {})
    return () => {
      disposed = true
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      registration?.removeEventListener('updatefound', onUpdateFound)
      installingWorker?.removeEventListener('statechange', check)
    }
  }, [])

  if (!waiting) return null
  return (
    <div className="fixed inset-x-3 bottom-3 z-[100] mx-auto flex max-w-lg items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl" role="status" aria-live="polite">
      <span className="text-sm text-zinc-100">Nueva versión disponible</span>
      <button type="button" className="h-10 shrink-0 rounded-lg bg-white px-4 text-sm font-semibold text-zinc-950" onClick={() => { reloadAfterUpdate.current = true; waiting.postMessage({ type: 'SKIP_WAITING' }) }}>
        Actualizar
      </button>
    </div>
  )
}
