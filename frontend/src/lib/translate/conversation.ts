// A two-way conversation through the translator. Two people share one phone or laptop, each speaking their own
// language (the pair: A and B). One microphone feeds two Gemini Live sessions (lib/translate/link.ts): one speaks
// B and stays silent while B is spoken, the other the reverse. So whoever talks, in A or B, is heard in the other
// language, and the captions show both, turn by turn.
//
// Turn-taking, like an interpreter:
// - While someone talks, their translation waits; once they pause, it's spoken (lib/translate/player.ts).
// - While a translation plays, the sessions hear silence, not the speaker (else they'd translate the translation
//   back); a voice clearly louder than the speaker's echo cuts in (barge-in): the translation stops and that voice
//   goes out.
// - After a pause with words heard, "translating" lasts until the translation sounds, or at most a few seconds.
//
// The microphone, the speaker, the passes and the sockets are passed in, so it all runs in tests.

import { language, other, sideOf, type Pair, type Side } from './languages'
import { Link, type LinkDeps, type LinkStatus, type Problem } from './link'
import { base64ToBytes, encodeFrame, fromPcm16, rateOf, rms, silentFrame } from './pcm'
import { Player, type Output } from './player'
import { NO_TURNS, said, settle, translated, type Turns } from './turns'

export type Activity = 'idle' | 'starting' | 'listening' | 'translating' | 'speaking' | 'error'
export type Connection = 'ok' | 'connecting' | 'reconnecting' | 'offline'

export interface Snapshot {
  activity: Activity
  connection: Connection
  /** Someone is talking right now (their translation waits for the pause). */
  talking: boolean
  /** Whose words are being spoken in translation. */
  speaking: Side | null
  /** Whose language the words being said now, or waiting for their translation, were heard in. */
  hearing: Side | null
  problem: Problem | null
}

export const IDLE: Snapshot = { activity: 'idle', connection: 'ok', talking: false, speaking: null, hearing: null, problem: null }

export interface AudioIO extends Output {
  /** Opens the microphone; frames of about a tenth of a second follow. Rejects with the browser's error. */
  startMic(onFrame: (samples: Float32Array, rate: number) => void): Promise<void>
  stopMic(): void
  /** How loud the translation playing now is (0 … 1). */
  outputLevel(): number
  close(): void
}

export interface TranslatorDeps extends LinkDeps {
  audio: AudioIO
}

export interface TranslatorEvents {
  change(snapshot: Snapshot): void
  turns(turns: Turns): void
}

/** Plain words for each reason the translator stops. */
export const PROBLEMS: Record<Problem, string> = {
  mic: 'Reroute needs the microphone to hear the conversation. Allow it for this site, then try again.',
  'no-mic': 'No microphone was found. Connect one, then try again.',
  insecure: 'This page can’t use the microphone. Open Reroute over https in Chrome.',
  off: 'Live translation isn’t switched on for this server. It needs the AI helper and a Gemini key.',
  quota: 'The translator has used up its Google quota for now. Try again later.',
  limited: 'That’s a lot of translating for one minute. Wait a moment, then try again.',
  unreachable: 'Couldn’t reach the translator. Check the connection, then try again.',
}

/** The microphone's refusal, as one of the reasons above. */
export function micProblem(err: unknown): Problem {
  const name = (err as { name?: string } | null)?.name
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') return 'no-mic'
  if (name === 'TypeError' || name === 'NotSupportedError') return 'insecure'
  return 'mic'
}

/** Quieter than this never counts as someone talking, however quiet the room. */
export const SPEECH_MIN = 0.012
/** A voice over the translation must be this loud (two frames running, a fifth of a second) to cut in. */
export const BARGE_IN = 0.07
/** Talking is this much louder than the room's own noise. */
export const ABOVE_NOISE = 2.5
/** The room's noise is the quietest tenth of a second in this many: speech always has gaps between its words, so
 *  a long sentence never becomes the room, and a room that gets noisier for good is learnt within 5 seconds. */
export const NOISE_FRAMES = 50
/** This much quiet heard is a pause: the translation is spoken. It is counted in sound that has come in, not time on
 *  the clock, so a page that stalls for a moment (a busy phone) isn't taken for the speaker pausing. */
export const PAUSE_MS = 1200
/** No sound at all from the microphone for this long while someone was talking also ends their turn. */
export const SILENT_MIC_MS = 3600
/** After a pause with words heard, the translation should sound within this long; if not, back to listening. */
export const TRANSLATE_MS = 7000
/** How often the turn-taking is checked between microphone frames. */
const TICK_MS = 100

export class Translator {
  private links: Record<Side, Link>
  private player: Player
  private snapshot: Snapshot = { ...IDLE, activity: 'starting' }
  private turnsNow: Turns
  private over = false
  private started = false
  private failedWith: Problem | null = null
  private talking = false
  private lastVoice = -Infinity
  /** How much quiet sound has come in since the last voice. */
  private quietMs = 0
  /** The microphone's recent loudness, a tenth of a second each, for the room's noise. */
  private levels: number[] = [0.01]
  private loudFrames = 0
  /** The last few frames while a translation plays, so a barge-in keeps its first syllables. */
  private recent: string[] = []
  /** Whose language this turn's words were heard in, once some are: the orb shows it. */
  private hearing: Side | null = null
  private translatingSince: number | null = null
  private wasAudible = false
  private micLevel = 0
  private tick?: ReturnType<typeof setInterval>

  constructor(
    readonly pair: Pair,
    private readonly deps: TranslatorDeps,
    private readonly events: TranslatorEvents,
    turns: Turns = NO_TURNS,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.turnsNow = settle(turns)
    this.player = new Player(deps.audio)
    const languages = [pair.a, pair.b] as const
    // Each session is named for whose words it translates: A's words are spoken in B.
    const link = (from: Side) =>
      new Link(pair[other(from)], languages, deps, {
        status: () => this.refresh(),
        heard: (text, code) => this.heard(from, text, code),
        spoke: (text) => this.update(translated(this.turnsNow, from, text, this.langs(from))),
        audio: (pcm, mime) => this.player.push(from, fromPcm16(base64ToBytes(pcm)), rateOf(mime)),
        failed: (problem) => this.fail(problem),
      })
    this.links = { a: link('a'), b: link('b') }
  }

  /** The microphone first (nothing is asked of Google if it's refused), then both sessions. */
  async start() {
    this.emit()
    try {
      await this.deps.audio.startMic((samples, rate) => this.frame(samples, rate))
    } catch (err) {
      return this.fail(micProblem(err))
    }
    if (this.over) return
    this.started = true
    this.links.a.start()
    this.links.b.start()
    this.tick = setInterval(() => this.check(), TICK_MS)
    this.refresh()
  }

  stop() {
    if (this.over) return
    this.end()
    this.snapshot = { ...IDLE }
    this.events.change(this.snapshot)
  }

  online() {
    this.links.a.online()
    this.links.b.online()
  }

  offline() {
    this.links.a.offline()
    this.links.b.offline()
  }

  /** How loud it is right now (0 … 1): the translation while it plays, else the microphone. For the orb. */
  level(): number {
    if (this.over) return 0
    return this.player.audible() ? this.deps.audio.outputLevel() : this.micLevel
  }

  get turns(): Turns {
    return this.turnsNow
  }

  /** The captions wiped; the conversation goes on. */
  clearTurns() {
    this.update(NO_TURNS)
  }

  private langs(from: Side) {
    return { said: this.pair[from], heard: this.pair[other(from)] }
  }

  private heard(via: Side, text: string, code: string | undefined) {
    // Both sessions write out everything they hear. A piece is kept only from the session that translates it (the
    // one for the speaker's language), so each is shown once; a language that's neither, from A's session.
    const from = sideOf(code, this.pair) ?? (via === 'a' ? 'a' : null)
    if (from !== via) return
    this.hearing = from
    // Words written out after the pause: the translation is on its way.
    if (!this.talking && this.translatingSince === null && !this.player.audible()) this.translatingSince = this.now()
    this.update(said(this.turnsNow, from, text, this.langs(from)))
  }

  private frame(samples: Float32Array, rate: number) {
    if (this.over || !this.started) return
    const level = rms(samples)
    this.micLevel = level
    const now = this.now()
    // Talking is well above the room's own noise (NOISE_FRAMES). Were a long sentence taken for the room, it would
    // seem to end halfway, and its translation would start over the speaker.
    this.levels.push(level)
    if (this.levels.length > NOISE_FRAMES) this.levels.shift()
    const voice = level > Math.max(SPEECH_MIN, Math.min(...this.levels) * ABOVE_NOISE)
    this.player.update()
    if (this.player.audible()) {
      this.recent.push(encodeFrame(samples, rate))
      if (this.recent.length > 3) this.recent.shift()
      this.loudFrames = level > BARGE_IN ? this.loudFrames + 1 : 0
      if (this.loudFrames >= 2) return this.bargeIn(now)
      this.sendAll(silentFrame(samples, rate))
    } else {
      this.loudFrames = 0
      this.recent = []
      if (!voice) this.quietMs += (samples.length / rate) * 1000
      else {
        this.lastVoice = now
        this.quietMs = 0
        if (!this.talking) {
          this.talking = true
          this.translatingSince = null
          this.player.hold(true)
        }
      }
      this.sendAll(encodeFrame(samples, rate))
    }
    this.check()
  }

  private bargeIn(now: number) {
    this.player.bargeIn()
    this.loudFrames = 0
    this.talking = true
    this.lastVoice = now
    this.quietMs = 0
    this.translatingSince = null
    this.player.hold(true)
    this.update(settle(this.turnsNow))
    this.hearing = null
    for (const frame of this.recent.splice(0)) this.sendAll(frame)
    this.wasAudible = false
    this.refresh()
  }

  /** The pause, the end of a translation, and a translation that never came: checked every frame and tick. */
  private check() {
    if (this.over || !this.started) return
    const now = this.now()
    this.player.update()
    if (this.talking && (this.quietMs > PAUSE_MS || now - this.lastVoice > SILENT_MIC_MS)) {
      this.talking = false
      this.player.hold(false)
      if (this.hearing) this.translatingSince = now
    }
    const audible = this.player.audible()
    if (audible) this.translatingSince = null
    if (this.wasAudible && !audible && !this.player.waiting()) {
      // A translation has been spoken: what's said next starts new turns.
      this.update(settle(this.turnsNow))
      this.hearing = null
    }
    this.wasAudible = audible
    if (this.translatingSince !== null && now - this.translatingSince > TRANSLATE_MS) {
      this.translatingSince = null
      this.hearing = null
      this.update(settle(this.turnsNow))
    }
    this.refresh()
  }

  private sendAll(frame: string) {
    this.links.a.send(frame)
    this.links.b.send(frame)
  }

  private update(turns: Turns) {
    if (turns === this.turnsNow) return
    this.turnsNow = turns
    this.events.turns(turns)
  }

  private fail(problem: Problem) {
    if (this.over) return
    this.failedWith = problem
    this.end()
    this.snapshot = { ...IDLE, activity: 'error', problem }
    this.events.change(this.snapshot)
  }

  private end() {
    this.over = true
    clearInterval(this.tick)
    this.links.a.stop()
    this.links.b.stop()
    this.player.clear()
    this.deps.audio.stopMic()
    this.deps.audio.close()
  }

  private refresh() {
    if (this.over) return
    const statuses: LinkStatus[] = [this.links.a.status, this.links.b.status]
    const connection: Connection = statuses.includes('offline')
      ? 'offline'
      : statuses.includes('connecting')
        ? 'connecting'
        : statuses.includes('reconnecting')
          ? 'reconnecting'
          : 'ok'
    const ready = this.links.a.ready || this.links.b.ready
    // Speaking while a translation plays; its last quarter second, while the room's echo dies away, is listening.
    // Who was heard is news only until their translation plays: after it, the orb goes back to the pair.
    const speaking = this.player.speaking()
    const activity: Activity = this.failedWith
      ? 'error'
      : !this.started || (!ready && connection === 'connecting')
        ? 'starting'
        : speaking
          ? 'speaking'
          : this.translatingSince !== null
            ? 'translating'
            : 'listening'
    this.snapshot = { activity, connection, talking: this.talking && !this.player.audible(), speaking, hearing: this.player.audible() ? null : this.hearing, problem: this.failedWith }
    this.emit()
  }

  private last = ''
  private emit() {
    const key = JSON.stringify(this.snapshot)
    if (key === this.last) return
    this.last = key
    this.events.change(this.snapshot)
  }
}

/** The words under the orb for each moment. */
export function stateLine(s: Snapshot, pair: Pair): string {
  switch (s.activity) {
    case 'idle':
      return 'Ready when you are'
    case 'starting':
      return 'Getting ready…'
    case 'listening':
      return s.connection === 'offline' ? 'Offline' : s.connection === 'reconnecting' ? 'Reconnecting…' : 'Listening'
    case 'translating':
      return 'Translating…'
    case 'speaking':
      return s.speaking ? `Speaking ${language(pair[other(s.speaking)]).name}` : 'Speaking'
    case 'error':
      return 'Stopped'
  }
}
