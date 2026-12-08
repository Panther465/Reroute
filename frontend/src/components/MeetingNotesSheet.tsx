import { NotebookPen, Trash2 } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { ApiError } from '@/api/client'
import type { MeetingNotes, NotesSource, Trip } from '@/api/types'
import { Button } from '@/components/ui/Button'
import { FieldError } from '@/components/ui/Field'
import { Sheet } from '@/components/ui/Sheet'
import { removeNotes, saveNotes } from '@/lib/actions'
import { lowerFirst } from '@/lib/format'
import { ITEM_MAX, MOST_ACTION_ITEMS, NOTES_MAX } from '@/lib/meeting'
import { showToast } from '@/lib/store'

const area = 'w-full resize-none rounded-control border-2 border-muted bg-surface px-4 py-3 t-body text-ink placeholder:text-muted transition-colors duration-[var(--dur-quick)] focus-visible:border-focus aria-[invalid=true]:border-red'

/** The action items written one per line: each kept short, ticks kept for lines that stay the same. */
export function itemsFrom(text: string, before: MeetingNotes['actionItems'] = []) {
  const done = new Map(before.map((i) => [i.text, i.done]))
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim().slice(0, ITEM_MAX))
    .filter(Boolean)
    .slice(0, MOST_ACTION_ITEMS)
    .map((t) => ({ text: t, done: done.get(t) ?? false }))
}

interface Props {
  trip: Trip
  meeting: { taskId: string; title: string } | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where the notes came from, when they're new (a debrief sheet, or Rico in the chat or out loud). */
  source?: NotesSource
}

/**
 * A meeting's notes, written by hand: a summary and the action items, one per line. It edits notes Rico kept too
 * (their follow-ups stay), and stands in for Rico's debrief in a build or on a server without him.
 */
export function MeetingNotesSheet({ trip, meeting, open, onOpenChange, source = 'sheet' }: Props) {
  const task = meeting ? trip.tasks.find((t) => t.taskId === meeting.taskId) : undefined
  const notes = task?.notes ?? null
  const [summary, setSummary] = useState('')
  const [items, setItems] = useState('')
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string>()
  const id = useId()

  // Each time it opens, it starts from the notes as kept.
  useEffect(() => {
    if (!open) return
    setSummary(notes?.summary ?? '')
    setItems(notes?.actionItems.map((i) => i.text).join('\n') ?? '')
    setError(undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when it opens
  }, [open, meeting?.taskId])

  if (!meeting) return null
  const title = lowerFirst(meeting.title)
  const short = summary.trim().length === 0

  const save = async () => {
    if (short) return setError('Say in a line or two what was said or decided.')
    setBusy('save')
    setError(undefined)
    try {
      await saveNotes(trip.tripId, meeting.taskId, {
        summary: summary.trim().slice(0, NOTES_MAX),
        actionItems: itemsFrom(items, notes?.actionItems),
        followUps: notes?.followUps ?? [],
        source: notes?.source ?? source,
      })
      showToast({ title: `Notes kept with the ${title}.` })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't keep the notes. Try again.")
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    setBusy('remove')
    try {
      await removeNotes(trip.tripId, meeting.taskId)
      showToast({ title: `Notes from the ${title} removed.` })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't remove the notes. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={
        <span className="inline-flex items-center gap-2">
          <NotebookPen size={22} strokeWidth={1.75} aria-hidden="true" className="text-green" />
          {notes ? 'Meeting notes' : `Notes from the ${title}`}
        </span>
      }
      description="What was said and decided, and what to do next. They're kept with the meeting."
      footer={
        <div className="flex gap-3">
          {notes && (
            <Button variant="destructive" size="md" className="shrink-0" loading={busy === 'remove'} loadingLabel="Removing…" disabled={!!busy} onClick={remove} icon={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}>
              Remove
            </Button>
          )}
          <Button full loading={busy === 'save'} loadingLabel="Keeping…" disabled={!!busy} onClick={save}>
            Keep the notes
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor={`${id}-summary`} className="mb-2 block t-title text-ink">
            How did it go?
          </label>
          <textarea
            id={`${id}-summary`}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            rows={3}
            maxLength={NOTES_MAX}
            placeholder="They liked the plan and want a follow-up tomorrow."
            aria-invalid={error && short ? true : undefined}
            aria-describedby={error && short ? `${id}-err` : undefined}
            className={area}
          />
        </div>
        <div>
          <label htmlFor={`${id}-items`} className="block t-title text-ink">
            Action items
          </label>
          <p id={`${id}-items-hint`} className="mb-2 t-small text-muted">
            One per line, up to {MOST_ACTION_ITEMS}.
          </p>
          <textarea
            id={`${id}-items`}
            value={items}
            onChange={(e) => setItems(e.target.value)}
            rows={4}
            placeholder={'Email them the proposal, by tonight\nBook the follow-up'}
            aria-describedby={`${id}-items-hint`}
            className={area}
          />
        </div>
        {notes && notes.followUps.length > 0 && (
          <p className="t-small text-ink-2">Scheduled from it: {notes.followUps.map((f) => f.title).join(', ')}. They stay.</p>
        )}
        {error && <FieldError id={`${id}-err`}>{error}</FieldError>}
      </div>
    </Sheet>
  )
}

export default MeetingNotesSheet
