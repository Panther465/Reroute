import { Ban, ChevronRight, Clock, Hourglass, Navigation, TriangleAlert, type LucideIcon } from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { Fragment, useId, type ReactNode } from 'react'
import { MODE_META, ModeIcon } from '@/components/icons'
import { FixedTag, HoursTag, HoursUnknownTag, NotesTag, RoughTag, RouteCheckTag, Tag } from '@/components/ui/Tag'
import { duration, hhmm, rupees, spokenDuration, unbroken } from '@/lib/format'
import { T, useTl } from '@/lib/i18n'
import { setRooAnchor } from '@/lib/rooAnchor'
import { StopIcon, stopIcon } from '@/lib/stopIcon'
import type { Change } from '@/lib/store'
import { samePlace, type DayView, type LegView, type StopView, type TomorrowItem } from '@/lib/timeline'
import type { Mode, Segment } from '@/lib/types'
import { EASE_FALL, EASE_IN_OUT, EASE_OUT } from '@/lib/motion'
import { ModeChain } from './ModeChain'

const COLS = 'grid grid-cols-[3.5rem_2.5rem_minmax(0,1fr)] gap-x-3'

function segClass(mode: Mode) {
  const tone = MODE_META[mode].tone
  if (tone === 'walk') return 'rr-walk'
  return tone === 'blue' ? 'bg-blue' : tone === 'green' ? 'bg-green' : 'bg-ink'
}
function dashClass(mode: Mode) {
  const tone = MODE_META[mode].tone
  return `rr-dashed ${tone === 'blue' ? 'text-blue' : tone === 'green' ? 'text-green' : 'text-ink'}`
}

/**
 * A leg's line. Each way of travelling is drawn in its colour, as long as it lasts; what's already been travelled
 * (`travelled`, a fraction of the leg) is a thin grey line, so the day reads as done above and ahead below.
 */
function Segments({ segments, dashed, travelled = 0 }: { segments: Segment[]; dashed?: boolean; travelled?: number }) {
  const total = segments.reduce((n, x) => n + x.minutes, 0) || 1
  const cut = Math.min(1, Math.max(0, travelled)) * total
  let at = 0
  const ahead = segments
    .map((x) => {
      const start = at
      at += x.minutes
      return { mode: x.mode, minutes: Math.max(0, at - Math.max(start, cut)) }
    })
    .filter((x) => x.minutes > 0)
  return (
    <div className="absolute inset-y-0 left-1/2 flex w-1.5 -translate-x-1/2 flex-col items-center">
      {cut > 0 && <div style={{ flexGrow: cut }} className="min-h-2 w-1 bg-line-strong" />}
      {ahead.map((x, i) => (
        <div key={i} style={{ flexGrow: x.minutes }} className={`${dashed ? dashClass(x.mode) : segClass(x.mode)} min-h-2 w-1.5`} />
      ))}
    </div>
  )
}

/** The badge's look for a way of travelling: the same colour (or dots, for walking) as its stretch of the line. */
function pillTone(mode: Mode) {
  const tone = MODE_META[mode].tone
  if (tone === 'walk') return 'border-2 border-dotted border-ink text-ink'
  return tone === 'blue' ? 'bg-blue text-on-blue' : tone === 'green' ? 'bg-green text-on-green' : 'bg-ink text-on-ink'
}

/** Each way of travelling on a leg, in order, named beside the line in the line's own colour: no legend needed. */
function SegmentPills({ segments }: { segments: Segment[] }) {
  // Back-to-back stretches the same way are one.
  const merged = segments.reduce<Segment[]>((out, x) => {
    const last = out[out.length - 1]
    if (last && last.mode === x.mode) out[out.length - 1] = { ...last, minutes: last.minutes + x.minutes }
    else out.push({ ...x })
    return out
  }, [])
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
      {merged.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight size={14} strokeWidth={2} className="shrink-0 text-muted" />}
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2.5 t-small font-bold text-ink">
            <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${pillTone(x.mode)}`}>
              <ModeIcon mode={x.mode} size={14} />
            </span>
            {MODE_META[x.mode].label}
            <span className="font-normal text-ink-2 tnum">{unbroken(duration(x.minutes))}</span>
          </span>
        </Fragment>
      ))}
    </span>
  )
}

/** A leg's line, with the reroute redraw (section 9: 160–360 ms fade/dash, 300–900 ms draw). */
function LegLine({ leg, old, change, reduce, travelled = 0 }: { leg: LegView; old?: LegView; change: Change | null; reduce: boolean; travelled?: number }) {
  const changed = !!change && change.changedLegs.includes(leg.seq) && change.kind !== 'checkin'
  if (!changed || reduce) return <Segments segments={leg.segments} travelled={travelled} />
  if (change.kind === 'undo') {
    return (
      <motion.div key={change.token} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
        <Segments segments={leg.segments} travelled={travelled} />
      </motion.div>
    )
  }
  return (
    <Fragment key={change.token}>
      {old && (
        <>
          <motion.div className="absolute inset-0" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 0.16, duration: 0.2 }}>
            <Segments segments={old.segments} />
          </motion.div>
          <motion.div className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: [0, 0.3, 0.3, 0] }} transition={{ duration: 1.1, times: [0.145, 0.33, 0.85, 1] }}>
            <Segments segments={old.segments} dashed />
          </motion.div>
        </>
      )}
      <motion.div className="absolute inset-0 origin-top" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.3, duration: 0.6, ease: EASE_OUT }}>
        <Segments segments={leg.segments} travelled={travelled} />
      </motion.div>
    </Fragment>
  )
}

/**
 * Where the traveller is on the leg they're riding: a mode-coloured marker at the fraction of the
 * trip that has passed. It moves only when the clock moves (transform only, no loop).
 */
function ProgressMarker({ leg, clock, reduce }: { leg: LegView; clock: number; reduce: boolean }) {
  const span = Math.max(1, leg.arriveMin - leg.leaveMin)
  const f = Math.min(1, Math.max(0, (clock - leg.leaveMin) / span))
  let acc = 0
  const total = leg.segments.reduce((n, x) => n + x.minutes, 0) || 1
  const mode = leg.segments.find((x) => (acc += x.minutes) / total >= f)?.mode ?? leg.segments[leg.segments.length - 1].mode
  const ring = MODE_META[mode].tone === 'blue' ? 'border-blue text-blue' : MODE_META[mode].tone === 'green' ? 'border-green text-green' : 'border-ink text-ink'
  return (
    <>
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20"
        initial={false}
        animate={{ y: `${f * 100}%` }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 120, damping: 24 }}
      >
        <motion.span
          className={`absolute left-1/2 top-0 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-surface ${ring}`}
          initial={reduce ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.24, ease: EASE_OUT }}
        >
          <ModeIcon mode={mode} size={14} />
        </motion.span>
      </motion.div>
      <span className="sr-only">
        On the way, arriving around {leg.arriveAt}
      </span>
    </>
  )
}

/** A timetable time. Flips like a split-flap board when it changes (180 ms per stop, 60 ms apart). */
function FlipTime({ value, flipIndex, change, reduce, className = 't-time' }: { value: number; flipIndex: number; change: Change | null; reduce: boolean; className?: string }) {
  const text = hhmm(value)
  const changed = flipIndex >= 0 && !!change && change.kind !== 'checkin'
  const flip = changed && change.kind === 'reroute' && !reduce
  return (
    <span className={`relative inline-block tnum ${className}`} style={{ perspective: 300 }}>
      <span key={changed ? `hl-${change.token}` : 'plain'} className={`relative inline-block rounded-[6px] px-1 -mx-1 ${changed && change.kind === 'reroute' ? 'rr-changed' : ''}`}>
        {changed && change.kind === 'reroute' && <span aria-hidden="true" className="rr-changed-bg absolute inset-0 -z-0 rounded-[6px] bg-yellow opacity-0" />}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={text}
            className="relative inline-block"
            style={{ transformOrigin: '50% 50%', backfaceVisibility: 'hidden' }}
            initial={flip ? { rotateX: -90 } : changed && !reduce ? { opacity: 0 } : false}
            animate={{ rotateX: 0, opacity: 1, transition: { duration: flip ? 0.09 : 0.2, ease: EASE_OUT } }}
            exit={
              flip
                ? { rotateX: 90, transition: { delay: 0.7 + flipIndex * 0.06, duration: 0.09, ease: EASE_FALL } }
                : { opacity: 0, transition: { duration: reduce ? 0 : 0.15 } }
            }
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </span>
    </span>
  )
}

/** A stop's badge: its icon in a ring. Green with a tick once done, yellow where the traveller is. */
function Station({ status, icon: Icon, pulse, justDone, reduce, hollow, delay, reveal }: { status: StopView['status']; icon: LucideIcon; pulse?: boolean; justDone?: boolean; reduce: boolean; hollow?: boolean; delay: number; reveal: boolean }) {
  const ring = hollow
    ? 'border-dashed border-line-strong bg-ground'
    : status === 'now'
      ? 'border-yellow bg-surface ring-4 ring-yellow/25'
      : status === 'done'
        ? 'border-green bg-green-tint'
        : 'border-line-strong bg-surface'
  return (
    <motion.span
      className="relative z-10 flex size-10 items-center justify-center"
      initial={reveal && !reduce ? { scale: 0.9, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ delay, duration: 0.24, ease: EASE_OUT }}
    >
      {pulse && !reduce && (
        // Tests skip looping animations when waiting for a settled screen.
        <span aria-hidden="true" data-looping="" className="rr-now-pulse absolute inset-0 rounded-full bg-yellow" />
      )}
      <motion.span
        key={status}
        className={`relative flex size-10 items-center justify-center rounded-full border-[3px] ${ring}`}
        initial={justDone && !reduce ? { scale: 0.9 } : false}
        animate={{ scale: 1 }}
        transition={{ duration: 0.16, ease: EASE_OUT }}
      >
        <Icon size={18} strokeWidth={1.75} aria-hidden="true" className={status === 'done' && !hollow ? 'text-green-ink' : status === 'now' ? 'text-ink' : 'text-ink-2'} />
        {status === 'done' && !hollow && (
          <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full border-2 border-ground bg-green">
            <svg viewBox="0 0 10 10" className="size-2.5 text-on-green" aria-hidden="true">
              <motion.path
                d="M2 5.2l2 2 4-4.4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={justDone && !reduce ? { pathLength: 0 } : false}
                animate={{ pathLength: 1 }}
                transition={{ delay: 0.08, duration: 0.2, ease: EASE_OUT }}
              />
            </svg>
          </span>
        )}
      </motion.span>
    </motion.span>
  )
}

function stopTags(stop: { task?: StopView['task'] }) {
  const t = stop.task
  const tags: ReactNode[] = []
  if (t?.fixedStart) tags.push(<FixedTag key="fx" at={t.fixedStart} />)
  if (t?.window) tags.push(<HoursTag key="w" closesAt={t.window.closesAt} />)
  if (t?.hoursUnknown) tags.push(<HoursUnknownTag key="h" />)
  if (t?.notes) tags.push(<NotesTag key="n" />)
  return tags
}

function stopSpoken(stop: StopView, now: number) {
  const parts = [hhmm(stop.time), stop.title, stop.area]
  if (stop.task?.fixedStart) parts.push('fixed time')
  if (stop.task?.window) parts.push(`open till ${stop.task.window.closesAt}`)
  if (stop.task?.notes) parts.push('notes kept')
  if (stop.problem === 'closed') parts.push('closes before you can finish')
  if (stop.problem === 'late') parts.push('at risk: you may miss the fixed time')
  parts.push(stop.status === 'now' ? `now, ${hhmm(now)}` : stop.status === 'done' ? 'done' : '')
  return parts.filter(Boolean).join(', ')
}

export function legSpoken(leg: LegView) {
  const parts = [leg.label, spokenDuration(leg.travelMin), leg.fareInr ? `${leg.fareInr} rupees` : 'free']
  if (leg.raasta) parts.push(leg.raasta.status === 'verified' ? 'verified Raasta route' : 'unverified Raasta route')
  if (leg.rough) parts.push('a rough estimate from the distance')
  if (leg.status === 'done') parts.push('done')
  else parts.push(`leave ${leg.leaveBy}`)
  return parts.join(', ')
}

/** Above and below a stop: time spent at a place, not travel, so a thin neutral line. Travel colour stays on the
 *  legs, so the day doesn't read as one long coloured line. */
function Connector({ segments, at }: { segments?: Segment[]; at: 'top' | 'bottom' }) {
  if (!segments?.length) return null
  return <span aria-hidden="true" className={`absolute left-1/2 w-1 -translate-x-1/2 bg-line-strong ${at === 'top' ? 'top-0 h-3' : 'bottom-0 top-3'}`} />
}

export function NowBar({ clock }: { clock: number }) {
  return (
    <motion.div layoutId="now-bar" transition={{ layout: { duration: 0.4, ease: EASE_IN_OUT } }} className="relative my-3 flex h-6 items-center" aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-yellow" />
      <span className="relative inline-flex h-7 items-center gap-1 rounded-full bg-yellow px-3 t-caption text-on-yellow tnum shadow-sm">
        <T k="Now" /> {hhmm(clock)}
      </span>
    </motion.div>
  )
}

/** A leg is a row between two stops, not a card (UI brief 6.3): it tints on hover and press, and a
 * selected leg (desktop, shown on the map) gets the 2 px green outline. */
function LegButton({ readOnly, done, label, onClick, selected, children }: { readOnly?: boolean; done: boolean; label: string; onClick: () => void; selected: boolean; children: ReactNode }) {
  const pad = done ? 'py-1' : 'py-2'
  if (readOnly) {
    return (
      <div className={`-mx-2 px-2 ${pad}`}>
        <span className="sr-only">{label}</span>
        <span aria-hidden="true">{children}</span>
      </div>
    )
  }
  const look = selected ? 'bg-surface ring-2 ring-green' : '[@media(hover:hover)]:hover:bg-surface active:bg-sunken'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      className={`-mx-2 block w-[calc(100%+1rem)] rounded-control px-2 lg:mr-0 lg:w-[calc(100%+0.5rem)] ${pad} text-left transition-colors duration-[var(--dur-quick)] ${look}`}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{children}</span>
    </button>
  )
}

interface TimelineProps {
  view: DayView
  clock: number
  change: Change | null
  reveal: boolean
  onLeg: (leg: LegView) => void
  onStop: (stop: StopView) => void
  selectedSeq?: number | null
  readOnly?: boolean
  tomorrowLabel: string
  /** The stop the traveller said they left ("I've left"), before the clock gets there. */
  departedFrom?: string | null
  /** Shown under a leg's card, such as its mini map. */
  legExtra?: (leg: LegView) => ReactNode
  /** Shown under a task, today or tomorrow, such as its train ticket. */
  taskExtra?: (taskId: string) => ReactNode
}

export function Timeline({ view, clock, change, reveal, onLeg, onStop, selectedSeq, readOnly, tomorrowLabel, departedFrom, legExtra, taskExtra }: TimelineProps) {
  const reduce = !!useReducedMotion()
  const listLabel = useTl()('Today')
  const listLabelId = useId()
  const { stops, legs } = view
  const legTo = new Map(legs.map((l) => [l.toId, l]))
  const legFrom = new Map(legs.map((l) => [l.fromId, l]))
  const oldByTo = new Map((change?.before.legs ?? []).map((l) => [l.toId, l]))
  const changedOrder = stops.filter((s) => change?.changedStops.includes(s.id)).map((s) => s.id)
  const beforeStatus = new Map((change?.before.stops ?? []).map((s) => [s.id, s.status]))
  const nextLeave = view.nextLeg ? view.nextLeg.leaveMin : null
  // The leg the traveller is riding now: into the "now" station, between its leave and arrive times.
  const nowStop = stops[view.nowIndex]
  const riding = legs.find((l) => l.toId === nowStop?.id && clock >= l.leaveMin && clock < l.arriveMin) ?? null
  const pulseNow = nextLeave !== null && clock >= nextLeave - 10 && clock < nextLeave
  const layoutT = { layout: { duration: change?.kind === 'undo' ? 0.4 : 0.5, ease: EASE_IN_OUT } }
  const tomorrow = view.tomorrow

  return (
    <LayoutGroup>
      <div className="relative">
        {reveal && !reduce && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-[calc(3.5rem+0.75rem)] z-[5] w-10 origin-bottom bg-ground"
            initial={{ scaleY: 1 }}
            animate={{ scaleY: 0 }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
          />
        )}
        {/* Labelled by a hidden span so a Hindi label carries lang="hi" without marking the stops as Hindi. */}
        <span id={listLabelId} hidden lang={listLabel.lang}>
          {listLabel.text}
        </span>
        <ol aria-labelledby={listLabelId} className="relative">
          {stops.map((stop, i) => {
            const inLeg = legTo.get(stop.id)
            const outLeg = legFrom.get(stop.id)
            const tags = stopTags(stop)
            const interactive = stop.kind === 'task' && !readOnly
            const finished = stop.status === 'done' || stop.task?.state === 'done'
            const here = stop.status === 'now' && riding?.toId !== stop.id && departedFrom !== stop.id
            const content = (
              <>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`t-title transition-colors duration-[var(--dur-quick)] ${finished ? 'text-ink-2' : 'text-ink'}`}>{stop.title}</span>
                  {finished && stop.kind === 'task' && <Tag tone="green">Done</Tag>}
                  {here && <Tag tone="yellow">You're here</Tag>}
                  {stop.status === 'now' && riding?.toId === stop.id && <Tag tone="yellow">On the way</Tag>}
                  {departedFrom === stop.id && <Tag tone="sunken">You’ve left</Tag>}
                </span>
                <span className="mt-0.5 block t-small text-muted">{stop.area}</span>
                {stop.kind === 'task' && stop.task!.durationMin > 0 && !finished && (
                  <span className="mt-0.5 block t-small text-ink-2 tnum">
                    {hhmm(stop.time)} to {hhmm(stop.end)}, {duration(stop.task!.durationMin)}
                  </span>
                )}
                {stop.kind === 'start' && <span className="mt-0.5 block t-small text-muted">Where the day starts</span>}
                {stop.kind === 'end' && <span className="mt-0.5 block t-small text-muted">Back for the night</span>}
                {(tags.length > 0 || stop.problem) && !finished && (
                  <span className="mt-2 flex flex-wrap gap-2">
                    {tags}
                    {stop.problem === 'late' && (
                      <Tag tone="red" icon={<TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />}>
                        Late for the fixed time
                      </Tag>
                    )}
                    {stop.problem === 'closed' && (
                      <Tag tone="red" icon={<Ban size={14} strokeWidth={1.75} aria-hidden="true" />}>
                        Closes before you finish
                      </Tag>
                    )}
                  </span>
                )}
              </>
            )
            return (
              <Fragment key={stop.id}>
                <motion.li layout="position" layoutId={stop.kind === 'task' ? `stop-${stop.id}` : undefined} transition={layoutT} className={`${COLS} relative`}>
                  <div className={`col-start-1 row-start-1 pt-2 ${finished ? 'text-muted' : 'text-ink'}`}>
                    <FlipTime value={stop.time} flipIndex={changedOrder.indexOf(stop.id)} change={change} reduce={reduce} />
                  </div>
                  <div className={`relative col-start-2 row-start-1 flex justify-center ${stop.status === 'now' ? 'row-span-2' : ''}`}>
                    <Connector segments={inLeg?.segments} at="top" />
                    <Connector segments={outLeg?.segments} at="bottom" />
                    <Station
                      icon={stopIcon(stop.title, stop.kind)}
                      status={stop.status}
                      pulse={stop.status === 'now' && pulseNow}
                      justDone={change?.kind === 'checkin' && stop.status === 'done' && beforeStatus.get(stop.id) !== 'done'}
                      reduce={reduce}
                      delay={i * 0.04 + 0.05}
                      reveal={reveal}
                    />
                  </div>
                  <div className="col-start-3 row-start-1 pb-5 pt-1">
                    {interactive ? (
                      <button type="button" onClick={() => onStop(stop)} className="-mx-2 -mt-1 block w-[calc(100%+1rem)] rounded-control px-2 py-1 text-left [@media(hover:hover)]:hover:bg-surface">
                        <span className="sr-only">{stopSpoken(stop, clock)}</span>
                        <span aria-hidden="true">{content}</span>
                      </button>
                    ) : (
                      <div className="-mt-1 py-1">
                        <span className="sr-only">{stopSpoken(stop, clock)}</span>
                        <span aria-hidden="true">{content}</span>
                      </div>
                    )}
                    {stop.kind === 'task' && taskExtra?.(stop.id)}
                  </div>
                  {stop.status === 'now' && (
                    <div className="relative z-10 col-start-1 col-end-4 row-start-2 -mt-2 mb-1">
                      <NowBar clock={clock} />
                      <span className="sr-only">Now {hhmm(clock)}</span>
                      {/* Roo rides here, on the Now line, and moves with it through the day. */}
                      {!readOnly && <span ref={setRooAnchor} className="absolute -top-3 right-0" />}
                    </div>
                  )}
                </motion.li>
                {outLeg && samePlace(outLeg) && (
                  // The next stop is at the same place: nothing to travel, so no line and nothing to open.
                  <motion.li layout="position" transition={layoutT} className={`${COLS} relative`}>
                    <div />
                    <div className="min-h-8" />
                    <p className="pb-4 pt-1 t-small text-muted">Same place, no travel</p>
                  </motion.li>
                )}
                {outLeg && !samePlace(outLeg) && (
                  <motion.li layout="position" transition={layoutT} className={`${COLS} relative`}>
                    <div />
                    <div className={`relative ${outLeg.status === 'done' ? 'min-h-14' : 'min-h-28'}`}>
                      <LegLine
                        leg={outLeg}
                        old={oldByTo.get(outLeg.toId)}
                        change={change}
                        reduce={reduce}
                        travelled={outLeg.status === 'done' ? 1 : riding?.seq === outLeg.seq ? (clock - outLeg.leaveMin) / Math.max(1, outLeg.arriveMin - outLeg.leaveMin) : 0}
                      />
                      {riding?.seq === outLeg.seq && <ProgressMarker leg={outLeg} clock={clock} reduce={reduce} />}
                    </div>
                    <div className="py-2 pb-5">
                      <LegButton readOnly={readOnly} done={outLeg.status === 'done'} label={legSpoken(outLeg)} onClick={() => onLeg(outLeg)} selected={selectedSeq === outLeg.seq}>
                        {outLeg.status === 'done' ? (
                          <span className="flex items-center gap-2">
                            <ModeChain segments={outLeg.segments} size={16} muted />
                            <span className="t-small font-bold text-muted">{outLeg.label}</span>
                          </span>
                        ) : (
                          <SegmentPills segments={outLeg.segments} />
                        )}
                        {outLeg.status === 'done' ? (
                          <span className="mt-0.5 block t-small text-muted tnum">
                            Travelled, {outLeg.estimate ? 'about ' : ''}
                            {unbroken(duration(outLeg.travelMin))}, {outLeg.fareInr ? rupees(outLeg.fareInr) : 'free'}
                          </span>
                        ) : (
                          <>
                            <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 t-small text-ink-2 tnum">
                              <span className="inline-flex items-center gap-1.5 font-bold text-ink">
                                <Navigation size={14} strokeWidth={2} className="shrink-0" />
                                Leave {outLeg.leaveBy}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <Clock size={14} strokeWidth={2} className="shrink-0 text-muted" />
                                {outLeg.estimate ? 'About ' : ''}
                                {unbroken(duration(outLeg.travelMin))}, {outLeg.fareInr ? rupees(outLeg.fareInr) : 'free'}
                              </span>
                            </span>
                            {outLeg.waitMin >= 10 && (
                              <span className="mt-1 flex items-center gap-1.5 t-small text-muted tnum">
                                <Hourglass size={14} strokeWidth={2} className="shrink-0" />
                                Arrive {outLeg.arriveAt}, {unbroken(duration(outLeg.waitMin))} early
                              </span>
                            )}
                          </>
                        )}
                        {(outLeg.rough || outLeg.raasta) && outLeg.status !== 'done' && (
                          <span className="mt-2 flex flex-wrap gap-2">
                            {outLeg.rough && <RoughTag />}
                            {outLeg.raasta && <RouteCheckTag verified={outLeg.raasta.status === 'verified'} />}
                          </span>
                        )}
                      </LegButton>
                      {legExtra?.(outLeg)}
                    </div>
                  </motion.li>
                )}
              </Fragment>
            )
          })}
        </ol>
        {tomorrow.length > 0 && (
          <motion.section layout="position" transition={layoutT} className="mt-6 border-t border-dashed border-line-strong pt-5" aria-label={`Tomorrow, ${tomorrowLabel}`}>
            <h3 className="t-title text-ink">Tomorrow, {tomorrowLabel}</h3>
            <p className="mb-4 t-small text-muted">Reroute plans these in the morning, from where you are then.</p>
            <ol>
              {tomorrow.map((item) => (
                <TomorrowRow key={item.id} item={item} change={change} reduce={reduce} layoutT={layoutT} extra={taskExtra?.(item.id)} />
              ))}
            </ol>
          </motion.section>
        )}
      </div>
    </LayoutGroup>
  )
}

function TomorrowRow({ item, change, reduce, layoutT, extra }: { item: TomorrowItem; change: Change | null; reduce: boolean; layoutT: object; extra?: ReactNode }) {
  const justMoved = !!change && change.kind === 'reroute' && change.movedTasks.includes(item.id) && !reduce
  return (
    <motion.li
      layoutId={item.moved ? `stop-${item.id}` : undefined}
      layout="position"
      transition={layoutT}
      className={`${COLS} relative`}
      initial={justMoved ? { scale: 1.02 } : false}
      animate={{ scale: 1 }}
    >
      {justMoved && (
        <motion.span aria-hidden="true" className="pointer-events-none absolute -inset-x-2 -inset-y-1 rounded-card bg-surface shadow-[var(--shadow-toast)]" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 0.45, duration: 0.3 }} />
      )}
      <div className="relative pt-2 t-time text-ink-2 tnum">{hhmm(item.time)}</div>
      <div className="relative flex justify-center">
        <span className="flex size-10 items-center justify-center rounded-full border-[3px] border-dashed border-line-strong text-ink-2" aria-hidden="true">
          <StopIcon title={item.title} size={18} />
        </span>
      </div>
      <div className="relative pb-5 pt-1">
        <span className="block t-title text-ink">{item.title}</span>
        <span className="block t-small text-muted">{item.area}</span>
        {extra}
        <span className="mt-2 flex flex-wrap gap-2">
          {item.moved ? <Tag tone="grey-outline">Moved from today</Tag> : item.task.fixedStart ? <FixedTag at={item.task.fixedStart} /> : null}
        </span>
      </div>
    </motion.li>
  )
}
