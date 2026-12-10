import { ArrowLeftRight, Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMe } from '@/api/queries'
import { BackButton, useBack } from '@/components/BackButton'
import { Orb } from '@/components/translate/Orb'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import { useDocumentTitle } from '@/lib/hooks'
import { setState, useStore } from '@/lib/store'
import { IDLE, PROBLEMS, stateLine, type Snapshot, type Translator } from '@/lib/translate/conversation'
import { choose, language, LANGUAGES, loadPair, savePair, swap, type Pair, type Side } from '@/lib/translate/languages'
import { NO_TURNS, tidy, type Turn, type Turns } from '@/lib/translate/turns'
import { keepAwake, openTranslator } from '@/lib/translate/web'
import { PushedScreen } from './LegDetail'

// The translator: two people, two languages, one phone between them. Each speaks in turn and hears the other in
// their own language, in a natural voice; the captions keep both. One green button starts and stops it.

const running = (s: Snapshot) => s.activity !== 'idle' && s.activity !== 'error'

function LanguagePicker({ side, pair, label, onChange }: { side: Side; pair: Pair; label: string; onChange: (code: string) => void }) {
  const chosen = language(pair[side])
  const id = `translate-${side}`
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="block t-caption text-muted">
        {label}
      </label>
      {/* The native picker, invisible over a box that shows the language in English and in its own script. */}
      <div className="relative mt-1 rounded-control border border-muted bg-surface focus-within:outline focus-within:outline-3 focus-within:outline-focus [@media(hover:hover)]:hover:bg-sunken">
        <div aria-hidden="true" className="px-3 py-2">
          <span className="block break-words t-title text-ink">{chosen.name}</span>
          <span className="block truncate t-small text-muted" lang={chosen.code} dir={chosen.rtl ? 'rtl' : undefined}>
            {chosen.native}
          </span>
        </div>
        <select id={id} value={chosen.code} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0">
          <optgroup label="Indian languages">
            {LANGUAGES.filter((l) => l.group === 'india').map((l) => (
              <option key={l.code} value={l.code}>
                {l.native === l.name ? l.name : `${l.name} (${l.native})`}
              </option>
            ))}
          </optgroup>
          <optgroup label="Other languages">
            {LANGUAGES.filter((l) => l.group === 'world').map((l) => (
              <option key={l.code} value={l.code}>
                {`${l.name} (${l.native})`}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
    </div>
  )
}

function Caption({ turn }: { turn: Turn }) {
  const from = language(turn.langs.said)
  const to = language(turn.langs.heard)
  const said = tidy(turn.said)
  const heard = tidy(turn.heard)
  return (
    <li className={`border-l-[3px] py-1 pl-4 ${turn.from === 'a' ? 'border-green' : 'border-blue'}`}>
      <p className="t-caption text-muted">
        {from.name} to {to.name}
      </p>
      {said && (
        <p className="mt-1 t-body text-ink-2" lang={from.code} dir={from.rtl ? 'rtl' : undefined}>
          {said}
        </p>
      )}
      <p className={`mt-1 t-title ${heard ? 'text-ink' : 'text-muted'}`} lang={heard ? to.code : undefined} dir={heard && to.rtl ? 'rtl' : undefined}>
        {heard || '…'}
      </p>
    </li>
  )
}

function Captions({ turns, onClear }: { turns: Turns; onClear: () => void }) {
  const end = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const latest = turns.list.at(-1)
  const size = latest ? latest.said.length + latest.heard.length : 0
  // The newest words stay in view, unless the traveller has scrolled up to read something older.
  useEffect(() => {
    const box = list.current
    if (!box || !latest) return
    const scroller = box.scrollHeight > box.clientHeight ? box : document.scrollingElement
    if (!scroller) return
    const near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240
    if (near) end.current?.scrollIntoView({ block: 'nearest' })
  }, [latest?.id, size, latest])
  return (
    <section aria-labelledby="translate-captions" className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 id="translate-captions" className="t-title text-ink">
          Conversation
        </h2>
        {turns.list.length > 0 && (
          <Button variant="tertiary" size="md" onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
      <div ref={list} className="mt-3 min-h-0 flex-1 lg:overflow-y-auto lg:pr-2">
        {turns.list.length ? (
          <ol className="flex flex-col gap-5" aria-live="polite" aria-relevant="additions">
            {turns.list.map((t) => (
              <Caption key={t.id} turn={t} />
            ))}
          </ol>
        ) : (
          <p className="t-small text-muted">What each of you says, and its translation, shows here.</p>
        )}
        <div ref={end} />
      </div>
    </section>
  )
}

export default function Translate() {
  useDocumentTitle('Translator')
  const back = useBack('/')
  const me = useMe()
  const switchedOn = me.data?.features?.translate
  const [pair, setPair] = useState<Pair>(loadPair)
  const [snap, setSnap] = useState<Snapshot>(IDLE)
  const [turns, setTurns] = useState<Turns>(NO_TURNS)
  const [talkingPair, setTalkingPair] = useState<Pair>(pair)
  const translator = useRef<Translator | null>(null)
  const turnsNow = useRef(turns)
  turnsNow.current = turns
  const wake = useRef<() => void>(() => {})

  const begin = (next: Pair) => {
    translator.current?.stop()
    wake.current()
    const t = openTranslator(next, turnsNow.current, {
      change: (s) => {
        if (translator.current !== t) return
        setSnap(s)
        if (!running(s)) wake.current()
      },
      turns: (list) => translator.current === t && setTurns(list),
    })
    translator.current = t
    setTalkingPair(next)
    void t.start()
    void keepAwake().then((release) => {
      if (translator.current === t) wake.current = release
      else release()
    })
  }

  const end = () => {
    translator.current?.stop()
    translator.current = null
    wake.current()
    setSnap(IDLE)
  }

  const change = (next: Pair) => {
    setPair(next)
    savePair(next)
    // Swapping keeps the same two languages: the conversation goes on. A new language starts it again.
    const same = (p: Pair) => [p.a, p.b].sort().join()
    if (running(snap) && same(next) !== same(talkingPair)) begin(next)
  }

  // Languages asked for from outside (Rico, told "from Hindi to Bengali"): taken as a pick in the pickers would be,
  // a conversation under way starting again in them.
  const asked = useStore((s) => s.translatorAsk)
  const changeNow = useRef(change)
  changeNow.current = change
  useEffect(() => {
    if (!asked) return
    changeNow.current(asked.pair)
    setState({ translatorAsk: null })
  }, [asked])

  useEffect(() => {
    const online = () => translator.current?.online()
    const offline = () => translator.current?.offline()
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      // Leaving the screen ends the conversation: the microphone goes off.
      translator.current?.stop()
      translator.current = null
      wake.current()
    }
  }, [])

  const on = running(snap)
  const a = language(pair.a).name
  const b = language(pair.b).name
  const hint =
    snap.activity === 'error' && snap.problem
      ? PROBLEMS[snap.problem]
      : snap.connection === 'offline' && on
        ? 'You’re offline. Translation carries on when you’re back.'
        : snap.connection === 'reconnecting' && on
          ? 'The connection dropped. Picking up where you were…'
          : snap.activity === 'starting'
            ? 'Allow the microphone if your browser asks.'
            : snap.activity === 'speaking'
              ? 'Speak over it to interrupt.'
              : snap.activity === 'listening'
                ? snap.talking
                  ? 'Pause when you’ve finished.'
                  : `Speak ${a} or ${b}.`
                : snap.activity === 'idle'
                  ? `Speak ${a} or ${b} in turn. Each of you hears the other in your own language.`
                  : ''
  const off = switchedOn === false

  const orb = (
    // Where Rico sets the orb down when he brings the translator in (RicoHandover).
    <div data-orb-home="" className="mx-auto aspect-square w-[min(80vw,320px)] lg:w-[360px]">
      <Orb
        activity={snap.activity}
        connection={snap.connection}
        hearing={snap.hearing}
        speaking={snap.speaking}
        shown={pair}
        sides={on ? talkingPair : pair}
        level={() => translator.current?.level() ?? 0}
      />
    </div>
  )

  const status = (
    <div className="mt-2 text-center">
      <p role="status" className="t-display-2 text-ink">
        {stateLine(snap, talkingPair)}
      </p>
      {off ? (
        <p className="mx-auto mt-2 max-w-[44ch] t-body text-ink-2">Live translation isn’t switched on for this server. It needs the AI helper and a Gemini key.</p>
      ) : (
        hint && (
          <p role={snap.activity === 'error' ? 'alert' : undefined} className={`mx-auto mt-2 max-w-[44ch] t-body ${snap.activity === 'error' ? 'text-red-ink' : 'text-ink-2'}`}>
            {hint}
          </p>
        )
      )}
    </div>
  )

  const button = (
    <Button
      full
      disabled={off}
      icon={on ? <Square size={20} strokeWidth={1.75} aria-hidden="true" /> : <Mic size={20} strokeWidth={1.75} aria-hidden="true" />}
      onClick={() => (on ? end() : begin(pair))}
    >
      {on ? 'Stop' : snap.activity === 'error' ? 'Try again' : 'Start'}
    </Button>
  )

  return (
    <PushedScreen wide>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
        <div className="flex flex-col">
          <header className="flex items-center gap-2">
            <BackButton onClick={back} />
            <h1 tabIndex={-1} className="t-display-1 text-ink">
              Translator
            </h1>
          </header>
          <div className="mt-5 flex items-end gap-2">
            <LanguagePicker side="a" pair={pair} label="You speak" onChange={(code) => change(choose(pair, 'a', code))} />
            <IconButton label="Swap languages" onClick={() => change(swap(pair))} className="mb-1 border border-line">
              <ArrowLeftRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </IconButton>
            <LanguagePicker side="b" pair={pair} label="They speak" onChange={(code) => change(choose(pair, 'b', code))} />
          </div>
          <div className="mt-6">{orb}</div>
          {status}
          <div className="mx-auto mt-6 hidden w-full max-w-sm lg:block">{button}</div>
        </div>
        <div className="mt-10 lg:sticky lg:top-24 lg:mt-0 lg:flex lg:h-[calc(100dvh-10rem)] lg:flex-col">
          <Captions
            turns={turns}
            onClear={() => {
              translator.current?.clearTurns()
              setTurns(NO_TURNS)
            }}
          />
        </div>
      </div>
      {/* On a phone the one button stays in reach at the bottom. */}
      <div data-bottom-bar="" className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-5 py-2 lg:hidden">
        <div className="mx-auto max-w-[560px]">{button}</div>
      </div>
      <div aria-hidden="true" className="h-24 lg:hidden" />
    </PushedScreen>
  )
}
