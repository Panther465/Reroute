import { describe, expect, it } from 'vitest'
import { goldenTrip } from '@/test/fixtures'
import type { Trip } from '@/api/types'
import { buildDay } from './timeline'
import { timelineFocus } from './timelineFocus'

/** The golden day (hotel, meeting 10:00 to 11:00, bank, university office, back at 16:50) at `now`, with the tasks
 *  named in `done` marked done. */
function focusAt(now: string, done: string[] = []) {
  const trip: Trip = goldenTrip(now)
  trip.tasks.forEach((t) => done.includes(t.taskId) && (t.state = 'done'))
  const view = buildDay(trip)!
  const focus = timelineFocus(view, view.now)
  return focus && { stop: view.stops[focus.index].title, kind: focus.kind, riding: focus.riding?.seq ?? null }
}

describe('timelineFocus: the stop the timeline shows as "you are here"', () => {
  it('before leaving the hotel, nothing is under way: the next stop, with when to leave', () => {
    expect(focusAt('08:30')).toEqual({ stop: 'Meeting', kind: 'next', riding: null })
  })

  it('on the way, the stop being travelled to is next, with the leg being ridden', () => {
    expect(focusAt('09:40')).toEqual({ stop: 'Meeting', kind: 'next', riding: 1 })
  })

  it('there (early for its start, under way, or past its end and not marked done), it is now', () => {
    expect(focusAt('09:55')).toEqual({ stop: 'Meeting', kind: 'now', riding: null })
    expect(focusAt('10:30')).toEqual({ stop: 'Meeting', kind: 'now', riding: null })
    expect(focusAt('11:30')).toEqual({ stop: 'Meeting', kind: 'now', riding: null })
  })

  it('a stop marked done and not left yet: the next one is next', () => {
    expect(focusAt('11:02', ['task-meet'])).toEqual({ stop: 'Bank', kind: 'next', riding: null })
    expect(focusAt('11:08', ['task-meet'])).toEqual({ stop: 'Bank', kind: 'next', riding: 2 })
  })

  it('on the way back, then the day over: the last stop', () => {
    const all = ['task-meet', 'task-bank', 'task-office']
    expect(focusAt('16:40', all)).toEqual({ stop: 'Hotel near Majestic', kind: 'next', riding: 4 })
    expect(focusAt('17:30', all)).toEqual({ stop: 'Hotel near Majestic', kind: 'now', riding: null })
  })

  it('a day with nothing on it has no stop to show', () => {
    const trip = goldenTrip('10:00')
    const view = buildDay({ ...trip, activePlan: { ...trip.activePlan!, legs: [] } })!
    expect(view.stops).toEqual([])
    expect(timelineFocus(view, 600)).toBeNull()
  })
})
