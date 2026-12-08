import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Meeting } from './meeting'
import { getState, setState } from './store'

const rico = vi.hoisted(() => ({ has: true, sound: vi.fn() }))
vi.mock('./rico', () => ({
  get hasRico() {
    return rico.has
  },
  ricoSound: rico.sound,
}))

import { DEBRIEF_BUBBLE_MS, openDebrief, useDebriefOffer } from './debriefOffer'

const MEETING: Meeting = { tripId: 'trip-001', taskId: 'task-meet', title: 'Meeting', place: 'Whitefield office', area: 'Whitefield', start: 600, end: 660 }
const QUESTION = 'How did the meeting go? Anything to schedule?'

beforeEach(() => {
  rico.has = true
  sessionStorage.clear()
  setState({ ricoRoams: true, ricoBubble: null, rooChat: false, ricoVoice: null, meeting: null, debrief: null, debriefOpen: null })
})
afterEach(() => setState({ ricoBubble: null, debrief: null, debriefOpen: null, meeting: null }))

describe('Rico asks how a meeting went, away from Today', () => {
  it('once a meeting is over: tell him, or talk', () => {
    renderHook(() => useDebriefOffer(false, true))
    expect(getState().ricoBubble).toBeNull()
    act(() => setState({ debrief: MEETING }))
    expect(getState().ricoBubble).toMatchObject({
      text: QUESTION,
      replies: [
        { label: 'Tell Rico', then: 'debrief' },
        { label: 'Talk', then: 'voice' },
      ],
      ms: DEBRIEF_BUBBLE_MS,
    })
  })

  it('offers only the debrief where he can’t talk out loud', () => {
    setState({ debrief: MEETING })
    renderHook(() => useDebriefOffer(false, false))
    expect(getState().ricoBubble?.replies).toEqual([{ label: 'Tell Rico', then: 'debrief' }])
  })

  it('asks once a meeting, however often the screen changes', () => {
    setState({ debrief: MEETING })
    const first = renderHook(() => useDebriefOffer(false, true))
    act(() => setState({ ricoBubble: null }))
    first.unmount()
    renderHook(() => useDebriefOffer(false, true))
    expect(getState().ricoBubble).toBeNull()
  })

  it('not on Today (its card and Rico there ask), nor in a meeting, nor while he’s busy, nor without him', () => {
    setState({ debrief: MEETING })
    const today = renderHook(() => useDebriefOffer(true, true))
    expect(getState().ricoBubble).toBeNull()
    today.unmount()

    setState({ meeting: { ...MEETING, taskId: 'task-other' } })
    const inOne = renderHook(() => useDebriefOffer(false, true))
    expect(getState().ricoBubble).toBeNull()
    inOne.unmount()

    setState({ meeting: null, rooChat: true })
    const chatting = renderHook(() => useDebriefOffer(false, true))
    expect(getState().ricoBubble).toBeNull()
    // The chat closes: now he asks.
    act(() => setState({ rooChat: false }))
    expect(getState().ricoBubble?.text).toBe(QUESTION)
    chatting.unmount()

    sessionStorage.clear()
    setState({ ricoBubble: null })
    rico.has = false
    renderHook(() => useDebriefOffer(false, true))
    expect(getState().ricoBubble).toBeNull()
  })

  it('“Tell Rico” opens the debrief for the meeting that’s due', () => {
    setState({ debrief: MEETING, ricoBubble: { text: QUESTION, replies: [], at: Date.now() } })
    openDebrief()
    expect(getState().debriefOpen).toEqual(MEETING)
    expect(getState().ricoBubble).toBeNull()
  })
})
