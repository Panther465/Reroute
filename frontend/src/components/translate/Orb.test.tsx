import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ease, flowOf, hueOf, loudnessToLift, moodOf, Orb, orbWords, soundingSide, turnOf } from './Orb'

const EN_HI = { a: 'en', b: 'hi' }
const native = (w: ReturnType<typeof orbWords>) => {
  if (!w) return null
  if (w.kind === 'pair') return [w.kind, w.first.native, w.second.native]
  if (w.kind === 'translating') return [w.kind, w.from.native, w.to.native]
  return [w.kind, w.lang.native]
}

describe('the orb', () => {
  it('waits quietly while the connection is down, and otherwise follows the conversation', () => {
    expect(moodOf('listening', 'ok')).toBe('listening')
    expect(moodOf('listening', 'reconnecting')).toBe('waiting')
    expect(moodOf('listening', 'offline')).toBe('waiting')
    expect(moodOf('starting', 'connecting')).toBe('starting')
    // Speaking what it already has goes on while it reconnects.
    expect(moodOf('speaking', 'reconnecting')).toBe('speaking')
    expect(moodOf('error', 'ok')).toBe('error')
  })

  it('shows the two languages at rest, then the one it hears, the two as it translates, and the one it speaks', () => {
    expect(native(orbWords('idle', null, null, EN_HI, EN_HI))).toEqual(['pair', 'English', 'हिन्दी'])
    expect(native(orbWords('listening', null, null, EN_HI, EN_HI))).toEqual(['pair', 'English', 'हिन्दी'])
    expect(native(orbWords('listening', 'b', null, EN_HI, EN_HI))).toEqual(['hearing', 'हिन्दी'])
    expect(native(orbWords('translating', 'b', null, EN_HI, EN_HI))).toEqual(['translating', 'हिन्दी', 'English'])
    // Speaking the Hindi speaker's words: in English.
    expect(native(orbWords('speaking', null, 'b', EN_HI, EN_HI))).toEqual(['speaking', 'English'])
    expect(orbWords('error', null, null, EN_HI, EN_HI)).toBeNull()
  })

  it('shows the pickers’ order at rest, and the conversation’s own sides while it goes on', () => {
    const swapped = { a: 'hi', b: 'en' }
    expect(native(orbWords('listening', null, null, swapped, EN_HI))).toEqual(['pair', 'हिन्दी', 'English'])
    expect(native(orbWords('listening', 'a', null, swapped, EN_HI))).toEqual(['hearing', 'English'])
  })

  it('takes the colour of the language it hears or speaks', () => {
    expect(hueOf('listening', soundingSide('listening', 'a', null))).toBe('green')
    expect(hueOf('listening', soundingSide('listening', 'b', null))).toBe('blue')
    // Translating or speaking the first person's words: into the second language, blue.
    expect(hueOf('translating', soundingSide('translating', 'a', null))).toBe('blue')
    expect(hueOf('speaking', soundingSide('speaking', null, 'a'))).toBe('blue')
    expect(hueOf('speaking', soundingSide('speaking', null, 'b'))).toBe('green')
    expect(hueOf('idle', null)).toBe('green')
    expect(hueOf('waiting', 'b')).toBe('grey')
    expect(hueOf('error', 'a')).toBe('red')
  })

  it('stirs at a murmur and fills out at talking level', () => {
    expect(loudnessToLift(0)).toBe(0)
    expect(loudnessToLift(0.001)).toBe(0)
    expect(loudnessToLift(-1)).toBe(0)
    expect(loudnessToLift(0.01)).toBeGreaterThan(0.15)
    expect(loudnessToLift(0.05)).toBeGreaterThan(0.5)
    expect(loudnessToLift(0.05)).toBeLessThan(loudnessToLift(0.1))
    expect(loudnessToLift(0.2)).toBe(1)
  })

  it('settles the same way at any frame rate, so it moves alike on every screen', () => {
    // Half a second at 60 frames a second, and at 120.
    let at60 = 0
    let at120 = 0
    for (let i = 0; i < 30; i++) at60 = ease(at60, 1, 1 / 60, 0.45)
    for (let i = 0; i < 60; i++) at120 = ease(at120, 1, 1 / 120, 0.45)
    expect(at60).toBeCloseTo(at120, 10)
    expect(at60).toBeCloseTo(1 - Math.exp(-0.5 / 0.45), 10)
    // Never overshoots, and a frame of no time moves nothing.
    expect(ease(0.2, 1, 10, 0.1)).toBeLessThanOrEqual(1)
    expect(ease(0.2, 1, 0, 0.1)).toBe(0.2)
  })

  it('drifts at rest, flows livelier with a voice, and turns while it translates', () => {
    expect(flowOf('idle', 1)).toBe(flowOf('idle', 0))
    expect(flowOf('listening', 1)).toBeGreaterThan(flowOf('listening', 0))
    expect(flowOf('speaking', 1)).toBeLessThan(0.5)
    expect(flowOf('error', 0)).toBeLessThan(flowOf('idle', 0))
    expect(turnOf('translating')).toBeGreaterThan(turnOf('listening'))
  })

  it('is a picture only: hidden from screen readers, with its mood and colour on it', () => {
    const { container } = render(<Orb activity="speaking" connection="ok" hearing={null} speaking="a" shown={EN_HI} sides={EN_HI} level={() => 0} />)
    const canvas = container.querySelector('canvas')!
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.dataset.mood).toBe('speaking')
    expect(canvas.dataset.hue).toBe('blue')
    const words = container.querySelector('[aria-hidden="true"].pointer-events-none')!
    expect(words.textContent).toBe('हिन्दी')
    // No graphics card here (jsdom): a still sphere stands in.
    expect(container.querySelector('[data-flat]')).not.toBeNull()
  })
})
