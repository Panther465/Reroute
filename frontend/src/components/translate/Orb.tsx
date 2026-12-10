import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { Activity, Connection } from '@/lib/translate/conversation'
import { language, other, type Language, type Pair, type Side } from '@/lib/translate/languages'
import { useResolvedTheme } from '@/lib/theme'
import { createOrbGl, type OrbLight, type Rgb } from './orbGl'

// The translator's orb: a sphere of glass with light alive inside it, drawn by the graphics card (orbGl.ts). The light
// flows like ink in water and swells with every sound in the room: the microphone while someone talks, the
// translation's voice while it speaks. Everything in it eases (the sound, the pace, the colour), so it never jumps. Each of the two languages has its colour (the first green, the second blue) and the orb takes the colour of
// the language it hears or speaks, so you can see whose turn it is. Its words are the languages, in their own
// scripts: the pair at rest, the one being heard, then the one being spoken, each gliding to its place. With reduced
// motion it holds still, and only its glow follows the sound.

export type OrbMood = Activity | 'waiting'

/** The orb's mood from the conversation: a dropped or offline connection waits, quietly. */
export function moodOf(activity: Activity, connection: Connection): OrbMood {
  if ((activity === 'listening' || activity === 'starting') && connection !== 'ok' && connection !== 'connecting') return 'waiting'
  return activity
}

export type Hue = 'green' | 'blue' | 'red' | 'grey'

/** Whose language is sounding: the one being heard while listening, the one it translates into while translating or
 *  speaking. Null when nobody's yet. */
export function soundingSide(activity: Activity, hearing: Side | null, speaking: Side | null): Side | null {
  if (activity === 'speaking') return speaking ? other(speaking) : null
  if (activity === 'translating') return hearing ? other(hearing) : null
  if (activity === 'listening') return hearing
  return null
}

/** The orb's colour: the sounding language's (the first green, the second blue), grey while it waits for the
 *  connection, red when something has stopped it, and green at rest. */
export function hueOf(mood: OrbMood, side: Side | null): Hue {
  if (mood === 'error') return 'red'
  if (mood === 'waiting') return 'grey'
  return side === 'b' ? 'blue' : 'green'
}

/** The words inside the orb. */
export type OrbWords =
  | { kind: 'pair'; first: Language; second: Language }
  | { kind: 'hearing'; lang: Language }
  | { kind: 'translating'; from: Language; to: Language }
  | { kind: 'speaking'; lang: Language }

/** What the orb says: the two languages at rest, the one it hears, the two while it translates, the one it speaks.
 *  `shown` is the pair as the pickers show it; `sides` the conversation's own (a swap mid-conversation keeps it). */
export function orbWords(activity: Activity, hearing: Side | null, speaking: Side | null, shown: Pair, sides: Pair): OrbWords | null {
  if (activity === 'error') return null
  if (activity === 'speaking' && speaking) return { kind: 'speaking', lang: language(sides[other(speaking)]) }
  if (activity === 'translating' && hearing) return { kind: 'translating', from: language(sides[hearing]), to: language(sides[other(hearing)]) }
  if (activity === 'listening' && hearing) return { kind: 'hearing', lang: language(sides[hearing]) }
  return { kind: 'pair', first: language(shown.a), second: language(shown.b) }
}

/** Loudness (RMS) to how much the orb moves (0 … 1): a quiet room barely stirs it, a voice at talking level fills it. */
export function loudnessToLift(level: number): number {
  return Math.max(0, Math.min(1, (Math.sqrt(Math.max(0, level)) - 0.035) * 3.4))
}

/** Each colour's glass: the depth inside, the body, the glow, and its brightest threads. */
const HUES: Record<Hue, { deep: Rgb; body: Rgb; glow: Rgb; line: Rgb }> = {
  green: { deep: [2, 24, 18], body: [8, 98, 68], glow: [44, 236, 158], line: [206, 255, 230] },
  blue: { deep: [3, 12, 40], body: [24, 74, 172], glow: [96, 170, 255], line: [222, 236, 255] },
  red: { deep: [32, 6, 8], body: [136, 30, 36], glow: [255, 104, 104], line: [255, 224, 224] },
  grey: { deep: [12, 20, 19], body: [54, 78, 72], glow: [140, 186, 172], line: [226, 240, 235] },
}

/** How lit each mood is (0 … 1). */
const ENERGY: Record<OrbMood, number> = { idle: 0.55, starting: 0.65, listening: 0.8, translating: 0.9, speaking: 1, waiting: 0.4, error: 0.45 }

/** How fast the light inside flows: an easy drift at rest, livelier with a voice, never a rush. */
export function flowOf(mood: OrbMood, lift: number): number {
  const calm: Record<OrbMood, number> = { idle: 0.1, starting: 0.16, listening: 0.12, translating: 0.16, speaking: 0.13, waiting: 0.06, error: 0.03 }
  return calm[mood] + (mood === 'listening' || mood === 'speaking' ? 0.22 * Math.max(0, Math.min(1, lift)) : 0)
}

/** How fast the sphere turns (radians a second): slowly always, steadily while it translates. */
export function turnOf(mood: OrbMood): number {
  if (mood === 'translating') return 0.45
  if (mood === 'starting') return 0.25
  if (mood === 'waiting' || mood === 'error') return 0.03
  return 0.1
}

/** `from` settling towards `to`, as a thing with weight does: by the same amount in the same time at any frame rate
 *  (`tau` seconds to go about two thirds of the way). */
export function ease(from: number, to: number, dt: number, tau: number): number {
  return from + (to - from) * (1 - Math.exp(-Math.max(0, dt) / tau))
}

type Paint = { deep: [number, number, number]; body: [number, number, number]; glow: [number, number, number]; line: [number, number, number] }
const rgba = (c: Rgb, alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`

/** The glass and its light. Where the graphics card can't draw it, a still sphere in the same colours stands in. */
function Sphere({ mood, hue, level }: { mood: OrbMood; hue: Hue; level: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = !!useReducedMotion()
  const dark = useResolvedTheme() === 'dark'
  const [flat, setFlat] = useState(false)
  // The latest props for the drawing loop, which runs outside React.
  const live = useRef({ mood, hue, still, level, dark })
  live.current = { mood, hue, still, level, dark }
  // Starts the loop again when it has come to rest (with reduced motion, once nothing is changing).
  const wake = useRef(() => {})

  useEffect(() => {
    const el = canvas.current
    const orb = el ? createOrbGl(el) : null
    if (!el || !orb) {
      setFlat(true)
      return
    }
    const first = HUES[live.current.hue]
    const paint: Paint = { deep: [...first.deep], body: [...first.body], glow: [...first.glow], line: [...first.line] }
    const light: OrbLight = {
      // Each orb starts somewhere of its own in the flow.
      flow: Math.random() * 40,
      turn: 0,
      breath: 0,
      lift: 0,
      energy: ENERGY[live.current.mood],
      dark: live.current.dark ? 1 : 0,
      ...paint,
    }
    let pace = flowOf(live.current.mood, 0)
    let spin = turnOf(live.current.mood)
    let breathing = 0
    let last = performance.now()
    let frame = 0
    // The size this drawing was given (not the canvas's: a canvas used again, as on a remount, keeps its old size).
    let sized = 0

    const fit = () => {
      // Its box's own size, not as shown: scaled by a transform (Rico carrying it in), it's drawn whole and the
      // transform shrinks it, once, rather than drawn small and shrunk again.
      const box = el.parentElement
      const css = Math.max(64, Math.round(Math.min(box?.offsetWidth || 240, box?.offsetHeight || 240)))
      const px = Math.round(css * Math.min(2, window.devicePixelRatio || 1))
      if (px === sized) return
      sized = px
      el.width = px
      el.height = px
      el.style.width = `${css}px`
      el.style.height = `${css}px`
      orb.resize(px, px)
    }
    // One step of time: everything eases towards where the mood and the sound want it, and the light flows on.
    // Says whether it has all settled.
    const step = (dt: number) => {
      const { mood: m, hue: h, still: s, level: read, dark: d } = live.current
      const target = m === 'idle' || m === 'error' ? 0 : loudnessToLift(read())
      // Up with a voice in a fifth of a second, down over most of one: it swells with a sentence and settles after it,
      // rather than flickering with each syllable.
      light.lift = ease(light.lift, target, dt, target > light.lift ? 0.18 : 0.6)
      pace = ease(pace, flowOf(m, light.lift), dt, 0.8)
      spin = ease(spin, turnOf(m), dt, 1.2)
      if (!s) {
        light.flow += pace * dt
        light.turn += spin * dt
        breathing += dt * 1.3
        light.breath = Math.sin(breathing)
      }
      const to = HUES[h]
      for (const key of ['deep', 'body', 'glow', 'line'] as const) for (let i = 0; i < 3; i++) paint[key][i] = ease(paint[key][i], to[key][i], dt, 0.55)
      light.energy = ease(light.energy, ENERGY[m], dt, 0.6)
      light.dark = ease(light.dark, d ? 1 : 0, dt, 0.25)
      orb.draw(light)
      return Math.abs(light.lift - target) < 0.002 && Math.abs(paint.glow[0] - to.glow[0]) + Math.abs(paint.glow[2] - to.glow[2]) < 1 && Math.abs(light.energy - ENERGY[m]) < 0.005
    }
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const settled = step(dt)
      // Alive all the time it's on screen; with reduced motion, only while there's sound or colour to follow.
      const { still: s, mood: m } = live.current
      frame = !s || !settled || (m !== 'idle' && m !== 'error') ? requestAnimationFrame(loop) : 0
    }
    fit()
    // Drawn at once, so it shows even where animation frames don't run (a hidden tab).
    orb.draw(light)
    frame = requestAnimationFrame(loop)
    wake.current = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(loop)
    }
    const resize = new ResizeObserver(() => {
      fit()
      orb.draw(light)
    })
    if (el.parentElement) resize.observe(el.parentElement)
    // A graphics card that gives up (a phone saving power, a driver reset): the still sphere takes over.
    const lost = (e: Event) => {
      e.preventDefault()
      cancelAnimationFrame(frame)
      frame = 0
      setFlat(true)
    }
    el.addEventListener('webglcontextlost', lost)
    return () => {
      cancelAnimationFrame(frame)
      frame = 0
      wake.current = () => {}
      resize.disconnect()
      el.removeEventListener('webglcontextlost', lost)
      orb.dispose()
    }
  }, [])

  // A new mood, colour or motion setting wakes a loop that has come to rest.
  useEffect(() => wake.current(), [mood, hue, still])

  const c = HUES[hue]
  return (
    <>
      <canvas ref={canvas} aria-hidden="true" data-mood={mood} data-hue={hue} className={`absolute inset-0 m-auto block ${flat ? 'invisible' : ''}`} />
      {flat && (
        <div
          aria-hidden="true"
          data-flat=""
          className="absolute left-[18%] top-[14%] size-[64%] rounded-full"
          style={{
            background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.4), transparent 20%), radial-gradient(circle at 50% 80%, ${rgba(c.glow, 0.5)}, transparent 55%), radial-gradient(circle, ${rgba(c.deep)} 0%, ${rgba(c.body)} 80%, ${rgba(c.glow)} 100%)`,
            boxShadow: `0 0 2.5rem ${rgba(c.glow, 0.4)}`,
          }}
        />
      )}
    </>
  )
}

/** How a word moves: a slow, soft glide that eases into place, and a gentler fade. */
const GLIDE = {
  duration: 0.8,
  ease: [0.22, 1, 0.36, 1],
  opacity: { duration: 0.5, delay: 0.18, ease: 'easeOut' },
  filter: { duration: 0.5, delay: 0.18, ease: 'easeOut' },
} as const
/** How a word leaves: quickly and softly, out of the way of the one coming in. */
const LEAVE = { duration: 0.28, ease: 'easeIn' } as const

/** A language's name in its own script, gliding between its places in the orb. */
function Word({ lang, size, dim = false, ref }: { lang: Language; size: 'big' | 'small'; dim?: boolean; ref?: Ref<HTMLSpanElement> }) {
  const long = lang.native.length > 9
  const fontSize = size === 'big' ? (long ? 'text-[8.5cqw]' : 'text-[12cqw]') : long ? 'text-[5.5cqw]' : 'text-[7cqw]'
  return (
    <motion.span
      ref={ref}
      layoutId={`orb-word-${lang.code}`}
      layout
      lang={lang.code}
      dir={lang.rtl ? 'rtl' : undefined}
      initial={{ opacity: 0, filter: 'blur(4px)', scale: 0.94 }}
      animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
      exit={{ opacity: 0, filter: 'blur(4px)', scale: 1.04, transition: LEAVE }}
      transition={GLIDE}
      className={`block max-w-full break-words text-center font-bold leading-[1.15] ${fontSize}`}
      // White in both themes: the glass is dark either way (the theme has no white of its own to name). The second
      // word is dimmed by its colour, not its opacity, so every fade ends at 0 or 1.
      style={{ color: dim ? 'rgba(255,255,255,0.68)' : '#fff', transition: 'color 0.6s', textShadow: '0 0 0.6em var(--orb-glow), 0 1px 2px rgba(0,0,0,0.45)' }}
    >
      {lang.native}
    </motion.span>
  )
}

/** The words inside the orb. */
function Words({ words }: { words: OrbWords | null }) {
  const reduce = !!useReducedMotion()
  const mark = (key: string, char: string) => (
    <motion.span
      key={key}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      aria-hidden="true"
      className="block text-[6cqw] leading-none"
      style={{ color: 'rgba(255,255,255,0.7)' }}
    >
      {char}
    </motion.span>
  )
  let content: ReactNode = null
  if (words?.kind === 'pair')
    content = [<Word key={words.first.code} lang={words.first} size="small" />, mark('swap', '⇅'), <Word key={words.second.code} lang={words.second} size="small" dim />]
  else if (words?.kind === 'hearing') content = [<Word key={words.lang.code} lang={words.lang} size="big" />]
  else if (words?.kind === 'translating') content = [<Word key={words.from.code} lang={words.from} size="small" dim />, mark('into', '↓'), <Word key={words.to.code} lang={words.to} size="big" />]
  else if (words?.kind === 'speaking') content = [<Word key={words.lang.code} lang={words.lang} size="big" />]
  return (
    <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[46%] flex w-[56%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-[1.5cqw]">
      <LayoutGroup>
        <AnimatePresence mode="popLayout" initial={false}>
          {reduce ? (
            <motion.div key={JSON.stringify(words)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center gap-[1.5cqw]">
              {content}
            </motion.div>
          ) : (
            content
          )}
        </AnimatePresence>
      </LayoutGroup>
    </div>
  )
}

const GLOW_CSS: Record<Hue, string> = { green: 'rgba(44,240,160,0.9)', blue: 'rgba(96,172,255,0.9)', red: 'rgba(255,104,104,0.9)', grey: 'rgba(140,186,172,0.8)' }

export function Orb({
  activity,
  connection,
  hearing,
  speaking,
  shown,
  sides,
  level,
  className = '',
}: {
  activity: Activity
  connection: Connection
  hearing: Side | null
  speaking: Side | null
  /** The pair as the pickers show it. */
  shown: Pair
  /** The conversation's own pair (its sides). */
  sides: Pair
  level: () => number
  className?: string
}) {
  const mood = moodOf(activity, connection)
  const hue = hueOf(mood, soundingSide(activity, hearing, speaking))
  const words = orbWords(activity, hearing, speaking, shown, sides)
  return (
    <div className={`@container relative size-full ${className}`} style={{ '--orb-glow': GLOW_CSS[hue] } as CSSProperties}>
      <Sphere mood={mood} hue={hue} level={level} />
      <Words words={words} />
    </div>
  )
}
