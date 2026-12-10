// Which languages someone asked the translator for, in their own words: "from Hindi to Bengali", "translate to
// Tamil", "I speak Hindi, they speak Bangla", "hindi se bengali mein", "हिंदी से बंगाली", misspelled ("bengoli")
// or by its own name ("বাংলা"). Side a is the traveller's, side b the other person's (languages.ts).
import { LANGUAGES, type Language, type Pair, type Side } from './languages'

/** Other ways each language is called: its other English names, as said in Hindi, and common spellings. */
const ALSO: Record<string, readonly string[]> = {
  en: ['angrezi', 'angreji', 'inglish', 'अंग्रेज़ी', 'अंग्रेजी', 'इंग्लिश'],
  hi: ['hindustani', 'hindee', 'हिंदी', 'हिन्दी'],
  bn: ['bangla', 'bangali', 'bengalee', 'बंगाली', 'बांग्ला', 'बंगला'],
  ta: ['tamizh', 'तमिल'],
  te: ['telegu', 'तेलुगु', 'तेलगु'],
  kn: ['kanada', 'kannad', 'कन्नड़', 'कन्नड'],
  ml: ['malayali', 'मलयालम'],
  mr: ['marathi'],
  gu: ['gujrati', 'गुजराती'],
  pa: ['panjabi', 'पंजाबी'],
  ur: ['उर्दू'],
  ne: ['nepalese'],
  ar: ['अरबी'],
  'zh-Hans': ['mandarin', 'चीनी', '汉语', '普通话'],
  fr: ['francais', 'फ्रेंच'],
  de: ['deutsch', 'जर्मन'],
  id: ['bahasa'],
  it: ['italiano'],
  ja: ['जापानी'],
  ko: ['कोरियाई'],
  'pt-BR': ['portugues', 'brazilian'],
  ru: ['रूसी'],
  es: ['espanol', 'castellano', 'स्पेनिश'],
  th: [],
}

/** Languages people ask for that the translator doesn't offer: named back to them, never mistaken for another. */
const ELSEWHERE = [
  'odia', 'oriya', 'assamese', 'sindhi', 'kashmiri', 'konkani', 'sinhala', 'sinhalese', 'tulu', 'bhojpuri', 'maithili',
  'sanskrit', 'dogri', 'manipuri', 'santali', 'tibetan', 'dutch', 'turkish', 'persian', 'farsi', 'hebrew', 'greek',
  'polish', 'vietnamese', 'malay', 'filipino', 'tagalog', 'ukrainian', 'swedish', 'norwegian', 'danish', 'finnish',
  'czech', 'hungarian', 'romanian', 'burmese', 'khmer', 'lao', 'mongolian', 'amharic', 'swahili', 'zulu', 'afrikaans',
  'cantonese', 'pashto', 'kurdish', 'armenian', 'georgian', 'serbian', 'croatian', 'bulgarian', 'slovak',
  'lithuanian', 'latvian', 'estonian', 'icelandic', 'irish', 'welsh', 'basque', 'catalan', 'albanian', 'kazakh',
  'uzbek', 'hausa', 'yoruba', 'igbo', 'somali', 'javanese', 'latin',
] // prettier-ignore

const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/[‘’]/g, "'")
const words = (text: string) => fold(text).match(/[\p{L}\p{M}\p{N}']+/gu) ?? []

/** Every name a language goes by, one word each (its own name's words too: "Bahasa Indonesia"). */
const NAMES = new Map<string, Language>()
for (const l of LANGUAGES) {
  for (const name of [l.name, l.native, ...(ALSO[l.code] ?? [])]) for (const w of words(name)) if (!NAMES.has(w)) NAMES.set(w, l)
}
// Codes are words too ("hi" is hello, "it" and "id" are words): taken only when a name given is just the code.
const CODES = new Set(LANGUAGES.map((l) => fold(l.code)))
const LATIN = /^[a-z']+$/

/** How many letters to change, add or take away to turn one word into the other. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}

/** The language one word names: exactly, or near enough for a slip of the keyboard ("bengoli", "malayalm",
 *  "portugese"), starting with the same letter. Short words must be exact (that isn't Thai). */
function named(w: string): Language | null {
  const exact = NAMES.get(w)
  if (exact && !CODES.has(w)) return exact
  if (!LATIN.test(w) || w.length < 5) return null
  let best: Language | null = null
  let bestBy = 3
  for (const [name, l] of NAMES) {
    if (name[0] !== w[0] || !LATIN.test(name) || name.length < 5 || CODES.has(name)) continue
    const by = distance(w, name)
    const allowed = name.length >= 8 && w.length >= 7 ? 2 : 1
    if (by <= allowed && by < bestBy) {
      best = l
      bestBy = by
    }
  }
  return best
}

/** The language a name stands for, said or written any way above, a code included ("bn"); null if none. */
export function languageNamed(name: string | null | undefined): Language | null {
  const ws = words(name ?? '')
  if (!ws.length) return null
  if (ws.length === 1 && CODES.has(ws[0])) return LANGUAGES.find((l) => fold(l.code) === ws[0]) ?? null
  const whole = LANGUAGES.find((l) => fold(l.code) === fold(name ?? '').trim())
  if (whole) return whole
  for (const w of ws) {
    const l = named(w)
    if (l) return l
  }
  return null
}

/** A language the translator doesn't offer, as it was written ("Odia"), or null. */
export function elsewhere(name: string | null | undefined): string | null {
  for (const w of words(name ?? '')) if (ELSEWHERE.includes(w)) return w[0].toUpperCase() + w.slice(1)
  return null
}

/** What was asked: each side's language if it was said, and any language named that the translator doesn't do. */
export interface Asked {
  a?: string
  b?: string
  missing: string[]
}

// Words before a language that make it the traveller's ("from Hindi") or the other person's ("to Bengali", "into",
// "in", "with a Tamil speaker", "for my Japanese client"); Hindi's postpositions after it ("Hindi se" is from Hindi,
// "Bengali mein" or "ko" is into Bengali); and who speaks it ("I speak Hindi", "they speak Bangla", "main Hindi
// bolta hoon", "a Bengali speaker", "I'm a Hindi speaker").
const FROM = new Set(['from'])
const INTO = new Set(['to', 'into', 'in', 'with', 'for', 'towards'])
const AFTER_FROM = new Set(['se', 'से'])
const AFTER_INTO = new Set(['mein', 'me', 'mai', 'में', 'ko', 'को'])
const SPEAKS = new Set([
  'speak', 'speaks', 'speaking', 'speaker', 'speakers', 'talk', 'talks', 'talking', 'know', 'knows', 'understand',
  'understands', 'reply', 'replies', 'answer', 'answers', 'say', 'says', 'bolta', 'bolti', 'bolte', 'bol', 'wala', 'wale',
  'wali', 'बोलता', 'बोलती', 'बोलते',
]) // prettier-ignore
// Who speaks: the traveller ("I", "we", "main", "hum"), or anyone else ("he", "my driver", "the shopkeeper", "woh");
// small words between are passed over ("I can only speak", "she is speaking"), and "don't" turns it round ("I don't
// speak Telugu" is the other person's).
const ME = new Set(['i', "i'm", 'im', "i'll", "i've", 'me', 'we', "we're", 'main', 'mai', 'hum', 'मैं', 'हम'])
const NOT = new Set(["don't", 'dont', 'not', "doesn't", 'doesnt', "can't", 'cant', 'cannot', "won't", 'never', 'nahi', 'nahin', 'nhi', 'नहीं'])
const FILLER = new Set([
  'a', 'an', 'to', 'do', 'does', 'is', 'am', 'are', 'was', 'can', 'could', 'will', 'would', 'should', 'only', 'also',
  'just', 'mostly', 'really', 'well', 'fluent', 'fluently', 'little', 'bit', 'sirf', 'bhi',
]) // prettier-ignore
const JOIN = new Set(['and', 'or', 'n', 'aur', 'ya', 'और', 'या'])

/** Whose a language is, by who speaks it: the nearest one named before (back to the last language named). */
function speaker(ws: string[], from: number, stopAt: number): Side {
  let not = false
  for (let i = from - 1; i >= Math.max(stopAt, from - 4); i--) {
    const w = ws[i]
    if (NOT.has(w)) not = true
    else if (!FILLER.has(w)) return ME.has(w) !== not ? 'a' : 'b'
  }
  return not ? 'a' : 'b'
}

/** Whose a language is, from the words round it: 'a', 'b', or not said. */
function sideFrom(ws: string[], at: number, stopAt: number): Side | null {
  const next = ws[at + 1]
  if (next && AFTER_FROM.has(next)) return 'a'
  if (next && AFTER_INTO.has(next)) return 'b'
  // "Hindi speaker", "main Hindi bolta hoon": the speaker comes before.
  if (next && SPEAKS.has(next)) return speaker(ws, at, stopAt)
  for (let i = at - 1; i >= Math.max(stopAt, at - 4); i--) {
    const w = ws[i]
    // "I speak (in) Hindi", "they reply in Bengali".
    if (SPEAKS.has(w) || (w === 'in' && SPEAKS.has(ws[i - 1] ?? ''))) return speaker(ws, w === 'in' ? i - 1 : i, stopAt)
    if (FROM.has(w)) return 'a'
    if (INTO.has(w)) return 'b'
  }
  return null
}

/** The languages asked for in a message, and whose each is. */
export function askedPair(text: string): Asked {
  const ws = words(text)
  const found: { code: string; side: Side | null; at: number }[] = []
  const missing: string[] = []
  let last = 0
  ws.forEach((w, i) => {
    const out = ELSEWHERE.includes(w) ? null : named(w)
    if (!out) {
      if (ELSEWHERE.includes(w)) {
        missing.push(w[0].toUpperCase() + w.slice(1))
        last = i + 1
      }
      return
    }
    const side = sideFrom(ws, i, last)
    last = i + 1
    // Named again: the same mention, unless it's said for the other side too ("from Hindi to Hindi").
    const before = found.find((f) => f.code === out.code)
    if (before && (!side || !before.side || before.side === side)) before.side ??= side
    else found.push({ code: out.code, side, at: i })
  })
  // "Switch to Hindi and Bengali", "with Tamil or Telugu": the word before is for the two, which go in order.
  found.forEach((f, k) => {
    const g = found[k + 1]
    if (g && g.side === null && g.at === f.at + 2 && JOIN.has(ws[f.at + 1]) && INTO.has(ws[f.at - 1] ?? '')) f.side = null
  })
  const asked: Asked = { missing }
  // Said whose: theirs. The rest, in order: the first the traveller's, the next the other person's; one language
  // alone is the other person's ("a Bengali translator").
  for (const f of found) if (f.side && !asked[f.side]) asked[f.side] = f.code
  const rest = found.filter((f) => f.code !== asked.a && f.code !== asked.b)
  if (rest.length === 1 && !asked.a && !asked.b) asked.b = rest[0].code
  else
    for (const f of rest) {
      if (!asked.a) asked.a = f.code
      else if (!asked.b) asked.b = f.code
    }
  return asked
}

/** The languages two names stand for (the traveller's and the other person's, as a voice or an agent passes them). */
export function askedNamed(you?: string | null, they?: string | null): Asked {
  const asked: Asked = { missing: [] }
  for (const [side, name] of [
    ['a', you],
    ['b', they],
  ] as const) {
    if (!name?.trim()) continue
    const l = languageNamed(name)
    if (l) asked[side] = l.code
    else asked.missing.push(elsewhere(name) ?? name.trim().slice(0, 30))
  }
  return asked
}

/** The pair to use: what was asked, the rest as it was. Asking for the language the other side already has moves
 *  that one across, as the pickers do; the same language on both sides, or one not offered, can't be. */
export function pairFor(asked: Asked, now: Pair): { pair: Pair } | { problem: 'missing'; names: string[] } | { problem: 'same'; code: string } {
  if (asked.missing.length) return { problem: 'missing', names: asked.missing }
  if (asked.a && asked.a === asked.b) return { problem: 'same', code: asked.a }
  const a = asked.a ?? (asked.b && now.a === asked.b ? now.b : now.a)
  const b = asked.b ?? (asked.a && now.b === asked.a ? now.a : now.b)
  return { pair: { a, b } }
}

/** Whether a message names a language at all. */
export function namesLanguage(text: string): boolean {
  const a = askedPair(text)
  return !!(a.a || a.b || a.missing.length)
}
