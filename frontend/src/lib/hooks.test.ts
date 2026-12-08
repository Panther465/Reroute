import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTripClock } from './hooks'

const NOW = 10 * 60 + 55 // 10:55, as the server sent it

describe('useTripClock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-14T05:30:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('counts from when the server sent the time, not from when the page loaded', () => {
    // Reopened from the saved copy two hours after it was fetched (for example, offline).
    const fetchedAt = Date.now() - 2 * 60 * 60_000
    const { result } = renderHook(() => useTripClock(NOW, fetchedAt, false))
    expect(result.current).toBe(NOW + 120)
  })

  it('keeps running while the screen is open', () => {
    const fetchedAt = Date.now()
    const { result } = renderHook(() => useTripClock(NOW, fetchedAt, false))
    expect(result.current).toBe(NOW)
    act(() => {
      vi.advanceTimersByTime(5 * 60_000)
    })
    expect(result.current).toBe(NOW + 5)
  })

  it('never runs ahead when a refetch lands after the app slept', () => {
    const seen: (number | null)[] = []
    const { rerender } = renderHook(
      ({ now, at }) => {
        const clock = useTripClock(now, at, false)
        seen.push(clock)
        return clock
      },
      { initialProps: { now: NOW, at: Date.now() } },
    )
    // 45 minutes in the background (no timers ran), then the tick catches up, then the refresh on return lands.
    vi.setSystemTime(Date.now() + 45 * 60_000)
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    rerender({ now: NOW + 45, at: Date.now() })
    expect(Math.max(...(seen as number[]))).toBe(NOW + 45)
    expect(seen.at(-1)).toBe(NOW + 45)
  })

  it('catches up as soon as the app is back on screen', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const fetchedAt = Date.now()
    const { result } = renderHook(() => useTripClock(NOW, fetchedAt, false))
    vi.setSystemTime(Date.now() + 10 * 60_000)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe(NOW + 10)
  })

  it('holds a simulated demo clock where it was set', () => {
    const fetchedAt = Date.now() - 2 * 60 * 60_000
    const { result } = renderHook(() => useTripClock(NOW, fetchedAt, true))
    act(() => {
      vi.advanceTimersByTime(5 * 60_000)
    })
    expect(result.current).toBe(NOW)
  })

  it('has no time before the trip loads', () => {
    const { result } = renderHook(() => useTripClock(null, 0, false))
    expect(result.current).toBeNull()
  })
})
