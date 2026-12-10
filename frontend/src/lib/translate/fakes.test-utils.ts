// Stand-ins for the network and the sound system, for the translator's tests.

import { ApiError } from '@/api/client'
import type { AudioIO } from './conversation'
import type { LinkDeps, Pass, SocketHandlers } from './link'
import { bytesToBase64, toPcm16 } from './pcm'

export class FakeSocket {
  sent: Record<string, unknown>[] = []
  closed = false
  constructor(
    readonly url: string,
    readonly on: SocketHandlers,
  ) {}
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }
  close() {
    this.closed = true
  }
  get token() {
    return new URL(this.url).searchParams.get('access_token')
  }
  open() {
    this.on.open()
  }
  ready() {
    this.on.message(JSON.stringify({ setupComplete: {} }))
  }
  say(message: unknown) {
    this.on.message(JSON.stringify(message))
  }
  drop(code = 1006, reason = '') {
    this.on.close(code, reason)
  }
  /** The audio frames sent so far (base64). */
  get frames(): string[] {
    return this.sent.flatMap((m) => {
      const audio = (m.realtimeInput as { audio?: { data: string } } | undefined)?.audio
      return audio ? [audio.data] : []
    })
  }
}

export function fakeNetwork() {
  const sockets: FakeSocket[] = []
  const passes: { into: string; pair: string[]; resume: string | null }[] = []
  const state = { refuse: null as unknown, online: true }
  const deps: LinkDeps = {
    pass: async (into, pair, resume): Promise<Pass> => {
      passes.push({ into, pair: [...pair], resume })
      if (state.refuse) throw state.refuse
      return { token: `pass-${into}-${passes.length}`, url: 'wss://google.test/live', model: 'models/translate-test' }
    },
    socket: (url, on) => {
      const s = new FakeSocket(url, on)
      sockets.push(s)
      return s
    },
    online: () => state.online,
  }
  /** The latest socket for one language. */
  const into = (code: string) => sockets.filter((s) => s.token?.startsWith(`pass-${code}-`)).at(-1)!
  return { deps, sockets, passes, state, into }
}

export const refused = (status: number, code: string) => new ApiError(status, code, 'no')
export const offlineError = () => new ApiError(0, 'OFFLINE', 'offline')

/** Google's translated sound: `seconds` of a tone at `level` (0 for its silence), 24 kHz PCM in base64. */
export function spoken(level: number, seconds = 0.1) {
  return {
    serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: bytesToBase64(toPcm16(new Float32Array(Math.round(24_000 * seconds)).fill(level))) } }] } },
  }
}

export class FakeAudio implements AudioIO {
  t = 0
  end = 0
  played: { level: number; seconds: number }[] = []
  stops = 0
  micOn = false
  closed = false
  denied: unknown = null
  private onFrame: ((samples: Float32Array, rate: number) => void) | null = null

  async startMic(onFrame: (samples: Float32Array, rate: number) => void) {
    if (this.denied) throw this.denied
    this.onFrame = onFrame
    this.micOn = true
  }
  stopMic() {
    this.micOn = false
  }
  /** A tenth of a second at the microphone, at this loudness. */
  hear(level: number) {
    if (this.micOn) this.onFrame?.(new Float32Array(1600).fill(level), 16_000)
  }
  play(samples: Float32Array, rate: number) {
    const at = Math.max(this.t, this.end)
    this.played.push({ level: samples[0], seconds: samples.length / rate })
    this.end = at + samples.length / rate
    return this.end
  }
  stop() {
    this.stops++
    this.end = this.t
  }
  now() {
    return this.t
  }
  outputLevel() {
    return 0.3
  }
  close() {
    this.closed = true
  }
}
