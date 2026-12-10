// Today scrolls itself to where the traveller is, once, when it opens, and never again after they touch the page.
import { useCallback, useEffect, useRef } from 'react'

/** How long after a day opens it may still bring the stop into view: long enough for a saved copy of the day to be
 *  replaced by the server's (which can move the stop), short enough that a later refresh never moves the page. */
export const SETTLE_MS = 5000
/** Back after this long away (the phone's app is resumed, not reloaded): that's opening the app again. */
export const AWAY_MS = 3 * 60_000

/**
 * Once per opening, and never against the traveller. `open(key)` says which day (trip and date) is on screen and
 * `reopen()` that the app came back after a while away; `moved()` that the traveller scrolled, tapped or pressed a
 * key; `may(now)` whether a scroll is still allowed: not after one has happened (`scrolled()`), nor once the traveller
 * has moved, nor after the first few seconds.
 */
export function createScrollOnce(settleMs = SETTLE_MS) {
  let key: string | null = null
  let since = 0
  let done = false
  let touched = false
  return {
    open(next: string | null, now: number) {
      if (next === key) return
      // Another day (trip or date) is a fresh start; the first day to load keeps what happened while it loaded.
      if (key !== null) touched = false
      key = next
      since = now
      done = false
    },
    reopen(now: number) {
      touched = false
      done = false
      since = now
    },
    moved() {
      touched = true
    },
    may(now: number) {
      return key !== null && !done && !touched && now - since <= settleMs
    },
    scrolled() {
      done = true
    },
    get touched() {
      return touched
    },
  }
}

/**
 * How far to scroll so a block (its box relative to the viewport) sits in the part of the screen the bars leave: a
 * little above the middle, so the way that led to it shows above, or from its top when it's taller than the room.
 * Null when it's already in full view: nothing moves for nothing.
 */
export function scrollDelta(box: { top: number; height: number }, viewport: number, topInset = 0, bottomInset = 0): number | null {
  const top = topInset
  const bottom = viewport - bottomInset
  if (box.top >= top + 8 && box.top + box.height <= bottom - 8) return null
  const room = bottom - top
  const want = box.height >= room - 32 ? top + 16 : top + Math.max(16, Math.round((room - box.height) * 0.4))
  return Math.round(box.top - want)
}

/** The bars that stay on screen (the desktop's top bar; the phone's tabs and Today's action bar): what they cover. */
function insets() {
  const vh = window.innerHeight
  let top = 0
  let bottom = 0
  for (const el of document.querySelectorAll<HTMLElement>('[data-top-bar]')) {
    const r = el.getBoundingClientRect()
    if (r.height && r.top <= 1) top = Math.max(top, r.bottom)
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-bottom-bar]')) {
    const r = el.getBoundingClientRect()
    if (r.height && r.bottom >= vh - 1) bottom = Math.max(bottom, vh - r.top)
  }
  return { top, bottom }
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
/** Smoothly, or in one jump with reduced motion. */
const scrollTo = (top: number) => window.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' })

/**
 * A ref for the block to bring into view when the day `key` opens (null while it loads), and when the app comes back
 * after a while away: smoothly, or in one jump with reduced motion. It looks again whenever `layout` changes in the
 * first seconds (a saved day replaced by the server's) and scrolls at most once. Never if the traveller has scrolled,
 * tapped or typed since, nor if the page opened scrolled already (Back puts them where they were), nor on a later
 * refresh or poll.
 */
export function useScrollToNowOnce(key: string | null, layout?: unknown) {
  const once = useRef<ReturnType<typeof createScrollOnce>>(null)
  once.current ??= createScrollOnce()
  const target = useRef<HTMLElement | null>(null)
  const frame = useRef(0)
  // Where this scroll put the page, for a moment: the router putting back a remembered place on a reload, just after,
  // isn't the traveller, so the page goes back to the stop once.
  const held = useRef<{ top: number; until: number; gap: number } | null>(null)

  const look = useCallback(() => {
    cancelAnimationFrame(frame.current)
    if (!once.current!.may(Date.now())) return
    // Two frames: the page has its final layout (the cards above the timeline, the fonts) before it's measured.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => {
        const el = target.current
        if (!el?.isConnected || !once.current!.may(Date.now())) return
        const bars = insets()
        const r = el.getBoundingClientRect()
        const by = scrollDelta({ top: r.top, height: r.height }, window.innerHeight, bars.top, bars.bottom)
        if (by === null) return
        once.current!.scrolled()
        const top = Math.max(0, window.scrollY + by)
        held.current = { top, until: Date.now() + 1500, gap: Math.abs(by) }
        scrollTo(top)
      })
    })
  }, [])

  useEffect(() => {
    // Anything the traveller does first wins: a wheel, a touch, a click or a key. A page that opens scrolled already
    // (Back puts them where they were) stays there.
    const moved = () => {
      once.current!.moved()
      held.current = null
    }
    if (window.scrollY > 0) moved()
    const opts = { passive: true, capture: true } as const
    const kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    kinds.forEach((k) => window.addEventListener(k, moved, opts))
    // A jump away from the stop that nobody asked for, right after: back to the stop, once. (A smooth scroll only
    // ever gets closer to it.)
    const onScroll = () => {
      const h = held.current
      if (!h) return
      if (Date.now() > h.until || once.current!.touched) return void (held.current = null)
      const gap = Math.abs(window.scrollY - h.top)
      if (gap > h.gap + 40) {
        held.current = null
        // After the jump has landed: a scroll started inside another one's event is dropped.
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => {
          frame.current = requestAnimationFrame(() => !once.current!.touched && scrollTo(h.top))
        })
      } else h.gap = Math.min(h.gap, gap)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    // Back after a while away: the phone resumed the app, which is opening it again.
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0
    const onVisible = () => {
      if (document.visibilityState === 'hidden') return void (hiddenAt = Date.now())
      if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) {
        once.current!.reopen(Date.now())
        look()
      }
      hiddenAt = 0
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      kinds.forEach((k) => window.removeEventListener(k, moved, opts))
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisible)
      cancelAnimationFrame(frame.current)
    }
  }, [look])

  useEffect(() => {
    once.current!.open(key, Date.now())
    if (key && target.current) look()
  }, [key, layout, look])

  return useCallback(
    (el: HTMLElement | null) => {
      target.current = el
      if (el) look()
    },
    [look],
  )
}
