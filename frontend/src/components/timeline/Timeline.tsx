import { Ban, Hourglass, Navigation, TriangleAlert, type LucideIcon } from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { Fragment, useId, type ReactNode } from 'react'
import { MODE_META, ModeIcon } from '@/components/icons'
import { NotesTag, RoughTag, RouteCheckTag, Tag, TaskFacts } from '@/components/ui/Tag'
import { duration, hhmm, rupees, spokenDuration, unbroken } from '@/lib/format'
import { T, useTl } from '@/lib/i18n'
import { setRooAnchor } from '@/lib/rooAnchor'
import { StopIcon, stopIcon } from '@/lib/stopIcon'
import type { Change } from '@/lib/store'
import { samePlace, type DayView, type LegView, type StopView, type TomorrowItem } from '@/lib/timeline'
import { timelineFocus, type FocusKind } from '@/lib/timelineFocus'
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

/** How a stop's badge looks: done (quiet, with a tick), now (yellow, where the traveller is), next (a yellow ring,
 *  where they're going) or later (plain). */
type Look = 'done' | 'now' | 'next' | 'later'

/** A stop's badge: its icon in a ring. Quiet with a green tick once done; the stop that matters now is a size larger,
 *  filled yellow when the traveller is there and ringed in yellow when they're on the way to it. */
function Station({ look, icon: Icon, pulse, justDone, reduce, delay, reveal }: { look: Look; icon: LucideIcon; pulse?: boolean; justDone?: boolean; reduce: boolean; delay: number; reveal: boolean }) {
  const big = look === 'now' || look === 'next'
  const ring = look === 'now' ? 'border-yellow bg-yellow' : look === 'next' ? 'border-yellow bg-surface' : look === 'done' ? 'border-line-strong bg-ground' : 'border-line-strong bg-surface'
  const size = big ? 'size-12' : 'size-10'
  return (
    <motion.span
      className={`relative z-10 flex items-center justify-center ${size}`}
      initial={reveal && !reduce ? { scale: 0.9, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ delay, duration: 0.24, ease: EASE_OUT }}
    >
      {pulse && !reduce && (
        // Tests skip looping animations when waiting for a settled screen.
        <span aria-hidden="true" data-looping="" className="rr-now-pulse absolute inset-0 rounded-full bg-yellow" />
      )}
      <motion.span
        key={look}
        className={`relative flex items-center justify-center rounded-full border-[3px] ${size} ${ring}`}
        initial={justDone && !reduce ? { scale: 0.9 } : false}
        animate={{ scale: 1 }}
        transition={{ duration: 0.16, ease: EASE_OUT }}
      >
        <Icon size={big ? 22 : 18} strokeWidth={big ? 2 : 1.75} aria-hidden="true" className={look === 'done' ? 'text-muted' : look === 'now' ? 'text-on-yellow' : look === 'next' ? 'text-ink' : 'text-ink-2'} />
        {look === 'done' && (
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

/** Said for the stop that matters now, in place of its yellow block and pill. */
type Focus = { kind: FocusKind; onWay: boolean } | null

function stopSpoken(stop: StopView, now: number, focus: Focus, finished: boolean) {
  const parts = [hhmm(stop.time), stop.title, stop.area]
  if (stop.kind === 'task' && stop.task!.durationMin > 0 && !finished) parts.push(`until ${hhmm(stop.end)}`)
  if (stop.task?.fixedStart) parts.push('fixed time')
  if (stop.task?.window) parts.push(`open till ${stop.task.window.closesAt}`)
  if (stop.task?.notes) parts.push('notes kept')
  if (stop.problem === 'closed') parts.push('closes before you can finish')
  if (stop.problem === 'late') parts.push('at risk: you may miss the fixed time')
  if (focus?.kind === 'now') parts.push(`you’re here, now ${hhmm(now)}`)
  if (focus?.kind === 'next') parts.push(focus.onWay ? 'next stop, you’re on the way' : 'next stop')
  if (finished) parts.push('done')
  return parts.filter(Boolean).join(', ')
}

export function legSpoken(leg: LegView, onWay = false) {
  const parts = [leg.label, spokenDuration(leg.travelMin), leg.fareInr ? `${leg.fareInr} rupees` : 'free']
  if (leg.raasta) parts.push(leg.raasta.status === 'verified' ? 'verified Raasta route' : 'unverified Raasta route')
  if (leg.rough) parts.push('a rough estimate from the distance')
  if (onWay) parts.push(`on the way, arrive ${leg.arriveAt}`)
  else if (leg.status === 'done') parts.push('done')
  else parts.push(`leave ${leg.leaveBy}`)
  return parts.join(', ')
}

/** Above and below a stop: time spent at a place, not travel, so a thin neutral line. Travel colour stays on the
 *  legs, so the day doesn't read as one long coloured line. */
function Connector({ segments, at }: { segments?: Segment[]; at: 'top' | 'bottom' | 'through' }) {
  if (!segments?.length) return null
  const place = at === 'top' ? 'top-0 h-3' : at === 'bottom' ? 'bottom-0 top-3' : 'inset-y-0'
  return <span aria-hidden="true" className={`absolute left-1/2 w-1 -translate-x-1/2 bg-line-strong ${place}`} />
}

/**
 * The stop that matters now, raised: a white block with a yellow edge behind its row, the one bold thing on the
 * timeline. It glides to the next stop when the day moves on (with reduced motion it's there at once).
 */
function FocusBlock() {
  return (
    <motion.span
      layoutId="timeline-focus"
      aria-hidden="true"
      transition={{ layout: { duration: 0.4, ease: EASE_IN_OUT } }}
      className="pointer-events-none absolute -inset-x-3 -top-2 bottom-2 rounded-card bg-surface shadow-[var(--shadow-raised)] ring-2 ring-yellow"
    />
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
  /** Gets the "you are here" block, for Today to bring it into view when it opens. */
  focusRef?: (el: HTMLElement | null) => void
}

export function Timeline({ view, clock, change, reveal, onLeg, onStop, selectedSeq, readOnly, tomorrowLabel, departedFrom, legExtra, taskExtra, focusRef }: TimelineProps) {
  const reduce = !!useReducedMotion()
  const listLabel = useTl()('Today')
  const listLabelId = useId()
  const { stops, legs } = view
  const legTo = new Map(legs.map((l) => [l.toId, l]))
  const legFrom = new Map(legs.map((l) => [l.fromId, l]))
  const oldByTo = new Map((change?.before.legs ?? []).map((l) => [l.toId, l]))
  const changedOrder = stops.filter((s) => change?.changedStops.includes(s.id)).map((s) => s.id)
  const beforeStatus = new Map((change?.before.stops ?? []).map((s) => [s.id, s.status]))
  // The one stop that matters now (lib/timelineFocus.ts), and the leg being travelled to it.
  const focus = timelineFocus(view, clock)
  const riding = focus?.riding ?? null
  const focusInto = focus ? legTo.get(stops[focus.index].id) : undefined
  // On the way: the clock is inside the leg, or the traveller said "I've left" before it.
  const onWay = !!focusInto && focus?.kind === 'next' && (riding?.seq === focusInto.seq || (departedFrom === focusInto.fromId && focusInto.status !== 'done'))
  const nextLeave = view.nextLeg ? view.nextLeg.leaveMin : null
  // The last 10 minutes before leaving for the next stop: its badge pulses.
  const pulseNext = focus?.kind === 'next' && !onWay && nextLeave !== null && clock >= nextLeave - 10 && clock < nextLeave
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
            const interactive = stop.kind === 'task' && !readOnly
            const finished = stop.status === 'done' || stop.task?.state === 'done'
            const isFocus = focus?.index === i
            const spokenFocus: Focus = isFocus ? { kind: focus.kind, onWay } : null
            const look: Look = isFocus ? focus.kind : finished ? 'done' : 'later'
            // The row's columns: under the block's "Now" line when this is the stop that matters now.
            const row = isFocus ? 'row-start-2' : 'row-start-1'
            const content = (
              <>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span
                    className={`t-title transition-colors duration-[var(--dur-quick)] ${finished ? 'text-muted' : 'text-ink'} ${isFocus ? 'text-[calc(1.25rem*var(--grow-title))] leading-[calc(1.625rem*var(--grow-title))]' : ''}`}
                  >
                    {stop.title}
                  </span>
                  {finished && stop.kind === 'task' && <Tag tone="green">Done</Tag>}
                </span>
                <span className="mt-0.5 block t-small text-muted">{stop.area}</span>
                {stop.kind === 'task' && !finished && (
                  <TaskFacts task={stop.task!} at={hhmm(stop.time)} until={stop.task!.durationMin > 0 ? hhmm(stop.end) : undefined} className="mt-0.5" />
                )}
                {stop.kind === 'start' && <span className="mt-0.5 block t-small text-muted">Where the day starts</span>}
                {stop.kind === 'end' && <span className="mt-0.5 block t-small text-muted">Back for the night</span>}
                {(stop.task?.notes || stop.problem) && !finished && (
                  <span className="mt-2 flex flex-wrap gap-2">
                    {stop.task?.notes && <NotesTag />}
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
                <motion.li
                  ref={isFocus ? focusRef : undefined}
                  layout="position"
                  layoutId={stop.kind === 'task' ? `stop-${stop.id}` : undefined}
                  transition={layoutT}
                  data-focus={isFocus ? focus.kind : undefined}
                  className={`${COLS} relative`}
                >
                  {isFocus && <FocusBlock />}
                  {isFocus && (
                    // The block's first line: "Now 10:20", or "Next" and when; Rico stands at its end, on the stop
                    // that matters now, and moves with it through the day.
                    <>
                      <div className="relative col-start-2 row-start-1 flex justify-center">
                        <Connector segments={inLeg?.segments} at="through" />
                      </div>
                      <div className="relative col-start-3 row-start-1 flex min-h-12 flex-wrap items-center gap-x-2 gap-y-0.5 pr-13">
                        <span aria-hidden="true" className="inline-flex h-7 items-center rounded-full bg-yellow px-3 t-caption text-on-yellow tnum">
                          {focus.kind === 'now' ? (
                            <>
                              <T k="Now" />
                              &nbsp;{hhmm(clock)}
                            </>
                          ) : (
                            'Next'
                          )}
                        </span>
                        {focus.kind === 'next' && focusInto && !samePlace(focusInto) && (
                          <span aria-hidden="true" className="t-small text-ink-2 tnum">
                            {onWay ? `Arrive ${focusInto.arriveAt}` : `Leave at ${focusInto.leaveBy}`}
                          </span>
                        )}
                        {!readOnly && <span ref={setRooAnchor} className="absolute -right-1 top-1/2 -translate-y-1/2" />}
                      </div>
                    </>
                  )}
                  <div className={`relative col-start-1 ${row} ${isFocus ? 'pt-3' : 'pt-2'} ${finished ? 'text-muted' : 'text-ink'}`}>
                    <FlipTime value={stop.time} flipIndex={changedOrder.indexOf(stop.id)} change={change} reduce={reduce} />
                  </div>
                  <div className={`relative col-start-2 ${row} flex justify-center`}>
                    {!isFocus && <Connector segments={inLeg?.segments} at="top" />}
                    <Connector segments={outLeg?.segments} at="bottom" />
                    <Station
                      icon={stopIcon(stop.title, stop.kind)}
                      look={look}
                      pulse={isFocus && pulseNext}
                      justDone={change?.kind === 'checkin' && stop.status === 'done' && beforeStatus.get(stop.id) !== 'done'}
                      reduce={reduce}
                      delay={i * 0.04 + 0.05}
                      reveal={reveal}
                    />
                  </div>
                  <div className={`relative col-start-3 ${row} ${isFocus ? 'pb-7 pt-2' : 'pb-5 pt-1'}`}>
                    {interactive ? (
                      <button
                        type="button"
                        onClick={() => onStop(stop)}
                        className={`-mx-2 -mt-1 block w-[calc(100%+1rem)] rounded-control px-2 py-1 text-left ${isFocus ? '[@media(hover:hover)]:hover:bg-ground' : '[@media(hover:hover)]:hover:bg-surface'}`}
                      >
                        <span className="sr-only">{stopSpoken(stop, clock, spokenFocus, finished)}</span>
                        <span aria-hidden="true">{content}</span>
                      </button>
                    ) : (
                      <div className="-mt-1 py-1">
                        <span className="sr-only">{stopSpoken(stop, clock, spokenFocus, finished)}</span>
                        <span aria-hidden="true">{content}</span>
                      </div>
                    )}
                    {stop.kind === 'task' && taskExtra?.(stop.id)}
                  </div>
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
                  <LegRow
                    leg={outLeg}
                    old={oldByTo.get(outLeg.toId)}
                    change={change}
                    reduce={reduce}
                    clock={clock}
                    riding={riding?.seq === outLeg.seq}
                    onWay={onWay && focusInto?.seq === outLeg.seq}
                    readOnly={readOnly}
                    selected={selectedSeq === outLeg.seq}
                    onLeg={onLeg}
                    layoutT={layoutT}
                    extra={legExtra?.(outLeg)}
                  />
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

/**
 * The travel between two stops: a coloured line, then how (quiet), and when to leave (the one bold fact). Stops are
 * the timeline's names; a leg reads as the road between them. The leg being travelled says so ("On the way") and
 * shows how far along it is, rather than "Travelled".
 */
function LegRow({
  leg,
  old,
  change,
  reduce,
  clock,
  riding,
  onWay,
  readOnly,
  selected,
  onLeg,
  layoutT,
  extra,
}: {
  leg: LegView
  old?: LegView
  change: Change | null
  reduce: boolean
  clock: number
  riding: boolean
  onWay: boolean
  readOnly?: boolean
  selected: boolean
  onLeg: (leg: LegView) => void
  layoutT: object
  extra?: ReactNode
}) {
  const done = leg.status === 'done' && !riding
  const travelled = done ? 1 : riding ? (clock - leg.leaveMin) / Math.max(1, leg.arriveMin - leg.leaveMin) : 0
  const about = unbroken(`${leg.estimate ? 'about ' : ''}${duration(leg.travelMin)}`)
  const fare = leg.fareInr ? rupees(leg.fareInr) : 'free'
  return (
    <motion.li layout="position" transition={layoutT} className={`${COLS} relative`}>
      <div />
      <div className={`relative ${done ? 'min-h-14' : 'min-h-28'}`}>
        <LegLine leg={leg} old={old} change={change} reduce={reduce} travelled={travelled} />
        {riding && <ProgressMarker leg={leg} clock={clock} reduce={reduce} />}
      </div>
      <div className="py-2 pb-5">
        <LegButton readOnly={readOnly} done={done} label={legSpoken(leg, onWay)} onClick={() => onLeg(leg)} selected={selected}>
          {/* A leg in two lines (calm-ui.md 2.5): how, then when, how long and the fare. The minutes of each way of
              travelling are a tap away, in Leg detail. Icons flow with the words, so a narrow column wraps the words
              under them. */}
          <span className={`block t-small ${done ? 'text-muted' : 'text-ink-2'}`}>
            <ModeChain segments={leg.segments} size={done ? 16 : 18} muted={done} className="mr-1.5 align-middle" />
            {leg.label}
          </span>
          {done ? (
            <span className="mt-0.5 block t-small text-muted tnum">
              Travelled, {about}, {fare}
            </span>
          ) : onWay ? (
            <span className="mt-1 block t-small text-ink-2 tnum">
              <Navigation size={14} strokeWidth={2} aria-hidden="true" className="mr-1.5 inline-block align-middle text-ink" />
              <span className="font-bold text-ink">On the way</span>, {unbroken(`arrive ${leg.arriveAt}`)}, {fare}
            </span>
          ) : (
            <>
              {/* Each fact is kept whole, so a narrow column breaks the line only after a comma. */}
              <span className="mt-1 block t-small text-ink-2 tnum">
                <Navigation size={14} strokeWidth={2} aria-hidden="true" className="mr-1.5 inline-block align-middle text-ink" />
                <span className="font-bold text-ink">{unbroken(`Leave ${leg.leaveBy}`)}</span>, {about}, {fare}
              </span>
              {leg.waitMin >= 10 && (
                <span className="mt-0.5 block t-small text-muted tnum">
                  <Hourglass size={14} strokeWidth={2} aria-hidden="true" className="mr-1.5 inline-block align-middle" />
                  {unbroken(`Arrive ${leg.arriveAt}`)}, {unbroken(`${duration(leg.waitMin)} early`)}
                </span>
              )}
            </>
          )}
          {(leg.rough || leg.raasta) && !done && (
            <span className="mt-1.5 flex flex-wrap gap-2">
              {leg.rough && <RoughTag />}
              {leg.raasta && <RouteCheckTag verified={leg.raasta.status === 'verified'} />}
            </span>
          )}
        </LegButton>
        {extra}
      </div>
    </motion.li>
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
        <TaskFacts task={item.task} at={hhmm(item.time)} className="mt-0.5" />
        {extra}
        {item.moved && (
          <span className="mt-2 flex flex-wrap gap-2">
            <Tag tone="grey-outline">Moved from today</Tag>
          </span>
        )}
      </div>
    </motion.li>
  )
}
