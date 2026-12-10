import { describe, expect, it } from 'vitest'
import { base64ToBytes, bytesToBase64, downsample, encodeFrame, fromPcm16, rateOf, rms, silentFrame, toPcm16 } from './pcm'

describe('sound for the Live API', () => {
  it('measures loudness', () => {
    expect(rms(new Float32Array(0))).toBe(0)
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5)
  })

  it('brings 48 kHz down to 16 kHz, keeping the level', () => {
    const tone = new Float32Array(4800).fill(0.25)
    const out = downsample(tone, 48_000)
    expect(out).toHaveLength(1600)
    expect(out[0]).toBeCloseTo(0.25)
    expect(out[1599]).toBeCloseTo(0.25)
    // 44.1 kHz doesn't divide evenly.
    expect(downsample(new Float32Array(4410).fill(-0.5), 44_100)).toHaveLength(1600)
    expect(downsample(new Float32Array(4410).fill(-0.5), 44_100)[800]).toBeCloseTo(-0.5)
    const same = new Float32Array(10)
    expect(downsample(same, 16_000)).toBe(same)
    expect(() => downsample(same, 8000)).toThrow()
  })

  it('averages away what’s too high to keep', () => {
    // A tone at 24 kHz (+1, −1, …) has no place at 16 kHz: it mustn't come back as a loud low tone.
    const shrill = Float32Array.from({ length: 4800 }, (_, i) => (i % 2 ? -1 : 1))
    expect(rms(downsample(shrill, 48_000))).toBeLessThan(0.4)
  })

  it('turns samples into 16-bit PCM and back, clipping what’s too loud', () => {
    const bytes = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2, -2]))
    expect(bytes).toHaveLength(14)
    const back = fromPcm16(bytes)
    expect(back[1]).toBeCloseTo(0.5, 3)
    expect(back[2]).toBeCloseTo(-0.5, 3)
    expect(back[5]).toBeCloseTo(1, 3)
    expect(back[6]).toBe(-1)
    // Little-endian: 0.5 is 0x4000 → 00 40; −0.5 is 0xC000 → 00 C0.
    expect([...bytes.subarray(2, 6)]).toEqual([0x00, 0x40, 0x00, 0xc0])
    expect(fromPcm16(new Uint8Array([1, 2, 3]))).toHaveLength(1)
  })

  it('round-trips base64, long stretches included', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256)
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
  })

  it('makes a frame to send, and a silent one of the same length', () => {
    const frame = new Float32Array(4800).fill(0.1)
    const sent = base64ToBytes(encodeFrame(frame, 48_000))
    expect(sent).toHaveLength(3200)
    const silent = base64ToBytes(silentFrame(frame, 48_000))
    expect(silent).toHaveLength(3200)
    expect(silent.every((b) => b === 0)).toBe(true)
  })

  it('reads the rate from the mime type', () => {
    expect(rateOf('audio/pcm;rate=24000')).toBe(24_000)
    expect(rateOf('audio/pcm;rate=16000')).toBe(16_000)
    expect(rateOf(undefined)).toBe(24_000)
  })
})
