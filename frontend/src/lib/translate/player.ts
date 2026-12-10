// Playing the translations. Google's translation model streams sound without a break: speech as it translates,
// silence (all zeros) in between, a second's worth for each second of the conversation. Each direction (each
// speaker) is its own stream. This keeps only the speech, one speaker's translation at a time, and holds it back
// while someone is talking, the way an interpreter waits for a pause: the phone never talks over a speaker, and
// the microphone never sends the translation back to be translated again.

import type { Side } from './languages'
import { rms } from './pcm'

/** Where the sound goes (Web Audio in the app, a fake clock in tests). Times are the output clock, in seconds. */
export interface Output {
  /** Plays this after what's already playing (or at once) and says when it will end. */
  play(samples: Float32Array, rate: number): number
  /** Stops everything playing or queued to play, at once. */
  stop(): void
  now(): number
}

/** Quieter than this is the model's silence between translations. */
export const SILENT = 0.002
/** This much silence in a stream ends that speaker's translation. */
export const GAP_S = 0.6
/** After a translation stops, the room still rings this long: the microphone stays shut for it too. */
export const TAIL_S = 0.25
/** A stream that stops arriving (its connection dropped) counts as finished after this long. */
export const STALL_S = 1.2
/** Cut off by a barge-in, the rest of a translation is dropped until its stream goes quiet, or for at most this long. */
export const SKIP_MAX_S = 2.5
const SKIP_GAP_S = 0.3

interface Chunk {
  samples: Float32Array
  rate: number
  at: number
}

export class Player {
  private queues: Record<Side, Chunk[]> = { a: [], b: [] }
  private active: Side | null = null
  private held = false
  private endAt = -Infinity
  private silentFor: Record<Side, number> = { a: 0, b: 0 }
  private lastAt: Record<Side, number> = { a: -Infinity, b: -Infinity }
  /** Seconds of a cut-off translation still to drop, per stream. */
  private skip: Record<Side, number> = { a: 0, b: 0 }

  constructor(private readonly out: Output) {}

  /** Someone is talking: start no translation until they pause (one already playing goes on). */
  hold(on: boolean) {
    this.held = on
    if (!on) this.pump()
  }

  /** A piece of the stream translating `from`'s words. */
  push(from: Side, samples: Float32Array, rate: number) {
    const now = this.out.now()
    const seconds = samples.length / rate
    const loud = rms(samples) > SILENT
    this.lastAt[from] = now
    this.silentFor[from] = loud ? 0 : this.silentFor[from] + seconds
    if (this.skip[from] > 0) {
      this.skip[from] -= seconds
      if (this.silentFor[from] >= SKIP_GAP_S) this.skip[from] = 0
      if (this.skip[from] > 0 || !loud) return
      this.skip[from] = 0
    }
    const queue = this.queues[from]
    // Silence before a translation starts, or after one has ended, isn't played; a pause inside one is.
    if (!loud && ((queue.length === 0 && this.active !== from) || this.silentFor[from] >= GAP_S)) return
    queue.push({ samples, rate, at: now })
    this.pump()
  }

  /** Someone talked over the translation: it stops at once, and the rest of what was being translated is dropped. */
  bargeIn() {
    this.out.stop()
    for (const side of ['a', 'b'] as const) {
      this.queues[side] = []
      this.skip[side] = this.silentFor[side] < GAP_S ? SKIP_MAX_S : 0
    }
    this.active = null
    // The microphone opens at once: the person cutting in is louder than any echo.
    this.endAt = -Infinity
  }

  /** Called often: a translation that has finished frees the speaker for the next one. */
  update() {
    const side = this.active
    if (side !== null && !this.queues[side].length) {
      const now = this.out.now()
      const streamDone = this.silentFor[side] >= GAP_S || now - this.lastAt[side] >= STALL_S
      if (now >= this.endAt && streamDone) this.active = null
    }
    this.pump()
  }

  /** A translation is sounding (or the room still rings with one). */
  audible(): boolean {
    return this.active !== null || this.out.now() < this.endAt + TAIL_S
  }

  /** Whose words are being spoken in translation now. */
  speaking(): Side | null {
    return this.active
  }

  /** Waiting to be played (someone is still talking). */
  waiting(): boolean {
    return this.queues.a.length > 0 || this.queues.b.length > 0
  }

  clear() {
    this.out.stop()
    this.queues = { a: [], b: [] }
    this.active = null
    this.endAt = this.out.now()
  }

  private pump() {
    if (this.active === null) {
      if (this.held) return
      // First come, first spoken.
      const ready = (['a', 'b'] as const).filter((s) => this.queues[s].length).sort((x, y) => this.queues[x][0].at - this.queues[y][0].at)
      if (!ready.length) return
      this.active = ready[0]
    }
    const queue = this.queues[this.active]
    for (const chunk of queue) this.endAt = this.out.play(chunk.samples, chunk.rate)
    this.queues[this.active] = []
  }
}
