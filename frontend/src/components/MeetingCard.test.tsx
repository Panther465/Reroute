import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { meetingNow } from '@/lib/meeting'
import { getState, setState } from '@/lib/store'
import { buildDay } from '@/lib/timeline'
import { goldenTrip } from '@/test/fixtures'

const checkIn = vi.hoisted(() => vi.fn())
vi.mock('@/lib/actions', () => ({ checkIn }))

import { InMeetingCard } from './MeetingCard'

afterEach(() => {
  checkIn.mockClear()
  setState({ debriefOpen: null })
})

describe('Today during a meeting', () => {
  it('says until when, and "Ended early?" ends it (with Undo) and opens the debrief', () => {
    const trip = goldenTrip('10:30')
    const view = buildDay(trip, 630)!
    const meeting = meetingNow(trip, view)!
    render(<InMeetingCard meeting={meeting} view={view} clock={630} />)
    screen.getByText('30 min left')
    fireEvent.click(screen.getByRole('button', { name: 'Ended early? Debrief now' }))
    expect(checkIn).toHaveBeenCalledWith('trip-001', view, 630, 'task-meet')
    expect(getState().debriefOpen?.taskId).toBe('task-meet')
  })
})
