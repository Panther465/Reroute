// Sound as Google's Live API takes and gives it: the microphone goes out as 16 kHz mono 16-bit PCM (little-endian,
// base64 in JSON), the translation comes back as 24 kHz mono 16-bit PCM.

export const SEND_RATE = 16_000
export const SPOKEN_RATE = 24_000

/** Root-mean-square loudness of a stretch of samples (0 … 1). */
export function rms(samples: Float32Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}

/**
 * Down to 16 kHz by averaging each output sample's share of the input (a box filter): cheap, and it keeps the
 * hiss above 8 kHz from folding back into the speech band the way picking single samples would.
 */
export function downsample(samples: Float32Array, rate: number, to = SEND_RATE): Float32Array {
  if (rate === to) return samples
  if (rate < to) throw new Error(`Can't raise ${rate} Hz to ${to} Hz`)
  const ratio = rate / to
  const out = new Float32Array(Math.floor(samples.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const start = i * ratio
    const end = start + ratio
    let sum = 0
    let weight = 0
    for (let j = Math.floor(start); j < Math.ceil(end) && j < samples.length; j++) {
      // The first and last input samples may only partly fall in this output sample.
      const w = Math.min(j + 1, end) - Math.max(j, start)
      sum += samples[j] * w
      weight += w
    }
    out[i] = weight ? sum / weight : 0
  }
  return out
}

/** Samples (−1 … 1) as 16-bit little-endian PCM bytes, clipped. */
export function toPcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true)
  }
  return bytes
}

/** 16-bit little-endian PCM bytes as samples (an odd last byte is dropped). */
export function fromPcm16(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Float32Array(bytes.byteLength >> 1)
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  const STEP = 0x4000
  // A piece at a time: spreading a whole second of audio into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += STEP) text += String.fromCharCode(...bytes.subarray(i, i + STEP))
  return btoa(text)
}

export function base64ToBytes(data: string): Uint8Array {
  const text = atob(data)
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
  return out
}

/** A frame from the microphone, ready to send: 16 kHz PCM in base64. */
export function encodeFrame(samples: Float32Array, rate: number): string {
  return bytesToBase64(toPcm16(downsample(samples, rate)))
}

/** The same length of silence, sent while the translation plays (so the speaker can't hear itself translated). */
export function silentFrame(samples: Float32Array, rate: number): string {
  return bytesToBase64(new Uint8Array(Math.floor(samples.length / (rate / SEND_RATE)) * 2))
}

/** The rate in a mime type such as "audio/pcm;rate=24000", or the Live API's usual 24 kHz. */
export function rateOf(mimeType: string | undefined): number {
  const m = /rate=(\d+)/.exec(mimeType ?? '')
  return m ? Number(m[1]) : SPOKEN_RATE
}
