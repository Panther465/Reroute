import { CircleAlert, Download, FileText, Info, PencilLine, Plus, ReceiptText, ScanLine, Sparkles, TriangleAlert, Wallet, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, ApiError } from '@/api/client'
import { keys, queryClient, useCurrentTripId, useExpenses, useTrip } from '@/api/queries'
import type { Expense, ExpenseAlert, ExpenseBook, ExpenseClaim, ExpenseDraft, Trip } from '@/api/types'
import { BudgetSheet } from '@/components/expenses/BudgetSheet'
import { ExpenseSheet, type SheetStart } from '@/components/expenses/ExpenseSheet'
import { Button, ButtonLink } from '@/components/ui/Button'
import { FieldError, inputClass } from '@/components/ui/Field'
import { Sheet } from '@/components/ui/Sheet'
import { EmptyState, ErrorState, LoadingRegion, Skeleton } from '@/components/ui/States'
import { Tag } from '@/components/ui/Tag'
import { categoryOf, paise, paymentOf, shrinkPhoto } from '@/lib/expenses'
import { tripDates } from '@/lib/format'
import { useDocumentTitle, useOnline } from '@/lib/hooks'
import { askRico, ricoKeepsMoney, useRicoMoneyNudge } from '@/lib/ricoMoney'
import { native } from '@/lib/platform'
import { showToast } from '@/lib/store'
import { useSubmitKey } from '@/lib/submitKey'
import { dayLabel } from '@/lib/timeline'

const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Save a file the server sends (a CSV): the Android app saves it itself, a browser downloads it. */
export async function saveDownload(path: string, fallbackName: string) {
  const res = await api.get<Response>(path, { raw: true })
  if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD', "Couldn't download it. Try again.")
  const text = await res.text()
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName
  if (native.saveText) {
    const where = await native.saveText(name, text)
    return showToast({ title: where ? `Saved to ${where}.` : "Couldn't save the file. Try again." })
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  showToast({ title: `Downloaded ${name}.` })
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-line bg-surface p-5 ${className}`}>{children}</div>
}

// Small tertiary links (Set a budget, Ask Rico…): the tertiary button's underlined words at the small size, still in
// a 48 px target, as on Plan. t-small comes after t-button in index.css, so it sets the size; font-bold keeps the weight.
const smallLink = '-ml-2 t-small font-bold'
// Small quiet buttons (Scan a receipt, Full report…): the quiet secondary button with its words at the small size.
const quietSmall = 't-small font-bold'
/** A small quiet button's icon: on a phone the words alone, so two such buttons keep to one line at 130% text. */
const quietIcon = (Icon: LucideIcon) => <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="max-sm:hidden" />

/**
 * The money at a glance (calm-ui.md 3): what's spent, big; one line for where the trip is heading; the budget once,
 * here. What's left to claim is told in Claims, where it's acted on; Rico answers questions from a small link.
 */
function Overview({ book, onBudget }: { book: ExpenseBook; onBudget: () => void }) {
  const t = book.totals
  const b = book.budget
  const share = b?.totalPaise ? Math.min(100, Math.round((100 * t.spentPaise) / b.totalPaise)) : null
  const over = b?.totalPaise ? t.spentPaise > b.totalPaise : false
  const heading = b?.totalPaise ? !over && t.forecastPaise > b.totalPaise : false
  return (
    <Card>
      <p className="t-small text-ink-2">Spent so far</p>
      <p className="font-display text-[length:calc(2.25rem*var(--grow-display))] font-extrabold leading-tight text-ink tnum [font-stretch:87.5%]">{paise(t.spentPaise)}</p>
      <p className="t-small text-ink-2 tnum">
        Likely total for the trip <span className="font-bold text-ink">{paise(t.forecastPaise)}</span>
      </p>
      {b?.totalPaise ? (
        <div className="mt-4">
          <div
            role="progressbar"
            aria-label="Budget used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={share ?? 0}
            aria-valuetext={`${paise(t.spentPaise)} of ${paise(b.totalPaise)}`}
            className="h-2 overflow-hidden rounded-full bg-sunken"
          >
            <div className={`h-full rounded-full ${over ? 'bg-red' : heading ? 'bg-yellow' : 'bg-green'}`} style={{ width: `${share}%` }} />
          </div>
          <p className="mt-2 t-small text-ink-2 tnum">
            {over ? `${paise(t.spentPaise - b.totalPaise)} over the ${paise(b.totalPaise)} budget` : `${paise(b.totalPaise - t.spentPaise)} left of ${paise(b.totalPaise)}`}
            {heading ? ', and the trip is likely to go over it' : ''}
          </p>
        </div>
      ) : null}
      {/* The budget, set once and here. */}
      <p className="mt-1">
        <Button variant="tertiary" size="md" className={smallLink} onClick={onBudget}>
          {!b ? 'Set a budget' : b.totalPaise ? 'Change the budget' : 'Add a total budget'}
        </Button>
      </p>
    </Card>
  )
}

/** Rico answers questions about the money: small links under the figures, with his sparkle. */
function AskRico({ book }: { book: ExpenseBook }) {
  if (!ricoKeepsMoney) return null
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-4">
      <Button variant="tertiary" size="md" className={smallLink} icon={<Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => askRico('How much have I spent so far?')}>
        Ask Rico about my spending
      </Button>
      {book.budget?.totalPaise ? (
        <Button variant="tertiary" size="md" className={smallLink} onClick={() => askRico('Am I on budget?')}>
          Am I on budget?
        </Button>
      ) : null}
    </p>
  )
}

function Alerts({ alerts, onShow }: { alerts: ExpenseAlert[]; onShow: (ids: string[]) => void }) {
  if (!alerts.length) return null
  const look = { danger: ['bg-red-tint text-red-ink', CircleAlert], warn: ['bg-yellow text-on-yellow', TriangleAlert], info: ['bg-sunken text-ink', Info] } as const
  return (
    <section aria-labelledby="alerts-h" className="mt-4">
      <h2 id="alerts-h" className="sr-only">
        Needs your attention
      </h2>
      <ul className="flex flex-col gap-2">
        {alerts.map((a, i) => {
          const [cls, Icon] = look[a.level]
          return (
            <li key={i} className={`flex flex-wrap items-start gap-x-3 gap-y-1 rounded-card px-4 py-3 ${cls}`}>
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
              {/* Bold only when it's a warning; a reminder ("Confirm what you paid for 4 rides…") reads at a normal weight. */}
              <p className={`min-w-0 flex-1 t-small ${a.level === 'info' ? '' : 'font-bold'}`}>{a.text}</p>
              {!!a.expenseIds?.length && (
                <button type="button" onClick={() => onShow(a.expenseIds ?? [])} className="min-h-12 -my-3 rounded-control px-2 t-small font-bold underline underline-offset-4">
                  Show
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Type it, scan it, or fill it in. */
function AddBar({ trip, scanning, onStart }: { trip: Trip; scanning: boolean; onStart: (s: SheetStart) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'parse' | 'scan' | null>(null)
  const [error, setError] = useState<string>()
  const file = useRef<HTMLInputElement>(null)
  const { key, renew } = useSubmitKey('parse')
  const online = useOnline()

  const parse = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return onStart({ draft: null })
    setBusy('parse')
    setError(undefined)
    try {
      const draft = await api.post<ExpenseDraft>(`/v1/trips/${trip.tripId}/expenses/parse`, { text: text.trim() }, { idempotencyKey: key })
      renew()
      setText('')
      onStart({ draft })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't read that. Fill it in instead.")
    } finally {
      setBusy(null)
    }
  }

  const scan = async (picked: File | undefined) => {
    if (!picked) return
    setBusy('scan')
    setError(undefined)
    let photo: Blob | null = null
    try {
      photo = await shrinkPhoto(picked)
      const draft = await api.upload<ExpenseDraft>('POST', `/v1/trips/${trip.tripId}/expenses/scan`, photo)
      onStart({ draft, photo })
    } catch (err) {
      // Not readable: the photo still goes with the expense, typed in by hand.
      if (photo) {
        showToast({ title: err instanceof ApiError ? `${err.message} Fill it in, the photo is attached.` : "Couldn't read it. Fill it in, the photo is attached." })
        onStart({ draft: null, photo })
      } else setError(err instanceof Error ? err.message : "Couldn't open that photo.")
    } finally {
      setBusy(null)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <section aria-labelledby="add-h" className="mt-8 lg:mt-10">
      <h2 id="add-h" className="t-title text-ink">
        Add an expense
      </h2>
      <form onSubmit={parse} className="mt-3 flex gap-2">
        <label htmlFor="expense-line" className="sr-only">
          Type an expense, like Lunch 350 cash
        </label>
        <input
          id="expense-line"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Lunch 350 cash at Truffles"
          maxLength={300}
          autoComplete="off"
          enterKeyHint="go"
          className={`${inputClass} min-w-0 flex-1`}
          aria-describedby={error ? 'add-err' : 'add-hint'}
        />
        <Button type="submit" size="md" loading={busy === 'parse'} loadingLabel="Reading…" disabled={!online || busy !== null} icon={<Sparkles size={20} strokeWidth={1.75} aria-hidden="true" />}>
          Add
        </Button>
      </form>
      {error ? (
        <FieldError id="add-err">{error}</FieldError>
      ) : (
        <p id="add-hint" className="mt-1 t-small text-muted">
          Say what, how much and how you paid. Reroute fills in the rest, and remembers how you file each shop.
        </p>
      )}
      {/* The other two ways in: small quiet buttons on one line, so they never compete with Add. */}
      <div className="mt-3 flex flex-wrap gap-2">
        {scanning && (
          <>
            <input ref={file} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void scan(e.target.files?.[0])} />
            <Button variant="secondary" size="md" className={quietSmall} loading={busy === 'scan'} loadingLabel="Reading…" disabled={!online || busy !== null} icon={quietIcon(ScanLine)} onClick={() => file.current?.click()}>
              Scan a receipt
            </Button>
          </>
        )}
        <Button variant="secondary" size="md" className={quietSmall} disabled={!online || busy !== null} icon={quietIcon(PencilLine)} onClick={() => onStart({ draft: null })}>
          Fill it in
        </Button>
      </div>
    </section>
  )
}

function Breakdown({ book }: { book: ExpenseBook }) {
  const rows = book.totals.byCategory
  const total = rows.reduce((s, r) => s + r.paise, 0)
  if (!total) return null
  return (
    <section aria-labelledby="by-h" className="mt-8 lg:mt-10">
      <h2 id="by-h" className="t-title text-ink">
        Where it goes
      </h2>
      <ul className="mt-3 flex flex-col gap-4">
        {rows.map((r) => {
          const c = categoryOf(r.key as Expense['category'])
          const pct = Math.round((100 * r.paise) / total)
          return (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 t-small">
                <span className="flex items-center gap-2 font-bold text-ink">
                  <c.Icon size={16} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
                  {c.label}
                </span>
                <span className="whitespace-nowrap text-ink-2 tnum">
                  {paise(r.paise)}, {pct}%
                </span>
              </div>
              <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-sunken">
                <div className="h-full rounded-full bg-green" style={{ width: `${Math.max(2, pct)}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
      {book.insights.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2" aria-label="What Reroute noticed">
          {book.insights.map((line) => (
            <li key={line} className="flex items-start gap-2 t-small text-ink-2">
              <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-green" />
              {line}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const FLAG_TAGS = {
  estimate: { tone: 'sunken', text: 'Estimate' },
  needs_receipt: { tone: 'yellow', text: 'Needs a receipt' },
  over_limit: { tone: 'red', text: 'Over the limit' },
  possible_duplicate: { tone: 'yellow', text: 'Possible duplicate' },
} as const

/** A way to pay inside a sentence: "cash", "card", but "UPI" and "Reroute wallet" keep their capitals. */
export const paidWith = (label: string) => (/^[A-Z]{2}|^Reroute/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))

/** An expense's facts as one line of words (calm-ui.md 2.3): "Travel, cash, from the plan", "Food, card, receipt
 * attached". The tags under it are for states only (needs a receipt, over the limit, claimed…). */
function expenseFacts(e: Expense) {
  const from = e.source === 'booking' ? 'from a booking' : e.source === 'plan' ? 'from the plan' : null
  return [categoryOf(e.category).label, paidWith(paymentOf(e.payment).label), from, e.hasReceipt ? 'receipt attached' : null, e.reimbursable ? null : 'not claimed'].filter(Boolean).join(', ')
}

function Row({ e, highlighted, onOpen }: { e: Expense; highlighted: boolean; onOpen: () => void }) {
  const c = categoryOf(e.category)
  // The "~" on the amount already says it's an estimate: no pill for it too.
  const flags = e.flags.filter((f) => !(f === 'estimate' && e.estimate))
  return (
    <li data-expense={e.expenseId}>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-start gap-3 px-4 py-3.5 text-left [@media(hover:hover)]:hover:bg-sunken/60 ${highlighted ? 'bg-blue-tint' : ''}`}
      >
        {/* The kind's icon one title line tall, as on Plan's rows, so the title has the room. */}
        <span aria-hidden="true" className="flex h-[1lh] shrink-0 items-center t-body text-ink-2">
          <c.Icon size={20} strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          {/* The title and the amount on one line, the amount in its own column on the right. */}
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 t-body font-bold text-ink [overflow-wrap:anywhere]">{e.title}</span>
            <span className={`shrink-0 t-body font-bold tnum ${e.estimate ? 'text-ink-2' : 'text-ink'}`}>{e.estimate ? `~${paise(e.amountPaise)}` : paise(e.amountPaise)}</span>
            {e.estimate && <span className="sr-only">, the plan’s estimate</span>}
          </span>
          <span className="block t-small text-ink-2">{expenseFacts(e)}</span>
          {(flags.length > 0 || e.claimStatus) && (
            <span className="mt-2 flex flex-wrap gap-1">
              {flags.map((f) => (
                <Tag key={f} tone={FLAG_TAGS[f].tone}>
                  {FLAG_TAGS[f].text}
                  {f === 'over_limit' && e.overByPaise ? ` by ${paise(e.overByPaise)}` : ''}
                </Tag>
              ))}
              {e.claimStatus && <Tag tone={e.claimStatus === 'reimbursed' ? 'green' : 'blue'}>{e.claimStatus === 'reimbursed' ? 'Paid back' : 'Claimed'}</Tag>}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

function List({ book, highlight, onOpen }: { book: ExpenseBook; highlight: Set<string>; onOpen: (e: Expense) => void }) {
  const days = useMemo(() => {
    const by = new Map<string, Expense[]>()
    for (const e of book.items) by.set(e.day, [...(by.get(e.day) ?? []), e])
    return [...by.entries()]
  }, [book.items])
  const estimates = book.items.some((e) => e.estimate)
  if (!days.length)
    return (
      <div className="mt-8 lg:mt-0">
        <EmptyState title="No expenses yet" body="Add what you spend as you go. Bookings and the plan’s fares come in by themselves." />
      </div>
    )
  return (
    <section aria-labelledby="list-h" className="mt-8 lg:mt-0">
      <h2 id="list-h" className="t-title text-ink">
        Day by day
      </h2>
      {/* The pill each estimate had is gone: a line says once what the "~" means. */}
      {estimates && <p className="t-small text-muted">A “~” marks the plan’s estimate. Tap it to confirm what you paid.</p>}
      <div className="mt-3 flex flex-col gap-6">
        {days.map(([day, items]) => (
          <section key={day} aria-label={dayLabel(day)}>
            <h3 className="flex items-baseline justify-between gap-3 px-1 t-small font-bold text-ink-2">
              <span>
                {dayLabel(day)}
                {day > book.totals.today ? ', planned' : day === book.totals.today ? ', today' : ''}
              </span>
              <span className="shrink-0 tnum">{paise(items.reduce((s, e) => s + e.amountPaise, 0))}</span>
            </h3>
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {items.map((e) => (
                <Row key={e.expenseId} e={e} highlighted={highlight.has(e.expenseId)} onOpen={() => onOpen(e)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  )
}

/** Send what's ready to the office as one claim, after a look at what it holds. */
function ClaimSheet({ book, open, onOpenChange }: { book: ExpenseBook; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { key, after, renew } = useSubmitKey('claim')
  const today = book.totals.today
  const ready = book.items.filter((e) => e.reimbursable && !e.estimate && !e.claimId && e.day <= today)
  const missing = ready.filter((e) => e.flags.includes('needs_receipt')).length
  const unconfirmed = book.items.filter((e) => e.estimate && e.day <= today).length
  const total = ready.reduce((s, e) => s + e.amountPaise, 0)
  const send = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const claim = await api.post<ExpenseClaim>(`/v1/trips/${book.tripId}/expense-claims`, {}, { idempotencyKey: key })
      renew()
      await queryClient.invalidateQueries({ queryKey: keys.expenses(book.tripId) })
      onOpenChange(false)
      showToast({ title: `Claim ${claim.reference} for ${paise(claim.totalPaise)} is ready to send to your office.` })
    } catch (err) {
      after(err)
      setError(err instanceof ApiError ? err.message : "Couldn't make the claim. Try again.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Claim ${paise(total)} back`}
      description={`${ready.length} ${ready.length === 1 ? 'expense' : 'expenses'} up to today, reimbursable and confirmed. They can’t change while claimed; withdraw the claim to change one.`}
      footer={
        <div className="flex flex-col gap-2">
          {error && <FieldError id="claim-err">{error}</FieldError>}
          <Button full loading={busy} loadingLabel="Making the claim…" disabled={!ready.length} onClick={() => void send()}>
            Make the claim
          </Button>
        </div>
      }
    >
      <ul className="flex flex-col gap-2">
        {missing > 0 && (
          <li className="flex items-start gap-2 rounded-card bg-yellow px-4 py-3 t-small font-bold text-on-yellow">
            <TriangleAlert size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
            {missing} {missing === 1 ? 'has' : 'have'} no receipt photo. The office may ask for {missing === 1 ? 'it' : 'them'}.
          </li>
        )}
        {unconfirmed > 0 && (
          <li className="flex items-start gap-2 rounded-card bg-sunken px-4 py-3 t-small text-ink">
            <Info size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
            {unconfirmed} {unconfirmed === 1 ? 'ride is' : 'rides are'} still the plan’s estimate and {unconfirmed === 1 ? 'isn’t' : 'aren’t'} included. Confirm {unconfirmed === 1 ? 'it' : 'them'} first to claim {unconfirmed === 1 ? 'it' : 'them'}.
          </li>
        )}
        {ready.map((e) => (
          <li key={e.expenseId} className="flex items-baseline justify-between gap-3 t-small text-ink-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {shortDay(e.day)}, {e.title}
            </span>
            <span className="shrink-0 tnum">{paise(e.amountPaise)}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

function Claims({ book, onClaim }: { book: ExpenseBook; onClaim: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (claim: ExpenseClaim, what: 'reimbursed' | 'withdraw') => {
    setBusy(`${what}:${claim.claimId}`)
    try {
      await api.post(`/v1/trips/${book.tripId}/expense-claims/${claim.claimId}/${what}`, {})
      await queryClient.invalidateQueries({ queryKey: keys.expenses(book.tripId) })
      showToast({ title: what === 'reimbursed' ? `Claim ${claim.reference} marked paid back.` : `Claim ${claim.reference} withdrawn: its expenses can change again.` })
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Couldn't do that. Try again." })
    } finally {
      setBusy(null)
    }
  }
  const t = book.totals
  return (
    <section aria-labelledby="claims-h" className="mt-8 lg:mt-10">
      <h2 id="claims-h" className="t-title text-ink">
        Claims
      </h2>
      <p className="t-small text-ink-2">Send your office what it owes you, with a report and the receipts.</p>
      {/* The claim figures, here where they're acted on: a short list, the amounts in a column on the right. */}
      <dl className="mt-3 flex flex-col gap-1 t-small tnum">
        {(
          [
            ['Still planned', t.upcomingPaise],
            ['Ready to claim', t.toClaimPaise],
            ['The office owes you', t.owedToYouPaise],
          ] as const
        ).map(([term, value]) => (
          <div key={term} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-2">{term}</dt>
            <dd className="font-bold text-ink">{paise(value)}</dd>
          </div>
        ))}
      </dl>
      {t.toClaimPaise > 0 && (
        <Button variant="secondary" size="md" className="mt-4" icon={<Wallet size={20} strokeWidth={1.75} aria-hidden="true" />} onClick={onClaim}>
          {`Claim ${paise(t.toClaimPaise)} back`}
        </Button>
      )}
      {book.claims.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {book.claims.map((c) => (
            <li key={c.claimId}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="t-title text-ink tnum">{c.reference}</p>
                    <p className="t-small text-ink-2">
                      {c.count} {c.count === 1 ? 'expense' : 'expenses'}, {paise(c.totalPaise)}
                    </p>
                  </div>
                  <Tag tone={c.status === 'reimbursed' ? 'green' : 'blue'}>{c.status === 'reimbursed' ? 'Paid back' : 'Sent'}</Tag>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-2 gap-y-1">
                  <ButtonLink to={`/expenses/report?claim=${c.claimId}`} variant="secondary" size="md" className={quietSmall} icon={quietIcon(FileText)}>
                    Report
                  </ButtonLink>
                  <Button
                    variant="secondary"
                    size="md"
                    className={quietSmall}
                    icon={quietIcon(Download)}
                    onClick={() => void saveDownload(`/v1/trips/${book.tripId}/expenses/export.csv?claimId=${c.claimId}`, `reroute-expenses-${c.reference}.csv`).catch(() => showToast({ title: "Couldn't download it. Try again." }))}
                  >
                    CSV
                  </Button>
                  {c.status === 'submitted' && (
                    <>
                      <Button variant="tertiary" size="md" className="t-small font-bold" loading={busy === `reimbursed:${c.claimId}`} loadingLabel="Saving…" disabled={busy !== null} onClick={() => void act(c, 'reimbursed')}>
                        Mark paid back
                      </Button>
                      <Button variant="tertiary" size="md" className="t-small font-bold" loading={busy === `withdraw:${c.claimId}`} loadingLabel="Withdrawing…" disabled={busy !== null} onClick={() => void act(c, 'withdraw')}>
                        Withdraw
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {/* The whole trip for the office, side by side and quiet. */}
      <div className="mt-4 flex flex-wrap gap-2">
        <ButtonLink to="/expenses/report" variant="secondary" size="md" className={quietSmall} icon={quietIcon(ReceiptText)}>
          Full report
        </ButtonLink>
        <Button
          variant="secondary"
          size="md"
          className={quietSmall}
          icon={quietIcon(Download)}
          onClick={() => void saveDownload(`/v1/trips/${book.tripId}/expenses/export.csv`, 'reroute-expenses.csv').catch(() => showToast({ title: "Couldn't download it. Try again." }))}
        >
          Download CSV
        </Button>
      </div>
    </section>
  )
}

export default function Expenses() {
  const current = useCurrentTripId()
  const trip = useTrip(current.tripId)
  const q = useExpenses(current.tripId)
  const online = useOnline()
  const [start, setStart] = useState<SheetStart | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [claimOpen, setClaimOpen] = useState(false)
  const [highlight, setHighlight] = useState<Set<string>>(new Set())
  useDocumentTitle('Expenses')
  // Rico speaks up when the trip goes over its budget or one of the office's limits.
  useRicoMoneyNudge(q.data)
  // Sent here to open something: an expense (its receipt, from Rico's card), or a form filled in from what was said.
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const st = location.state as { openExpense?: string; draft?: ExpenseDraft } | null
    if (!st || !q.data) return
    const found = st.openExpense ? q.data.items.find((x) => x.expenseId === st.openExpense) : undefined
    if (found) open({ expense: found })
    else if (st.draft) open({ draft: st.draft })
    navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, q.data])

  const open = (s: SheetStart) => {
    setStart(s)
    setSheetOpen(true)
  }
  const show = (ids: string[]) => {
    setHighlight(new Set(ids))
    document.querySelector(`[data-expense="${ids[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => setHighlight(new Set()), 4000)
  }

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 tabIndex={-1} className="t-display-1 text-ink">
          Expenses
        </h1>
        {trip.data && (
          <p className="mt-1 t-body text-ink-2">
            {/* Said the way Plan says it, "Bengaluru, 14 to 15 October", kept whole after the city's comma. */}
            {trip.data.cityName}, {tripDates(trip.data.startDate, trip.data.endDate)}
          </p>
        )}
      </div>
    </div>
  )

  if (!current.tripId && !current.isPending)
    return (
      <div className="mx-auto max-w-[560px] px-5 pb-10 pt-6">
        {header}
        <div className="mt-6">
          <EmptyState title="No trip yet" body="Start a trip, and its expenses gather here: what you spend, your bookings and the fares of each day’s plan." action={<ButtonLink to="/plan">Start a trip</ButtonLink>} />
        </div>
      </div>
    )

  if (q.isPending || trip.isPending)
    return (
      <div className="mx-auto max-w-[560px] px-5 pb-10 pt-6">
        {header}
        <LoadingRegion label="Loading your expenses">
          <Skeleton className="mt-6 h-40 w-full rounded-card" />
          <Skeleton className="mt-8 h-24 w-full rounded-card" />
          <Skeleton className="mt-8 h-64 w-full rounded-card" />
        </LoadingRegion>
      </div>
    )

  if ((q.isError && !q.data) || !trip.data || !q.data)
    return (
      <div className="mx-auto max-w-[560px] px-5 pb-10 pt-6">
        {header}
        <div className="mt-6">
          <ErrorState message={online ? "Couldn't load your expenses. Check your connection and try again." : 'You’re offline. Your expenses show once you have signal.'} onRetry={() => q.refetch()} />
        </div>
      </div>
    )

  const book = q.data
  return (
    <div className="mx-auto max-w-[560px] px-5 pb-10 pt-6 lg:max-w-[1200px] lg:px-8 lg:pt-8">
      {header}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start lg:gap-12">
        <div>
          <div className="mt-6">
            <Overview book={book} onBudget={() => setBudgetOpen(true)} />
          </div>
          <AskRico book={book} />
          <Alerts alerts={book.alerts} onShow={show} />
          <AddBar trip={trip.data} scanning={book.scanning} onStart={open} />
          <Breakdown book={book} />
          <Claims book={book} onClaim={() => setClaimOpen(true)} />
        </div>
        <div className="lg:mt-6">
          <List book={book} highlight={highlight} onOpen={(e) => open({ expense: e })} />
          <Button variant="tertiary" size="md" className="-ml-2 mt-3" icon={<Plus size={20} strokeWidth={1.75} aria-hidden="true" />} disabled={!online} onClick={() => open({ draft: null })}>
            Add another
          </Button>
        </div>
      </div>
      <ExpenseSheet trip={trip.data} start={start} open={sheetOpen} onOpenChange={setSheetOpen} />
      <BudgetSheet tripId={book.tripId} budget={book.budget} open={budgetOpen} onOpenChange={setBudgetOpen} />
      <ClaimSheet book={book} open={claimOpen} onOpenChange={setClaimOpen} />
    </div>
  )
}
