import { describe, expect, it } from 'vitest'
import { choose, DEFAULT_PAIR, language, LANGUAGES, loadPair, PAIR_KEY, sameLanguage, savePair, sideOf, swap } from './languages'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data }
}

describe('the languages on offer', () => {
  it('has English, the main Indian languages and common foreign ones, each once', () => {
    const codes = LANGUAGES.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const code of ['en', 'hi', 'bn', 'ta', 'te', 'kn', 'ml', 'mr', 'gu', 'pa', 'ur']) expect(codes).toContain(code)
    for (const code of ['fr', 'de', 'es', 'ja', 'zh-Hans', 'ar']) expect(codes).toContain(code)
  })

  it('names each in English and in its own script, and knows which run right to left', () => {
    expect(language('hi')).toMatchObject({ name: 'Hindi', native: 'हिन्दी' })
    expect(language('ta').native).toBe('தமிழ்')
    expect(language('ur').rtl).toBe(true)
    expect(language('en').rtl).toBeUndefined()
    // An unknown code still shows something.
    expect(language('xx').name).toBe('xx')
  })
})

describe('the pair', () => {
  it('swaps', () => {
    expect(swap({ a: 'en', b: 'hi' })).toEqual({ a: 'hi', b: 'en' })
  })

  it('changes one side, and swaps instead when that language is already the other side', () => {
    expect(choose({ a: 'en', b: 'hi' }, 'b', 'ta')).toEqual({ a: 'en', b: 'ta' })
    expect(choose({ a: 'en', b: 'hi' }, 'a', 'hi')).toEqual({ a: 'hi', b: 'en' })
    const same = { a: 'en', b: 'hi' }
    expect(choose(same, 'a', 'en')).toBe(same)
    // Only languages on offer.
    expect(choose(same, 'a', 'klingon')).toBe(same)
  })

  it('remembers the last pair', () => {
    const store = memory()
    savePair({ a: 'kn', b: 'en' }, store)
    expect(JSON.parse(store.data.get(PAIR_KEY)!)).toEqual({ a: 'kn', b: 'en' })
    expect(loadPair(store)).toEqual({ a: 'kn', b: 'en' })
  })

  it('starts with English and Hindi, and ignores anything odd it finds', () => {
    expect(loadPair(memory())).toEqual(DEFAULT_PAIR)
    expect(DEFAULT_PAIR).toEqual({ a: 'en', b: 'hi' })
    for (const odd of ['not json', '{"a":"en"}', '{"a":"en","b":"en"}', '{"a":"en","b":"xx"}', '[1,2]', 'null']) {
      expect(loadPair(memory({ [PAIR_KEY]: odd }))).toEqual(DEFAULT_PAIR)
    }
    expect(loadPair(null)).toEqual(DEFAULT_PAIR)
  })

  it('survives storage that refuses to write', () => {
    expect(() =>
      savePair(DEFAULT_PAIR, {
        setItem: () => {
          throw new Error('quota')
        },
      }),
    ).not.toThrow()
  })
})

describe('which side spoke', () => {
  it('matches the language Google heard to the pair, region or not', () => {
    const pair = { a: 'en', b: 'hi' }
    expect(sideOf('en', pair)).toBe('a')
    expect(sideOf('en-IN', pair)).toBe('a')
    expect(sideOf('hi', pair)).toBe('b')
    expect(sideOf('ta', pair)).toBeNull()
    expect(sideOf(undefined, pair)).toBeNull()
  })

  it('treats the two codes of one language as one', () => {
    expect(sameLanguage('zh', 'zh-Hans')).toBe(true)
    expect(sameLanguage('nb', 'no')).toBe(true)
    expect(sameLanguage('pt-BR', 'pt-BR')).toBe(true)
    expect(sameLanguage('hi', 'ur')).toBe(false)
  })
})
