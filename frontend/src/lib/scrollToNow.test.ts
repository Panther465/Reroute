import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createScrollOnce, scrollDelta, SETTLE_MS, useScrollToNowOnce } from './scrollToNow'

describe('createScrollOnce: scroll once, never against the traveller', () => {
  it('allows one scroll per day on screen, and not again on a refresh', () => {
    const once = createScrollOnce()
    expect(once.may(0)).toBe(false) // nothing loaded yet
    once.open('trip-001:2026-10-14', 0)
    expect(once.may(100)).toBe(true)
    once.scrolled()
    expect(once.may(200)).toBe(false)
    once.open('trip-001:2026-10-14', 300) // the same day again (a poll, a live refresh)
    expect(once.may(400)).toBe(false)
  })

  it('never after the traveller has scrolled, tapped or typed, even while the day was loading', () => {
    const once = createScrollOnce()
    once.moved()
    once.open('trip-001:2026-10-14', 0)
    expect(once.may(10)).toBe(false)
    const later = createScrollOnce()
    later.open('trip-001:2026-10-14', 0)
    later.moved()
    expect(later.may(10)).toBe(false)
  })

  it('only in the first seconds: a later refresh never moves the page', () => {
    const once = createScrollOnce()
    once.open('trip-001:2026-10-14', 1000)
    expect(once.may(1000 + SETTLE_MS)).toBe(true)
    expect(once.may(1001 + SETTLE_MS)).toBe(false)
  })

  it('another day, or the app opened again after a while away, is a fresh start', () => {
    const once = createScrollOnce()
    once.open('trip-001:2026-10-14', 0)
    once.moved()
    once.open('trip-001:2026-10-15', 50_000)
    expect(once.may(50_100)).toBe(true)
    once.scrolled()
    once.moved()
    once.reopen(900_000)
    expect(once.may(900_100)).toBe(true)
  })
})

describe('scrollDelta: where the stop lands', () => {
  it("doesn't move a stop that's already in full view", () => {
    expect(scrollDelta({ top: 200, height: 150 }, 800, 64, 84)).toBeNull()
  })

  it('brings a stop below the screen to a little above the middle of what the bars leave', () => {
    // Room between the bars: 64 to 716 (652 px); the 160 px block lands 40% down the spare room: 64 + 197 = 261.
    expect(scrollDelta({ top: 1200, height: 160 }, 800, 64, 84)).toBe(1200 - 261)
  })

  it('brings one above the screen down the same way, and a tall one from its top', () => {
    expect(scrollDelta({ top: -500, height: 160 }, 800, 64, 84)).toBe(-500 - 261)
    expect(scrollDelta({ top: 1200, height: 700 }, 800, 64, 84)).toBe(1200 - 80)
  })
})

describe('useScrollToNowOnce', () => {
  let scrollTo: ReturnType<typeof vi.fn>
  let top = 1200
  const el = document.createElement('div')
  el.getBoundingClientRect = () => ({ top, height: 160, bottom: top + 160, left: 0, right: 360, width: 360, x: 0, y: top, toJSON: () => ({}) })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    scrollTo = vi.fn()
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo
    document.body.appendChild(el)
    top = 1200
  })
  afterEach(() => {
    el.remove()
    vi.useRealTimers()
  })

  const frames = () => act(() => void vi.advanceTimersByTime(50))

  it('scrolls to the stop once when the day opens, in one jump with reduced motion', () => {
    const { result, rerender } = renderHook(({ key, layout }) => useScrollToNowOnce(key, layout), { initialProps: { key: null as string | null, layout: 0 } })
    act(() => result.current(el))
    frames()
    expect(scrollTo).not.toHaveBeenCalled() // the day isn't loaded yet
    rerender({ key: 'trip-001:2026-10-14', layout: 1 })
    frames()
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // No bars in the test page: the 160 px block lands 40% down the spare room of the 768 px window (243 px).
    expect(scrollTo).toHaveBeenCalledWith({ top: 1200 - 243, behavior: 'auto' })
    // Polls and refreshes after that never move the page again.
    rerender({ key: 'trip-001:2026-10-14', layout: 2 })
    frames()
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  it('scrolls smoothly without reduced motion', () => {
    const matchMedia = window.matchMedia
    window.matchMedia = ((q: string) => ({ ...matchMedia(q), matches: false })) as typeof window.matchMedia
    try {
      const { result } = renderHook(() => useScrollToNowOnce('trip-001:2026-10-14'))
      act(() => result.current(el))
      frames()
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    } finally {
      window.matchMedia = matchMedia
    }
  })

  it("doesn't fight the traveller: a wheel, a touch or a key first, and it stays put", () => {
    for (const event of [new WheelEvent('wheel'), new Event('touchstart'), new KeyboardEvent('keydown', { key: 'ArrowDown' })]) {
      scrollTo.mockClear()
      const { result, unmount } = renderHook(() => useScrollToNowOnce('trip-001:2026-10-14'))
      act(() => void window.dispatchEvent(event))
      act(() => result.current(el))
      frames()
      expect(scrollTo).not.toHaveBeenCalled()
      unmount()
    }
  })

  it('looks again while a saved day is replaced by the server’s, but not after the first seconds', () => {
    top = 300 // in view at first: nothing to do
    const { result, rerender } = renderHook(({ layout }) => useScrollToNowOnce('trip-001:2026-10-14', layout), { initialProps: { layout: 1 } })
    act(() => result.current(el))
    frames()
    expect(scrollTo).not.toHaveBeenCalled()
    top = 1200 // the server's day moved the stop below the screen
    rerender({ layout: 2 })
    frames()
    expect(scrollTo).toHaveBeenCalledTimes(1)

    scrollTo.mockClear()
    top = 300
    const late = renderHook(({ layout }) => useScrollToNowOnce('trip-001:2026-10-14', layout), { initialProps: { layout: 1 } })
    act(() => late.result.current(el))
    frames()
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 1000))
    top = 1200
    late.rerender({ layout: 2 })
    frames()
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
