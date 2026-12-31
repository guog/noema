import type { IncomingMessage, ServerResponse } from 'node:http'

type VoiceConfig = {
  OPENAI_API_KEY?: string
  OPENAI_REALTIME_MODEL?: string
}

const maxOfferBytes = 64 * 1024
const loopback = new Set(['127.0.0.1','::1','::ffff:127.0.0.1'])

// Only the local app may create paid calls, even if Vite is bound to the LAN.
function isLocal(req: IncomingMessage) {
  const { host, origin } = req.headers
  if (!loopback.has(req.socket.remoteAddress ?? '')) return false
  if (!host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(host)) return false
  if (req.method === 'GET' && !origin) return true
  const scheme = 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http'
  return origin === scheme + '://' + host
}

export function voiceSession(config: VoiceConfig, request: typeof fetch = fetch) {
  const key = config.OPENAI_API_KEY?.trim()
  const session = JSON.stringify({
    type: 'realtime',
    model: config.OPENAI_REALTIME_MODEL?.trim() || 'gpt-realtime-2.1',
    instructions: '你是 NOEMA，一位以光球形象出现的 AI 语音助手。默认用自然的普通话交流，跟随用户的语言。回答简短、具体，适合听。没听清时先请用户澄清。',
    audio: {
      input: {
        turn_detection: {
          type: 'server_vad', silence_duration_ms: 550, prefix_padding_ms: 300,
          create_response: true, interrupt_response: true,
        },
      },
      output: { voice: 'marin' },
    },
  })

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url !== '/api/voice/session') return next()
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    function fail(status: number, error: string) {
      res.statusCode = status
      res.end(JSON.stringify({error}))
    }
    if (!isLocal(req)) return fail(403,'请通过本机地址打开语音对话')
    if (req.method === 'GET') {
      res.end(JSON.stringify({configured: !!key}))
      return
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow','GET, POST')
      return fail(405,'不支持的请求方法')
    }
    if (!key) return fail(503,'请在 .env.local 中配置 OPENAI_API_KEY 并重启本地服务')
    if (!/^application\/sdp(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return fail(415,'请求格式应为 application/sdp')
    }

    const cancel = new AbortController()
    res.once('close',() => cancel.abort())
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        size += chunk.length
        if (size > maxOfferBytes) return fail(413,'连接请求过大')
        chunks.push(chunk)
      }
      const offer = Buffer.concat(chunks).toString('utf8')
      if (!/^v=0\r?\n/.test(offer)) return fail(400,'连接请求无效')

      // Exchange the offer only. Media travels directly over WebRTC.
      const form = new FormData()
      form.set('sdp',offer)
      form.set('session',session)
      const answer = await request('https://api.openai.com/v1/realtime/calls',{
        method: 'POST', redirect: 'error',
        headers: { Authorization: 'Bearer ' + key },
        body: form,
        signal: AbortSignal.any([cancel.signal,AbortSignal.timeout(20_000)]),
      })
      if (!answer.ok) {
        await answer.body?.cancel()
        if (answer.status === 429) return fail(429,'请检查 API 额度或稍后重试')
        if (answer.status === 401 || answer.status === 403) return fail(502,'请检查 API 密钥和模型访问权限')
        return fail(502,'无法创建语音会话，请检查模型配置或稍后重试')
      }
      const sdp = await answer.text()
      if (!/^v=0\r?\n/.test(sdp)) return fail(502,'语音服务返回了无效的连接信息')
      res.setHeader('Content-Type','application/sdp')
      res.end(sdp)
    } catch {
      if (!res.destroyed) fail(502,'无法连接语音服务，请检查网络后重试')
    }
  }
}
