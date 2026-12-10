import * as Tooltip from '@radix-ui/react-tooltip'
import { CalendarClock, CircleUserRound, ListChecks, ReceiptIndianRupee } from 'lucide-react'
import { motion, MotionConfig, useReducedMotion } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useMatches } from 'react-router'
import { AutoRickshaw, RouteMark } from '@/components/icons'
import { ThemeToggle } from '@/components/ThemeToggle'
import { TodaySkeleton } from '@/components/TodaySkeleton'
import { TranslateLink } from '@/components/translate/TranslateLink'
import { Toaster } from '@/components/ui/Toaster'
import { useCurrentTripId, useMe, useTrip } from '@/api/queries'
import { flushQueue } from '@/lib/actions'
import { useIsDesktop, useMediaQuery, useOnline, useTripClock } from '@/lib/hooks'
import { canNotify, useLive } from '@/lib/live'
import { syncPush } from '@/lib/push'
import { unlockAudioOnFirstTouch } from '@/lib/alerts'
import { useDayAlerts } from '@/lib/dayAlerts'
import { useDebriefOffer } from '@/lib/debriefOffer'
import { useMeetingWatch, type Meeting } from '@/lib/meeting'
import { resumeTracking } from '@/lib/location'
import { useSessionStatus } from '@/lib/session'
import { T } from '@/lib/i18n'
import { getState, setState, useAnnouncement, useStore } from '@/lib/store'
import { LateContext } from '@/lib/late'
import { connectAllOnce } from '@/lib/partners'
import { hasRico, MeetingDebrief, RicoHandover, RicoPal, RicoVoice, Roo, RooAvatar, RooChat } from '@/lib/rico'
import { localMinutes } from '@/lib/timeline'

// Loaded the first time they're needed, so the shell stays small (Rico's pieces too: lib/rico.tsx).
const RunningLateSheet = lazy(() => import('@/screens/RunningLateSheet').then((m) => ({ default: m.RunningLateSheet })))
const DemoPanel = lazy(() => import('@/components/DemoPanel').then((m) => ({ default: m.DemoPanel })))

const TABS = [
  { to: '/', label: 'Today', Icon: CalendarClock, end: true },
  { to: '/plan', label: 'Plan', Icon: ListChecks, end: false },
  { to: '/expenses', label: 'Expenses', Icon: ReceiptIndianRupee, end: false },
  { to: '/raasta', label: 'Raasta', Icon: AutoRickshaw, end: false },
  { to: '/me', label: 'Me', Icon: CircleUserRound, end: false },
] as const

export function Announcer() {
  const text = useAnnouncement()
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {text}
    </div>
  )
}

/**
 * After moving to another screen (not on the first load), put focus on the new screen's h1 so screen
 * readers start there. Lazy screens and loading states may draw the heading a moment later.
 */
function useFocusHeadingOnNavigate(pathname: string) {
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    let tries = 0
    let id = 0
    const find = () => {
      const h1 = document.querySelector<HTMLElement>('#main h1')
      if (h1) {
        if (!h1.hasAttribute('tabindex')) h1.tabIndex = -1
        h1.focus({ preventScroll: true })
      } else if (++tries < 40) id = window.setTimeout(find, 50)
    }
    id = window.setTimeout(find, 0)
    return () => clearTimeout(id)
  }, [pathname])
}

function TabBar() {
  return (
    // data-bottom-bar: what floats over the page (Rico's words) stays clear of it.
    <nav aria-label="Main" data-bottom-bar="" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface">
      <ul className="mx-auto grid h-16 max-w-[560px] grid-cols-5">
        {TABS.map(({ to, label, Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `relative flex h-16 flex-col items-center justify-center gap-0.5 t-caption transition-colors duration-[var(--dur-quick)] ${isActive ? 'text-green' : 'text-muted'}`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span aria-hidden="true" className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-green" />}
                  <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    <T k={label} />
                  </span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function TopBar({ demo }: { demo?: ReactNode }) {
  return (
    <header data-top-bar="" className="sticky top-0 z-30 border-b border-line bg-surface">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:flex focus:min-h-12 focus:items-center focus:rounded-control focus:bg-surface focus:px-4 focus:t-title focus:text-ink focus:shadow-[var(--shadow-toast)]"
      >
        <T k="Skip to content" />
      </a>
      {/* A laptop at 1024 px fits the five tabs, the demo clock and Ask Rico only with tighter spacing and Simulate and
          Ask Rico as icons; roomier, with their words, from 1280. */}
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-6 xl:gap-8 xl:px-8">
        <NavLink to="/" className="flex min-h-12 items-center gap-2 rounded-control" aria-label="Reroute, Today">
          <RouteMark size={28} />
          <span className="font-display text-[length:calc(1.5rem*var(--grow-display))] font-extrabold leading-none tracking-[-0.01em] text-ink [font-stretch:75%]">Reroute</span>
        </NavLink>
        <nav aria-label="Main">
          <ul className="flex gap-1">
            {TABS.map(({ to, label, Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `relative flex h-16 items-center gap-2 whitespace-nowrap px-3 t-title transition-colors xl:px-4 duration-[var(--dur-quick)] [@media(hover:hover)]:hover:bg-sunken ${isActive ? 'text-green' : 'text-ink-2'}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
                      <T k={label} />
                      {isActive && <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-green" />}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {demo}
        <div className={`flex items-center gap-2 ${demo ? '' : 'ml-auto'}`}>
          <TranslateLink className="text-ink-2" />
          <ThemeToggle />
          {hasRico && <AskRoo />}
        </div>
      </div>
    </header>
  )
}

/** On a desktop, Roo is a click away from every screen. Below 1280 px his face alone, with the words in a tooltip. */
function AskRoo() {
  const open = useStore((s) => s.rooChat)
  const reduce = !!useReducedMotion()
  const roomy = useMediaQuery('(min-width: 1280px)')
  const button = (
    <button
      type="button"
      onClick={() => setState({ rooChat: !getState().rooChat })}
      aria-expanded={open}
      aria-haspopup="dialog"
      className={`flex size-12 shrink-0 items-center justify-center whitespace-nowrap rounded-full border t-title transition-colors duration-[var(--dur-quick)] xl:size-auto xl:min-h-12 xl:justify-start xl:gap-2 xl:pl-1.5 xl:pr-4 ${open ? 'border-green bg-green-tint text-ink' : 'border-line text-ink [@media(hover:hover)]:hover:bg-sunken'}`}
    >
      <span className="flex size-9 items-end justify-center" aria-hidden="true">
        <RooAvatar mood="happy" size={30} reduce={reduce} quiet />
      </span>
      <span className="sr-only xl:not-sr-only">Ask Rico</span>
    </button>
  )
  if (roomy) return button
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={4} className="z-[80] rounded-tag bg-ink px-2 py-1 t-caption text-on-ink">
          Ask Rico
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export default function AppShell() {
  const session = useSessionStatus()
  const desktop = useIsDesktop()
  const matches = useMatches()
  const location = useLocation()
  const online = useOnline()
  const me = useMe(session === 'signedIn')
  const current = useCurrentTripId()
  const trip = useTrip(current.tripId)
  const demoEnabled = useStore((s) => s.demo.enabled)
  const [late, setLate] = useState<{ open: boolean; delay: number | null; mode: 'late' | 'options' }>({ open: false, delay: null, mode: 'late' })
  // The sheet stays mounted after it first opens, so it can animate closed.
  const [lateLoaded, setLateLoaded] = useState(false)
  // The chat with Roo loads the first time it opens, and stays mounted to animate closed.
  const chatOpen = useStore((s) => s.rooChat)
  const [chatLoaded, setChatLoaded] = useState(false)
  useEffect(() => {
    if (chatOpen) setChatLoaded(true)
  }, [chatOpen])
  // Rico full screen, talking out loud: loaded the first time he's called.
  const voiceOpen = useStore((s) => s.ricoVoice)
  const handover = useStore((s) => s.ricoHandover)
  const [voiceLoaded, setVoiceLoaded] = useState(false)
  const meLoaded = !!me.data
  const voiceChat = me.data?.features?.voiceChat === true
  useEffect(() => {
    if (!voiceOpen || !meLoaded) return
    // A server without Rico's voice (no Gemini key, or from before it): "Hey Rico" opens the chat instead.
    if (voiceChat) setVoiceLoaded(true)
    else setState({ ricoVoice: null, rooChat: true })
  }, [voiceOpen, voiceChat, meLoaded])
  // The guide reads through Rico's agent: on a server without it, Rico takes his guide glasses off.
  const agentOn = me.data?.features?.agent === true
  useEffect(() => {
    if (meLoaded && !agentOn && getState().ricoGuide) setState({ ricoGuide: false })
  }, [meLoaded, agentOn])
  const serverNow = trip.data ? localMinutes(trip.data.now, trip.data.day, trip.data.utcOffset) : null
  const clock = useTripClock(serverNow, trip.dataUpdatedAt, trip.data?.clockSimulated ?? false)
  useFocusHeadingOnNavigate(location.pathname)

  // The demo account always gets the Simulate panel, and every (simulated) booking partner connected.
  useEffect(() => {
    if (me.data?.isDemo && !getState().demo.enabled) setState((s) => ({ demo: { ...s.demo, enabled: true } }))
    if (me.data?.isDemo) connectAllOnce()
  }, [me.data?.isDemo])

  useLive(current.tripId, session === 'signedIn' && online)
  useDayAlerts(trip.data, clock)
  // In a meeting the app keeps quiet; just out of one, Today and Rico ask how it went.
  useMeetingWatch(trip.data, clock)
  useDebriefOffer(location.pathname === '/', voiceChat)
  const debriefOpen = useStore((s) => s.debriefOpen)
  // The sheet keeps its meeting while it animates closed.
  const [debriefShown, setDebriefShown] = useState<Meeting | null>(null)
  useEffect(() => {
    if (debriefOpen) setDebriefShown(debriefOpen)
  }, [debriefOpen])
  // "I've left" belongs to the moment it was said: a reset (the trip clock going back) or a new day clears it.
  const started = useStore((s) => s.started)
  useEffect(() => {
    const t = trip.data
    // Judge only against a trip fetched since the app opened: the copy saved on the phone may be older.
    if (!started || !t || clock == null || started.tripId !== t.tripId || !trip.isFetchedAfterMount) return
    // A marker saved before it recorded its time can't be checked, so it goes too.
    if (started.at == null || (started.day && started.day !== t.day) || clock < started.at - 1) setState({ started: null })
  }, [started, trip.data, trip.isFetchedAfterMount, clock])
  useEffect(() => {
    unlockAudioOnFirstTouch()
    void resumeTracking()
  }, [])

  // Check-ins saved offline go out as soon as the phone is back.
  useEffect(() => {
    if (online && session === 'signedIn') void flushQueue(current.tripId)
  }, [online, session, current.tripId])

  // In the Android app, leave-by alerts also come as pushes while they're on and this server sends them
  // (lib/push.ts): the phone is registered each time the app opens, which also hands the server a token Firebase
  // has since replaced, and again when the signal is back if that failed. Signed out: native/boot.ts.
  // Rico walks along the bottom of every screen but Today: room for him under the last thing on the page.
  const ricoRoams = useStore((s) => s.ricoRoams)
  const leaveAlerts = useStore((s) => s.leaveAlerts)
  const pushOffered = useMe().data?.features?.push
  useEffect(() => {
    // Wait for the server to say whether it sends pushes, so a phone registered last time isn't taken off meanwhile.
    if (session === 'signedIn' && pushOffered !== undefined) void syncPush(leaveAlerts && canNotify() && pushOffered).catch(() => {})
  }, [session, leaveAlerts, online, pushOffered])

  if (session === 'loading') {
    // Today's outline only where Today will appear: a reload of Me or Raasta mustn't flash Today first.
    return <div className="min-h-dvh bg-ground text-ink">{location.pathname === '/' && <TodaySkeleton />}</div>
  }
  // Signed out (or the session ran out): back to Sign in, which returns here afterwards.
  if (session === 'signedOut') return <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />
  // An account with no trip yet meets Roo, who sets the first one up (the demo account always has its own).
  if (location.pathname === '/' && me.data && !me.data.isDemo && !current.isPending && !current.isError && current.tripId === null) return <Navigate to="/welcome" replace />
  const pushed = matches.some((m) => (m.handle as { pushed?: boolean } | undefined)?.pushed)
  const ricoRoom = ricoRoams && location.pathname !== '/'
  const group = location.pathname.split('/')[1] ?? ''
  const openLate = (delay: number | null = null, mode: 'late' | 'options' = 'late') => {
    setLateLoaded(true)
    setLate({ open: true, delay, mode })
  }
  // Not known (null) until the profile loads: a moderator opening /moderator directly isn't sent away before then.
  const moderator = me.data ? me.data.role === 'moderator' || me.data.role === 'admin' : me.isError ? false : null
  const demoBar = demoEnabled && trip.data && (
    <Suspense fallback={null}>
      <DemoPanel trip={trip.data} onLate={openLate} inTopBar={desktop} />
    </Suspense>
  )

  return (
    <LateContext.Provider value={openLate}>
      {/* Reduced motion and tooltips are set up here, inside the app, so Sign in loads neither library. */}
      <MotionConfig reducedMotion="user">
        <Tooltip.Provider delayDuration={400}>
          <div className="min-h-dvh bg-ground text-ink">
            {desktop && <TopBar demo={demoBar} />}
            {!desktop && demoBar}
            <motion.main
              id="main"
              tabIndex={-1}
              key={group}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.16 }}
              className={
                desktop
                  ? ''
                  : pushed
                    ? ricoRoom
                      ? 'pb-[calc(84px+env(safe-area-inset-bottom))]'
                      : 'pb-8'
                    : ricoRoom
                      ? 'pb-[calc(144px+env(safe-area-inset-bottom))]'
                      : 'pb-[calc(64px+env(safe-area-inset-bottom))]'
              }
            >
              <Outlet context={{ moderator }} />
            </motion.main>
            {!desktop && !pushed && <TabBar />}
            {lateLoaded && (
              <Suspense fallback={null}>
                <RunningLateSheet
                  trip={trip.data}
                  clock={clock}
                  open={late.open}
                  initialDelay={late.delay}
                  mode={late.mode}
                  onOpenChange={(open) => {
                    setLate((l) => ({ ...l, open }))
                    if (!open) setState({ pendingDelay: null })
                  }}
                />
              </Suspense>
            )}
            {/* Rico rides Today's Now line; on the other screens he's out and about along the bottom (and on Today too
                when he comes to say something). The translator is two people talking: he stays out of it, off its
                Start button and away from its microphone. */}
            {location.pathname !== '/translate' && (
              <Suspense fallback={null}>
                <RicoPal onToday={location.pathname === '/'} bottom={desktop ? '16px' : pushed ? 'calc(12px + env(safe-area-inset-bottom))' : 'calc(72px + env(safe-area-inset-bottom))'} />
              </Suspense>
            )}
            {location.pathname === '/' && (
              <Suspense fallback={null}>
                <Roo trip={trip.data ?? undefined} clock={clock ?? null} />
              </Suspense>
            )}
            {chatLoaded && (
              <Suspense fallback={null}>
                <RooChat trip={trip.data ?? undefined} clock={clock ?? null} />
              </Suspense>
            )}
            {voiceLoaded && (
              <Suspense fallback={null}>
                <RicoVoice
                  trip={trip.data ?? undefined}
                  clock={clock ?? null}
                  // Shrunk to his bar, Rico sits above the tab bar, or at the bottom of a screen without one.
                  bottom={desktop ? '16px' : pushed ? 'calc(8px + env(safe-area-inset-bottom))' : 'calc(72px + env(safe-area-inset-bottom))'}
                />
              </Suspense>
            )}
            {debriefShown && trip.data && debriefShown.tripId === trip.data.tripId && (
              <Suspense fallback={null}>
                <MeetingDebrief
                  trip={trip.data}
                  clock={clock ?? null}
                  meeting={debriefShown}
                  open={!!debriefOpen}
                  onOpenChange={(open: boolean) => !open && setState({ debriefOpen: null })}
                />
              </Suspense>
            )}
            {handover !== null && (
              <Suspense fallback={null}>
                <RicoHandover key={handover} />
              </Suspense>
            )}
            <Toaster tripId={current.tripId} />
            <Announcer />
            <ScrollRestoration />
          </div>
        </Tooltip.Provider>
      </MotionConfig>
    </LateContext.Provider>
  )
}
