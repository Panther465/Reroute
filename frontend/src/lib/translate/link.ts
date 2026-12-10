// One direction of the conversation: a Gemini Live session that hears both people and speaks one language (the
// server's pass locks the language in: POST /v1/translate/live). It keeps itself connected:
// - Google moves a connection on every ten minutes or so and warns first (goAway): a new session starts beside the
//   old one, picks up where it was (Google's resumption handle) and takes over once it's ready, so nothing is cut.
// - A dropped connection comes back on its own, a few tries with growing waits; offline, it waits for the network.
// - What's said while it reconnects is kept (the last few seconds) and sent once it's back.
// - Google's or the server's "no" (no key, quota used up, too many tries) ends it with a reason to show.
//
// The pass and the socket are passed in, so all of it runs in tests without a network.

import { ApiError } from '@/api/client'

export type Problem = 'mic' | 'no-mic' | 'insecure' | 'off' | 'quota' | 'limited' | 'unreachable'

export interface Pass {
  token: string
  url: string
  model: string
}

export interface SocketHandlers {
  open(): void
  message(data: string | ArrayBuffer): void
  close(code: number, reason: string): void
}

export interface SocketHandle {
  send(data: string): void
  close(): void
}

export interface LinkDeps {
  pass(into: string, pair: readonly [string, string], resume: string | null): Promise<Pass>
  socket(url: string, on: SocketHandlers): SocketHandle
  online(): boolean
}

export type LinkStatus = 'connecting' | 'ready' | 'reconnecting' | 'offline' | 'failed' | 'stopped'

export interface LinkEvents {
  status(status: LinkStatus): void
  /** A piece of what someone said, with the language Google heard. */
  heard(text: string, language: string | undefined): void
  /** A piece of the translation, as it's spoken. */
  spoke(text: string): void
  /** The translation's sound (silence included: the model streams without a break). */
  audio(pcm: string, mimeType: string | undefined): void
  failed(problem: Problem): void
}

/** Google must set a session up within this long, or it's tried again. */
export const READY_MS = 12_000
/** Waits before each new try after a drop; one more failure after the last ends the conversation. */
export const RETRY_MS = [500, 1000, 2000, 4000, 8000]
/** The old session keeps playing what it had for this long after the new one takes over. */
export const RETIRE_MS = 3000
/** Seconds of speech kept while reconnecting (frames of a tenth of a second). */
export const BACKLOG_FRAMES = 80

const QUOTA = /quota|exhausted|exceeded|billing/i

/** What a refused pass means: a reason to stop and say, or something worth trying again. */
export function passProblem(err: unknown): Problem | 'offline' | 'retry' {
  if (!(err instanceof ApiError)) return 'retry'
  if (err.offline) return 'offline'
  if (err.status === 404) return 'off'
  if (err.status === 429) return 'limited'
  if (err.code === 'QUOTA_EXHAUSTED') return 'quota'
  if (err.status >= 500) return 'retry'
  return 'unreachable'
}

interface Conn {
  socket: SocketHandle
  ready: boolean
  retiring: boolean
  timer?: ReturnType<typeof setTimeout>
}

interface ServerMessage {
  setupComplete?: unknown
  goAway?: unknown
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean }
  serverContent?: {
    inputTranscription?: { text?: string; languageCode?: string }
    outputTranscription?: { text?: string }
    modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] }
  }
}

export class Link {
  private conn: Conn | null = null
  /** A session starting up to replace `conn` (Google's goAway). */
  private next: Conn | null = null
  private handle: string | null = null
  private backlog: string[] = []
  private tries = 0
  private retry?: ReturnType<typeof setTimeout>
  private waitingForNetwork = false
  private everReady = false
  private current: LinkStatus = 'connecting'

  constructor(
    readonly into: string,
    private readonly pair: readonly [string, string],
    private readonly deps: LinkDeps,
    private readonly events: LinkEvents,
  ) {}

  get status(): LinkStatus {
    return this.current
  }

  get ready(): boolean {
    return !!this.conn?.ready
  }

  start() {
    void this.connect(false)
  }

  /** A tenth of a second of the microphone (16 kHz PCM, base64). */
  send(frame: string) {
    const c = this.conn
    if (c?.ready) {
      try {
        c.socket.send(JSON.stringify({ realtimeInput: { audio: { data: frame, mimeType: 'audio/pcm;rate=16000' } } }))
        return
      } catch {
        /* closing: its close event reconnects, and this frame waits with the others */
      }
    }
    this.backlog.push(frame)
    if (this.backlog.length > BACKLOG_FRAMES) this.backlog.shift()
  }

  /** The network is back. */
  online() {
    if (this.over) return
    if (this.waitingForNetwork) {
      this.waitingForNetwork = false
      this.tries = 0
      void this.connect(false)
    } else if (this.current === 'offline') {
      // It never actually dropped.
      this.set(this.conn?.ready ? 'ready' : this.everReady ? 'reconnecting' : 'connecting')
    }
  }

  /** The network went: say so at once (the socket may take a while to notice). */
  offline() {
    if (!this.over) this.set('offline')
  }

  stop() {
    if (this.over) return
    this.set('stopped')
    this.teardown()
  }

  private get over() {
    return this.current === 'stopped' || this.current === 'failed'
  }

  private set(status: LinkStatus) {
    if (this.current === status) return
    this.current = status
    this.events.status(status)
  }

  private fail(problem: Problem) {
    if (this.over) return
    this.set('failed')
    this.teardown()
    this.events.failed(problem)
  }

  private teardown() {
    clearTimeout(this.retry)
    for (const c of [this.conn, this.next]) if (c) this.shut(c)
    this.conn = null
    this.next = null
    this.backlog = []
  }

  private async connect(replacing: boolean) {
    if (this.over) return
    if (!this.deps.online()) return this.waitForNetwork()
    if (!replacing) this.set(this.everReady ? 'reconnecting' : 'connecting')
    let pass: Pass
    try {
      pass = await this.deps.pass(this.into, this.pair, this.handle)
    } catch (err) {
      if (this.over) return
      const problem = passProblem(err)
      if (problem === 'offline' && !this.deps.online()) return this.waitForNetwork()
      if (problem === 'offline' || problem === 'retry') return this.tryAgain(replacing)
      return this.fail(problem)
    }
    if (this.over) return
    const conn: Conn = { socket: null as unknown as SocketHandle, ready: false, retiring: false }
    if (replacing) this.next = conn
    else this.conn = conn
    conn.timer = setTimeout(() => {
      // Google never set the session up: it's tried again rather than waiting for ever.
      this.closed(conn, 4000, 'no setup')
      this.shut(conn)
    }, READY_MS)
    const model = pass.model.replace(/^models\//, '')
    conn.socket = this.deps.socket(`${pass.url}?access_token=${encodeURIComponent(pass.token)}`, {
      // The pass already holds the whole setup: the session only has to name its model.
      open: () => this.post(conn, { setup: { model: `models/${model}` } }),
      message: (data) => this.received(conn, data),
      close: (code, reason) => this.closed(conn, code, reason),
    })
  }

  private received(conn: Conn, raw: string | ArrayBuffer) {
    if (this.over) return
    let msg: ServerMessage
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as ServerMessage
    } catch {
      return
    }
    if (msg.setupComplete !== undefined) return this.isReady(conn)
    const update = msg.sessionResumptionUpdate
    if (update?.newHandle && update.resumable !== false && !conn.retiring) this.handle = update.newHandle
    if (msg.goAway !== undefined && conn === this.conn && !this.next) void this.connect(true)
    const content = msg.serverContent
    if (!content) return
    if (content.inputTranscription?.text) this.events.heard(content.inputTranscription.text, content.inputTranscription.languageCode)
    if (content.outputTranscription?.text) this.events.spoke(content.outputTranscription.text)
    for (const part of content.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) this.events.audio(part.inlineData.data, part.inlineData.mimeType)
    }
  }

  private isReady(conn: Conn) {
    clearTimeout(conn.timer)
    conn.ready = true
    this.tries = 0
    if (conn === this.next) {
      // The replacement takes over; the old session finishes what it was saying, then goes.
      const old = this.conn
      this.conn = conn
      this.next = null
      if (old) {
        old.retiring = true
        setTimeout(() => this.shut(old), RETIRE_MS)
      }
    }
    for (const frame of this.backlog.splice(0)) this.send(frame)
    this.everReady = true
    this.set('ready')
  }

  private closed(conn: Conn, code: number, reason: string) {
    clearTimeout(conn.timer)
    if (this.over || conn.retiring) return
    if (QUOTA.test(reason)) return this.fail('quota')
    // A handle Google won't take (too old, or from another setup): carry on without it.
    if (code === 1007 || code === 1008) this.handle = null
    if (conn === this.next) {
      this.next = null
      // The old session may still be working: try the hand-over again; if it's gone too, start afresh.
      return this.tryAgain(!!this.conn?.ready)
    }
    if (conn !== this.conn) return
    this.conn = null
    // A replacement already on its way takes over when it's ready.
    if (this.next) return this.set('reconnecting')
    this.tryAgain(false)
  }

  private tryAgain(replacing: boolean) {
    if (this.over) return
    if (!this.deps.online()) return this.waitForNetwork()
    if (this.tries >= RETRY_MS.length) return this.fail('unreachable')
    const wait = RETRY_MS[this.tries++]
    if (!replacing) this.set(this.everReady ? 'reconnecting' : 'connecting')
    clearTimeout(this.retry)
    this.retry = setTimeout(() => void this.connect(replacing && !!this.conn?.ready), wait)
  }

  private waitForNetwork() {
    if (this.over) return
    this.waitingForNetwork = true
    this.set('offline')
  }

  private post(conn: Conn, message: unknown) {
    try {
      conn.socket.send(JSON.stringify(message))
    } catch {
      /* closing: the close event handles it */
    }
  }

  private shut(conn: Conn) {
    clearTimeout(conn.timer)
    conn.retiring = true
    try {
      conn.socket?.close()
    } catch {
      /* already closed */
    }
  }
}
