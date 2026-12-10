// The languages the translator offers, and the pair the traveller last used. Google's translation model speaks
// 70-odd languages (backend/app/adapters/live_translate.py lists them); the app offers English, the main Indian
// languages and the foreign ones a traveller in India meets most.

export interface Language {
  /** BCP-47, as Google takes it. */
  code: string
  /** In English, for the picker and the captions' labels. */
  name: string
  /** In its own script, so a speaker can find it. */
  native: string
  /** Written right to left. */
  rtl?: boolean
  group: 'india' | 'world'
}

export const LANGUAGES: readonly Language[] = [
  { code: 'en', name: 'English', native: 'English', group: 'india' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', group: 'india' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', group: 'india' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', group: 'india' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', group: 'india' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', group: 'india' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', group: 'india' },
  { code: 'mr', name: 'Marathi', native: 'मराठी', group: 'india' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', group: 'india' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', group: 'india' },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true, group: 'india' },
  { code: 'ne', name: 'Nepali', native: 'नेपाली', group: 'india' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true, group: 'world' },
  { code: 'zh-Hans', name: 'Chinese', native: '中文', group: 'world' },
  { code: 'fr', name: 'French', native: 'Français', group: 'world' },
  { code: 'de', name: 'German', native: 'Deutsch', group: 'world' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia', group: 'world' },
  { code: 'it', name: 'Italian', native: 'Italiano', group: 'world' },
  { code: 'ja', name: 'Japanese', native: '日本語', group: 'world' },
  { code: 'ko', name: 'Korean', native: '한국어', group: 'world' },
  { code: 'pt-BR', name: 'Portuguese', native: 'Português', group: 'world' },
  { code: 'ru', name: 'Russian', native: 'Русский', group: 'world' },
  { code: 'es', name: 'Spanish', native: 'Español', group: 'world' },
  { code: 'th', name: 'Thai', native: 'ไทย', group: 'world' },
]

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]))

export function language(code: string): Language {
  return BY_CODE.get(code) ?? { code, name: code, native: code, group: 'world' }
}

/** The two people's languages: A is usually the traveller's, B the person they're talking to. */
export interface Pair {
  a: string
  b: string
}

export type Side = keyof Pair

export const DEFAULT_PAIR: Pair = { a: 'en', b: 'hi' }
export const PAIR_KEY = 'reroute:translate:pair'

export const other = (side: Side): Side => (side === 'a' ? 'b' : 'a')

export function swap(pair: Pair): Pair {
  return { a: pair.b, b: pair.a }
}

/** One side changed. Picking the language the other side has swaps the two, so they never match. */
export function choose(pair: Pair, side: Side, code: string): Pair {
  if (!BY_CODE.has(code) || pair[side] === code) return pair
  if (pair[other(side)] === code) return swap(pair)
  return { ...pair, [side]: code }
}

/** The pair kept from last time, or English and Hindi. Anything odd in storage gives the default. */
export function loadPair(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Pair {
  try {
    const kept = JSON.parse(storage?.getItem(PAIR_KEY) ?? 'null') as Partial<Pair> | null
    if (kept && typeof kept.a === 'string' && typeof kept.b === 'string' && BY_CODE.has(kept.a) && BY_CODE.has(kept.b) && kept.a !== kept.b) {
      return { a: kept.a, b: kept.b }
    }
  } catch {
    /* not JSON: the default */
  }
  return DEFAULT_PAIR
}

export function savePair(pair: Pair, storage: Pick<Storage, 'setItem'> | null = safeStorage()) {
  try {
    storage?.setItem(PAIR_KEY, JSON.stringify(pair))
  } catch {
    /* private mode or full: it just isn't remembered */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** Whether a language code Google reported ("hi", "en-IN", "zh") is this language. */
export function sameLanguage(reported: string | undefined, code: string): boolean {
  if (!reported) return false
  const r = reported.toLowerCase()
  const c = code.toLowerCase()
  if (r === c) return true
  const base = (s: string) => {
    const head = s.split(/[-_]/)[0]
    // Norwegian has two codes for the same speech.
    return head === 'nb' ? 'no' : head
  }
  return base(r) === base(c)
}

/** Which side spoke, from the language Google heard: null when it's neither of the pair (or it didn't say). */
export function sideOf(reported: string | undefined, pair: Pair): Side | null {
  if (sameLanguage(reported, pair.a)) return 'a'
  if (sameLanguage(reported, pair.b)) return 'b'
  return null
}
