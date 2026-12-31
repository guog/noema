import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { voiceSession } from '../server/voice'

const config = { OPENAI_API_KEY: 'noema-test-key', OPENAI_REALTIME_MODEL: 'test-model' }
const offer = 'v=0\r\ns=offer\r\n'
const answer = 'v=0\r\ns=answer\r\n'
const servers: Server[] = []

test.afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function start(options: Parameters<typeof voiceSession>[0], reply = () =>
  new Response(answer,{ status: 201, headers: { 'Content-Type': 'application/sdp' } })) {
  const calls: Request[] = []
  const handler = voiceSession(options,async (url,init) => {
    calls.push(new Request(url,init))
    return reply()
  })
  const server = createServer((req,res) => {
    handler(req,res,() => res.writeHead(404).end()).catch(error => res.destroy(error))
  })
  servers.push(server)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected an HTTP port')
  const origin = `http://127.0.0.1:${address.port}`
  const url = origin + '/api/voice/session'
  return {
    calls,
    get: () => fetch(url,{ redirect: 'error' }),
    post: ({ from = origin, body = offer, type = 'application/sdp' } = {}) => fetch(url,{
      method: 'POST', body, redirect: 'error',
      headers: { 'Content-Type': type, ...(from ? { Origin: from } : {}) },
    }),
  }
}

test('a local SDP offer starts a realtime call with automatic turns and interruption',async () => {
  const api = await start(config)
  expect(await (await api.get()).json()).toEqual({ configured: true })
  expect(api.calls).toHaveLength(0)
  const response = await api.post()
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('application/sdp')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await response.text()).toBe(answer)
  expect(api.calls).toHaveLength(1)
  const call = api.calls[0]!
  expect(call.url).toBe('https://api.openai.com/v1/realtime/calls')
  expect(call.method).toBe('POST')
  expect(call.headers.get('authorization')).toBe('Bearer ' + config.OPENAI_API_KEY)
  const form = await call.formData()
  expect(form.get('sdp')).toBe(offer)
  expect(JSON.parse(String(form.get('session')))).toMatchObject({
    type: 'realtime', model: config.OPENAI_REALTIME_MODEL,
    audio: {
      input: { turn_detection: { type: 'server_vad', create_response: true, interrupt_response: true } },
      output: { voice: 'marin' },
    },
  })
})

test('without a key the service reports unavailable and makes no calls',async () => {
  const api = await start({})
  expect(await (await api.get()).json()).toEqual({ configured: false })
  expect((await api.post()).status).toBe(503)
  expect(api.calls).toHaveLength(0)
})

test('foreign or missing origins and invalid offers are rejected locally',async () => {
  const api = await start(config)
  for (const from of ['https://example.invalid','null','']) {
    expect((await api.post({ from })).status).toBe(403)
  }
  expect((await api.post({ type: 'text/plain' })).status).toBe(415)
  expect((await api.post({ body: 'invalid' })).status).toBe(400)
  expect((await api.post({ body: offer + 'x'.repeat(65536) })).status).toBe(413)
  expect(api.calls).toHaveLength(0)
})

test('upstream failures expose neither the API key nor private diagnostics',async () => {
  const detail = 'private diagnostic ' + config.OPENAI_API_KEY
  for (const fail of [
    () => new Response(detail),
    () => new Response(detail,{ status: 401 }),
    () => { throw new Error(detail) },
  ]) {
    const api = await start(config,fail)
    const response = await api.post()
    expect(api.calls).toHaveLength(1)
    expect(response.status).toBe(502)
    const body = await response.text()
    expect(body).not.toContain(config.OPENAI_API_KEY)
    expect(body).not.toContain('private diagnostic')
    expect(JSON.parse(body)).toEqual({ error: expect.any(String) })
  }
})
