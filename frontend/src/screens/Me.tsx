import { ChevronDown, ChevronRight, History, Languages, LogOut, Luggage, Moon, ShieldCheck, Sun, SunMoon, Volume2 } from 'lucide-react'
import { Fragment, useId, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, ApiError } from '@/api/client'
import { useAgentEnabled, useCurrentTripId, useMe, usePushEnabled, useTrip, useWalletEnabled } from '@/api/queries'
import { AccountSettings, VerifyEmailBanner } from '@/components/AccountSettings'
import { ConnectedServices, WalletPanel } from '@/components/money/Money'
import { HeyRicoSettings } from '@/lib/ricoSettings'
import { RerouteLog } from '@/components/RerouteLog'
import { TripSwitcher } from '@/components/TripSwitcher'
import { Button } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/Field'
import { Segmented, Switch } from '@/components/ui/Choice'
import { Sheet } from '@/components/ui/Sheet'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useDocumentTitle, useOnline } from '@/lib/hooks'
import { T, useTl } from '@/lib/i18n'
import { chime, raise, speak, VOICES } from '@/lib/alerts'
import { geolocationSupported, startTracking, stopTracking, useLocation } from '@/lib/location'
import { isNative, native, settingsName } from '@/lib/platform'
import { signOut } from '@/lib/session'
import { setState, showToast, useStore, type AlertPrefs, type ChimeStyle, type Lang, type Theme, type VoiceRate } from '@/lib/store'

function Section({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  const heading = useTl()(title)
  const id = useId()
  // Space above as padding, not margin: on a desktop the groups flow down two columns, and a column break drops a
  // margin, which left the second column 32 px higher than the first.
  return (
    <section className={`break-inside-avoid pt-8 lg:pt-10 ${className}`} aria-labelledby={id}>
      <h2 id={id} lang={heading.lang} className="mb-3 t-title text-ink">
        {heading.text}
      </h2>
      {children}
    </section>
  )
}

const CHIMES: { value: ChimeStyle; label: string }[] = [
  { value: 'bell', label: 'Bell' },
  { value: 'soft', label: 'Soft' },
  { value: 'marimba', label: 'Wood' },
  { value: 'digital', label: 'Beep' },
]

/** What "Sound and voice" holds, said on its row while it's closed: "Bell chime, Rico’s own voice at normal speed,
 *  volume 80%". Another voice goes by its name: "Neerja’s voice". */
function soundAndVoice(p: AlertPrefs) {
  const name = VOICES.find((v) => v.id === p.voiceId)?.label.split(',')[0]
  const voice = !name || p.voiceId === VOICES[0].id ? 'Rico’s own voice' : `${name}’s voice`
  return [p.sound ? `${CHIMES.find((c) => c.value === p.chime)?.label ?? 'Bell'} chime` : null, p.voice ? `${voice} at ${p.voiceRate} speed` : null, `volume ${Math.round(p.volume * 100)}%`]
    .filter(Boolean)
    .join(', ')
}

const notificationsSupported = isNative() || (typeof window !== 'undefined' && 'Notification' in window)
const vibrationSupported = typeof navigator !== 'undefined' && 'vibrate' in navigator

export default function Me() {
  const tl = useTl()
  const navigate = useNavigate()
  const me = useMe()
  const current = useCurrentTripId()
  const trip = useTrip(current.tripId)
  const online = useOnline()
  const theme = useStore((s) => s.theme)
  const lang = useStore((s) => s.lang)
  const alerts = useStore((s) => s.leaveAlerts)
  const roo = useStore((s) => s.roo)
  const ricoRoams = useStore((s) => s.ricoRoams)
  const ricoGuide = useStore((s) => s.ricoGuide)
  const agentOn = useAgentEnabled()
  const walletOn = useWalletEnabled()
  const alertPrefs = useStore((s) => s.alerts)
  const setAlerts = (patch: Partial<AlertPrefs>) => setState((s) => ({ alerts: { ...s.alerts, ...patch } }))
  const voiceSelectId = useId()
  const volumeId = useId()
  const soundPanelId = useId()
  const [soundOpen, setSoundOpen] = useState(false)
  const soundSummary = soundAndVoice(alertPrefs)
  const location = useLocation()
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [log, setLog] = useState(false)
  const [trips, setTrips] = useState(false)
  const rowLink = 'flex min-h-14 items-center gap-3 px-4 py-3 t-title text-ink [@media(hover:hover)]:hover:bg-sunken/60'
  const user = me.data
  const moderator = user?.role === 'moderator' || user?.role === 'admin'
  // In the Android app, with a server that sends pushes and has this phone, alerts reach it after it's closed too.
  const pushOffered = usePushEnabled() && isNative()
  const pushes = useStore((s) => s.pushReady) && pushOffered
  useDocumentTitle('Me')

  const toggleAlerts = async (on: boolean) => {
    if (!on) return setState({ leaveAlerts: false })
    let permission: NotificationPermission = 'denied'
    try {
      // The Android app asks for Android's notification permission (the web view has no Notification API).
      if (native.notifications) permission = (await native.notifications.request()) ? 'granted' : 'denied'
      else permission = await Notification.requestPermission()
    } catch {
      /* some browsers only allow asking from an installed app */
    }
    if (permission === 'granted') {
      setState({ leaveAlerts: true })
      showToast({
        // The phone registers for push a moment after this: Me's description says when it has.
        title: pushOffered ? 'Leave-by alerts are on.' : 'Leave-by alerts are on. They show while Reroute is open or in the background on this phone.',
      })
    } else {
      setState({ leaveAlerts: false })
      showToast({ title: `Notifications are off for Reroute in ${settingsName()}. Leave-by alerts still show in the app.` })
    }
  }

  const deleteHistory = async () => {
    setDeleting(true)
    try {
      await api.delete('/v1/me/location-history')
      setConfirm(false)
      showToast({ title: 'Location history deleted.' })
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Couldn't delete it. Try again." })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[560px] px-5 pb-10 pt-6 lg:max-w-[1200px] lg:px-8 lg:pt-8">
      <h1 tabIndex={-1} className="t-display-1 text-ink">
        <T k="Me" />
      </h1>
      {/* On a desktop the groups flow down two columns, in the same order as on a phone. */}
      <div className="lg:columns-2 lg:gap-12">

      <Section title="Profile">
        {me.isPending ? (
          <Skeleton className="h-20 w-full rounded-card" />
        ) : me.isError && !user ? (
          <ErrorState message="Couldn't load your profile. Check your connection and try again." onRetry={() => me.refetch()} />
        ) : (
          user && (
            <div className="flex items-center gap-4 rounded-card border border-line bg-surface p-4">
              <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-ink t-title text-on-ink">
                {user.name
                  .split(' ')
                  .filter((p) => /^[A-Za-z]/.test(p))
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')}
              </span>
              <div className="min-w-0">
                <p className="t-title text-ink">{user.name}</p>
                <p className="t-small text-ink-2 [overflow-wrap:anywhere]">
                  {/* Whole, and when it must wrap, just after the @: "demo.traveller@" then "reroute.example", never
                      at the domain's dot. A very long part still breaks anywhere rather than being cut off. */}
                  {user.email.split(/(?<=@)/).map((part, i) => (
                    <Fragment key={i}>
                      {i > 0 && <wbr />}
                      {part}
                    </Fragment>
                  ))}
                </p>
                {user.isDemo && <p className="t-small text-muted">Demo account</p>}
              </div>
            </div>
          )
        )}
        {user && <VerifyEmailBanner user={user} />}
      </Section>

      {walletOn && (
        <>
          <Section title="Wallet">
            <WalletPanel />
          </Section>
          <Section title="Connected services">
            <p className="-mt-1 mb-3 t-small text-ink-2">Partners Reroute books through. All simulated: connecting one links nothing real.</p>
            <ConnectedServices />
          </Section>
        </>
      )}

      {/* Two small choices: side by side on a desktop. */}
      <div className="break-inside-avoid lg:grid lg:grid-cols-2 lg:gap-6">
      <Section title="Language">
        <Segmented<Lang>
          label={tl('Language').text}
          labelLang={tl('Language').lang}
          hideLabel
          value={lang}
          onChange={(v) => setState({ lang: v })}
          options={[
            { value: 'en', label: 'English', icon: <Languages size={20} strokeWidth={1.75} aria-hidden="true" />, lang: 'en' },
            { value: 'hi', label: 'हिन्दी', lang: 'hi' },
          ]}
        />
      </Section>

      <Section title="Theme">
        <Segmented<Theme>
          label={tl('Theme').text}
          labelLang={tl('Theme').lang}
          hideLabel
          value={theme}
          onChange={(v) => setState({ theme: v })}
          options={[
            { value: 'system', label: <T k="System" />, icon: <SunMoon size={20} strokeWidth={1.75} aria-hidden="true" /> },
            { value: 'light', label: <T k="Light" />, icon: <Sun size={20} strokeWidth={1.75} aria-hidden="true" /> },
            { value: 'dark', label: <T k="Dark" />, icon: <Moon size={20} strokeWidth={1.75} aria-hidden="true" /> },
          ]}
        />
      </Section>
      </div>

      <Section title="Alerts">
        <p className="mb-3 t-small text-ink-2">Before you leave, when a task is about to end, when you're nearly there and when you arrive. Every alert also shows on screen.</p>
        {/* Each row in a plain box, so the lines between them run straight (a switch's own corners are rounded). */}
        <div className="divide-y divide-line rounded-card border border-line bg-surface px-4">
          <div>
            <Switch label="Sound" description="A chime at each alert." checked={alertPrefs.sound} onChange={(v) => setAlerts({ sound: v })} />
          </div>
          <div>
            <Switch label="Rico’s voice" description="Rico reads each alert aloud in a natural voice. Without a connection, your phone’s own voice reads it." checked={alertPrefs.voice} onChange={(v) => setAlerts({ voice: v })} />
          </div>
          {/* The finer choices wait behind one tap (calm-ui.md 2.6): the chime, the voice, its speed, the volume and a
              sample. Closed, the row says what's chosen. */}
          {(alertPrefs.sound || alertPrefs.voice) && (
            <div>
              <button
                type="button"
                aria-expanded={soundOpen}
                aria-controls={soundOpen ? soundPanelId : undefined}
                onClick={() => setSoundOpen((o) => !o)}
                className="flex min-h-12 w-full items-center justify-between gap-4 rounded-control py-3 text-left [@media(hover:hover)]:hover:bg-sunken/60"
              >
                <span className="min-w-0">
                  <span className="block t-title text-ink">Sound and voice</span>
                  <span className="block t-small text-muted">{soundSummary}</span>
                </span>
                <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" className={`shrink-0 text-muted transition-transform duration-[var(--dur-quick)] ${soundOpen ? 'rotate-180' : ''}`} />
              </button>
              {soundOpen && (
                <div id={soundPanelId} className="flex flex-col gap-5 pb-5 pt-2">
                  {alertPrefs.sound && (
                    <Segmented<ChimeStyle>
                      label="Chime"
                      value={alertPrefs.chime}
                      onChange={(c) => {
                        setAlerts({ chime: c })
                        void chime('nudge', c, alertPrefs.volume)
                      }}
                      options={CHIMES}
                    />
                  )}
                  {alertPrefs.voice && (
                    <>
                      <div>
                        <label htmlFor={voiceSelectId} className="mb-2 block t-title text-ink">
                          Voice
                        </label>
                        <select id={voiceSelectId} value={alertPrefs.voiceId} onChange={(e) => setAlerts({ voiceId: e.target.value })} className={inputClass}>
                          {VOICES.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Segmented<VoiceRate>
                        label="Speed"
                        value={alertPrefs.voiceRate}
                        onChange={(r) => setAlerts({ voiceRate: r })}
                        options={[
                          { value: 'slow', label: 'Slow' },
                          { value: 'normal', label: 'Normal' },
                          { value: 'fast', label: 'Fast' },
                        ]}
                      />
                    </>
                  )}
                  <div>
                    <label htmlFor={volumeId} className="flex items-baseline justify-between t-title text-ink">
                      Volume
                      <span className="t-small text-ink-2 tnum">{Math.round(alertPrefs.volume * 100)}%</span>
                    </label>
                    <input
                      id={volumeId}
                      type="range"
                      min={10}
                      max={100}
                      step={10}
                      value={Math.round(alertPrefs.volume * 100)}
                      onChange={(e) => setAlerts({ volume: Number(e.target.value) / 100 })}
                      // A sample at the new level once the slider is let go.
                      onPointerUp={() => alertPrefs.sound && void chime('nudge')}
                      onKeyUp={() => alertPrefs.sound && void chime('nudge')}
                      className="mt-2 h-11 w-full cursor-pointer accent-[var(--green)]"
                    />
                  </div>
                  {alertPrefs.voice && (
                    <Button variant="secondary" size="md" className="self-start" icon={<Volume2 size={20} strokeWidth={1.75} aria-hidden="true" />} onClick={() => void speak('Hi, I’m Rico. Time to leave for the bank in Koramangala.', alertPrefs)}>
                      Hear Rico
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {vibrationSupported && (
            <div>
              <Switch label="Vibration" description="A short buzz." checked={alertPrefs.vibrate} onChange={(v) => setAlerts({ vibrate: v })} />
            </div>
          )}
          {notificationsSupported && (
            <div>
              <Switch
                label={tl('Phone notifications').text}
                lang={tl('Phone notifications').lang}
                description={
                  pushes
                    ? 'When Reroute is in the background, and after it’s closed: the server sends them to this phone.'
                    : "When Reroute is in the background. They show while it's open on this phone, not after it's closed."
                }
                checked={alerts}
                onChange={(v) => void toggleAlerts(v)}
              />
            </div>
          )}
        </div>
        <Button
          variant="secondary"
          size="md"
          className="mt-3"
          onClick={() => raise({ key: 'test', title: 'This is how Reroute tells you it’s time.', speech: 'Hi, it’s Rico. This is how I’ll tell you it’s time to go.' }, { force: true })}
        >
          Try an alert
        </Button>
      </Section>

      <Section title="Rico">
        <div className="rounded-card border border-line bg-surface px-4">
          <Switch label="Rico on Today" description="Rico rides the Now line on Today; tap it to chat. Alerts still come when it's off." checked={roo} onChange={(v) => setState({ roo: v })} />
          <div className="border-t border-line" />
          <Switch label="Rico walks with you" description="On the other screens, Rico wanders along the bottom and pops up when he has something to say. Tap him to talk." checked={ricoRoams} onChange={(v) => setState({ ricoRoams: v })} />
          {agentOn && (
            <>
              <div className="border-t border-line" />
              <Switch
                label="Rico as your local guide"
                description="For a city that's new to you: Rico puts on his guide glasses, recommends places to see, eat and do from travel guides and maps, and can plan your whole day, tickets and all."
                checked={ricoGuide}
                onChange={(v) => setState({ ricoGuide: v })}
              />
            </>
          )}
          <HeyRicoSettings />
        </div>
      </Section>

      {geolocationSupported && (
        <Section title="Location">
          <div className="rounded-card border border-line bg-surface px-4">
            <Switch
              label="Show me on the map"
              description="Follows you while Reroute is open, to show where you are on the route and say when you're nearly there. Your position is never sent to Reroute; the map pictures around you come from the map's maker (Google Maps, or OpenFreeMap)."
              checked={location.tracking && !location.simulated}
              onChange={async (v) => {
                if (!v) return stopTracking()
                if (!(await startTracking())) showToast({ title: location.error === 'denied' ? `Location is off for Reroute in ${settingsName()}.` : "Couldn't find your location. Try again outside or near a window." })
              }}
            />
          </div>
        </Section>
      )}

      <Section title="Your activity">
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          <li>
            <button type="button" onClick={() => setTrips(true)} className={`${rowLink} w-full text-left`}>
              <Luggage size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
              <span className="flex-1">Your trips</span>
              <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
            </button>
          </li>
          <li>
            <button type="button" onClick={() => setLog(true)} className={`${rowLink} w-full text-left`}>
              <History size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
              <span className="flex-1">
                <T k="Reroute log" />
              </span>
              <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
            </button>
          </li>
          {moderator && (
            <li>
              <Link to="/moderator" className={rowLink}>
                <ShieldCheck size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
                <span className="flex-1">Moderation</span>
                <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="text-muted" />
              </Link>
            </li>
          )}
        </ul>
      </Section>

      {user && (
        <Section title="Account">
          <AccountSettings user={user} />
        </Section>
      )}

      <div className="mt-10 flex break-inside-avoid flex-col items-start gap-3">
        <Button variant="destructive" onClick={() => setConfirm(true)} disabled={!online}>
          <T k="Delete my location history" />
        </Button>
        <Button
          variant="secondary"
          icon={<LogOut size={20} strokeWidth={1.75} aria-hidden="true" />}
          onClick={async () => {
            await signOut()
            navigate('/signin')
          }}
        >
          <T k="Sign out" />
        </Button>
      </div>
      </div>

      <Sheet
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete your location history?"
        description="This removes the location history Reroute kept for your trips. Your plans and the routes you added stay."
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="destructive" full loading={deleting} loadingLabel="Deleting…" onClick={deleteHistory}>
              Delete my history
            </Button>
            <Button variant="tertiary" size="md" className="self-center" onClick={() => setConfirm(false)}>
              Keep it
            </Button>
          </div>
        }
      >
        <p className="t-small text-ink-2">This can't be undone.</p>
      </Sheet>
      <RerouteLog trip={trip.data} open={log} onOpenChange={setLog} />
      <TripSwitcher open={trips} onOpenChange={setTrips} />
    </div>
  )
}
