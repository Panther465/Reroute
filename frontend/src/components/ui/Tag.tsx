import { CircleQuestionMark, Clock, NotebookText, Pin, Ruler, ShieldCheck, ShieldQuestionMark, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { duration, unbroken } from '@/lib/format'
import { T } from '@/lib/i18n'

export type TagTone = 'ink' | 'green-outline' | 'grey-outline' | 'green' | 'blue' | 'red' | 'yellow' | 'sunken'

const tones: Record<TagTone, string> = {
  ink: 'bg-ink text-on-ink',
  'green-outline': 'border border-green text-green-ink',
  'grey-outline': 'border border-line-strong text-ink-2',
  green: 'bg-green-tint text-green-ink',
  blue: 'bg-blue-tint text-blue',
  red: 'bg-red-tint text-red-ink',
  yellow: 'bg-yellow text-on-yellow',
  sunken: 'bg-sunken text-ink-2',
}

export function Tag({ tone = 'grey-outline', icon, children, className = '' }: { tone?: TagTone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    // Never squeezed by its neighbours; it only wraps its own words when it's wider than the column.
    <span className={`inline-flex min-h-6 max-w-full shrink-0 items-center gap-1 rounded-tag px-2 py-0.5 t-caption ${tones[tone]} ${className}`}>
      {icon}
      {children}
    </span>
  )
}

const tagIcon = (Icon: LucideIcon) => <Icon size={14} strokeWidth={2} aria-hidden="true" className="shrink-0" />

/** The facts TaskFacts reads: a timeline TaskView as it is; an API task with its fixed time turned into "HH:MM". */
export interface TaskFactsOf {
  /** "HH:MM", when the task happens at a fixed time. */
  fixedStart?: string | null
  window?: { closesAt: string } | null
  hoursUnknown?: boolean
  durationMin: number
  priority?: number
}

/**
 * A task's facts as one quiet line of words, not pills (calm-ui.md 2.3): "Fixed 10:00, 1 h, must do", "Open till 16:00,
 * 2 h 30 min, must do", "45 min". A Pin leads a fixed time and a Clock opening hours. Tags are for states only.
 *
 * Beside a timetable time (`at`, the timeline's time column) the start isn't said twice ("fixed start") and neither is
 * the priority (the day is already planned round it). With `until`, the end takes the duration's place, since the
 * start is beside it: "Until 11:00, fixed start", "Until 14:55, open till 16:00".
 *
 * `planned` is the start of a planned range shown beside the facts ("10:00 to 11:00" on Plan's rows): the range already
 * says the start and the length, so it reads "Fixed start, must do", not "Fixed 10:00, 1 h, must do".
 */
export function TaskFacts({ task, at, planned, until, className = '' }: { task: TaskFactsOf; at?: string; planned?: string; until?: string; className?: string }) {
  const start = at ?? planned
  const fixed = task.fixedStart ? (start && task.fixedStart === start ? 'fixed start' : `fixed ${task.fixedStart}`) : null
  const hours = task.window ? `open till ${task.window.closesAt}` : task.hoursUnknown ? 'hours not known' : null
  const length = until ? `until ${until}` : !planned && task.durationMin > 0 ? duration(task.durationMin) : null
  const priority = at ? null : task.priority === 1 ? 'must do' : task.priority === 3 ? 'if there is time' : null
  const parts = (until ? [length, fixed, hours] : [fixed, hours, length, priority]).filter((p): p is string => !!p)
  if (!parts.length) return null
  // Each fact keeps its words together: a narrow column breaks the line only after a comma.
  const text = parts.map(unbroken).join(', ')
  const Icon = fixed ? Pin : hours ? Clock : null
  return (
    <span className={`flex items-start gap-1.5 t-small text-ink-2 tnum ${className}`}>
      {/* One line tall, so the icon sits on the first line at any text size. */}
      {Icon && (
        <span className="flex h-[1lh] shrink-0 items-center">
          <Icon size={14} strokeWidth={2} aria-hidden="true" className="text-muted" />
        </span>
      )}
      <span className="min-w-0">{text.charAt(0).toUpperCase() + text.slice(1)}</span>
    </span>
  )
}

// The same facts as tags, where a screen still lists them one by one (the task sheet, Describe your day's drafts).

export function FixedTag({ at }: { at: string }) {
  return (
    <Tag tone="ink" icon={tagIcon(Pin)}>
      Fixed {at}
    </Tag>
  )
}

export function HoursTag({ closesAt }: { closesAt: string }) {
  return (
    <Tag tone="green-outline" icon={tagIcon(Clock)}>
      Open till {closesAt}
    </Tag>
  )
}

export function HoursUnknownTag() {
  return (
    <Tag tone="grey-outline" icon={tagIcon(CircleQuestionMark)}>
      Hours not known
    </Tag>
  )
}

/** A meeting with notes kept from it. */
export function NotesTag() {
  return (
    <Tag tone="green-outline" icon={tagIcon(NotebookText)}>
      Notes
    </Tag>
  )
}

export function DurationTag({ min }: { min: number }) {
  return <Tag tone="grey-outline">{duration(min)}</Tag>
}

/** Must do and If there is time; "Should do" (the default) only where every priority is spelled out. */
export function PriorityTag({ priority, always = false }: { priority: number; always?: boolean }) {
  if (priority === 1) return <Tag tone="grey-outline">Must do</Tag>
  if (priority === 3) return <Tag tone="sunken">If there is time</Tag>
  return always ? <Tag tone="grey-outline">Should do</Tag> : null
}

export function RouteCheckTag({ verified }: { verified: boolean }) {
  return verified ? (
    <Tag tone="green" icon={tagIcon(ShieldCheck)}>
      <T k="Verified" />
    </Tag>
  ) : (
    <Tag tone="grey-outline" icon={tagIcon(ShieldQuestionMark)}>
      <T k="Unverified" />
    </Tag>
  )
}

export function RoughTag() {
  return (
    <Tag tone="grey-outline" icon={tagIcon(Ruler)}>
      Rough estimate
    </Tag>
  )
}
