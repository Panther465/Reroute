import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The microphone worklet (public/audio/translate-mic.js) runs in the browser's audio thread; here it runs with the
// same globals, and its frames move to the page the way the browser moves them: transferred, leaving them empty.
function loadWorklet(sampleRate: number) {
  const source = readFileSync(join(process.cwd(), 'public/audio/translate-mic.js'), 'utf8')
  let Processor: (new () => { process(inputs: Float32Array[][]): boolean; port: { postMessage: (data: Float32Array, transfer: ArrayBuffer[]) => void } }) | null = null
  class AudioWorkletProcessor {
    port = { postMessage: (_data: Float32Array, _transfer: ArrayBuffer[]) => {} }
  }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', source)(
    AudioWorkletProcessor,
    (_name: string, cls: typeof Processor) => (Processor = cls),
    sampleRate,
  )
  const mic = new Processor!()
  const frames: Float32Array[] = []
  mic.port.postMessage = (data, transfer) => frames.push(structuredClone(data, { transfer }))
  return { mic, frames }
}

describe('the microphone worklet', () => {
  it('hands over a tenth of a second at a time, for as long as the microphone runs', () => {
    const { mic, frames } = loadWorklet(48000)
    const quantum = new Float32Array(128).fill(0.25)
    // Two seconds of sound, in the browser's 128-sample blocks.
    for (let i = 0; i < 750; i++) expect(mic.process([[quantum]])).toBe(true)
    expect(frames).toHaveLength(20)
    expect(frames.every((f) => f.length === 4800 && f[0] === 0.25 && f[4799] === 0.25)).toBe(true)
  })

  it('waits quietly while the microphone has nothing connected', () => {
    const { mic, frames } = loadWorklet(44100)
    expect(mic.process([[]])).toBe(true)
    expect(mic.process([])).toBe(true)
    expect(frames).toEqual([])
  })
})
