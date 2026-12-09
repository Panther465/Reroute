import { Ban, CircleCheck, Clock, MapPin, NotebookPen } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import type { Body, Task, TaskIn, Trip } from '@/api/types'
import { MeetingNotesView } from '@/components/MeetingNotes'
import { MeetingNotesSheet } from '@/components/MeetingNotesSheet'
import { Button } from '@/components/ui/Button'
import { Sheet } from '@/components/ui/Sheet'
import { TaskFacts } from '@/components/ui/Tag'
import { applyServerChange, checkIn, playLater, playTaskEdit, saveTaskEdit, sendSkip, SKIP_TOAST } from '@/lib/actions'
import { duration, hhmm } from '@/lib/format'
import { T } from '@/lib/i18n'
import { meetingFor } from '@/lib/meeting'
import { hasRico } from '@/lib/rico'
import { setState, showToast } from '@/lib/store'
import type { DayView, StopView } from '@/lib/timeline'
import { CheckInConfirm } from './CheckInConfirm'
import { TaskFormSheet } from './TaskForm'

/** Tap a stop: see it, mark it done, edit it or skip it. */
export function TaskSheet({ trip, view, clock, stop, onClose }: { trip: Trip; view: DayView; clock: number; stop: StopView | null; onClose: () => void }) {
  const [editing, setEditing] = useState<Task | null>(null)
  const [skipping, setSkipping] = useState(false)
  const [confirmEarly, setConfirmEarly] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const task = stop?.task
  const apiTask = trip.tasks.find((t) => t.taskId === task?.taskId) ?? null
  // A meeting keeps notes: once it has begun, Rico can hear how it went (or they're written by hand).
  const meeting = task ? meetingFor(trip, task.taskId, view) : null
  const begun = !!stop && (task?.state === 'done' || clock >= stop.time)
  const debrief = () => {
    if (!meeting) return
    onClose()
    setState({ debriefOpen: meeting })
  }
  const finished = task?.state === 'done' || stop?.status === 'done'
  const actionable = !!task && !finished

  const markDone = () => {
    if (!task) return
    setConfirmEarly(false)
    onClose()
    checkIn(trip.tripId, view, clock, task.taskId)
  }
  // As on Today: marking a task done long before it starts is more likely a slip, so ask first.
  const early = !!stop && stop.time - clock > 10

  // The form stays open ("Saving…", then "Re-planning…") until the day is ready; a failed re-plan shows in the form.
  const save = async (body: Body<TaskIn>, _initial: Task | null, stage: (s: 'replanning') => void) => {
    if (!apiTask) return
    const outcome = await saveTaskEdit(trip.tripId, apiTask.taskId, body, () => stage('replanning'))
    setEditing(null)
    onClose()
    playLater(() => playTaskEdit(trip.tripId, view, outcome))
  }

  const skip = async () => {
    if (!task) return
    setSkipping(true)
    try {
      await sendSkip(trip.tripId, task.taskId)
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Couldn't skip it. Try again." })
      setSkipping(false)
      return
    }
    setSkipping(false)
    onClose()
    playLater(() => applyServerChange(trip.tripId, view, { kind: 'reroute', toast: SKIP_TOAST, undo: true }))
  }

  return (
    <>
      <Sheet
        open={!!stop && !editing && !confirmEarly && !notesOpen}
        onOpenChange={(o) => !o && !skipping && onClose()}
        title={stop?.title ?? ''}
        footer={
          actionable && (
            <div className="flex flex-col gap-3">
              <Button full onClick={() => (early ? setConfirmEarly(true) : markDone())} disabled={skipping} icon={<CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" />}>
                <T k="Mark done" />
              </Button>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={() => setEditing(apiTask)} disabled={skipping}>
                  <T k="Edit" />
                </Button>
                <Button variant="destructive" loading={skipping} loadingLabel="Skipping…" icon={<Ban size={20} strokeWidth={1.75} aria-hidden="true" />} onClick={skip}>
                  <T k="Skip it" />
                </Button>
              </div>
            </div>
          )
        }
      >
        {stop && task && (
          <div className="flex flex-col gap-4">
            <p className="flex items-start gap-3 t-body text-ink">
              <MapPin size={20} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
              <span>
                {task.place.name}
                <span className="block t-small text-muted">{task.place.area}</span>
              </span>
            </p>
            {/* When, and under it its facts in words ("Fixed start, must do"), as the place has its area under it. */}
            <div className="flex items-start gap-3">
              <Clock size={20} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
              <span className="min-w-0">
                <span className="block t-body text-ink tnum">
                  {hhmm(stop.time)} to {hhmm(stop.end)}, {duration(stop.end - stop.time)}
                </span>
                <TaskFacts task={task} planned={hhmm(stop.time)} />
              </span>
            </div>
            {apiTask?.notes && <MeetingNotesView trip={trip} taskId={apiTask.taskId} notes={apiTask.notes} onEdit={() => setNotesOpen(true)} />}
            {/* A small link, so "Mark done" stays the sheet's one button above Edit and Skip it. */}
            {meeting && begun && !apiTask?.notes && task.state !== 'skipped' && (
              <button
                type="button"
                onClick={debrief}
                className="-mx-1 -my-2 inline-flex min-h-12 items-center gap-2 self-start rounded-control px-1 t-small font-bold text-ink underline decoration-2 underline-offset-4 [@media(hover:hover)]:hover:bg-sunken"
              >
                <NotebookPen size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                {hasRico ? 'Tell Rico how it went' : 'Keep notes from it'}
              </button>
            )}
            {finished && <p className="t-body text-ink-2">Done. Nice work.</p>}
            {!finished && stop.status === 'now' && <p className="t-body text-ink-2">Mark it done when you finish. If it runs over, use Running late.</p>}
            {!finished && stop.status === 'upcoming' && <p className="t-small text-ink-2">Skipping moves your later stops up. You can undo it.</p>}
          </div>
        )}
      </Sheet>
      <TaskFormSheet trip={trip} open={!!editing} onOpenChange={(o) => !o && setEditing(null)} initial={editing} onSave={save} />
      <MeetingNotesSheet trip={trip} meeting={apiTask} open={notesOpen} onOpenChange={setNotesOpen} />
      {stop && task && (
        <CheckInConfirm open={confirmEarly} onOpenChange={(o) => !o && setConfirmEarly(false)} title={task.title} start={stop.time} clock={clock} onConfirm={markDone} />
      )}
    </>
  )
}
