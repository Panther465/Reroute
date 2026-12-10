import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// The translator's screen, and how it lets the traveller down gently: no Gemini key on the server, no microphone,
// a microphone that's refused, and Google's quota used up. Nothing here reaches Google: the passes are answered
// in the browser. Needs the full stack with DEMO_LOGIN=true; skipped when E2E_BASE_URL is unset.
test.skip(!process.env.E2E_BASE_URL, 'Set E2E_BASE_URL to run against a running stack')
// Playwright can't fake an answer a service worker fetches: without the app's, every request is the page's own.
test.use({ serviceWorkers: 'block' })

const PASS = '**/v1/translate/live'

async function signIn(page: Page) {
  await page.goto('/signin')
  await page.getByRole('button', { name: 'Use the demo account' }).click()
  await expect(page).not.toHaveURL(/signin/)
}

type Features = { features?: Record<string, boolean> }

/** The server says the translator is on, or off, whatever it really has: in the account, and in the account a
 *  sign-in returns. */
async function translatorOn(page: Page, on: boolean) {
  const say = (user: Features): Features => ({ ...user, features: { ...user.features, translate: on } })
  await page.route('**/v1/me', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: say((await res.json()) as Features) })
  })
  await page.route('**/v1/auth/**', async (route) => {
    const res = await route.fetch()
    const body = (await res.json().catch(() => null)) as { user?: Features } | null
    if (body?.user?.features) await route.fulfill({ response: res, json: { ...body, user: say(body.user) } })
    else await route.fulfill({ response: res })
  })
}

/** Counts the passes the page asks for, answering each one as given. */
async function passes(page: Page, answer: { status: number; code: string; message: string }) {
  const asked: unknown[] = []
  await page.route(PASS, async (route) => {
    asked.push(route.request().postDataJSON())
    await route.fulfill({ status: answer.status, json: { error: { code: answer.code, message: answer.message, traceId: 'e2e' } } })
  })
  return asked
}

/** The browser's microphone: refused with this error, or a quiet tone standing in for a voice. */
async function microphone(page: Page, refuse?: 'NotAllowedError' | 'NotFoundError') {
  await page.addInitScript((refusal) => {
    const devices = navigator.mediaDevices
    if (!devices) return
    devices.getUserMedia = async () => {
      if (refusal) throw new DOMException('refused in the test', refusal)
      const ctx = new AudioContext()
      const tone = ctx.createOscillator()
      const out = ctx.createMediaStreamDestination()
      tone.connect(out)
      tone.start()
      return out.stream
    }
  }, refuse ?? null)
}

async function openTranslator(page: Page) {
  await page.goto('/translate')
  await expect(page.getByRole('heading', { level: 1, name: 'Translator' })).toBeVisible()
}

test('the translator shows the two languages, swaps them and remembers them', async ({ page }) => {
  await translatorOn(page, true)
  await signIn(page)
  await page.evaluate(() => localStorage.removeItem('reroute:translate:pair'))
  await openTranslator(page)
  const you = page.getByLabel('You speak')
  const them = page.getByLabel('They speak')
  await expect(you).toHaveValue('en')
  await expect(them).toHaveValue('hi')
  await expect(page.getByRole('status')).toHaveText('Ready when you are')
  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled()

  await page.getByRole('button', { name: 'Swap languages' }).click()
  await expect(you).toHaveValue('hi')
  await expect(them).toHaveValue('en')
  await them.selectOption('ta')
  await expect(page.getByText('Speak Hindi or Tamil in turn.')).toBeVisible()

  await page.reload()
  await expect(page.getByLabel('You speak')).toHaveValue('hi')
  await expect(page.getByLabel('They speak')).toHaveValue('ta')

  const scan = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(scan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
})

test('without a Gemini key the translator says so, and isn’t offered', async ({ page }) => {
  await translatorOn(page, false)
  await signIn(page)
  await page.goto('/')
  // Today has drawn its buttons, and the translator isn't among them (nor in a laptop's top bar).
  await expect(page.getByRole('button', { name: 'Share live trip' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Translator' })).toHaveCount(0)

  await openTranslator(page)
  await expect(page.getByText('Live translation isn’t switched on for this server.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start' })).toBeDisabled()
})

test('the translator is a tap away when it’s on', async ({ page }) => {
  await translatorOn(page, true)
  await signIn(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Translator' }).click()
  await expect(page).toHaveURL(/\/translate$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Translator' })).toBeVisible()
})

test('a refused microphone gets a plain message, and Google isn’t asked', async ({ page }) => {
  await microphone(page, 'NotAllowedError')
  await translatorOn(page, true)
  await signIn(page)
  const asked = await passes(page, { status: 503, code: 'UNAVAILABLE', message: 'not in this test' })
  await openTranslator(page)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('alert')).toHaveText(/needs the microphone to hear the conversation/)
  await expect(page.getByRole('status')).toHaveText('Stopped')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled()
  expect(asked).toEqual([])
})

test('no microphone at all gets its own message', async ({ page }) => {
  await microphone(page, 'NotFoundError')
  await translatorOn(page, true)
  await signIn(page)
  await openTranslator(page)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('alert')).toHaveText(/No microphone was found/)
})

test('when Google’s quota is used up the translator stops and says so', async ({ page }) => {
  await microphone(page)
  await translatorOn(page, true)
  await signIn(page)
  const asked = await passes(page, { status: 503, code: 'QUOTA_EXHAUSTED', message: 'The translator has used up its Google quota for now.' })
  await openTranslator(page)
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('alert')).toHaveText(/used up its Google quota/, { timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  // A pass was asked for with the two languages and where it translates into; the first refusal stops the rest.
  expect(asked.length).toBeGreaterThan(0)
  for (const body of asked) expect(body).toMatchObject({ pair: ['en', 'hi'], into: expect.stringMatching(/^(en|hi)$/) })
})
