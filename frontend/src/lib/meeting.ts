// Meetings: which tasks are time with other people, whether one is on now, and when Rico asks how it went.
// A meeting is a task at a fixed time whose title says so ("Meeting", "Client call", "Interview at Infosys"). While one
// runs Reroute keeps quiet: alerts that can wait come as a silent toast, and Rico doesn't pop up. Right after it (or
// once it's marked done) Today offers a debrief for two hours, until notes are kept or the traveller says not now.
// The server has the same words (backend/app/services/meetings.py); meeting.test.ts keeps the two lists alike.
import { useLayoutEffect } from 'react'
import { useDay } from '@/api/queries'
import type { Task, Trip } from '@/api/types'
import { getState, setState } from './store'
import { localMinutes, type DayView } from './timeline'

/** Words that make a fixed-time task a meeting. */
export const MEETING_WORDS = [
  'meeting',
  'meetings',
  'meet',
  'call',
  'calls',
  'client',
  'interview',
  'presentation',
  'review',
  'sync',
  'standup',
  'stand-up',
  'appointment',
  'demo',
  'workshop',
  'pitch',
  'discussion',
  'conference',
] as const

const WORDS = new RegExp(`\\b(${MEETING_WORDS.map((w) => w.replace(/[-]/g, '\\-')).join('|')})\\b`, 'i')

/** A task at a fixed time whose title names a meeting, a call, an interview… */
export function isMeeting(title: string, fixedStart: string | null | undefined): boolean {
  return !!fixedStart && WORDS.test(title)
}

/** For this long after a meeting, Today offers to hear how it went (the server's DEBRIEF_MINUTES, services/roo.py). */
export const DEBRIEF_MINUTES = 120
/** The API's limits on a meeting's notes (schemas MeetingNotesIn). */
export const NOTES_MAX = 600
export const ITEM_MAX = 160
export const MOST_ACTION_ITEMS = 12

export interface Meeting {
  tripId: string
  taskId: string
  title: string
  place: string
  area: string
  /** Minutes from midnight of the trip day: as planned, else its own fixed time. */
  start: number
  end: number
}

/** The key a dismissed debrief is kept under. */
export const debriefKey = (m: { tripId: string; taskId: string }) => `${m.tripId}:${m.taskId}`

function meetingOf(trip: Trip, task: Task, view: DayView | null): Meeting {
  const stop = view?.stops.find((s) => s.id === task.taskId)
  const start = stop ? stop.time : localMinutes(task.fixedStart!, trip.day, trip.utcOffset)
  const end = stop ? stop.end : start + task.durationMin
  return { tripId: trip.tripId, taskId: task.taskId, title: task.title, place: task.place.name, area: task.place.area, start, end }
}

/** One of the trip's meetings, by its task, as the debrief and its sheet need it; null if it's no meeting. */
export function meetingFor(trip: Trip, taskId: string, view: DayView | null): Meeting | null {
  const task = trip.tasks.find((t) => t.taskId === taskId)
  return task && isMeeting(task.title, task.fixedStart) ? meetingOf(trip, task, view) : null
}

/** The meeting the traveller is in right now, by the plan: between its start and its planned end, not yet done. */
export function meetingNow(trip: Trip | undefined, view: DayView | null): Meeting | null {
  if (!trip || !view || view.day !== trip.day) return null
  const stop = view.stops[view.nowIndex]
  const task = stop?.kind === 'task' ? trip.tasks.find((t) => t.taskId === stop.id) : undefined
  if (!stop || !task || task.state === 'done' || task.state === 'skipped' || !isMeeting(task.title, task.fixedStart)) return null
  return view.now >= stop.time && view.now < stop.end ? meetingOf(trip, task, view) : null
}

/**
 * The meeting to debrief: one of today's that has ended (by the clock, or marked done once it began) within the last
 * two hours, with no notes kept and not put off. The latest, if two.
 */
export function debriefDue(trip: Trip | undefined, view: DayView | null, now: number | null, putOff: string[]): Meeting | null {
  if (!trip || now == null) return null
  let due: Meeting | null = null
  for (const task of trip.tasks) {
    if (task.day !== trip.day || task.notes || task.state === 'skipped' || task.state === 'moved' || !isMeeting(task.title, task.fixedStart)) continue
    const m = meetingOf(trip, task, view)
    if (putOff.includes(debriefKey(m))) continue
    const over = task.state === 'done' ? now >= m.start : now >= m.end
    if (over && now < m.end + DEBRIEF_MINUTES && (!due || m.end > due.end)) due = m
  }
  return due
}

const same = (a: Meeting | null, b: Meeting | null) => (a ? !!b && debriefKey(a) === debriefKey(b) && a.end === b.end : !b)

/** Keeps `meeting` (in one now) and `debrief` (one to hear about) in the store, from the day and its clock. */
export function useMeetingWatch(trip: Trip | undefined, clock: number | null) {
  const view = useDay(trip, clock)
  const minute = clock == null ? null : Math.floor(clock)
  // Before paint, and before the day's alerts run: the first frame during a meeting is already the meeting's (no
  // leave-by card flashing first), and its alerts are already quiet.
  useLayoutEffect(() => {
    const s = getState()
    const now = meetingNow(trip, view)
    // Ended early, it's done: the debrief is due at once, and the quiet ends.
    const debrief = debriefDue(trip, view, minute, s.debriefsPutOff)
    const patch: Partial<typeof s> = {}
    if (!same(s.meeting, now)) patch.meeting = now
    if (!same(s.debrief, debrief)) patch.debrief = debrief
    if (Object.keys(patch).length) setState(patch)
  }, [trip, view, minute])
}

/** "Not now": the meeting's debrief stops asking (its card, Rico's bubble), on this phone. */
export function putOffDebrief(m: Meeting) {
  setState((s) => ({ debrief: null, debriefsPutOff: [...s.debriefsPutOff.filter((k) => k !== debriefKey(m)), debriefKey(m)].slice(-30) }))
}

/** Whether alerts that can wait should come quietly now. */
export const inMeeting = () => getState().meeting !== null
