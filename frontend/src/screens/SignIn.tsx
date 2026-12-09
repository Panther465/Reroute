import { ArrowUpRight, CircleCheck, TriangleAlert } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ApiError } from '@/api/client'
import { useAuthOptions } from '@/api/queries'
import { AuthCard } from '@/components/AuthCard'
import { RouteMark } from '@/components/icons'
import { RooAvatar } from '@/lib/rico'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/Button'
import { loadShell, loadToday } from '@/app/lazy'
import { useDocumentTitle } from '@/lib/hooks'
import { signInDemo, useSessionStatus } from '@/lib/session'
import { useResolvedTheme } from '@/lib/theme'

// The live demo (and the animation library) loads after the page is up; its box holds the space meanwhile.
const LandingDemo = lazy(() => import('@/components/LandingDemo').then((m) => ({ default: m.LandingDemo })))

const SOURCE = 'https://github.com/Panther465/Reroute'

/** A real screen of the app, in the theme the reader is using: its top, where the screen says what it is. */
function Screen({ name, alt }: { name: string; alt: string }) {
  const theme = useResolvedTheme()
  return (
    <div className="aspect-[390/470] w-full overflow-hidden rounded-card border border-line bg-surface">
      <img src={`/landing/${name}-${theme}.jpg`} alt={alt} width={390} height={844} loading="lazy" decoding="async" className="block h-auto w-full" />
    </div>
  )
}

/** One claim and its proof: the app's own screen, and what it does in a few lines. */
function Feature({ id, title, screen, children }: { id: string; title: string; screen: ReactNode; children: ReactNode }) {
  return (
    // On a phone, a small screen beside the words (smaller still on the narrowest, so the words keep a readable
    // line); from a tablet up, the screen above them.
    <article aria-labelledby={id} className="grid grid-cols-[5rem_1fr] items-start gap-3 min-[360px]:grid-cols-[6.5rem_1fr] min-[360px]:gap-4 md:flex md:flex-col md:gap-0">
      {screen}
      <div>
        <h3 id={id} className="t-display-2 text-ink max-md:text-[length:calc(1.125rem*var(--grow-title))] max-md:leading-[1.5rem] md:mt-5">
          {title}
        </h3>
        <p className="mt-1 t-body text-ink-2 max-md:text-[0.9375rem] max-md:leading-[1.375rem] md:mt-2">{children}</p>
      </div>
    </article>
  )
}

export default function SignIn() {
  const status = useSessionStatus()
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // The demo account exists only where the server switches it on (DEMO_LOGIN=true).
  const [demoAvailable, setDemoAvailable] = useState(true)
  const demoOn = useAuthOptions().data?.demoLogin === true && demoAvailable
  // Right after an account is made, Roo takes over: don't bounce to Today first.
  const [arriving, setArriving] = useState(false)
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  // Something that just happened, said on arrival: the account was deleted, say.
  const notice = (location.state as { notice?: string } | null)?.notice
  const reduce = !!useReducedMotion()
  useDocumentTitle('Running late? We’ll reroute your day')

  if (status === 'signedIn' && !arriving) return <Navigate to={from} replace />

  // Fetch the app while signing in, so the next screen opens straight after.
  const preload = () => {
    void loadShell().catch(() => undefined)
    void loadToday().catch(() => undefined)
  }
  // A new account meets Roo, who sets up the first trip with them.
  const signedIn = (how: 'created' | 'signedIn' | 'demo') => navigate(how === 'created' ? '/welcome' : from, { replace: true })

  const demoDay = async () => {
    setBusy(true)
    setError(undefined)
    preload()
    try {
      await signInDemo('traveller')
      navigate(from, { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setDemoAvailable(false)
      else setError(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't sign in. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const account = (
    <>
      <AuthCard
        onLoading={() => {
          setArriving(true)
          preload()
        }}
        onSignedIn={signedIn}
      />
      <p className="mt-3 max-w-[26rem] t-small text-muted">
        {demoOn ? 'The demo is a sample day in Bengaluru. ' : ''}Bookings and the wallet are simulated: nothing real is booked or charged.
      </p>
    </>
  )

  // The Android app opens on signing in, with Rico: the website's landing page (its demo, screens and links)
  // stays on the web.
  if (import.meta.env.MODE === 'android')
    return (
      <div className="flex min-h-dvh flex-col bg-ground text-ink">
        <header className="flex h-12 shrink-0 items-center justify-between px-5">
          <span className="flex items-center gap-2">
            <RouteMark size={28} />
            <span className="font-display text-[length:calc(1.5rem*var(--grow-display))] font-extrabold leading-none text-ink [font-stretch:75%]">Reroute</span>
          </span>
          <ThemeToggle />
        </header>
        {/* One phone screen, big text and all, with nothing to scroll: Rico waving beside his hello, then the form
            without a card round it. */}
        <main className="mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center px-5 pb-1">
          <div className="mb-2 flex items-center gap-3">
            <span className="shrink-0">
              <RooAvatar mood="wave" size={52} reduce={reduce} />
            </span>
            <h1 id="hero-h" tabIndex={-1} className="min-w-0 t-display-2 text-ink">
              Hi, I’m Rico!
            </h1>
          </div>
          {notice && (
            <p role="status" className="mb-2 flex items-start gap-2 rounded-card bg-green-tint px-3 py-2 t-small font-bold text-green-ink">
              <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              {notice}
            </p>
          )}
          <AuthCard
            compact
            onLoading={() => {
              setArriving(true)
              preload()
            }}
            onSignedIn={signedIn}
          />
          <p className="mt-2 text-center t-caption font-normal text-muted">Nothing real is booked or charged here.</p>
        </main>
      </div>
    )

  return (
    <div className="min-h-dvh bg-ground text-ink">
      <header className="mx-auto flex max-w-[1200px] items-center justify-between px-5 py-2 lg:px-8 lg:py-3">
        <span className="flex items-center gap-2">
          <RouteMark size={32} />
          <span className="font-display text-[length:calc(1.75rem*var(--grow-display))] font-extrabold leading-none text-ink [font-stretch:75%]">Reroute</span>
        </span>
        <span className="flex items-center gap-1">
          {/* A quiet link beside the theme: the page's one loud thing is the form. Not on the narrowest phones, where it
              can't fit beside the name: the footer links it too. */}
          <a href={SOURCE} className="hidden min-h-12 items-center gap-1 whitespace-nowrap rounded-control px-2 t-small text-ink-2 underline decoration-1 underline-offset-4 min-[360px]:inline-flex [@media(hover:hover)]:hover:text-ink">
            Source code
            <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
          </a>
          <ThemeToggle />
        </span>
      </header>

      <main className="mx-auto max-w-[1200px] px-5 lg:px-8">
        {/* On a phone the headline is a screen title (display-1) and the intro one sentence, so the form starts on the
            first screen even with big text; a desktop has the room for the big headline beside the form. */}
        <section aria-labelledby="hero-h" className="grid items-start gap-5 pb-12 pt-2 lg:grid-cols-[1fr_26rem] lg:gap-14 lg:pb-16 lg:pt-2">
          <div className="lg:pt-10">
            <h1 id="hero-h" tabIndex={-1} className="t-display-1 text-ink lg:max-w-[12ch] lg:text-[length:calc(4.5rem*var(--grow-display))] lg:leading-[4.5rem]">
              Running late? We’ll reroute your day.
            </h1>
            <p className="mt-2 max-w-[34rem] t-body text-ink-2 lg:hidden">Plans your day in a new city, and re-plans it when you run late.</p>
            <p className="mt-5 hidden max-w-[34rem] t-body text-ink-2 lg:block lg:text-[length:calc(1.1875rem*var(--grow-title))] lg:leading-8">
              Reroute plans a work day in a city you don’t know: the order, when to leave, how to get there and what it costs. When a meeting runs over, it re-plans the rest of the day.
            </p>
            {/* What it does, as plain lines under the intro: a hairline rule leads each, not a coloured dot. */}
            <ul className="mt-8 hidden max-w-[34rem] flex-col border-t border-line t-body text-ink-2 lg:flex">
              {['Plans the order, the times and the cheapest way there', 'Re-plans the rest of the day when you run late', 'Rico, a companion you can talk to, keeps you on time'].map((line) => (
                <li key={line} className="border-b border-line py-3">
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <div id="account" className="scroll-mt-6">
            {notice && (
              <p role="status" className="mb-3 flex max-w-[26rem] items-start gap-2 rounded-card bg-green-tint px-4 py-3 t-small font-bold text-green-ink">
                <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                {notice}
              </p>
            )}
            {account}
          </div>
        </section>

        <section aria-labelledby="live-h" className="grid items-center gap-8 border-t border-line py-12 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:py-16">
          <div>
            <h2 id="live-h" className="t-display-1 text-ink lg:text-[length:calc(2.5rem*var(--grow-display))] lg:leading-[2.75rem]">
              Run a meeting late, right here
            </h2>
            <p className="mt-4 max-w-[34rem] t-body text-ink-2 lg:text-[length:calc(1.0625rem*var(--grow-title))] lg:leading-7">
              This is the sample day as Reroute plans it. Make the meeting 15 minutes late and the later stops simply move. Make it 40 and something has to give: you choose between a cab and keeping it cheap.
            </p>
          </div>
          <Suspense fallback={<div className="aspect-[4/5] w-full rounded-card border border-line bg-surface" aria-hidden="true" />}>
            <LandingDemo />
          </Suspense>
        </section>

        <section aria-labelledby="features-h" className="border-t border-line py-12 lg:py-16">
          <h2 id="features-h" className="t-display-1 text-ink lg:text-[length:calc(2.5rem*var(--grow-display))] lg:leading-[2.75rem]">
            From the plan to the hotel door
          </h2>
          <div className="mt-6 grid gap-6 md:mt-8 md:grid-cols-3 md:gap-8">
            <Feature id="plan-h" title="Plan once, then just go" screen={<Screen name="today" alt="Today in Reroute: leave by 08:50 for the meeting in Whitefield, with the day's stops on a line" />}>
              Tell it your meetings, the bank that closes at four and where you’re staying. Reroute works out the order, when to leave and how to travel, then follows the day with you, from “Leave in 5 minutes” to “You’ve arrived”.
            </Feature>
            <Feature id="why-h" title="Every plan explains itself" screen={<Screen name="why" alt="Why this plan: your plan costs ₹1,320 less than cabs door to door; the day three ways, with fares and time travelling" />}>
              “Why this plan?” shows the day three ways, priced alike: your plan, cabs door to door, and no cabs. Every leg lists the ways Reroute weighed and what each would change.
            </Feature>
            <Feature id="raasta-h" title="Shared autos, checked by riders" screen={<Screen name="raasta" alt="A verified shared auto from Koramangala to Jayanagar: ₹30 a person, about every 10 minutes, last one around 21:30" />}>
              Raasta maps the shared autos and e-rickshaws that cross a city for a fraction of a cab. A route counts only once a moderator or two different riders confirm it.
            </Feature>
          </div>
        </section>

        <section aria-labelledby="built-h" className="border-t border-line py-12 lg:py-16">
          <h2 id="built-h" className="t-display-1 text-ink lg:text-[length:calc(2.5rem*var(--grow-display))] lg:leading-[2.75rem]">
            Built like a product
          </h2>
          <dl className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['An exact planner', 'It tries every order of up to eight tasks and every way to travel each leg, and keeps the cheapest day that keeps every fixed time and opening hour.'],
              ['It works offline', 'The plan stays on the phone. Check-ins made without signal wait with their keys and sync once you’re back, never twice.'],
              ['Your location stays yours', 'Live tracking runs on the phone. Family get a link to your stops and progress, never to where you are.'],
              ['About 400 automated tests', 'The planner, both APIs, the web app, and the full demo day in a real browser, with accessibility checks on every main screen.'],
            ].map(([term, text]) => (
              <div key={term}>
                <dt className="t-title text-ink">{term}</dt>
                <dd className="mt-1.5 t-body text-ink-2">{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="try-h" className="flex flex-col items-center border-t border-line py-12 text-center lg:py-16">
          <h2 id="try-h" className="t-display-1 text-ink lg:text-[length:calc(2.5rem*var(--grow-display))] lg:leading-[2.75rem]">
            {demoOn ? 'Try the demo day' : 'Ready when you are'}
          </h2>
          <p className="mt-3 max-w-[34rem] t-body text-ink-2">
            {demoOn
              ? 'A Wednesday in Bengaluru with a meeting, a bank and a university office. Run late on purpose and see what Reroute does.'
              : 'Make an account, and Rico sets up your first trip with you in about a minute.'}
          </p>
          <div className="mt-6 flex w-full max-w-[22rem] flex-col gap-2">
            {demoOn && (
              <Button full loading={busy} loadingLabel="Signing in…" onClick={() => void demoDay()}>
                Try the demo day
              </Button>
            )}
            <a
              href="#account"
              className={
                demoOn
                  ? 'inline-flex min-h-12 items-center justify-center rounded-control t-title text-ink underline decoration-2 underline-offset-4'
                  : 'inline-flex min-h-[52px] items-center justify-center rounded-control bg-green px-5 t-title text-on-green [@media(hover:hover)]:hover:bg-green-ink'
              }
            >
              {demoOn ? 'Or create your own account' : 'Create my account'}
            </a>
            {error && (
              <p role="alert" className="flex items-start gap-2 text-left t-small text-red-ink">
                <TriangleAlert size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                {error}
              </p>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-8 lg:flex-row lg:items-end lg:justify-between lg:px-8">
          <span className="flex items-center gap-3">
            <RouteMark size={32} />
            <span className="font-display text-[length:calc(1.75rem*var(--grow-display))] font-extrabold leading-none text-ink [font-stretch:75%]">Reroute</span>
          </span>
          <p className="max-w-[34rem] t-small text-muted lg:text-right">
            A work-trip planner for Indian cities. The demo uses sample places and travel times for Bengaluru; every time and fare is an estimate. <a href={SOURCE} className="font-bold text-ink-2 underline underline-offset-4">Source code</a>
          </p>
          <nav aria-label="Policies" className="flex gap-2">
            <Link to="/privacy" className="inline-flex min-h-12 items-center rounded-control px-2 t-small font-bold text-ink-2 underline underline-offset-4">
              Privacy policy
            </Link>
            <Link to="/terms" className="inline-flex min-h-12 items-center rounded-control px-2 t-small font-bold text-ink-2 underline underline-offset-4">
              Terms of use
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
