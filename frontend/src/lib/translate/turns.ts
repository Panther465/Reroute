// The captions: what each person said and its translation, turn by turn. Google writes both out a few words at a
// time as it goes (input transcription: what was said; output transcription: the translation), each from the
// session that translates that speaker, so the pieces of two turns can interleave. This puts each piece in the
// right turn.

import type { Side } from './languages'

export interface Turn {
  id: number
  /** Who spoke: side A or side B of the pair. */
  from: Side
  /** What they said, in their language. */
  said: string
  /** The translation, in the other side's language. */
  heard: string
  /** The two languages, as they were when the turn was said (the pair may be swapped later). */
  langs: Langs
}

export interface Langs {
  said: string
  heard: string
}

export interface Turns {
  list: Turn[]
  /** The turn each side is still in (its words and translation still coming), or null. */
  open: Record<Side, number | null>
  next: number
}

/** The most turns kept on screen; older ones scroll away for good. */
export const KEEP = 80

export const NO_TURNS: Turns = { list: [], open: { a: null, b: null }, next: 1 }

function append(turns: Turns, id: number, field: 'said' | 'heard', text: string): Turns {
  return { ...turns, list: turns.list.map((t) => (t.id === id ? { ...t, [field]: t[field] + text } : t)) }
}

function start(turns: Turns, from: Side, field: 'said' | 'heard', text: string, langs: Langs): Turns {
  const turn: Turn = { id: turns.next, from, said: '', heard: '', langs, [field]: text }
  const list = [...turns.list, turn].slice(-KEEP)
  return { list, open: { ...turns.open, [from]: turn.id }, next: turns.next + 1 }
}

const last = (turns: Turns) => turns.list.at(-1)

/** A piece of what `from` said. It continues their turn while nobody else has spoken since; otherwise it's a new one. */
export function said(turns: Turns, from: Side, text: string, langs: Langs): Turns {
  if (!text) return turns
  const open = turns.open[from]
  if (open !== null && last(turns)?.id === open) return append(turns, open, 'said', text)
  return start(turns, from, 'said', text, langs)
}

/**
 * A piece of the translation of what `from` said. It goes with their open turn even if the other person has
 * started talking meanwhile (the translation runs a second or two behind); after a pause, with their latest turn if
 * that's still the last one; otherwise it starts a turn of its own (the words weren't written out).
 */
export function translated(turns: Turns, from: Side, text: string, langs: Langs): Turns {
  if (!text) return turns
  const open = turns.open[from]
  if (open !== null && turns.list.some((t) => t.id === open)) return append(turns, open, 'heard', text)
  const latest = last(turns)
  if (latest?.from === from) return append(turns, latest.id, 'heard', text)
  return start(turns, from, 'heard', text, langs)
}

/** A pause in the conversation (the translation has been spoken): whatever is said next starts new turns. */
export function settle(turns: Turns): Turns {
  if (turns.open.a === null && turns.open.b === null) return turns
  return { ...turns, open: { a: null, b: null } }
}

/** Google's pieces carry their own spacing (" station from here?"); a turn's text is shown trimmed. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
