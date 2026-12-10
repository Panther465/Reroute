import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { loudnessToLift, moodOf, Orb } from './Orb'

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

  it('keeps still in a quiet room and fills out for a raised voice', () => {
    expect(loudnessToLift(0)).toBe(0)
    expect(loudnessToLift(0.004)).toBe(0)
    expect(loudnessToLift(-1)).toBe(0)
    expect(loudnessToLift(0.05)).toBeGreaterThan(0.3)
    expect(loudnessToLift(0.05)).toBeLessThan(loudnessToLift(0.1))
    expect(loudnessToLift(0.5)).toBe(1)
  })

  it('is a picture only: hidden from screen readers, with its mood on it', () => {
    const { container } = render(<Orb activity="listening" connection="ok" level={() => 0} />)
    const canvas = container.querySelector('canvas')!
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(canvas.dataset.mood).toBe('listening')
  })
})
