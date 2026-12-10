import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeNetwork, offlineError, refused } from './fakes.test-utils'
import { BACKLOG_FRAMES, Link, type LinkEvents, type LinkStatus, passProblem, READY_MS, RETIRE_MS, RETRY_MS } from './link'

function recorder() {
  const log = { statuses: [] as LinkStatus[], heard: [] as [string, string | undefined][], spoke: [] as string[], audio: [] as string[], failed: [] as string[] }
  const events: LinkEvents = {
    status: (s) => log.statuses.push(s),
    heard: (text, code) => log.heard.push([text, code]),
    spoke: (text) => log.spoke.push(text),
    audio: (pcm) => log.audio.push(pcm),
    failed: (p) => log.failed.push(p),
  }
  return { log, events }
}

/** Lets the pass's promise settle. */
const settle = () => vi.advanceTimersByTimeAsync(0)

async function connected() {
  const net = fakeNetwork()
  const { log, events } = recorder()
  const link = new Link('hi', ['en', 'hi'], net.deps, events)
  link.start()
  await settle()
  const socket = net.sockets[0]
  socket.open()
  socket.ready()
  return { net, log, link, socket }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('one direction of the conversation', () => {
  it('asks the server for a pass, connects with it and names only the model', async () => {
    const net = fakeNetwork()
    const { log, events } = recorder()
    const link = new Link('hi', ['en', 'hi'], net.deps, events)
    link.start()
    await settle()
    expect(net.passes).toEqual([{ into: 'hi', pair: ['en', 'hi'], resume: null }])
    const [socket] = net.sockets
    expect(socket.url).toBe('wss://google.test/live?access_token=pass-hi-1')
    socket.open()
    // The pass holds the rest of the setup (languages, transcription): the page can't change it.
    expect(socket.sent).toEqual([{ setup: { model: 'models/translate-test' } }])
    expect(link.ready).toBe(false)
    socket.ready()
    expect(link.ready).toBe(true)
    expect(log.statuses).toEqual(['ready'])
  })

  it('keeps what’s said before it’s ready and sends it then, in order', async () => {
    const net = fakeNetwork()
    const link = new Link('hi', ['en', 'hi'], net.deps, recorder().events)
    link.start()
    link.send('one')
    link.send('two')
    await settle()
    net.sockets[0].open()
    expect(net.sockets[0].frames).toEqual([])
    net.sockets[0].ready()
    link.send('three')
    expect(net.sockets[0].frames).toEqual(['one', 'two', 'three'])
    expect(net.sockets[0].sent.at(-1)).toEqual({ realtimeInput: { audio: { data: 'three', mimeType: 'audio/pcm;rate=16000' } } })
  })

  it('keeps only the last few seconds while it can’t send', async () => {
    const net = fakeNetwork()
    const link = new Link('hi', ['en', 'hi'], net.deps, recorder().events)
    link.start()
    for (let i = 0; i < BACKLOG_FRAMES + 10; i++) link.send(`f${i}`)
    await settle()
    net.sockets[0].ready()
    expect(net.sockets[0].frames).toHaveLength(BACKLOG_FRAMES)
    expect(net.sockets[0].frames[0]).toBe('f10')
  })

  it('passes on what was said, its translation and the sound', async () => {
    const { log, socket } = await connected()
    socket.say({ serverContent: { inputTranscription: { text: 'Is it far?', languageCode: 'en' } } })
    socket.say({ serverContent: { outputTranscription: { text: 'क्या यह दूर है?', languageCode: 'hi' } } })
    socket.say({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA', mimeType: 'audio/pcm;rate=24000' } }] } } })
    // Pieces with no words (Google sends many) and odd frames are ignored.
    socket.say({ serverContent: { inputTranscription: { languageCode: 'en' } } })
    socket.on.message('not json')
    expect(log.heard).toEqual([['Is it far?', 'en']])
    expect(log.spoke).toEqual(['क्या यह दूर है?'])
    expect(log.audio).toEqual(['AAAA'])
  })

  it('takes over from a session Google is moving on, without a gap', async () => {
    const { net, log, link, socket: old } = await connected()
    old.say({ sessionResumptionUpdate: { newHandle: 'h-1', resumable: true } })
    old.say({ goAway: { timeLeft: '10s' } })
    await settle()
    // A new pass, carrying on from where the old session was.
    expect(net.passes.at(-1)).toEqual({ into: 'hi', pair: ['en', 'hi'], resume: 'h-1' })
    const next = net.sockets[1]
    next.open()
    // Until the new one is ready, the old one hears and speaks.
    link.send('a')
    old.say({ serverContent: { outputTranscription: { text: 'still here' } } })
    expect(old.frames).toEqual(['a'])
    expect(log.spoke).toEqual(['still here'])
    next.ready()
    link.send('b')
    expect(next.frames).toEqual(['b'])
    expect(link.status).toBe('ready')
    // The old one finishes what it was saying, then goes; its closing changes nothing.
    expect(old.closed).toBe(false)
    vi.advanceTimersByTime(RETIRE_MS)
    expect(old.closed).toBe(true)
    old.drop(1000)
    expect(log.statuses.filter((s) => s !== 'ready')).toEqual([])
    expect(net.passes).toHaveLength(2)
  })

  it('reconnects after a drop and carries on where it was', async () => {
    const { net, log, link, socket } = await connected()
    socket.say({ sessionResumptionUpdate: { newHandle: 'h-7', resumable: true } })
    socket.drop(1006)
    expect(link.status).toBe('reconnecting')
    link.send('kept')
    await vi.advanceTimersByTimeAsync(RETRY_MS[0])
    expect(net.passes.at(-1)!.resume).toBe('h-7')
    net.sockets[1].ready()
    expect(net.sockets[1].frames).toEqual(['kept'])
    expect(log.statuses).toEqual(['ready', 'reconnecting', 'ready'])
  })

  it('drops a handle Google refused and starts afresh', async () => {
    const { net, socket } = await connected()
    socket.say({ sessionResumptionUpdate: { newHandle: 'stale', resumable: true } })
    socket.drop(1008, 'Invalid session handle')
    await vi.advanceTimersByTimeAsync(RETRY_MS[0])
    expect(net.passes.at(-1)!.resume).toBeNull()
  })

  it('tries again when Google never sets the session up', async () => {
    const net = fakeNetwork()
    const link = new Link('hi', ['en', 'hi'], net.deps, recorder().events)
    link.start()
    await settle()
    net.sockets[0].open()
    await vi.advanceTimersByTimeAsync(READY_MS)
    expect(net.sockets[0].closed).toBe(true)
    await vi.advanceTimersByTimeAsync(RETRY_MS[0])
    expect(net.sockets).toHaveLength(2)
    expect(link.status).toBe('connecting')
  })

  it('gives up after a few tries, with a reason to show', async () => {
    const { net, log, socket } = await connected()
    socket.drop()
    for (const wait of RETRY_MS) {
      await vi.advanceTimersByTimeAsync(wait)
      net.sockets.at(-1)!.drop()
    }
    expect(log.failed).toEqual(['unreachable'])
    expect(log.statuses.at(-1)).toBe('failed')
    expect(net.sockets).toHaveLength(1 + RETRY_MS.length)
  })

  it('stops for good when the quota is used up', async () => {
    const { net, log, socket } = await connected()
    socket.drop(1011, 'You exceeded your current quota, please check your plan and billing details.')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(log.failed).toEqual(['quota'])
    expect(net.passes).toHaveLength(1)
  })

  it.each([
    [refused(404, 'NOT_FOUND'), 'off'],
    [refused(429, 'RATE_LIMITED'), 'limited'],
    [refused(503, 'QUOTA_EXHAUSTED'), 'quota'],
    [refused(422, 'VALIDATION_ERROR'), 'unreachable'],
  ])('stops when the server says no (%s)', async (err, problem) => {
    const net = fakeNetwork()
    net.state.refuse = err
    const { log, events } = recorder()
    new Link('hi', ['en', 'hi'], net.deps, events).start()
    await settle()
    expect(log.failed).toEqual([problem])
    expect(net.sockets).toHaveLength(0)
  })

  it('tries again when Google or the server is briefly down', async () => {
    const net = fakeNetwork()
    net.state.refuse = refused(503, 'UNAVAILABLE')
    const { log, events } = recorder()
    new Link('hi', ['en', 'hi'], net.deps, events).start()
    await settle()
    net.state.refuse = null
    await vi.advanceTimersByTimeAsync(RETRY_MS[0])
    expect(net.sockets).toHaveLength(1)
    expect(log.failed).toEqual([])
  })

  it('waits for the network instead of trying while offline', async () => {
    const net = fakeNetwork()
    net.state.online = false
    net.state.refuse = offlineError()
    const { log, events } = recorder()
    const link = new Link('hi', ['en', 'hi'], net.deps, events)
    link.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(link.status).toBe('offline')
    expect(net.passes).toHaveLength(0)
    net.state.online = true
    net.state.refuse = null
    link.online()
    await settle()
    net.sockets[0].ready()
    expect(link.status).toBe('ready')
    expect(log.failed).toEqual([])
  })

  it('shows offline at once, and ready again if the connection never dropped', async () => {
    const { link } = await connected()
    link.offline()
    expect(link.status).toBe('offline')
    link.online()
    expect(link.status).toBe('ready')
  })

  it('stops: the sockets close and nothing more happens', async () => {
    const { net, log, link, socket } = await connected()
    link.stop()
    expect(socket.closed).toBe(true)
    socket.say({ serverContent: { outputTranscription: { text: 'late' } } })
    socket.drop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(log.spoke).toEqual([])
    expect(net.passes).toHaveLength(1)
    expect(link.status).toBe('stopped')
  })
})

describe('a refused pass', () => {
  it('is a reason to stop, or worth another try', () => {
    expect(passProblem(new Error('boom'))).toBe('retry')
    expect(passProblem(offlineError())).toBe('offline')
    expect(passProblem(refused(500, 'INTERNAL'))).toBe('retry')
    expect(passProblem(refused(401, 'UNAUTHENTICATED'))).toBe('unreachable')
  })
})
