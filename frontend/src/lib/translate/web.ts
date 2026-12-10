// The translator in the browser: the microphone and speaker through Web Audio, the passes from Reroute's server
// (POST /v1/translate/live) and the sockets to Google.

import { api, newKey } from '@/api/client'
import type { TranslateLive } from '@/api/types'
import { Translator, type AudioIO, type TranslatorEvents } from './conversation'
import type { Pair } from './languages'
import type { LinkDeps, SocketHandlers } from './link'
import type { Turns } from './turns'

/** The worklet that hands the page the microphone a tenth of a second at a time. */
const MIC_WORKLET = '/audio/translate-mic.js'

export class WebAudioIO implements AudioIO {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private stream: MediaStream | null = null
  private nodes: AudioNode[] = []
  private playing = new Set<AudioBufferSourceNode>()
  private endAt = 0
  private closed = false
  private wave = new Float32Array(1024)

  /** Make (and wake) the sound system. Call it straight from the tap: browsers only allow sound after one. */
  unlock(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 1024
      this.analyser.connect(this.ctx.destination)
    }
    void this.ctx.resume().catch(() => {})
    return this.ctx
  }

  async startMic(onFrame: (samples: Float32Array, rate: number) => void) {
    if (!navigator.mediaDevices?.getUserMedia) throw new TypeError('No microphone access on this page')
    const ctx = this.unlock()
    // The browser's echo cancelling keeps most of the translation out of the microphone; noise suppression and
    // gain control make one person across the table as clear as the one holding the phone.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    if (this.closed) {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    this.stream = stream
    const source = ctx.createMediaStreamSource(stream)
    // The microphone reaches no speaker: the tap ends in a silent gain.
    const sink = ctx.createGain()
    sink.gain.value = 0
    sink.connect(ctx.destination)
    let tap: AudioNode
    try {
      await ctx.audioWorklet.addModule(MIC_WORKLET)
      const node = new AudioWorkletNode(ctx, 'translate-mic')
      node.port.onmessage = (e: MessageEvent<Float32Array>) => onFrame(e.data, ctx.sampleRate)
      tap = node
    } catch {
      // No audio worklets: the older processor, on the page's own thread.
      const node = ctx.createScriptProcessor(2048, 1, 1)
      let frame = new Float32Array(Math.round(ctx.sampleRate / 10))
      let at = 0
      node.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0)
        for (const s of input) {
          frame[at++] = s
          if (at === frame.length) {
            onFrame(frame, ctx.sampleRate)
            frame = new Float32Array(frame.length)
            at = 0
          }
        }
      }
      tap = node
    }
    if (this.closed) return this.stopMic()
    source.connect(tap)
    tap.connect(sink)
    this.nodes = [source, tap, sink]
  }

  stopMic() {
    for (const node of this.nodes) node.disconnect()
    this.nodes = []
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
  }

  play(samples: Float32Array, rate: number): number {
    const ctx = this.ctx
    if (!ctx || this.closed) return this.now()
    const buffer = ctx.createBuffer(1, samples.length, rate)
    buffer.getChannelData(0).set(samples)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.analyser!)
    // Straight after what's already playing; after a pause, a moment from now.
    const at = Math.max(ctx.currentTime + 0.04, this.endAt)
    source.start(at)
    this.endAt = at + buffer.duration
    this.playing.add(source)
    source.onended = () => this.playing.delete(source)
    return this.endAt
  }

  stop() {
    for (const source of this.playing) {
      try {
        source.stop()
      } catch {
        /* not started, or over */
      }
    }
    this.playing.clear()
    this.endAt = 0
  }

  now(): number {
    return this.ctx?.currentTime ?? 0
  }

  outputLevel(): number {
    if (!this.analyser || !this.playing.size) return 0
    this.analyser.getFloatTimeDomainData(this.wave)
    let sum = 0
    for (const s of this.wave) sum += s * s
    return Math.sqrt(sum / this.wave.length)
  }

  close() {
    this.closed = true
    this.stopMic()
    this.stop()
    void this.ctx?.close().catch(() => {})
    this.ctx = null
    this.analyser = null
  }
}

function socket(url: string, on: SocketHandlers) {
  const ws = new WebSocket(url)
  ws.binaryType = 'arraybuffer'
  ws.onopen = () => on.open()
  ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => on.message(e.data)
  ws.onclose = (e) => on.close(e.code, e.reason)
  return {
    send: (data: string) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(data)
    },
    close: () => ws.close(1000),
  }
}

const deps: LinkDeps = {
  pass: (into, pair, resume) =>
    api.post<TranslateLive>('/v1/translate/live', { pair, into, ...(resume ? { resume } : {}) }, { idempotencyKey: newKey('translate'), timeoutMs: 15_000 }),
  socket,
  online: () => navigator.onLine,
}

/** A conversation, ready to start. Call it from the Start tap itself, so the browser lets it play sound. */
export function openTranslator(pair: Pair, turns: Turns, events: TranslatorEvents): Translator {
  const audio = new WebAudioIO()
  audio.unlock()
  return new Translator(pair, { ...deps, audio }, events, turns)
}

/** Keeps a phone's screen on while two people talk (where the browser can). */
export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')
    return () => void lock?.release().catch(() => {})
  } catch {
    return () => {}
  }
}
