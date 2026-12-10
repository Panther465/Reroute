import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE, micProblem, PAUSE_MS, PROBLEMS, SILENT_MIC_MS, stateLine, TRANSLATE_MS, Translator, type Snapshot } from './conversation'
import { FakeAudio, fakeNetwork, spoken } from './fakes.test-utils'
import { base64ToBytes } from './pcm'
import { tidy, type Turns } from './turns'

const PAIR = { a: 'en', b: 'hi' }

async function begin(prepare?: (audio: FakeAudio) => void) {
  const net = fakeNetwork()
  const audio = new FakeAudio()
  prepare?.(audio)
  const clock = { ms: 0 }
  const seen: Snapshot[] = []
  let turns: Turns | null = null
  const t = new Translator(PAIR, { ...net.deps, audio }, { change: (s) => seen.push(s), turns: (x) => (turns = x) }, undefined, () => clock.ms)
  await t.start()
  await vi.advanceTimersByTimeAsync(0)
  /** Time passes: the clock, the sound's clock and the timers move together. */
  const pass = async (ms: number) => {
    clock.ms += ms
    audio.t += ms / 1000
    await vi.advanceTimersByTimeAsync(ms)
  }
  /** The microphone hears this loudness for this many tenths of a second. */
  const hear = async (level: number, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      audio.hear(level)
      await pass(100)
    }
  }
  const ready = () => {
    for (const s of net.sockets) {
      s.open()
      s.ready()
    }
  }
  return { t, net, audio, seen, hear, pass, ready, now: () => seen.at(-1)!, turns: () => turns, intoHi: () => net.into('hi'), intoEn: () => net.into('en') }
}

const allZero = (frame: string) => base64ToBytes(frame).every((b) => b === 0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('a two-way conversation', () => {
  it('asks Google for nothing when the microphone is refused, and says why', async () => {
    const c = await begin((audio) => (audio.denied = { name: 'NotAllowedError' }))
    expect(c.net.passes).toEqual([])
    expect(c.now()).toMatchObject({ activity: 'error', problem: 'mic' })
    expect(PROBLEMS.mic).toMatch(/microphone/)
    expect(micProblem({ name: 'NotFoundError' })).toBe('no-mic')
    expect(micProblem(new TypeError('no mediaDevices'))).toBe('insecure')
  })

  it('opens one session into each language, and listens once they’re ready', async () => {
    const c = await begin()
    expect(c.net.passes.map((p) => [p.into, p.pair])).toEqual([
      ['hi', ['en', 'hi']],
      ['en', ['en', 'hi']],
    ])
    expect(c.now().activity).toBe('starting')
    c.ready()
    await c.pass(100)
    expect(c.now()).toMatchObject({ activity: 'listening', connection: 'ok' })
    expect(stateLine(c.now(), PAIR)).toBe('Listening')
  })

  it('sends the microphone to both sessions', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 2)
    expect(c.intoHi().frames).toHaveLength(2)
    expect(c.intoEn().frames).toEqual(c.intoHi().frames)
    expect(allZero(c.intoHi().frames[0])).toBe(false)
  })

  it('writes each piece once, from the session that translates it', async () => {
    const c = await begin()
    c.ready()
    // Both sessions write out the English; only the one speaking Hindi translates it.
    for (const s of [c.intoHi(), c.intoEn()]) s.say({ serverContent: { inputTranscription: { text: 'Is it far?', languageCode: 'en' } } })
    c.intoHi().say({ serverContent: { outputTranscription: { text: 'क्या यह दूर है?' } } })
    for (const s of [c.intoHi(), c.intoEn()]) s.say({ serverContent: { inputTranscription: { text: 'दो किलोमीटर।', languageCode: 'hi' } } })
    c.intoEn().say({ serverContent: { outputTranscription: { text: 'Two kilometres.' } } })
    expect(c.turns()!.list.map((x) => [x.from, tidy(x.said), tidy(x.heard), x.langs.said])).toEqual([
      ['a', 'Is it far?', 'क्या यह दूर है?', 'en'],
      ['b', 'दो किलोमीटर।', 'Two kilometres.', 'hi'],
    ])
  })

  it('waits for the speaker to pause, then speaks the translation', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 3)
    c.intoHi().say(spoken(0.25, 0.5))
    await c.hear(0.2, 2)
    expect(c.audio.played).toEqual([])
    expect(c.now()).toMatchObject({ activity: 'listening', talking: true })
    expect(stateLine(c.now(), PAIR)).toBe('Listening')
    // Quiet for a moment: the translation plays.
    await c.hear(0.001, PAUSE_MS / 100 + 2)
    expect(c.audio.played.map((p) => p.level)).toEqual([0.25])
    expect(c.now()).toMatchObject({ activity: 'speaking', speaking: 'a' })
    expect(stateLine(c.now(), PAIR)).toBe('Speaking Hindi')
    expect(c.t.level()).toBe(0.3)
  })

  it('never takes a long sentence for a pause', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.1, 2)
    c.intoHi().say(spoken(0.25, 0.5))
    // Six seconds of talk, words and the short gaps between them: the translation waits for the end.
    for (let i = 0; i < 60; i++) {
      await c.hear(i % 3 === 2 ? 0.03 : 0.1)
      expect(c.audio.played).toEqual([])
    }
    expect(c.now()).toMatchObject({ activity: 'listening', talking: true })
    await c.hear(0.001, PAUSE_MS / 100 + 2)
    expect(c.audio.played).toHaveLength(1)
  })

  it('never takes a page that stalls for a pause: the pause is quiet heard, not time on the clock', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 3)
    c.intoHi().say(spoken(0.25, 0.5))
    // The page is busy for two seconds: no sound comes in, though the clock and its timers run on.
    await c.pass(2000)
    expect(c.audio.played).toEqual([])
    // The speaker was talking all along.
    await c.hear(0.2, 2)
    expect(c.audio.played).toEqual([])
    expect(c.now()).toMatchObject({ talking: true })
    await c.hear(0.001, PAUSE_MS / 100 + 2)
    expect(c.audio.played.map((p) => p.level)).toEqual([0.25])
  })

  it('ends the turn when the microphone goes silent altogether', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 3)
    c.intoHi().say(spoken(0.25, 0.5))
    await c.pass(SILENT_MIC_MS + 200)
    expect(c.audio.played.map((p) => p.level)).toEqual([0.25])
  })

  it('learns a room that has got noisier for good, and plays what waited', async () => {
    const c = await begin()
    c.ready()
    c.intoHi().say(spoken(0.25, 0.5))
    await c.hear(0.001)
    expect(c.audio.played).toHaveLength(1)
    await c.hear(0.001, 10)
    // A fan comes on, louder than a whisper and steady; then the next translation comes.
    await c.hear(0.05, 5)
    c.intoHi().say(spoken(0.25, 0.5))
    await c.hear(0.05, 30)
    expect(c.audio.played).toHaveLength(1)
    await c.hear(0.05, 40)
    expect(c.audio.played).toHaveLength(2)
  })

  it('sends silence, not the room, while a translation plays', async () => {
    const c = await begin()
    c.ready()
    c.intoHi().say(spoken(0.25, 2))
    const before = c.intoHi().frames.length
    // The speaker's echo is in the microphone; the sessions mustn't hear it.
    await c.hear(0.03, 5)
    const during = c.intoHi().frames.slice(before)
    expect(during).toHaveLength(5)
    expect(during.every(allZero)).toBe(true)
    expect(c.intoEn().frames.slice(before).every(allZero)).toBe(true)
  })

  it('lets someone cut in: the translation stops and their voice goes out', async () => {
    const c = await begin()
    c.ready()
    c.intoHi().say(spoken(0.25, 3))
    await c.hear(0.03, 2)
    expect(c.now().activity).toBe('speaking')
    const before = c.intoEn().frames.length
    await c.hear(0.2, 2)
    expect(c.audio.stops).toBe(1)
    const after = c.intoEn().frames.slice(before)
    // Their first syllables, kept from while the translation played, go out too.
    expect(after.some((f) => !allZero(f))).toBe(true)
    await c.hear(0.2)
    expect(allZero(c.intoEn().frames.at(-1)!)).toBe(false)
    expect(c.now()).toMatchObject({ activity: 'listening', talking: true })
  })

  it('says it’s translating after a pause with words heard, but never for ever', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 3)
    c.intoHi().say({ serverContent: { inputTranscription: { text: 'Hello there', languageCode: 'en' } } })
    await c.hear(0.001, PAUSE_MS / 100 + 2)
    expect(c.now().activity).toBe('translating')
    expect(stateLine(c.now(), PAIR)).toBe('Translating…')
    // No translation ever comes.
    await c.pass(TRANSLATE_MS + 200)
    expect(c.now().activity).toBe('listening')
    expect(c.now().hearing).toBeNull()
  })

  it('knows whose language it hears, until their translation plays', async () => {
    const c = await begin()
    c.ready()
    await c.hear(0.2, 2)
    expect(c.now()).toMatchObject({ activity: 'listening', hearing: null })
    // Hindi is written out by both sessions, and kept from the one that translates into English.
    for (const s of [c.intoHi(), c.intoEn()]) s.say({ serverContent: { inputTranscription: { text: 'दो किलोमीटर।', languageCode: 'hi' } } })
    await c.hear(0.2)
    expect(c.now()).toMatchObject({ activity: 'listening', hearing: 'b' })
    await c.hear(0.001, PAUSE_MS / 100 + 2)
    expect(c.now()).toMatchObject({ activity: 'translating', hearing: 'b' })
    c.intoEn().say(spoken(0.25, 0.5))
    await c.hear(0.001)
    expect(c.now()).toMatchObject({ activity: 'speaking', speaking: 'b', hearing: null })
  })

  it('goes back to listening once the translation has been spoken', async () => {
    const c = await begin()
    c.ready()
    c.intoHi().say(spoken(0.25, 0.3))
    await c.hear(0.001)
    expect(c.now().activity).toBe('speaking')
    for (let i = 0; i < 10; i++) {
      c.intoHi().say(spoken(0))
      await c.hear(0.001)
    }
    expect(c.now()).toMatchObject({ activity: 'listening', speaking: null })
  })

  it('shows a dropped connection, and carries on when it’s back', async () => {
    const c = await begin()
    c.ready()
    await c.pass(100)
    c.intoHi().drop(1006)
    await c.pass(100)
    expect(c.now()).toMatchObject({ activity: 'listening', connection: 'reconnecting' })
    expect(stateLine(c.now(), PAIR)).toBe('Reconnecting…')
    await c.pass(1000)
    c.intoHi().open()
    c.intoHi().ready()
    await c.pass(100)
    expect(c.now()).toMatchObject({ activity: 'listening', connection: 'ok' })
  })

  it('stops with a plain reason when the quota is used up, and lets go of the microphone', async () => {
    const c = await begin()
    c.ready()
    c.intoEn().drop(1011, 'Quota exceeded for this API key')
    expect(c.now()).toEqual({ ...IDLE, activity: 'error', problem: 'quota' })
    expect(c.audio.micOn).toBe(false)
    expect(c.audio.closed).toBe(true)
    expect(c.intoHi().closed).toBe(true)
    expect(stateLine(c.now(), PAIR)).toBe('Stopped')
  })

  it('stops cleanly when asked', async () => {
    const c = await begin()
    c.ready()
    c.t.stop()
    expect(c.now()).toEqual(IDLE)
    expect(c.audio.micOn).toBe(false)
    expect(c.net.sockets.every((s) => s.closed)).toBe(true)
    const count = c.seen.length
    await c.pass(5000)
    expect(c.seen).toHaveLength(count)
    expect(c.t.level()).toBe(0)
  })

  it('clears the captions and goes on', async () => {
    const c = await begin()
    c.ready()
    c.intoHi().say({ serverContent: { inputTranscription: { text: 'Hi', languageCode: 'en' } } })
    c.t.clearTurns()
    expect(c.turns()!.list).toEqual([])
    c.intoHi().say({ serverContent: { inputTranscription: { text: 'Again', languageCode: 'en' } } })
    expect(c.turns()!.list.map((x) => x.said)).toEqual(['Again'])
  })
})
