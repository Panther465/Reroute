// The translator's microphone (src/lib/translate/web.ts): it hands the page a tenth of a second of sound at a
// time, which the page turns into 16 kHz PCM for Google. Served from the site itself, so the security policy lets
// it load as an audio worklet.
class TranslateMic extends AudioWorkletProcessor {
  constructor() {
    super()
    // The size is kept apart: a frame handed to the page is moved there, and its own length reads 0 afterwards.
    this.size = Math.round(sampleRate / 10)
    this.frame = new Float32Array(this.size)
    this.at = 0
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0]
    if (input) {
      for (let i = 0; i < input.length; i++) {
        this.frame[this.at++] = input[i]
        if (this.at === this.size) {
          this.port.postMessage(this.frame, [this.frame.buffer])
          this.frame = new Float32Array(this.size)
          this.at = 0
        }
      }
    }
    return true
  }
}

registerProcessor('translate-mic', TranslateMic)
