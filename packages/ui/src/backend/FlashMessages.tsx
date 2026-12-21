"use client"
import * as React from 'react'
import { X } from 'lucide-react'
import { IconButton } from '../primitives/icon-button'

export type FlashKind = 'success' | 'error' | 'warning' | 'info'

// Programmatic API to show a flash message without navigation.
// Consumers can import { flash } and call flash('text', 'error').
export function flash(message: string, type: FlashKind = 'info') {
  if (typeof window === 'undefined') return
  const evt = new CustomEvent('flash', { detail: { message, type } })
  window.dispatchEvent(evt)
}

/**
 * One message on screen, however many times the box is mounted. An app mounts it in the layout around every page and
 * again in the backend shell, and each drew every message: two boxes one over the other, and a red one had to be closed
 * twice (GEPARD-1129 F6). Every box follows the messages; the one mounted first draws them. When it goes (another
 * layout), it hands what it still shows to the others — a box mounted in the same commit was not listening yet when the
 * first one read a message from the address — and the next one draws it. A message closed in one is closed in all.
 */
const mounted: symbol[] = []
const watchers = new Set<() => void>()
const DISMISSED_EVENT = 'flash:dismissed'

function useDrawsMessages(handOver: () => void): boolean {
  const [id] = React.useState(() => Symbol('flash-messages'))
  const handOverRef = React.useRef(handOver)
  handOverRef.current = handOver
  React.useLayoutEffect(() => {
    mounted.push(id)
    watchers.forEach((tell) => tell())
    return () => {
      const drew = mounted[0] === id
      mounted.splice(mounted.indexOf(id), 1)
      watchers.forEach((tell) => tell())
      if (drew) handOverRef.current()
    }
  }, [id])
  return React.useSyncExternalStore(
    React.useCallback((tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell) } }, []),
    () => mounted[0] === id,
    () => false,
  )
}

type HistoryMethod = History['pushState']

function useLocationKey() {
  const [locationKey, setLocationKey] = React.useState(() => {
    if (typeof window === 'undefined') return ''
    return window.location.href
  })
  const locationKeyRef = React.useRef(locationKey)

  React.useEffect(() => {
    locationKeyRef.current = locationKey
  }, [locationKey])

  React.useEffect(() => {
    if (typeof window === 'undefined') return

    let active = true
    const scheduleUpdate = (href: string) => {
      const run = () => {
        if (!active) return
        if (locationKeyRef.current === href) return
        locationKeyRef.current = href
        setLocationKey(href)
      }
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(run)
      } else {
        setTimeout(run, 0)
      }
    }
    const updateLocation = () => {
      if (!active) return
      const href = window.location.href
      if (href === locationKeyRef.current) return
      scheduleUpdate(href)
    }

    const deferredUpdateLocation = () => {
      setTimeout(updateLocation, 0)
    }

    const originalPush: HistoryMethod = window.history.pushState.bind(window.history)
    const originalReplace: HistoryMethod = window.history.replaceState.bind(window.history)

    const pushState: HistoryMethod = (...args) => {
      originalPush(...args)
      deferredUpdateLocation()
    }

    const replaceState: HistoryMethod = (...args) => {
      originalReplace(...args)
      deferredUpdateLocation()
    }

    window.history.pushState = pushState
    window.history.replaceState = replaceState
    window.addEventListener('popstate', updateLocation)
    window.addEventListener('hashchange', updateLocation)
    updateLocation()

    return () => {
      active = false
      window.history.pushState = originalPush
      window.history.replaceState = originalReplace
      window.removeEventListener('popstate', updateLocation)
      window.removeEventListener('hashchange', updateLocation)
    }
  }, [])

  return locationKey
}

function FlashMessagesInner() {
  const [msg, setMsg] = React.useState<string | null>(null)
  const [kind, setKind] = React.useState<FlashKind>('info')
  // What it shows, handed to the box that draws next when this one goes.
  const open = React.useRef<{ msg: string | null; kind: FlashKind }>({ msg: null, kind: 'info' })
  open.current = { msg, kind }
  const drawsMessages = useDrawsMessages(() => {
    if (open.current.msg) flash(open.current.msg, open.current.kind)
  })
  const locationKey = useLocationKey()
  const dismissTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearDismissTimer = React.useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current)
      dismissTimerRef.current = null
    }
  }, [])

  const showFlash = React.useCallback((message: string, type: FlashKind) => {
    clearDismissTimer()
    setMsg(message)
    setKind(type)
    // Errors stay until the user dismisses them. A failed save is the one case where the
    // message is the only thing telling the user their work was NOT persisted, and a
    // three-second toast leaves a screen that looks exactly like a successful save.
    if (type === 'error') return
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null
      setMsg(null)
    }, 3000)
  }, [clearDismissTimer])

  React.useEffect(() => {
    return () => {
      clearDismissTimer()
    }
  }, [clearDismissTimer])

  // Listen for programmatic flash events — before the URL is read below, which sends one
  React.useEffect(() => {
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ message?: string; type?: FlashKind }>
      const text = ce.detail?.message
      const t = ce.detail?.type || 'info'
      if (!text) return
      showFlash(text, t)
    }
    const onDismissed = () => {
      clearDismissTimer()
      setMsg(null)
    }
    window.addEventListener('flash', handler as EventListener)
    window.addEventListener(DISMISSED_EVENT, onDismissed)
    return () => {
      window.removeEventListener('flash', handler as EventListener)
      window.removeEventListener(DISMISSED_EVENT, onDismissed)
    }
  }, [showFlash, clearDismissTimer])

  // Read flash from URL on any navigation change (client-side too)
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const message = url.searchParams.get('flash')
    const type = (url.searchParams.get('type') as FlashKind | null) || 'success'
    if (message) {
      // To every mounted box, not only the one that read it first — it may not be the one that draws.
      flash(message, type)
      url.searchParams.delete('flash')
      url.searchParams.delete('type')
      window.history.replaceState({}, '', url.toString())
    }
  }, [locationKey])

  if (!msg || !drawsMessages) return null

  const colorMap: Record<FlashKind, string> = {
    success: 'bg-status-success-icon',
    error: 'bg-status-error-icon',
    warning: 'bg-status-warning-icon',
    info: 'bg-status-info-icon',
  }
  const color = colorMap[kind]

  return (
    <div className="pointer-events-none fixed left-3 right-3 top-3 z-[1200] sm:left-auto sm:right-4 sm:w-[380px]">
      <div
        role={kind === 'error' ? 'alert' : 'status'}
        aria-live={kind === 'error' ? 'assertive' : 'polite'}
        className={`pointer-events-auto rounded px-3 py-2 text-white shadow-md ${color}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm">{msg}</div>
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            className="text-white/90 hover:text-white hover:bg-white/10"
            onClick={() => window.dispatchEvent(new Event(DISMISSED_EVENT))}
            aria-label="Dismiss"
          >
            <X size={16} />
          </IconButton>
        </div>
      </div>
    </div>
  )
}

export function FlashMessages() {
  return (
    <React.Suspense fallback={null}>
      <FlashMessagesInner />
    </React.Suspense>
  )
}
