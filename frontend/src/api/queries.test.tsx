import { dehydrate, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { enqueue, resetQueue } from '@/lib/offlineQueue'
import { resetSession } from '@/lib/session'
import { setState } from '@/lib/store'
import { goldenTrip } from '@/test/fixtures'
import { api, ApiError } from './client'
import { keys, shouldPersist, useBookings, useDay, waitForJob, whileSignedIn } from './queries'

beforeEach(() => {
  resetQueue()
  setState({ optimisticDone: [] })
})

describe('useDay with check-ins the server has not confirmed', () => {
  it('shows check-ins queued offline as done, so they survive a reload', () => {
    // As after a reload: the queue was saved; nothing is in flight.
    enqueue({ tripId: 'trip-001', taskId: 'task-meet', kind: 'done', idempotencyKey: 'k1', queuedAt: 1 })
    const trip = goldenTrip('11:02')
    const { result } = renderHook(() => useDay(trip))
    expect(result.current!.stops[1].task?.state).toBe('done')
    expect(result.current!.checkInTask?.taskId).toBe('task-bank')
  })

  it('ignores queued check-ins for other trips', () => {
    enqueue({ tripId: 'trip-999', taskId: 'task-meet', kind: 'done', idempotencyKey: 'k2', queuedAt: 1 })
    const { result } = renderHook(() => useDay(goldenTrip('11:02')))
    expect(result.current!.stops[1].task?.state).toBe('planned')
  })

  it('adds check-ins in flight, and follows the queue as it changes', () => {
    const trip = goldenTrip('11:02')
    const { result } = renderHook(() => useDay(trip))
    expect(result.current!.checkInTask?.taskId).toBe('task-meet')
    act(() => setState({ optimisticDone: ['task-meet'] }))
    expect(result.current!.stops[1].task?.state).toBe('done')
    act(() => {
      setState({ optimisticDone: [] })
      enqueue({ tripId: 'trip-001', taskId: 'task-meet', kind: 'done', idempotencyKey: 'k3', queuedAt: 1 })
    })
    expect(result.current!.stops[1].task?.state).toBe('done')
    act(() => resetQueue())
    expect(result.current!.stops[1].task?.state).toBe('planned')
  })

  it('follows the running trip clock rather than the time the trip was fetched', () => {
    // Fetched at 10:55 (meeting under way); the clock has since run to 11:10, past the bank leg's leave-by.
    const trip = goldenTrip('10:55')
    trip.tasks[0].state = 'done'
    const { result, rerender } = renderHook(({ clock }) => useDay(trip, clock), { initialProps: { clock: 655 } })
    expect(result.current!.stops.map((s) => s.status)).toEqual(['done', 'now', 'upcoming', 'upcoming', 'upcoming'])
    rerender({ clock: 670 })
    expect(result.current!.stops.map((s) => s.status)).toEqual(['done', 'done', 'now', 'upcoming', 'upcoming'])
  })
})

describe('waiting for a re-plan', () => {
  it('a look that doesn’t get through (a blip) isn’t the job failing: it looks again', async () => {
    vi.useFakeTimers()
    try {
      const get = vi
        .spyOn(api, 'get')
        .mockRejectedValueOnce(new ApiError(0, 'OFFLINE', 'offline'))
        .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'busy'))
        .mockResolvedValueOnce({ status: 'started' })
        .mockResolvedValueOnce({ status: 'finished', planVersion: 2 })
      const done = waitForJob('job-1')
      await vi.advanceTimersByTimeAsync(5000)
      await expect(done).resolves.toMatchObject({ status: 'finished', planVersion: 2 })
      expect(get).toHaveBeenCalledTimes(4)
    } finally {
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })

  it('three looks in a row that don’t get through end it: no signal', async () => {
    vi.useFakeTimers()
    try {
      const get = vi.spyOn(api, 'get').mockRejectedValue(new ApiError(0, 'OFFLINE', 'offline'))
      const done = waitForJob('job-1')
      const settled = expect(done).rejects.toMatchObject({ status: 0 })
      await vi.advanceTimersByTimeAsync(5000)
      await settled
      expect(get).toHaveBeenCalledTimes(3)
    } finally {
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })

  it('a job the server doesn’t know ends the wait at once', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Job not found.'))
    await expect(waitForJob('job-1')).rejects.toMatchObject({ status: 404 })
    vi.restoreAllMocks()
  })
})

describe('queries that need the session', () => {
  /** A screen's query as it rendered while signed in, then signing out (the cache emptied) before its effect ran. */
  async function signOutUnder(enabled: boolean | (() => boolean)) {
    resetSession('signedIn')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const queryFn = vi.fn(async () => ({ name: 'Asha' }))
    const options = { queryKey: ['me'], queryFn, enabled }
    const observer = new QueryObserver(client, options)
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1))
    resetSession('signedOut')
    client.clear()
    // The effect of the render from before signing out.
    observer.setOptions(options)
    await new Promise((r) => setTimeout(r, 0))
    stop()
    return queryFn.mock.calls.length
  }

  it('fetch nothing after signing out, even from a screen rendered just before', async () => {
    expect(await signOutUnder(whileSignedIn(true))).toBe(1)
    // What happened before: the same render fetched its data again, without a session (a 401 in the console).
    expect(await signOutUnder(true)).toBe(2)
    resetSession()
  })

  it('stay off while the screen is signed out', () => {
    expect(whileSignedIn(false)).toBe(false)
  })
})

describe('the cache the phone keeps for the next launch', () => {
  it('keeps the account and the trip after their refetch failed, as when the server is down', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const down = () => Promise.reject(new ApiError(502, 'HTTP_502', 'Something went wrong. Try again.'))
    client.setQueryData(keys.me, { userId: 'u1' })
    client.setQueryData(keys.trip('trip-001'), goldenTrip())
    await client.fetchQuery({ queryKey: keys.me, queryFn: down }).catch(() => undefined)
    await client.fetchQuery({ queryKey: keys.trip('trip-001'), queryFn: down }).catch(() => undefined)
    // TanStack marks a failed refetch 'error' but keeps the data: that data is what the next launch needs.
    expect(client.getQueryState(keys.me)).toMatchObject({ status: 'error', data: { userId: 'u1' } })
    // Never loaded, or not kept across a reload: left out.
    await client.fetchQuery({ queryKey: keys.trips, queryFn: down }).catch(() => undefined)
    client.setQueryData(keys.wallet, { balanceInr: 500 })
    const kept = dehydrate(client, { shouldDehydrateQuery: shouldPersist }).queries.map((q) => q.queryKey)
    expect(kept).toEqual([keys.me, keys.trip('trip-001')])
  })
})

describe('the trip’s bookings', () => {
  it('asks the server on every load, even with a copy saved seconds before (Rico may have just booked)', async () => {
    resetSession('signedIn')
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
    // Saved a moment ago, as the app does before a reload: still fresh by the app's own measure.
    client.setQueryData(keys.bookings('trip-001'), [])
    const fresh = [{ bookingId: 'bk-1' }]
    const get = vi.spyOn(api, 'get').mockResolvedValue(fresh)
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useBookings('trip-001'), { wrapper })
    expect(result.current.data).toEqual([])
    await waitFor(() => expect(result.current.data).toEqual(fresh))
    expect(get).toHaveBeenCalledWith('/v1/trips/trip-001/bookings')
    get.mockRestore()
    resetSession()
  })
})
