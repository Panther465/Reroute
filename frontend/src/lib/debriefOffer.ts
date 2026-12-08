// Rico asks how a meeting went, once, when it's over: his bubble on whichever screen is open (on Today, the debrief card
// and Rico on the Now line ask instead). Answering opens the debrief, or Rico talking (he starts with the meeting).
import { useEffect } from 'react'
import { lowerFirst } from './format'
import { debriefKey } from './meeting'
import { hasRico } from './rico'
import { getState, setState, useStore, type RicoBubble } from './store'

/** How long his question stays when nobody answers it. */
export const DEBRIEF_BUBBLE_MS = 60_000
const OFFERED = 'reroute:debrief-offered'

function offered(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(OFFERED) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function useDebriefOffer(onToday: boolean, voiceChat: boolean) {
  const debrief = useStore((s) => s.debrief)
  // Something else in his way now; he asks once it's gone.
  const busy = useStore((s) => !s.ricoRoams || !!s.ricoBubble || s.rooChat || !!s.ricoVoice || !!s.debriefOpen || !!s.meeting)
  useEffect(() => {
    if (!hasRico || !debrief || onToday || busy) return
    const key = debriefKey(debrief)
    const seen = offered()
    if (seen.has(key)) return
    try {
      sessionStorage.setItem(OFFERED, JSON.stringify([...seen, key].slice(-20)))
    } catch {
      /* private mode: he may ask again after a reload */
    }
    const replies: RicoBubble['replies'] = [{ label: 'Tell Rico', then: 'debrief' }, ...(voiceChat ? [{ label: 'Talk', then: 'voice' as const }] : [])]
    setState({ ricoBubble: { text: `How did the ${lowerFirst(debrief.title)} go? Anything to schedule?`, replies, at: Date.now(), ms: DEBRIEF_BUBBLE_MS } })
    void import('./rico').then(({ ricoSound }) => ricoSound('appear'))
  }, [debrief, onToday, busy, voiceChat])
}

/** Opens the debrief for the meeting that's due, from Rico's bubble. */
export function openDebrief() {
  const m = getState().debrief
  setState({ ricoBubble: null, debriefOpen: m })
}
