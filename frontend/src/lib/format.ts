// Formatting helpers. Times are minutes from midnight; output follows section 12.
export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function hhmm(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** A value kept on one line wherever the words around it wrap: "1 h 20 min", never "1 h 20" and "min". For the
 *  screen only: speech (forSpeech) reads the plain spaces. */
export const unbroken = (text: string) => text.replace(/ /g, '\u00a0')

/** "14 October", in the trip's own calendar (dates are plain dates, so UTC formatting is exact). */
export const dayMonth = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** A trip's dates the way Plan says them: "14 to 15 October", the month once when both days are in it, else
 *  "30 October to 2 November". Kept whole, so a line breaks after the city's comma. */
export function tripDates(start: string, end: string) {
  if (start === end) return unbroken(dayMonth(start))
  if (start.slice(0, 7) !== end.slice(0, 7)) return `${unbroken(dayMonth(start))} to ${unbroken(dayMonth(end))}`
  return unbroken(`${Number(start.slice(8))} to ${dayMonth(end)}`)
}

export function duration(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

export function spokenDuration(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} minutes`
  const h = Math.floor(m / 60)
  const r = m % 60
  const hs = h === 1 ? '1 hour' : `${h} hours`
  return r ? `${hs} ${r} minutes` : hs
}

export function rupees(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
export function countWord(n: number): string {
  return WORDS[n] ?? String(n)
}

export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

export function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1)
}
