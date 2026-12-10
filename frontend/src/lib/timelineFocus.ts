// Where the traveller is in the day, for Today's timeline: the one stop it shows as "you are here" and scrolls to.
// Pure: no DOM, no clock of its own.
import { samePlace, type DayView, type LegView } from './timeline'

/** Now: at this stop (or back at the end of the day). Next: on the way to it, or waiting to leave for it. */
export type FocusKind = 'now' | 'next'

export interface TimelineFocus {
  /** The stop's index in `view.stops`. */
  index: number
  kind: FocusKind
  /** The leg being travelled right now, into the focus stop. */
  riding: LegView | null
}

const GONE = new Set(['done', 'skipped', 'moved'])

/**
 * The stop that matters now. At a stop (arrived, or under way and not marked done yet): that stop, "Now". On the way:
 * the stop being travelled to, "Next". Nothing under way (still where the day starts, or finished a stop and not left
 * yet): the next stop, "Next". When the day is over: the last stop, where the traveller is back.
 */
export function timelineFocus(view: DayView, clock: number): TimelineFocus | null {
  const { stops, legs } = view
  if (!stops.length) return null
  const last = stops.length - 1
  const at = Math.min(Math.max(0, view.nowIndex), last)
  const here = stops[at]
  const into = legs.find((l) => l.toId === here.id)
  const riding = into && !samePlace(into) && clock >= into.leaveMin && clock < into.arriveMin ? into : null
  if (riding) return { index: at, kind: 'next', riding }
  const waiting = here.kind === 'start' || (here.kind === 'task' && GONE.has(here.task!.state))
  if (waiting && at < last) return { index: at + 1, kind: 'next', riding: null }
  return { index: at, kind: 'now', riding: null }
}
