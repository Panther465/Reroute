import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import type { Activity, Connection } from '@/lib/translate/conversation'
import { useResolvedTheme } from '@/lib/theme'

// The translator's orb: a soft sphere drawn on a canvas that moves with the sound in the room. Listening, it ripples
// with the microphone; speaking, it swells with the translation's voice; translating, a light circles it. Green is
// Reroute's (the app's own colour), blue is the translation's, red only when something has stopped it. With reduced
// motion it holds still and only its glow follows the sound.

export type OrbMood = Activity | 'waiting'

/** The orb's mood from the conversation: a dropped or offline connection waits, quietly. */
export function moodOf(activity: Activity, connection: Connection): OrbMood {
  if ((activity === 'listening' || activity === 'starting') && connection !== 'ok' && connection !== 'connecting') return 'waiting'
  return activity
}

type Rgb = [number, number, number]

function rgb(hex: string, fallback: Rgb): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return fallback
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const css = (c: Rgb, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`
const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]

interface Palette {
  green: Rgb
  blue: Rgb
  red: Rgb
  muted: Rgb
  ground: Rgb
  dark: boolean
}

function readPalette(dark: boolean): Palette {
  const style = getComputedStyle(document.documentElement)
  const get = (name: string, fallback: Rgb) => rgb(style.getPropertyValue(name), fallback)
  return {
    green: get('--green', [11, 122, 75]),
    blue: get('--blue', [45, 91, 208]),
    red: get('--red', [200, 16, 46]),
    muted: get('--muted', [86, 97, 115]),
    ground: get('--ground', [237, 240, 235]),
    dark,
  }
}

/** The two colours of each mood: the body, and the light moving inside it. */
function colours(mood: OrbMood, p: Palette): { core: Rgb; accent: Rgb; life: number } {
  switch (mood) {
    case 'listening':
      return { core: p.green, accent: mix(p.green, p.blue, 0.45), life: 1 }
    case 'translating':
      return { core: mix(p.blue, p.green, 0.25), accent: p.green, life: 1 }
    case 'speaking':
      return { core: p.blue, accent: mix(p.blue, p.green, 0.6), life: 1 }
    case 'error':
      return { core: p.red, accent: mix(p.red, p.muted, 0.4), life: 0 }
    case 'starting':
      return { core: mix(p.green, p.muted, 0.35), accent: mix(p.blue, p.muted, 0.3), life: 0.5 }
    case 'waiting':
      return { core: mix(p.muted, p.blue, 0.2), accent: p.muted, life: 0.4 }
    case 'idle':
      return { core: mix(p.green, p.muted, 0.55), accent: mix(p.blue, p.muted, 0.5), life: 0 }
  }
}

/** Loudness (RMS) to how much the orb moves (0 … 1): a quiet room is still, a raised voice fills it. */
export function loudnessToLift(level: number): number {
  return Math.max(0, Math.min(1, (Math.sqrt(Math.max(0, level)) - 0.08) * 2.6))
}

interface Frame {
  mood: OrbMood
  lift: number
  t: number
  still: boolean
}

function draw(ctx: CanvasRenderingContext2D, size: number, p: Palette, f: Frame) {
  const { core, accent, life } = colours(f.mood, p)
  const c = size / 2
  const t = f.still ? 0 : f.t
  const lift = f.lift
  // Speaking swells with the voice; the rest breathe only while something is going on.
  const swell = f.still ? 1 : 1 + (f.mood === 'speaking' ? 0.1 : 0.05) * lift + (f.mood === 'starting' || f.mood === 'waiting' ? 0.015 * Math.sin(t * 2.4) : 0)
  const R = size * 0.3 * swell
  ctx.clearRect(0, 0, size, size)

  // The glow round it: brighter with the sound (this alone follows the sound with reduced motion).
  const glowAlpha = (p.dark ? 0.32 : 0.22) * (0.35 + 0.65 * (life ? Math.max(lift, 0.25) : 0.3))
  const halo = ctx.createRadialGradient(c, c, R * 0.7, c, c, size * 0.5)
  halo.addColorStop(0, css(mix(core, accent, 0.5), glowAlpha))
  halo.addColorStop(1, css(mix(core, accent, 0.5), 0))
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, size, size)

  // The body: a circle whose edge moves in slow waves, more with the sound.
  const wobble = f.still ? 0 : life * (0.014 + 0.085 * lift)
  const path = new Path2D()
  const N = 96
  const points: [number, number][] = []
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2
    const r = R * (1 + wobble * (0.55 * Math.sin(2 * a + t * 1.3) + 0.3 * Math.sin(3 * a - t * 1.7 + 1.1) + 0.15 * Math.sin(5 * a + t * 2.3 + 2.4)))
    points.push([c + r * Math.cos(a), c + r * Math.sin(a)])
  }
  const mid = (i: number): [number, number] => {
    const [x1, y1] = points[i % N]
    const [x2, y2] = points[(i + 1) % N]
    return [(x1 + x2) / 2, (y1 + y2) / 2]
  }
  const start = mid(N - 1)
  path.moveTo(start[0], start[1])
  for (let i = 0; i < N; i++) {
    const [mx, my] = mid(i)
    path.quadraticCurveTo(points[i][0], points[i][1], mx, my)
  }
  path.closePath()

  ctx.save()
  ctx.clip(path)
  const body = ctx.createRadialGradient(c - R * 0.35, c - R * 0.45, R * 0.05, c, c, R * 1.08)
  body.addColorStop(0, css(mix(accent, WHITE, p.dark ? 0.35 : 0.5)))
  body.addColorStop(0.5, css(core))
  body.addColorStop(1, css(mix(core, p.dark ? BLACK : mix(core, BLACK, 0.5), p.dark ? 0.45 : 0.35)))
  ctx.fillStyle = body
  ctx.fillRect(0, 0, size, size)

  // Light moving inside: two soft lights circling, faster while it translates.
  const spin = f.mood === 'translating' ? 1.6 : 0.6
  ctx.globalCompositeOperation = 'screen'
  for (const [k, phase] of [
    [1, 0],
    [-1.3, 2.2],
  ] as const) {
    const a = t * spin * k + phase
    const x = c + Math.cos(a) * R * (0.38 + 0.12 * lift)
    const y = c + Math.sin(a) * R * (0.3 + 0.1 * lift)
    const light = ctx.createRadialGradient(x, y, 0, x, y, R * 0.85)
    light.addColorStop(0, css(mix(accent, WHITE, 0.2), 0.55 * (0.5 + 0.5 * life)))
    light.addColorStop(1, css(accent, 0))
    ctx.fillStyle = light
    ctx.fillRect(0, 0, size, size)
  }
  ctx.globalCompositeOperation = 'source-over'
  // A sheen near the top, as on glass.
  const sheen = ctx.createRadialGradient(c - R * 0.3, c - R * 0.55, 0, c - R * 0.3, c - R * 0.55, R * 0.55)
  sheen.addColorStop(0, 'rgba(255,255,255,0.38)')
  sheen.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, size, size)
  ctx.restore()

  // Listening: a ring goes out with the voice.
  if (!f.still && f.mood === 'listening' && lift > 0.02) {
    ctx.beginPath()
    ctx.arc(c, c, R * (1.1 + 0.32 * lift), 0, Math.PI * 2)
    ctx.strokeStyle = css(accent, Math.min(0.55, lift * 0.9))
    ctx.lineWidth = Math.max(1.5, size * 0.006)
    ctx.stroke()
  }
  // Translating: a light runs round it (still: a faint full ring).
  if (f.mood === 'translating') {
    const ring = R * 1.2
    ctx.lineWidth = Math.max(2, size * 0.008)
    ctx.lineCap = 'round'
    if (f.still) {
      ctx.beginPath()
      ctx.arc(c, c, ring, 0, Math.PI * 2)
      ctx.strokeStyle = css(accent, 0.35)
      ctx.stroke()
    } else {
      const head = t * 2.6
      for (let i = 0; i < 14; i++) {
        ctx.beginPath()
        ctx.arc(c, c, ring, head - (i + 1) * 0.09, head - i * 0.09)
        ctx.strokeStyle = css(accent, 0.7 * (1 - i / 14))
        ctx.stroke()
      }
    }
  }
}

export function Orb({ activity, connection, level, className = '' }: { activity: Activity; connection: Connection; level: () => number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = !!useReducedMotion()
  const theme = useResolvedTheme()
  const mood = moodOf(activity, connection)
  // The latest props for the drawing loop, which runs outside React.
  const live = useRef({ mood, still, level })
  live.current = { mood, still, level }

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const palette = readPalette(theme === 'dark')
    let size = 0
    let lift = 0
    let frame = 0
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
    const paint = () => {
      const { mood: m, still: s, level: read } = live.current
      const target = colours(m, palette).life ? loudnessToLift(read()) : 0
      // Quick to rise, slower to fall, like a meter.
      lift += (target - lift) * (target > lift ? 0.4 : 0.1)
      draw(ctx, size, palette, { mood: m, lift, t: (performance.now() - began) / 1000, still: s })
    }
    const loop = () => {
      paint()
      // Only a conversation keeps the orb going (with reduced motion, just its glow); at rest it's drawn once.
      frame = colours(live.current.mood, palette).life > 0 || lift > 0.005 ? requestAnimationFrame(loop) : 0
    }
    fit()
    // Drawn at once, so it shows even where animation frames don't run (a hidden tab).
    paint()
    frame = requestAnimationFrame(loop)
    const resize = new ResizeObserver(() => {
      fit()
      paint()
    })
    if (el.parentElement) resize.observe(el.parentElement)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [theme, mood, still])

  return <canvas ref={canvas} aria-hidden="true" data-mood={mood} className={`block ${className}`} />
}
