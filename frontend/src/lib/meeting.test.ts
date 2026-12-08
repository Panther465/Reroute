import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trip } from '@/api/types'
import { goldenTrip } from '@/test/fixtures'

const said = vi.hoisted(() => ({ texts: [] as string[] }))
vi.mock('./ricoAlerts', () => ({ ricoBubble: () => null, sayAlert: async (text: string) => void said.texts.push(text) }))

import { raise } from './alerts'
import { debriefDue, debriefKey, isMeeting, MEETING_WORDS, meetingNow, putOffDebrief } from './meeting'
import { getState, setState } from './store'
import { buildDay } from './timeline'

const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** The demo day, planned, at `now`, with the meeting changed by `meet`. */
function day(now: string, meet: Partial<Trip['tasks'][number]> = {}) {
  const base = goldenTrip('08:00')
  const trip = { ...base, tasks: base.tasks.map((t) => (t.taskId === 'task-meet' ? { ...t, ...meet } : t)) }
  return { trip, view: buildDay(trip, at(now)) }
}

describe('which tasks are meetings', () => {
  it('has the same words as the server', () => {
    const py = readFileSync(resolve(__dirname, '../../../backend/app/services/meetings.py'), 'utf8')
    const tuple = py.match(/MEETING_WORDS = \(([\s\S]*?)\)/)![1]
    expect([...tuple.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...MEETING_WORDS])
  })

  it('is a fixed-time task that says so', () => {
    const fixed = '2026-10-14T10:00:00+05:30'
    for (const title of ['Meeting', 'Client call', 'Interview at Infosys', 'Stand-up', 'Quarterly review', 'Meet Priya', 'Product demo']) expect(isMeeting(title, fixed), title).toBe(true)
    for (const title of ['Train home', 'Flight to Delhi', 'Bank', 'Recall the documents', 'Meetup venue scouting']) expect(isMeeting(title, fixed), title).toBe(false)
    expect(isMeeting('Meeting', null)).toBe(false)
  })
})

describe('the meeting on now', () => {
  it('runs from its start to its planned end', () => {
    expect(['09:55', '10:00', '10:59', '11:00'].map((t) => meetingNow(day(t).trip, day(t).view)?.taskId ?? null)).toEqual([null, 'task-meet', 'task-meet', null])
    const { trip, view } = day('10:30')
    expect(meetingNow(trip, view)).toEqual({ tripId: 'trip-001', taskId: 'task-meet', title: 'Meeting', place: trip.tasks[0].place.name, area: trip.tasks[0].place.area, start: at('10:00'), end: at('11:00') })
  })

  it('is over once it is marked done, and a task that is no meeting never is one', () => {
    expect(meetingNow(day('10:30', { state: 'done' }).trip, day('10:30', { state: 'done' }).view)).toBeNull()
    expect(meetingNow(day('10:30', { title: 'Site visit' }).trip, day('10:30', { title: 'Site visit' }).view)).toBeNull()
  })
})

describe('the debrief', () => {
  const due = (now: string, meet: Partial<Trip['tasks'][number]> = {}, putOff: string[] = []) => {
    const { trip, view } = day(now, meet)
    return debriefDue(trip, view, at(now), putOff)?.taskId ?? null
  }

  it('is due for two hours after the meeting, until notes are kept', () => {
    expect([due('10:30'), due('11:00'), due('12:59'), due('13:00')]).toEqual([null, 'task-meet', 'task-meet', null])
    const notes = { summary: 'Went well.', actionItems: [], followUps: [], source: 'sheet' as const, savedAt: '2026-10-14T11:10:00+05:30' }
    expect(due('11:10', { notes })).toBeNull()
  })

  it('comes as soon as a meeting that ended early is marked done', () => {
    expect(due('10:40', { state: 'done' })).toBe('task-meet')
    expect(due('09:30', { state: 'done' })).toBeNull()
  })

  it('stops asking once put off, or when the meeting was skipped', () => {
    expect(due('11:05', {}, [debriefKey({ tripId: 'trip-001', taskId: 'task-meet' })])).toBeNull()
    expect(due('11:05', { state: 'skipped' })).toBeNull()
  })

  it('"Not now" is kept on the phone', () => {
    const { trip, view } = day('11:05')
    const m = debriefDue(trip, view, at('11:05'), [])!
    setState({ debrief: m })
    putOffDebrief(m)
    expect(getState().debrief).toBeNull()
    expect(getState().debriefsPutOff).toContain('trip-001:task-meet')
    expect(JSON.parse(localStorage.getItem('reroute:prefs:v2')!).debriefsPutOff).toContain('trip-001:task-meet')
  })
})

describe('alerts in a meeting', () => {
  const vibrate = vi.fn()
  beforeEach(() => {
    said.texts = []
    sessionStorage.clear()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    setState({ alerts: { ...getState().alerts, sound: false, vibrate: true, voice: true } })
  })
  afterEach(() => {
    setState({ meeting: null })
    vibrate.mockClear()
  })

  it('what can wait shows without a buzz or a voice', async () => {
    const { trip, view } = day('10:30')
    setState({ meeting: meetingNow(trip, view) })
    raise({ key: 'ending', title: 'The meeting ends in 5 min, at 11:00.' })
    await new Promise((r) => setTimeout(r, 0))
    expect(vibrate).not.toHaveBeenCalled()
    expect(said.texts).toEqual([])
  })

  it('"Time to leave" still sounds', async () => {
    const { trip, view } = day('10:30')
    setState({ meeting: meetingNow(trip, view) })
    raise({ key: 'leave', title: 'Time to leave for the bank.', tone: 'urgent' })
    await vi.waitFor(() => expect(said.texts).toEqual(['Time to leave for the bank.']))
    expect(vibrate).toHaveBeenCalledOnce()
  })

  it('out of a meeting, alerts sound as before', async () => {
    raise({ key: 'soon', title: 'Leave in 5 min for the bank.' })
    await vi.waitFor(() => expect(said.texts).toEqual(['Leave in 5 min for the bank.']))
    expect(vibrate).toHaveBeenCalledOnce()
  })
})
