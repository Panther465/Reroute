import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react'
import type { Activity, Connection } from '@/lib/translate/conversation'
import { language, other, type Language, type Pair, type Side } from '@/lib/translate/languages'
import { useResolvedTheme } from '@/lib/theme'

// The translator's orb: a sphere of glass with light alive inside it, drawn on a canvas. Ribbons of light flow through
// it and rise with every sound in the room: the microphone while someone talks, the translation's voice while it
// speaks. Each of the two languages has its colour (the first green, the second blue) and the orb takes the colour of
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

type Rgb = [number, number, number]

/** Each colour's glass: the depth inside, the body, the glow, and the bright line of its ribbons. */
const HUES: Record<Hue, { deep: Rgb; body: Rgb; glow: Rgb; line: Rgb }> = {
  green: { deep: [2, 26, 19], body: [7, 104, 70], glow: [44, 240, 160], line: [210, 255, 233] },
  blue: { deep: [3, 14, 44], body: [24, 78, 178], glow: [96, 172, 255], line: [224, 238, 255] },
  red: { deep: [34, 6, 8], body: [140, 30, 36], glow: [255, 104, 104], line: [255, 224, 224] },
  grey: { deep: [12, 20, 19], body: [56, 80, 74], glow: [140, 186, 172], line: [226, 240, 235] },
}

/** How lit each mood is (0 … 1). */
const ENERGY: Record<OrbMood, number> = { idle: 0.45, starting: 0.6, listening: 0.8, translating: 0.9, speaking: 1, waiting: 0.35, error: 0.4 }

const css = (c: Rgb, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const toward = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const copy = (c: Rgb): Rgb => [c[0], c[1], c[2]]

interface Glass {
  deep: Rgb
  body: Rgb
  glow: Rgb
  line: Rgb
}

interface Ripple {
  born: number
  strength: number
}

interface Frame {
  mood: OrbMood
  glass: Glass
  energy: number
  /** The sound right now (0 … 1): the glow and the ripples follow it. */
  lift: number
  /** The sound, smoothed: the ribbons swell and settle with it, so they flow rather than jitter. */
  swell: number
  t: number
  still: boolean
  dark: boolean
  ripples: Ripple[]
}

/** The ribbons of light inside: where each lies, how it bends and how fast it flows. */
const RIBBONS = [
  { y: 0.05, amp: 0.3, k: 1.05, speed: 0.55, phase: 0, tilt: -0.38, width: 1 },
  { y: -0.12, amp: 0.22, k: 1.6, speed: -0.8, phase: 2.1, tilt: -0.2, width: 0.7 },
  { y: 0.24, amp: 0.18, k: 2.2, speed: 1.1, phase: 4.2, tilt: -0.5, width: 0.55 },
]

function ribbon(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, f: Frame, i: number) {
  const r = RIBBONS[i]
  const t = f.t
  const lift = f.swell
  const moving = f.mood !== 'error' && f.mood !== 'waiting'
  const amp = R * r.amp * (moving ? 0.5 + 0.6 * lift + 0.08 * Math.sin(t * 0.7 + i) : 0.25)
  // A voice adds a gentle ripple along each ribbon, quicker while it speaks.
  const shimmer = R * 0.03 * lift
  const path = new Path2D()
  const steps = 48
  for (let s = 0; s <= steps; s++) {
    const u = s / steps
    const x = cx - R * 1.05 + u * R * 2.1
    const k = ((x - cx) / R) * Math.PI
    const y = cy + R * r.y + (x - cx) * r.tilt + amp * Math.sin(r.k * k + r.phase + t * r.speed * (1 + lift)) + shimmer * Math.sin(2.6 * k - t * (f.mood === 'speaking' ? 3.4 : 2.2) + i)
    if (s === 0) path.moveTo(x, y)
    else path.lineTo(x, y)
  }
  // Fading out at both ends, so a ribbon seems to come from inside the glass.
  const fade = (alpha: number, colour: Rgb) => {
    const g = ctx.createLinearGradient(cx - R, cy, cx + R, cy)
    g.addColorStop(0, css(colour, 0))
    g.addColorStop(0.3, css(colour, alpha))
    g.addColorStop(0.7, css(colour, alpha))
    g.addColorStop(1, css(colour, 0))
    return g
  }
  const e = f.energy * r.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = fade(0.09 * e * (0.6 + lift), f.glass.glow)
  ctx.lineWidth = R * (0.2 + 0.16 * lift) * r.width
  ctx.stroke(path)
  ctx.strokeStyle = fade(0.22 * e * (0.7 + 0.6 * lift), f.glass.glow)
  ctx.lineWidth = R * (0.06 + 0.05 * lift) * r.width
  ctx.stroke(path)
  ctx.strokeStyle = fade(0.75 * e, f.glass.line)
  ctx.lineWidth = Math.max(1, R * 0.011 * (1 + lift))
  ctx.stroke(path)
}

function draw(ctx: CanvasRenderingContext2D, size: number, f: Frame) {
  const { glass, energy, lift, t } = f
  const cx = size / 2
  const cy = size * 0.46
  // It breathes at rest and swells with the sound.
  const breathe = f.still ? 0 : 0.012 * Math.sin(t * 1.6)
  const R = size * 0.335 * (1 + breathe + (f.still ? 0 : 0.05 * lift))
  ctx.clearRect(0, 0, size, size)
  const glowing = energy * (0.45 + 0.55 * Math.max(lift, 0.15))

  // The glow round it.
  const halo = ctx.createRadialGradient(cx, cy, R * 0.75, cx, cy, R * 1.62)
  halo.addColorStop(0, css(glass.glow, (f.dark ? 0.4 : 0.26) * glowing))
  halo.addColorStop(0.45, css(glass.glow, (f.dark ? 0.12 : 0.07) * glowing))
  halo.addColorStop(1, css(glass.glow, 0))
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, size, size)

  // Its light on the ground below.
  ctx.save()
  ctx.translate(cx, cy + R * 1.16)
  ctx.scale(1, 0.13)
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.9)
  pool.addColorStop(0, css(glass.glow, (f.dark ? 0.6 : 0.38) * glowing))
  pool.addColorStop(1, css(glass.glow, 0))
  ctx.fillStyle = pool
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.9, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Ripples going out from a voice's peaks.
  for (const ripple of f.ripples) {
    const age = t - ripple.born
    const span = 1.4
    if (age < 0 || age > span) continue
    const p = age / span
    ctx.beginPath()
    ctx.arc(cx, cy, R * (1.03 + 0.42 * p), 0, Math.PI * 2)
    ctx.strokeStyle = css(glass.glow, 0.45 * ripple.strength * (1 - p) * (1 - p))
    ctx.lineWidth = Math.max(1, R * 0.018 * (1 - p))
    ctx.stroke()
  }

  // The glass: dark and clear inside, brighter towards its edge.
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.clip()
  const body = ctx.createRadialGradient(cx, cy + R * 0.12, R * 0.05, cx, cy, R)
  body.addColorStop(0, css(toward(glass.deep, glass.body, 0.25), 0.96))
  body.addColorStop(0.62, css(toward(glass.deep, glass.body, 0.45), 0.94))
  body.addColorStop(0.88, css(glass.body, 0.92))
  body.addColorStop(1, css(toward(glass.body, glass.glow, 0.55), 0.95))
  ctx.fillStyle = body
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2)

  // Light gathered low inside, as in a lit glass.
  ctx.globalCompositeOperation = 'lighter'
  const low = ctx.createRadialGradient(cx, cy + R * 0.78, 0, cx, cy + R * 0.78, R * 0.95)
  low.addColorStop(0, css(glass.glow, 0.32 * glowing))
  low.addColorStop(1, css(glass.glow, 0))
  ctx.fillStyle = low
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2)

  // The ribbons: drifting at rest, flowing with a voice, turning while it translates.
  ctx.save()
  if (!f.still) {
    const turn = f.mood === 'translating' ? t * 1.1 : f.mood === 'starting' ? t * 0.5 : 0.18 * Math.sin(t * 0.23)
    ctx.translate(cx, cy)
    ctx.rotate(turn)
    ctx.translate(-cx, -cy)
  }
  for (let i = 0; i < RIBBONS.length; i++) ribbon(ctx, cx, cy, R, f, i)
  ctx.restore()

  // A light deep inside that brightens with the sound.
  const heart = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.55)
  heart.addColorStop(0, css(glass.glow, 0.16 * energy * (0.3 + lift)))
  heart.addColorStop(1, css(glass.glow, 0))
  ctx.fillStyle = heart
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2)
  ctx.globalCompositeOperation = 'source-over'

  // Light caught on the glass: a long gleam at the top left, and a small bright spot.
  ctx.lineCap = 'round'
  const gleam = ctx.createLinearGradient(cx - R, cy - R, cx, cy)
  gleam.addColorStop(0, 'rgba(255,255,255,0.62)')
  gleam.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.strokeStyle = gleam
  ctx.lineWidth = R * 0.075
  ctx.beginPath()
  ctx.arc(cx, cy, R * 0.84, Math.PI * 1.02, Math.PI * 1.56)
  ctx.stroke()
  const spot = ctx.createRadialGradient(cx - R * 0.42, cy - R * 0.5, 0, cx - R * 0.42, cy - R * 0.5, R * 0.22)
  spot.addColorStop(0, 'rgba(255,255,255,0.5)')
  spot.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = spot
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2)
  ctx.restore()

  // The rim: a bright edge, its glow, and a faint second edge inside, as glass has.
  const rimGlow = ctx.createRadialGradient(cx, cy, R * 0.97, cx, cy, R * 1.12)
  rimGlow.addColorStop(0, css(glass.glow, 0.5 * glowing))
  rimGlow.addColorStop(1, css(glass.glow, 0))
  ctx.fillStyle = rimGlow
  ctx.beginPath()
  ctx.arc(cx, cy, R * 1.12, 0, Math.PI * 2)
  ctx.arc(cx, cy, R * 0.97, 0, Math.PI * 2, true)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy, R - Math.max(0.75, R * 0.008), 0, Math.PI * 2)
  ctx.strokeStyle = css(toward(glass.glow, glass.line, 0.35), 0.55 + 0.4 * glowing)
  ctx.lineWidth = Math.max(1.5, R * 0.016)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, R * 0.935, 0, Math.PI * 2)
  ctx.strokeStyle = css(glass.glow, 0.16 * energy)
  ctx.lineWidth = Math.max(1, R * 0.01)
  ctx.stroke()
}

/** The canvas: the glass and its light. */
function Glass({ mood, hue, level }: { mood: OrbMood; hue: Hue; level: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = !!useReducedMotion()
  const dark = useResolvedTheme() === 'dark'
  // The latest props for the drawing loop, which runs outside React.
  const live = useRef({ mood, hue, still, level, dark })
  live.current = { mood, hue, still, level, dark }
  // Starts the drawing loop again when it has come to rest (reduced motion, nothing moving).
  const wake = useRef(() => {})

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const start = HUES[live.current.hue]
    const glass: Glass = { deep: copy(start.deep), body: copy(start.body), glow: copy(start.glow), line: copy(start.line) }
    let energy = ENERGY[live.current.mood]
    let size = 0
    let lift = 0
    let swell = 0
    let frame = 0
    let peak = 0
    const ripples: Ripple[] = []
    const began = performance.now()
    const fit = () => {
      const box = el.parentElement?.getBoundingClientRect()
      const next = Math.max(64, Math.round(Math.min(box?.width ?? 240, box?.height ?? 240)))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (next !== size || el.width !== Math.round(next * dpr)) {
        size = next
        el.width = Math.round(size * dpr)
        el.height = Math.round(size * dpr)
        el.style.width = `${size}px`
        el.style.height = `${size}px`
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
    }
    const paint = (settle = false) => {
      const { mood: m, hue: h, still: s, level: read, dark: d } = live.current
      const t = (performance.now() - began) / 1000
      const target = m === 'error' || m === 'idle' ? 0 : loudnessToLift(read())
      // Quick to rise, slower to fall, like a meter.
      lift += (target - lift) * (target > lift ? 0.55 : 0.12)
      swell += (lift - swell) * (lift > swell ? 0.1 : 0.035)
      // A voice's peaks send a ripple out (not with reduced motion).
      if (!s && target > 0.3 && target - peak > 0.18 && ripples.length < 5) ripples.push({ born: t, strength: Math.min(1, target) })
      peak = Math.max(target, peak * 0.9)
      while (ripples.length && t - ripples[0].born > 1.4) ripples.shift()
      // Colours and light drift to the mood's own (at once when first drawn).
      const k = settle ? 1 : 0.07
      const to = HUES[h]
      glass.deep = toward(glass.deep, to.deep, k)
      glass.body = toward(glass.body, to.body, k)
      glass.glow = toward(glass.glow, to.glow, k)
      glass.line = toward(glass.line, to.line, k)
      energy = lerp(energy, ENERGY[m], settle ? 1 : 0.06)
      draw(ctx, size, { mood: m, glass, energy, lift, swell, t: s ? 0 : t, still: s, dark: d, ripples })
    }
    const loop = () => {
      paint()
      // Alive all the time it's on screen; with reduced motion, only while there's sound or colour to follow.
      const { still: s, hue: h, mood: m } = live.current
      const settling = Math.abs(glass.glow[0] - HUES[h].glow[0]) + Math.abs(glass.glow[2] - HUES[h].glow[2]) > 2 || Math.abs(energy - ENERGY[m]) > 0.01
      frame = !s || lift > 0.005 || settling || (m !== 'idle' && m !== 'error') ? requestAnimationFrame(loop) : 0
    }
    fit()
    // Drawn at once, so it shows even where animation frames don't run (a hidden tab).
    paint(true)
    frame = requestAnimationFrame(loop)
    wake.current = () => {
      if (!frame) frame = requestAnimationFrame(loop)
    }
    const resize = new ResizeObserver(() => {
      fit()
      paint()
    })
    if (el.parentElement) resize.observe(el.parentElement)
    return () => {
      cancelAnimationFrame(frame)
      frame = 0
      wake.current = () => {}
      resize.disconnect()
    }
    // The loop reads the latest props itself; it starts again only when motion is turned on or off, or the theme changes.
  }, [still, dark])

  // A new mood or colour wakes a loop that has come to rest.
  useEffect(() => wake.current(), [mood, hue])

  return <canvas ref={canvas} aria-hidden="true" data-mood={mood} data-hue={hue} className="absolute inset-0 m-auto block" />
}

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
      initial={{ opacity: 0, filter: 'blur(6px)', scale: 0.85 }}
      animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
      exit={{ opacity: 0, filter: 'blur(6px)', scale: 1.12 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28, opacity: { duration: 0.35 }, filter: { duration: 0.35 } }}
      className={`block max-w-full break-words text-center font-bold leading-[1.15] ${fontSize}`}
      // White in both themes: the glass is dark either way (the theme has no white of its own to name). The second
      // word is dimmed by its colour, not its opacity, so every fade ends at 0 or 1.
      style={{ color: dim ? 'rgba(255,255,255,0.68)' : '#fff', transition: 'color 0.35s', textShadow: '0 0 0.6em var(--orb-glow), 0 1px 2px rgba(0,0,0,0.45)' }}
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
      transition={{ duration: 0.3 }}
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
      <Glass mood={mood} hue={hue} level={level} />
      <Words words={words} />
    </div>
  )
}
