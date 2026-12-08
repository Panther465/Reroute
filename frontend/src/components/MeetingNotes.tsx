import { CalendarPlus, Check, NotebookText } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import type { MeetingNotes as Notes, Trip } from '@/api/types'
import { saveNotes } from '@/lib/actions'
import { hhmm } from '@/lib/format'
import { showToast } from '@/lib/store'
import { addDays, localMinutes, weekday } from '@/lib/timeline'

const FROM: Record<Notes['source'], string> = { voice: 'Told Rico out loud', chat: 'Told Rico in the chat', sheet: 'Kept' }

const dayWord = (day: string, today: string) => (day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : weekday(day))

/** When a follow-up is: "tomorrow at 11:00", or its day. */
function when(trip: Trip, taskId: string): string | null {
  const t = trip.tasks.find((x) => x.taskId === taskId)
  if (!t) return null
  const day = dayWord(t.day, trip.day)
  return t.fixedStart ? `${day} at ${hhmm(localMinutes(t.fixedStart, t.day, trip.utcOffset))}` : day
}

/**
 * A meeting's notes in its task sheet: what was said, the action items to tick off, and what was scheduled from it.
 * Ticking one saves at once.
 */
export function MeetingNotesView({ trip, taskId, notes, onEdit }: { trip: Trip; taskId: string; notes: Notes; onEdit: () => void }) {
  const [saving, setSaving] = useState<number | null>(null)
  // Kept by the trip's clock, in the city's time.
  const savedDay = notes.savedAt.slice(0, 10)
  const at = hhmm(localMinutes(notes.savedAt, savedDay, trip.utcOffset))

  const tick = async (i: number) => {
    setSaving(i)
    try {
      const actionItems = notes.actionItems.map((item, j) => (j === i ? { ...item, done: !item.done } : item))
      await saveNotes(trip.tripId, taskId, { ...notes, actionItems })
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Couldn't save that. Try again." })
    } finally {
      setSaving(null)
    }
  }

  return (
    <section aria-labelledby={`notes-${taskId}`} className="rounded-card border border-line bg-sunken p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 id={`notes-${taskId}`} className="flex items-center gap-2 t-title text-ink">
          <NotebookText size={20} strokeWidth={1.75} aria-hidden="true" className="text-green-ink" />
          Meeting notes
        </h3>
        <button type="button" onClick={onEdit} className="-mr-2 -mt-2 min-h-12 rounded-full px-3 t-small font-bold text-green-ink [@media(hover:hover)]:hover:bg-surface">
          Edit
        </button>
      </div>
      <p className="mt-2 t-body text-ink">{notes.summary}</p>
      {notes.actionItems.length > 0 && (
        <ul aria-label="Action items" className="mt-3 flex flex-col gap-1">
          {notes.actionItems.map((item, i) => (
            <li key={`${i}-${item.text}`}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-1">
                <input type="checkbox" checked={item.done} disabled={saving !== null} onChange={() => tick(i)} className="peer sr-only" />
                <span
                  aria-hidden="true"
                  className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 transition-colors duration-[var(--dur-quick)] peer-focus-visible:ring-2 peer-focus-visible:ring-focus ${item.done ? 'border-green bg-green text-on-green' : 'border-muted bg-surface'}`}
                >
                  {item.done && <Check size={16} strokeWidth={3} />}
                </span>
                <span className={`t-body ${item.done ? 'text-muted line-through' : 'text-ink'}`}>{item.text}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {notes.followUps.length > 0 && (
        <div className="mt-3">
          <p className="t-caption text-ink-2">Scheduled from it</p>
          <ul className="mt-1 flex flex-col gap-1">
            {notes.followUps.map((f) => (
              <li key={f.taskId} className="flex items-center gap-2 t-small text-ink tnum">
                <CalendarPlus size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted" />
                <span>
                  {f.title}
                  {when(trip, f.taskId) && <span className="text-ink-2">, {when(trip, f.taskId)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 t-small text-muted tnum">
        {FROM[notes.source]} {savedDay === trip.day ? `at ${at}` : `${dayWord(savedDay, trip.day)} at ${at}`}.
      </p>
    </section>
  )
}
