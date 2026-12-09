import { BellOff, Briefcase, CircleCheck, Mic, NotebookPen } from 'lucide-react'
import { useVoiceChatEnabled } from '@/api/queries'
import { Button } from '@/components/ui/Button'
import { checkIn } from '@/lib/actions'
import { duration, hhmm, lowerFirst, unbroken } from '@/lib/format'
import { T } from '@/lib/i18n'
import { putOffDebrief, type Meeting } from '@/lib/meeting'
import { hasRico } from '@/lib/rico'
import { setState } from '@/lib/store'
import type { DayView } from '@/lib/timeline'

const debrief = (m: Meeting) => setState({ debriefOpen: m })

/**
 * Today during a meeting, in place of the next leave-by: until when, how far in, that Reroute keeps quiet till then, and
 * the next leave-by. "Ended early?" marks it done (with the check-in's Undo), which ends the quiet, and goes straight to the
 * debrief.
 */
export function InMeetingCard({ meeting, view, clock }: { meeting: Meeting; view: DayView; clock: number }) {
  const total = Math.max(1, meeting.end - meeting.start)
  const gone = Math.min(1, Math.max(0, (clock - meeting.start) / total))
  const left = Math.max(0, Math.round(meeting.end - clock))
  const leg = view.nextLeg && view.nextLeg.fromId === meeting.taskId ? view.nextLeg : null
  const to = leg ? view.stops.find((s) => s.id === leg.toId) : undefined
  return (
    <section aria-labelledby="meeting-title" className="rounded-card border border-line bg-surface p-5">
      <p className="flex items-center gap-2 t-caption text-ink-2">
        <Briefcase size={18} strokeWidth={1.75} aria-hidden="true" />
        <T k="In a meeting" />
      </p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="t-title text-ink-2">until</span>
        <span className="t-time-lg tnum text-ink">{hhmm(meeting.end)}</span>
        {left > 0 && <span className="t-body text-muted tnum">{unbroken(duration(left))} left</span>}
      </p>
      <h2 id="meeting-title" className="mt-2 t-title text-ink">
        {meeting.title} at {meeting.place}, {meeting.area}
      </h2>
      <div
        role="progressbar"
        aria-label="How far into the meeting"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(gone * 100)}
        aria-valuetext={`${hhmm(meeting.start)} to ${hhmm(meeting.end)}, ${left ? `${duration(left)} left` : 'ending now'}`}
        className="mt-3 h-2 overflow-hidden rounded-full bg-sunken"
      >
        <div className="h-full rounded-full bg-green transition-[width] duration-[var(--dur-base)]" style={{ width: `${gone * 100}%` }} />
      </div>
      {/* Two quiet lines: why nothing rings, and what's next. */}
      <p className="mt-3 flex gap-2 t-small text-muted">
        <span className="flex h-[1lh] shrink-0 items-center">
          <BellOff size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
        {hasRico ? 'Rico and alerts that can wait stay quiet till then.' : 'Alerts that can wait stay quiet till then.'}
      </p>
      {leg && to && (
        <p className="mt-1 t-small text-ink-2 tnum">
          Next: leave at <span className="font-bold text-ink">{leg.leaveBy}</span> for {to.kind === 'end' ? 'your stay' : `the ${lowerFirst(to.title)}`}.
        </p>
      )}
      {/* When the words wrap on a narrow phone they read as a sentence beside the icon, not centred in the box. */}
      <Button variant="secondary" size="md" className="mt-4 justify-start text-left" onClick={() => {
          checkIn(meeting.tripId, view, clock, meeting.taskId)
          debrief(meeting)
        }}
        icon={<NotebookPen size={18} strokeWidth={1.75} aria-hidden="true" />}
      >
        Ended early? Debrief now
      </Button>
    </section>
  )
}

/** Today right after a meeting, above the next leave-by: how did it go? Tell Rico (or keep notes), or not now. */
export function DebriefCard({ meeting }: { meeting: Meeting }) {
  const voiceChat = useVoiceChatEnabled()
  return (
    // The same card as the meeting's own (a surface, quiet buttons): the day's one green action stays in the bar below.
    // "Meeting over" in green words says what changed.
    <section aria-labelledby="debrief-title" className="rounded-card border border-line bg-surface p-5">
      <p className="flex items-center gap-2 t-caption text-green-ink">
        <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
        <T k="Meeting over" />
      </p>
      <h2 id="debrief-title" className="mt-2 t-title text-ink">
        How did the {lowerFirst(meeting.title)} go?
      </h2>
      <p className="mt-1 t-small text-ink-2">
        {hasRico
          ? 'Tell Rico what was agreed: he keeps the notes with the meeting and schedules the follow-ups, on one card for you to check.'
          : 'Keep notes from it: what was decided and what to do next.'}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="secondary" size="md" onClick={() => debrief(meeting)} icon={<NotebookPen size={18} strokeWidth={1.75} aria-hidden="true" />}>
          {hasRico ? 'Debrief' : 'Keep notes'}
        </Button>
        {hasRico && voiceChat && (
          <Button variant="tertiary" size="md" className="t-small font-bold" onClick={() => setState({ ricoVoice: { from: 'tap', mode: 'debrief' } })} icon={<Mic size={16} strokeWidth={2} aria-hidden="true" />}>
            Talk to Rico
          </Button>
        )}
        <Button variant="tertiary" size="md" className="t-small font-bold" onClick={() => putOffDebrief(meeting)}>
          <T k="Not now" />
        </Button>
      </div>
    </section>
  )
}
