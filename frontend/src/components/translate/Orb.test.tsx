import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { hueOf, loudnessToLift, moodOf, Orb, orbWords, soundingSide } from './Orb'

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

  it('is a picture only: hidden from screen readers, with its mood and colour on it', () => {
    const { container } = render(<Orb activity="speaking" connection="ok" hearing={null} speaking="a" shown={EN_HI} sides={EN_HI} level={() => 0} />)
    const canvas = container.querySelector('canvas')!
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.dataset.mood).toBe('speaking')
    expect(canvas.dataset.hue).toBe('blue')
    const words = container.querySelector('[aria-hidden="true"].pointer-events-none')!
    expect(words.textContent).toBe('हिन्दी')
  })
})
