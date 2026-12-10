import { describe, expect, it } from 'vitest'
import { GAP_S, Player, SKIP_MAX_S, STALL_S, TAIL_S, type Output } from './player'

const RATE = 1000
/** A tenth of a second of speech (`level`) or silence (0), at 1 kHz so the numbers stay small. */
const chunk = (level: number, seconds = 0.1) => new Float32Array(Math.round(seconds * RATE)).fill(level)

class FakeOut implements Output {
  t = 0
  end = 0
  played: { level: number; at: number; seconds: number }[] = []
  stops = 0
  play(samples: Float32Array, rate: number) {
    const at = Math.max(this.t, this.end)
    const seconds = samples.length / rate
    this.played.push({ level: samples[0], at, seconds })
    this.end = at + seconds
    return this.end
  }
  stop() {
    this.stops++
    this.end = this.t
  }
  now() {
    return this.t
  }
}

function setup() {
  const out = new FakeOut()
  return { out, player: new Player(out) }
}

/** The stream as Google sends it, a tenth of a second at a time, with the clock moving on. */
function stream(out: FakeOut, player: Player, side: 'a' | 'b', levels: number[]) {
  for (const level of levels) {
    player.push(side, chunk(level), RATE)
    out.t += 0.1
    player.update()
  }
}

describe('playing the translations', () => {
  it('plays speech and the pauses inside it, but not the silence before or after', () => {
    const { out, player } = setup()
    stream(out, player, 'a', [0, 0, 0, 0.25, 0.25, 0, 0.25, ...Array(12).fill(0)])
    const levels = out.played.map((p) => p.level)
    // Leading silence dropped; the short pause kept; trailing silence only up to the gap that ends it.
    expect(levels.slice(0, 4)).toEqual([0.25, 0.25, 0, 0.25])
    expect(levels.filter((l) => l === 0).length).toBeLessThanOrEqual(1 + Math.round(GAP_S * 10))
  })

  it('is audible while a translation plays, and for the room’s echo after', () => {
    const { out, player } = setup()
    expect(player.audible()).toBe(false)
    player.push('a', chunk(0.5, 1), RATE)
    expect(player.audible()).toBe(true)
    expect(player.speaking()).toBe('a')
    out.t = 1
    stream(out, player, 'a', Array(8).fill(0))
    expect(player.speaking()).toBeNull()
    expect(player.audible()).toBe(out.t < 1 + TAIL_S)
    out.t = 2
    expect(player.audible()).toBe(false)
  })

  it('holds translations while someone talks, then plays them when they pause', () => {
    const { out, player } = setup()
    player.hold(true)
    stream(out, player, 'a', [0.25, 0.25, 0.25])
    expect(out.played).toHaveLength(0)
    expect(player.waiting()).toBe(true)
    expect(player.audible()).toBe(false)
    player.hold(false)
    expect(out.played.map((p) => p.level)).toEqual([0.25, 0.25, 0.25])
    expect(player.audible()).toBe(true)
  })

  it('lets a translation already playing finish though someone starts talking', () => {
    const { out, player } = setup()
    player.push('a', chunk(0.25), RATE)
    player.hold(true)
    player.push('a', chunk(0.25), RATE)
    expect(out.played).toHaveLength(2)
  })

  it('speaks one person’s translation at a time, first come first', () => {
    const { out, player } = setup()
    player.hold(true)
    player.push('b', chunk(0.75), RATE)
    out.t += 0.05
    player.push('a', chunk(0.25), RATE)
    player.hold(false)
    expect(out.played.map((p) => p.level)).toEqual([0.75])
    expect(player.speaking()).toBe('b')
    // B's stream goes quiet; once its translation has played, A's follows.
    out.t = 0.25
    stream(out, player, 'b', Array(8).fill(0))
    expect(out.played.map((p) => p.level).filter((l) => l > 0)).toEqual([0.75, 0.25])
    expect(player.speaking()).toBe('a')
  })

  it('stops at once on a barge-in and drops the rest of that translation', () => {
    const { out, player } = setup()
    stream(out, player, 'a', [0.25, 0.25])
    player.bargeIn()
    expect(out.stops).toBe(1)
    expect(player.audible()).toBe(false)
    const before = out.played.length
    // The rest of the cut-off sentence keeps streaming: dropped.
    stream(out, player, 'a', [0.25, 0.25, 0.25])
    expect(out.played).toHaveLength(before)
    // After a short silence, the next translation plays again.
    stream(out, player, 'a', [0, 0, 0, 0.5])
    expect(out.played.at(-1)!.level).toBe(0.5)
  })

  it('drops a cut-off translation for a while at most, if its stream never pauses', () => {
    const { out, player } = setup()
    stream(out, player, 'a', [0.25])
    player.bargeIn()
    const before = out.played.length
    stream(out, player, 'a', Array(Math.round(SKIP_MAX_S * 10) + 3).fill(0.25))
    expect(out.played.length).toBeGreaterThan(before)
  })

  it('finishes a translation whose stream stops arriving (a dropped connection)', () => {
    const { out, player } = setup()
    player.push('a', chunk(0.25), RATE)
    expect(player.speaking()).toBe('a')
    out.t = 0.1 + STALL_S + 0.01
    player.update()
    expect(player.speaking()).toBeNull()
  })

  it('clears everything', () => {
    const { out, player } = setup()
    player.hold(true)
    player.push('a', chunk(0.25), RATE)
    player.clear()
    expect(player.waiting()).toBe(false)
    player.hold(false)
    expect(out.played).toHaveLength(0)
  })
})
