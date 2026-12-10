import { describe, expect, it } from 'vitest'
import { askedNamed, askedPair, elsewhere, languageNamed, pairFor } from './asked'
import { LANGUAGES } from './languages'

const pairOf = (said: string) => {
  const a = askedPair(said)
  return { a: a.a, b: a.b, missing: a.missing }
}

describe('a language by name', () => {
  it('knows each offered language by its English name, its own name and its code', () => {
    for (const l of LANGUAGES) {
      expect(languageNamed(l.name)?.code, l.name).toBe(l.code)
      expect(languageNamed(l.native)?.code, l.native).toBe(l.code)
      expect(languageNamed(l.code)?.code, l.code).toBe(l.code)
      expect(languageNamed(l.name.toUpperCase())?.code).toBe(l.code)
    }
  })

  it('knows the other names people use, in English, Hinglish and Hindi', () => {
    for (const [name, code] of [
      ['Bangla', 'bn'],
      ['बंगाली', 'bn'],
      ['हिंदी', 'hi'],
      ['Angrezi', 'en'],
      ['Mandarin', 'zh-Hans'],
      ['Deutsch', 'de'],
      ['Español', 'es'],
      ['Bahasa Indonesia', 'id'],
      ['Brazilian Portuguese', 'pt-BR'],
      ['zh-Hans', 'zh-Hans'],
    ]) {
      expect(languageNamed(name)?.code, name).toBe(code)
    }
  })

  it('forgives a slip of the keyboard, but not a different word', () => {
    for (const [name, code] of [
      ['bengoli', 'bn'],
      ['Bengli', 'bn'],
      ['malayalm', 'ml'],
      ['portugese', 'pt-BR'],
      ['gujrathi', 'gu'],
      ['tamill', 'ta'],
      ['Kanadda', 'kn'],
      ['Japanes', 'ja'],
    ]) {
      expect(languageNamed(name)?.code, name).toBe(code)
    }
    for (const word of ['fresh', 'friend', 'that', 'marathon', 'driver', 'please', 'menu', 'hello', 'hi there']) {
      expect(languageNamed(word), word).toBeNull()
    }
  })

  it('names back a language the translator doesn’t offer', () => {
    expect(languageNamed('Odia')).toBeNull()
    expect(elsewhere('odia')).toBe('Odia')
    expect(elsewhere('Swahili please')).toBe('Swahili')
    expect(elsewhere('Klingon')).toBeNull()
  })
})

describe('the languages asked for in a message', () => {
  it('reads "from" and "to"', () => {
    expect(pairOf('turn on translator from hindi to bengoli')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('Hindi to Bengali please')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('translate Bengali from Hindi')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('Spanish into English')).toEqual({ a: 'es', b: 'en', missing: [] })
  })

  it('reads two languages in order, and one alone as the other person’s', () => {
    expect(pairOf('translate between Tamil and Telugu')).toEqual({ a: 'ta', b: 'te', missing: [] })
    expect(pairOf('switch to Hindi and Bengali')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('Hindi aur Bengali mein translate karo')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('a Bengali translator')).toEqual({ a: undefined, b: 'bn', missing: [] })
    expect(pairOf('switch the translator to Tamil')).toEqual({ a: undefined, b: 'ta', missing: [] })
    expect(pairOf('translate from English')).toEqual({ a: 'en', b: undefined, missing: [] })
  })

  it('reads who speaks what', () => {
    expect(pairOf('I speak Hindi, they speak Bangla')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('they speak Bangla and I speak Hindi')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('I need to talk to a Bengali speaker')).toEqual({ a: undefined, b: 'bn', missing: [] })
    expect(pairOf('I am a Hindi speaker and the driver knows Tamil')).toEqual({ a: 'hi', b: 'ta', missing: [] })
    expect(pairOf('help me talk with my Japanese client')).toEqual({ a: undefined, b: 'ja', missing: [] })
    expect(pairOf('I reply in English, he answers in Marathi')).toEqual({ a: 'en', b: 'mr', missing: [] })
    expect(pairOf('my driver speaks only Tamil')).toEqual({ a: undefined, b: 'ta', missing: [] })
    expect(pairOf('the driver told me he speaks Tamil')).toEqual({ a: undefined, b: 'ta', missing: [] })
    expect(pairOf('I can only speak Hindi')).toEqual({ a: 'hi', b: undefined, missing: [] })
    expect(pairOf('I don’t speak Telugu, can you translate')).toEqual({ a: undefined, b: 'te', missing: [] })
  })

  it('reads Hinglish and Hindi', () => {
    expect(pairOf('hindi se bengali mein translate karo')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('bengali ko hindi se translate karo')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('हिंदी से बंगाली में अनुवाद करो')).toEqual({ a: 'hi', b: 'bn', missing: [] })
    expect(pairOf('main hindi bolta hoon, woh tamil bolte hain')).toEqual({ a: 'hi', b: 'ta', missing: [] })
  })

  it('reads nothing into greetings and codes', () => {
    expect(pairOf('hi, can you translate it?')).toEqual({ a: undefined, b: undefined, missing: [] })
    expect(pairOf('can you translate for me')).toEqual({ a: undefined, b: undefined, missing: [] })
  })

  it('says which languages it doesn’t offer', () => {
    expect(pairOf('from Hindi to Odia')).toEqual({ a: 'hi', b: undefined, missing: ['Odia'] })
  })
})

describe('the pair to use', () => {
  const now = { a: 'en', b: 'hi' }

  it('takes what was asked, and keeps the rest', () => {
    expect(pairFor(askedPair('from Hindi to Bengali'), now)).toEqual({ pair: { a: 'hi', b: 'bn' } })
    expect(pairFor(askedPair('to Tamil'), now)).toEqual({ pair: { a: 'en', b: 'ta' } })
    expect(pairFor(askedPair('can you translate'), now)).toEqual({ pair: now })
  })

  it('moves a language across rather than having it on both sides', () => {
    expect(pairFor(askedPair('translate to English'), now)).toEqual({ pair: { a: 'hi', b: 'en' } })
    expect(pairFor(askedPair('I speak Hindi'), now)).toEqual({ pair: { a: 'hi', b: 'en' } })
  })

  it('can’t have one language both sides, or one it doesn’t offer', () => {
    expect(pairFor(askedPair('from Hindi to Hindi'), now)).toEqual({ problem: 'same', code: 'hi' })
    expect(pairFor(askedPair('translate to Odia'), now)).toEqual({ problem: 'missing', names: ['Odia'] })
  })

  it('takes the two languages a voice or an agent names, any way they are written', () => {
    expect(pairFor(askedNamed('Hindi', 'Bangla'), now)).toEqual({ pair: { a: 'hi', b: 'bn' } })
    expect(pairFor(askedNamed('hi', 'bn'), now)).toEqual({ pair: { a: 'hi', b: 'bn' } })
    expect(pairFor(askedNamed(null, 'tamil'), now)).toEqual({ pair: { a: 'en', b: 'ta' } })
    expect(pairFor(askedNamed('', ''), now)).toEqual({ pair: now })
    expect(pairFor(askedNamed('Hindi', 'Oriya'), now)).toEqual({ problem: 'missing', names: ['Oriya'] })
    expect(pairFor(askedNamed('Hindi', 'Klingon'), now)).toEqual({ problem: 'missing', names: ['Klingon'] })
  })
})
