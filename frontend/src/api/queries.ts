// TanStack Query hooks for both APIs. The query cache is persisted, so the active plan still renders offline.
import { QueryClient, useQuery, type Query } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useQueued } from '@/lib/offlineQueue'
import { useStore } from '@/lib/store'
import { buildDay } from '@/lib/timeline'
import { api, ApiError } from './client'
import type {
  Airport,
  AuthOptions,
  Booking,
  City,
  ExpenseBook,
  Contribution,
  ContributionsPage,
  Job,
  OwnPlace,
  Place,
  MapTiles,
  PlacePhoto,
  PlaceReview,
  PlanInsight,
  RaastaLegOptions,
  RaastaRoute,
  SharedTrip,
  StandsPage,
  Summary,
  Trip,
  TripsPage,
  User,
  Wallet,
} from './types'
import { getSessionStatus, useSessionStatus } from '@/lib/session'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Serve the cache first, so a reload with no signal still shows the plan.
      networkMode: 'offlineFirst',
      staleTime: 30_000,
      gcTime: 7 * 24 * 3600_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && !(err instanceof ApiError && err.offline) && count < 2,
    },
    mutations: { networkMode: 'always' },
  },
})

export const keys = {
  me: ['me'] as const,
  trips: ['trips'] as const,
  trip: (id: string) => ['trip', id] as const,
  summary: (id: string, day?: string) => ['summary', id, day ?? ''] as const,
  expenses: (id: string) => ['expenses', id] as const,
  insight: (id: string, version: number) => ['insight', id, version] as const,
  shared: (token: string) => ['shared', token] as const,
  places: (q: string, city: string) => ['places', city, q] as const,
  cities: ['cities', '*'] as const,
  ownPlaces: (city: string) => ['own-places', city] as const,
  placeReview: (status: string) => ['place-review', status] as const,
  job: (id: string) => ['job', id] as const,
  route: (id: string) => ['raasta', 'route', id] as const,
  legOptions: (from: string, to: string) => ['raasta', 'options', from, to] as const,
  stands: (near: string) => ['raasta', 'stands', near] as const,
  queue: (status: string) => ['raasta', 'queue', status] as const,
  paths: (tripId: string, version: number) => ['paths', tripId, version] as const,
  bookings: (tripId: string) => ['bookings', tripId] as const,
  wallet: ['wallet'] as const,
  airports: ['airports'] as const,
  mapTiles: ['map-tiles'] as const,
}

/** Which queries survive a reload (the rest are cheap to refetch). */
export function persistable(key: readonly unknown[]) {
  return ['me', 'trips', 'trip', 'summary', 'raasta', 'paths', 'bookings', 'own-places'].includes(String(key[0]))
}

/**
 * What the phone keeps for the next launch: every persistable query with data, its last refetch failed or not. A
 * failed refetch marks a query 'error' but keeps its data; keeping only 'success' lost the saved account to one
 * refetch while the server was down, and the next launch out of reach then signed the traveller out.
 */
export function shouldPersist(query: Query) {
  return query.state.data !== undefined && persistable(query.queryKey)
}

/**
 * `enabled` for a query that needs the session, given whether the screen has it as it renders. The session is
 * checked again when the query is about to fetch: an effect from a render just before signing out can run just
 * after it, when the cache is empty, and would fetch its data again without a session (a 401 in the console).
 */
export function whileSignedIn(on: boolean) {
  return on ? () => getSessionStatus() === 'signedIn' : false
}

export function useMe(enabled = true) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({ queryKey: keys.me, queryFn: () => api.get<User>('/v1/me'), enabled: whileSignedIn(enabled && signedIn) })
}

/** Which map the app draws (GET /v1/maps/tiles): Google's, when the server has a Google Maps key, else
 *  OpenStreetMap's. Signed out there's nothing to ask, and the maps are OpenStreetMap's. */
export function useMapTiles() {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.mapTiles,
    queryFn: () => api.get<MapTiles>('/v1/maps/tiles'),
    enabled: whileSignedIn(signedIn),
    staleTime: 6 * 3600_000,
    gcTime: 24 * 3600_000,
    retry: 1,
  })
}

/** Simulated bookings are a demo: the server says whether they're on, and only then does the app offer them. */
export function useBookingsEnabled() {
  return useMe().data?.features?.bookings === true
}

/** The wallet's simulated money pays for simulated bookings: on wherever bookings are. */
export function useWalletEnabled() {
  return useMe().data?.features?.wallet === true
}

export function useWallet(enabled = true) {
  const on = useWalletEnabled()
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({ queryKey: keys.wallet, queryFn: () => api.get<Wallet>('/v1/wallet'), enabled: whileSignedIn(enabled && on && signedIn) })
}

export function useAirports(enabled = true) {
  return useQuery({ queryKey: keys.airports, queryFn: () => api.get<Airport[]>('/v1/airports'), enabled, staleTime: Infinity })
}

/** Which ways in this server offers (the demo account only where DEMO_LOGIN is on). Asked before signing in. */
export function useAuthOptions() {
  return useQuery({ queryKey: ['auth-options'], queryFn: () => api.get<AuthOptions>('/v1/auth/options', { noRefresh: true }), staleTime: 5 * 60_000, retry: 1 })
}

/** "Describe your day" is the optional AI helper (off by default, UI brief 7.18): offered only when the server has it on. */
export function useAiHelperEnabled() {
  return useMe().data?.features?.aiHelper === true
}

/** Roo as an agent (the AI helper with a Gemini key): it reads the trip and proposes changes on one card. */
export function useAgentEnabled() {
  return useMe().data?.features?.agent === true
}

/** Photos of a place from Wikimedia Commons, for Rico to show while he talks about it (each with its credit). */
export function placePhotos(place: string, city?: string): Promise<PlacePhoto[]> {
  return api.get<PlacePhoto[]>('/v1/places/photos', { query: { place, city }, timeoutMs: 12_000 })
}
export type { PlacePhoto }

/** Talking with Rico out loud, in real time (Gemini Live): only where the server has the AI helper with a key. */
export function useVoiceChatEnabled() {
  return useMe().data?.features?.voiceChat === true
}

/** The server sends alerts to the Android app as pushes, so they arrive even after it's closed (lib/push.ts). */
export function usePushEnabled() {
  return useMe().data?.features?.push === true
}

export function useTrips(enabled = true) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({ queryKey: keys.trips, queryFn: () => api.get<TripsPage>('/v1/trips', { query: { limit: 20 } }), enabled: whileSignedIn(enabled && signedIn) })
}

/** The trip the app shows: the one the traveller chose, else the most recent one. */
export function useCurrentTripId(): { tripId: string | null; isPending: boolean; isError: boolean; error: unknown; refetch: () => void } {
  // Nothing is fetched until the session is known: an unauthenticated request would only bounce.
  const q = useTrips(useSessionStatus() === 'signedIn')
  const chosen = useStore((s) => s.tripId)
  const items = q.data?.items ?? []
  const tripId = (chosen && items.some((t) => t.tripId === chosen) ? chosen : items[0]?.tripId) ?? null
  return { tripId, isPending: q.isPending, isError: q.isError, error: q.error, refetch: () => void q.refetch() }
}

/** The trip's simulated tickets and rides (kept on the phone, so a ticket shows offline). */
export function useBookings(tripId: string | null | undefined) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.bookings(tripId ?? 'none'),
    queryFn: () => api.get<Booking[]>(`/v1/trips/${tripId}/bookings`),
    enabled: whileSignedIn(!!tripId && signedIn),
    // As the trip: the saved copy shows at once, and every load asks the server. Bookings change there too (Rico's
    // card, his sheet over other apps), and a copy saved seconds before a reload hid a ticket he had just booked.
    refetchOnMount: 'always',
  })
}

export function useTrip(tripId: string | null) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.trip(tripId ?? 'none'),
    queryFn: () => api.get<Trip>(`/v1/trips/${tripId}`),
    enabled: whileSignedIn(!!tripId && signedIn),
    // The saved copy renders at once (and offline); on every load, confirm it with the server.
    refetchOnMount: 'always',
    // Live events invalidate this; the interval is a safety net for missed events.
    refetchInterval: 60_000,
  })
}

/**
 * The day view for a trip, with check-ins the server hasn't confirmed yet applied: the ones in flight
 * (or inside their Undo window) and the ones queued offline, which survive a reload. `clock` is the
 * running trip clock, so where the traveller is and what runs late follow it between fetches.
 */
export function useDay(trip: Trip | undefined, clock?: number | null) {
  const inFlight = useStore((s) => s.optimisticDone)
  const waiting = useQueued(trip?.tripId)
  const key = [...inFlight, ...waiting.map((q) => `${q.kind}:${q.taskId}`)].join('|')
  return useMemo(() => {
    if (!trip) return null
    const now = clock ?? undefined
    const states = new Map<string, Trip['tasks'][number]['state']>()
    waiting.forEach((q) => q.kind !== 'delay' && states.set(q.taskId, q.kind === 'skipped' ? 'skipped' : 'done'))
    inFlight.forEach((id) => states.set(id, 'done'))
    if (!states.size) return buildDay(trip, now)
    const tasks = trip.tasks.map((t) => (states.has(t.taskId) && t.state !== 'done' && t.state !== 'skipped' ? { ...t, state: states.get(t.taskId)! } : t))
    return buildDay({ ...trip, tasks }, now)
    // `key` stands for the optimistic sets by value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip, key, clock])
}

/** Why the active plan: saved with the plan, so a version's insight never changes. */
export function useInsight(tripId: string | null, version: number | null) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.insight(tripId ?? 'none', version ?? 0),
    queryFn: () => api.get<PlanInsight>(`/v1/trips/${tripId}/plans/${version}/insight`),
    enabled: whileSignedIn(!!tripId && version !== null && signedIn),
    staleTime: Infinity,
    retry: (n, err) => !(err instanceof ApiError && err.status === 404) && n < 2,
  })
}

export function useSummary(tripId: string | null) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({ queryKey: keys.summary(tripId ?? 'none'), queryFn: () => api.get<Summary>(`/v1/trips/${tripId}/summary`), enabled: whileSignedIn(!!tripId && signedIn) })
}

/** The trip's expenses, totals, budget, alerts and claims (the expense manager). */
export function useExpenses(tripId: string | null) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.expenses(tripId ?? 'none'),
    queryFn: () => api.get<ExpenseBook>(`/v1/trips/${tripId}/expenses`),
    enabled: whileSignedIn(!!tripId && signedIn),
  })
}

export function useShared(token: string) {
  return useQuery({
    queryKey: keys.shared(token),
    queryFn: () => api.get<SharedTrip>(`/v1/shared/${encodeURIComponent(token)}`),
    staleTime: 0,
    refetchInterval: 30_000,
    retry: false,
  })
}

/** Place search in the trip's city. The server knows each city's name, and answers 422 for a city it doesn't cover. */
/** Cities and towns in India by name, or in a sentence that mentions one. */
export function useCitySearch(q: string) {
  const query = q.trim()
  return useQuery({
    queryKey: ['cities', query.toLowerCase()],
    queryFn: () => api.get<City[]>('/v1/cities', { query: { q: query } }),
    enabled: query.length >= 2,
    staleTime: 60 * 60_000,
  })
}

/** Every city on Reroute's list, with where it is, to choose from rather than type. */
export function useCities(enabled = true) {
  return useQuery({ queryKey: keys.cities, queryFn: () => api.get<City[]>('/v1/cities'), enabled, staleTime: 24 * 3600_000 })
}

export function usePlaceSearch(q: string, city: string) {
  const query = q.trim()
  return useQuery({
    queryKey: keys.places(query.toLowerCase(), city),
    queryFn: () => api.get<Place[]>('/v1/places', { query: { q: query, city } }),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
  })
}

/** The places the traveller added in a city, for the map (kept on the phone, so they show offline). */
export function useOwnPlaces(city: string | null | undefined) {
  const signedIn = useSessionStatus() === 'signedIn'
  return useQuery({
    queryKey: keys.ownPlaces(city ?? 'none'),
    queryFn: () => api.get<OwnPlace[]>('/v1/me/places', { query: { city } }),
    enabled: whileSignedIn(!!city && signedIn),
  })
}

/** Places travellers asked to share, for a moderator to approve or reject. */
export function usePlaceReview(status: 'pending' | 'approved' | 'rejected', enabled = true) {
  return useQuery({ queryKey: keys.placeReview(status), queryFn: () => api.get<PlaceReview[]>('/v1/places/review', { query: { status } }), enabled })
}

export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: keys.job(jobId ?? 'none'),
    queryFn: () => api.get<Job>(`/v1/jobs/${jobId}`),
    enabled: !!jobId,
    refetchInterval: (q) => (q.state.data && (q.state.data.status === 'finished' || q.state.data.status === 'failed') ? false : 500),
  })
}

/** Poll a planning job until it finishes. */
export const SLOW_PLAN = 'Planning is taking longer than usual. Your timeline updates when it finishes.'

export async function waitForJob(jobId: string, timeoutMs = 20_000): Promise<Job> {
  const started = Date.now()
  let missed = 0
  for (;;) {
    let job: Job | null = null
    try {
      job = await api.get<Job>(`/v1/jobs/${jobId}`)
      missed = 0
    } catch (err) {
      // A look that didn't get through (a blip, a busy server) isn't the job failing: look again, a second later. Three
      // in a row is no signal (or no server): that ends it.
      const passing = err instanceof ApiError && (err.status === 0 || err.status === 429 || err.status >= 500)
      if (!passing || ++missed >= 3 || Date.now() - started > timeoutMs) throw err
    }
    if (job && (job.status === 'finished' || job.status === 'failed')) return job
    if (Date.now() - started > timeoutMs) throw new ApiError(504, 'TIMEOUT', SLOW_PLAN)
    await new Promise((r) => setTimeout(r, job ? 500 : 1000))
  }
}

// ---------- Raasta ----------

export function useRaastaRoute(routeId: string | null | undefined) {
  return useQuery({ queryKey: keys.route(routeId ?? 'none'), queryFn: () => api.get<RaastaRoute>(`/v1/raasta/routes/${routeId}`), enabled: !!routeId, staleTime: 5 * 60_000 })
}

export function useLegOptions(from: string | null, to: string | null) {
  return useQuery({
    queryKey: keys.legOptions(from ?? '', to ?? ''),
    queryFn: () => api.get<RaastaLegOptions>('/v1/raasta/routes', { query: { from, to } }),
    enabled: !!from && !!to,
  })
}

export function useStands(near: string | null, radius = 1500) {
  return useQuery({
    queryKey: keys.stands(`${near}:${radius}`),
    queryFn: () => api.get<StandsPage>('/v1/raasta/stands', { query: { near, radius, limit: 12 } }),
    enabled: !!near,
    staleTime: 5 * 60_000,
  })
}

export function useQueue(status: string, enabled = true) {
  return useQuery({ queryKey: keys.queue(status), queryFn: () => api.get<ContributionsPage>('/v1/raasta/contributions', { query: { status, limit: 50 } }), enabled })
}

export type { Contribution }
