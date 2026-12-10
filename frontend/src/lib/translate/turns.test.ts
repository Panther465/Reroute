import { describe, expect, it } from 'vitest'
import { KEEP, NO_TURNS, said, settle, tidy, translated, type Turns } from './turns'

const EN_HI = { said: 'en', heard: 'hi' }
const HI_EN = { said: 'hi', heard: 'en' }

const view = (t: Turns) => t.list.map((x) => ({ from: x.from, said: tidy(x.said), heard: tidy(x.heard) }))

describe('captions turn by turn', () => {
  it('puts each speaker’s words and their translation in one turn, as the pieces come', () => {
    let t = NO_TURNS
    t = said(t, 'a', 'Excuse me, how do', EN_HI)
    t = said(t, 'a', ' I get to the station?', EN_HI)
    t = translated(t, 'a', 'सुनिए, मुझे', EN_HI)
    t = translated(t, 'a', ' स्टेशन कैसे जाना है?', EN_HI)
    expect(view(t)).toEqual([{ from: 'a', said: 'Excuse me, how do I get to the station?', heard: 'सुनिए, मुझे स्टेशन कैसे जाना है?' }])
    expect(t.list[0].langs).toEqual(EN_HI)
  })

  it('starts a new turn when the other person speaks, and keeps late translation with the first', () => {
    let t = NO_TURNS
    t = said(t, 'a', 'Is it far?', EN_HI)
    t = translated(t, 'a', 'क्या यह', EN_HI)
    // B answers before A's translation has quite finished.
    t = said(t, 'b', 'जी हां,', HI_EN)
    t = translated(t, 'a', ' दूर है?', EN_HI)
    t = translated(t, 'b', 'Yes,', HI_EN)
    t = said(t, 'b', ' दो किलोमीटर।', HI_EN)
    t = translated(t, 'b', ' two kilometres.', HI_EN)
    expect(view(t)).toEqual([
      { from: 'a', said: 'Is it far?', heard: 'क्या यह दूर है?' },
      { from: 'b', said: 'जी हां, दो किलोमीटर।', heard: 'Yes, two kilometres.' },
    ])
  })

  it('after a pause, the same speaker’s next words are a new turn', () => {
    let t = NO_TURNS
    t = said(t, 'a', 'Thank you.', EN_HI)
    t = translated(t, 'a', 'धन्यवाद।', EN_HI)
    t = settle(t)
    t = said(t, 'a', 'One more thing.', EN_HI)
    expect(view(t).map((x) => x.said)).toEqual(['Thank you.', 'One more thing.'])
  })

  it('after a pause, a late translation still joins its speaker’s last turn', () => {
    let t = said(NO_TURNS, 'a', 'Where is the metro?', EN_HI)
    t = settle(t)
    t = translated(t, 'a', 'मेट्रो कहाँ है?', EN_HI)
    expect(view(t)).toEqual([{ from: 'a', said: 'Where is the metro?', heard: 'मेट्रो कहाँ है?' }])
  })

  it('shows a translation whose words weren’t written out as a turn of its own', () => {
    let t = said(NO_TURNS, 'a', 'Hello', EN_HI)
    t = settle(t)
    t = translated(t, 'b', 'Good morning', HI_EN)
    expect(view(t)).toEqual([
      { from: 'a', said: 'Hello', heard: '' },
      { from: 'b', said: '', heard: 'Good morning' },
    ])
  })

  it('ignores empty pieces and leaves a settled list alone', () => {
    expect(said(NO_TURNS, 'a', '', EN_HI)).toBe(NO_TURNS)
    expect(translated(NO_TURNS, 'a', '', EN_HI)).toBe(NO_TURNS)
    expect(settle(NO_TURNS)).toBe(NO_TURNS)
  })

  it('keeps the latest turns only', () => {
    let t = NO_TURNS
    for (let i = 0; i < KEEP + 5; i++) t = said(t, i % 2 ? 'b' : 'a', `turn ${i}`, i % 2 ? HI_EN : EN_HI)
    expect(t.list).toHaveLength(KEEP)
    expect(t.list[0].said).toBe('turn 5')
    expect(t.list.at(-1)!.said).toBe(`turn ${KEEP + 4}`)
  })

  it('tidies Google’s spacing', () => {
    expect(tidy('  Yes,   the station\n is  far ')).toBe('Yes, the station is far')
  })
})
