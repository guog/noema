import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import { pathToFileURL } from 'node:url'

declare const loopback: {
  peer: RTCPeerConnection
  events?: RTCDataChannel
  input?: MediaStream
  volume: AudioParam
  received?: AnalyserNode
  commands: string[]
}

// Negotiate with a second browser peer. Only the microphone and the service
// are synthetic, so the app still uses its own WebRTC and HTTP code.
async function answer(offer: string) {
  const peer=loopback.peer
  const audio=new AudioContext()
  peer.ondatachannel=event=>{
    loopback.events=event.channel
    event.channel.onmessage=message=>loopback.commands.push(JSON.parse(message.data).type)
  }
  peer.ontrack=event=>{
    const source=audio.createMediaStreamSource(new MediaStream([event.track]))
    loopback.received=audio.createAnalyser()
    source.connect(loopback.received)
  }
  await peer.setRemoteDescription({type:'offer',sdp:offer})
  const tone=audio.createOscillator()
  const gain=audio.createGain()
  const reply=audio.createMediaStreamDestination()
  loopback.volume=gain.gain
  gain.gain.value=0
  tone.connect(gain).connect(reply)
  tone.start()
  peer.addTrack(reply.stream.getAudioTracks()[0]!,reply.stream)
  await peer.setLocalDescription(await peer.createAnswer())
  if (peer.iceGatheringState!=='complete') {
    await new Promise<void>(resolve=>{
      peer.onicegatheringstatechange=()=>{
        if (peer.iceGatheringState==='complete') resolve()
      }
    })
  }
  return peer.localDescription!.sdp
}

test('voice requires consent, follows playback and interruptions, and releases the microphone',async ({page})=>{
  const html=await readFile('dist/index.html')
  const calls: string[]=[]
  const server=createServer(async (req,res)=>{
    if (req.url==='/') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
    if (req.url!=='/api/voice/session') return res.writeHead(404).end()
    calls.push(req.method!)
    if (req.method==='GET') return res.writeHead(200,{'Content-Type':'application/json'}).end('{"configured":true}')
    if (req.method!=='POST' || !req.headers['content-type']?.startsWith('application/sdp')) {
      return res.writeHead(400).end()
    }
    try {
      const sdp=await page.evaluate(answer,await text(req))
      res.writeHead(200,{'Content-Type':'application/sdp'}).end(sdp)
    } catch (error) {
      res.writeHead(500).end(String(error))
    }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const address=server.address()
    if (!address || typeof address==='string') throw new Error('Missing local test server')
    const url='http://127.0.0.1:'+address.port+'/'
    await page.route('**/*',route=>route.request().url().startsWith(url) ? route.continue() : route.abort())
    await page.addInitScript(()=>{
      Object.assign(window,{loopback:{peer:new RTCPeerConnection(),commands:[]}})
      navigator.mediaDevices.getUserMedia=async ()=>{
        const context=new AudioContext()
        const tone=context.createOscillator()
        const input=context.createMediaStreamDestination()
        tone.connect(input)
        tone.start()
        loopback.input=input.stream
        return loopback.input
      }
    })
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.goto(url)
    const state=page.locator('#state')
    const tracks=()=>page.evaluate(()=>loopback.input?.getTracks().map(track=>track.readyState) ?? [])
    const send=(type:string,fields={})=>page.evaluate(event=>{
      loopback.events!.send(JSON.stringify(event))
    },{type,...fields})
    await expect(state).toHaveText('待机')
    expect(calls).toEqual([])
    await page.locator('#voice-start').click()
    await expect(page.locator('#voice-dialog')).toBeVisible()
    await expect(page.locator('#voice-connect')).toBeEnabled()
    expect(calls).toEqual(['GET'])
    expect(await tracks()).toEqual([])
    await page.locator('#voice-connect').click()
    await page.waitForFunction(()=>loopback.events?.readyState==='open',undefined,{timeout:12_000})
    expect(await page.evaluate(()=>loopback.events?.label)).toBe('oai-events')
    expect(calls).toEqual(['GET','POST'])
    expect(await tracks()).toEqual(['live'])
    await send('session.created')
    await expect(state).toHaveText('倾听')
    const received=()=>page.evaluate(()=>{
      const samples=new Float32Array(1024)
      loopback.received?.getFloatTimeDomainData(samples)
      return Math.max(...samples)
    })
    await expect.poll(received).toBeGreaterThan(.05)
    const mute=page.locator('#voice-mute')
    await mute.click()
    await expect(mute).toHaveAttribute('aria-pressed','true')
    expect(await page.evaluate(()=>loopback.input!.getAudioTracks()[0]!.enabled)).toBe(false)
    await expect.poll(received).toBeLessThan(.01)
    await mute.click()
    expect(await page.evaluate(()=>loopback.input!.getAudioTracks()[0]!.enabled)).toBe(true)
    await expect.poll(received).toBeGreaterThan(.05)

    await send('input_audio_buffer.speech_started')
    await send('input_audio_buffer.speech_stopped')
    await expect(state).toHaveText('思考')
    await send('response.created',{response:{id:'first'}})
    await send('output_audio_buffer.started',{response_id:'first'})
    await expect(state).toHaveText('回答')
    await send('response.done',{response:{id:'first',status:'completed'}})
    // Buffered remote audio still drives the animation after generation ends.
    await page.keyboard.press('d')
    const level=()=>page.locator('#progress').evaluate(el=>
      el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width)
    await page.evaluate(()=>{ loopback.volume.value=.07 })
    await expect.poll(level).toBeGreaterThan(.3)
    await page.evaluate(()=>{ loopback.volume.value=0 })
    await expect.poll(level).toBeLessThan(.05)
    await expect(state).toHaveText('回答')
    await page.keyboard.press('d')
    await send('output_audio_buffer.stopped',{response_id:'first'})
    await expect(state).toHaveText('倾听')

    await send('input_audio_buffer.speech_started')
    await send('input_audio_buffer.speech_stopped')
    await send('response.created',{response:{id:'second'}})
    await send('output_audio_buffer.started',{response_id:'second'})
    await expect(state).toHaveText('回答')
    await send('input_audio_buffer.speech_started')
    await expect(state).toHaveText('倾听')
    await send('input_audio_buffer.speech_stopped')
    await send('response.created',{response:{id:'third'}})
    await send('output_audio_buffer.started',{response_id:'third'})
    await send('output_audio_buffer.cleared',{response_id:'second'})
    await send('response.done',{response:{id:'second',status:'cancelled'}})
    await expect(state).toHaveText('回答')
    await page.locator('#noema').click()
    await expect.poll(()=>page.evaluate(()=>loopback.commands)).toEqual(['response.cancel','output_audio_buffer.clear'])
    await expect(state).toHaveText('倾听')
    await page.locator('#voice-end').click()
    await expect(state).toHaveText('待机')
    await expect(page.locator('#voice-end')).toBeHidden()
    expect(await tracks()).toEqual(['ended'])
    await expect.poll(()=>page.evaluate(()=>loopback.events?.readyState)).toBe('closed')
  } finally {
    server.close()
  }
})

test('the standalone file explains voice setup without accessing the network or microphone',async ({page})=>{
  const external: string[]=[]
  page.on('request',request=>{ if (/^https?:/.test(request.url())) external.push(request.url()) })
  await page.context().setOffline(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async ()=>{
      Object.assign(window,{requested:true})
      throw new Error('Unexpected microphone access')
    }
  })
  await page.goto(pathToFileURL('dist/index.html').href)
  await page.locator('#voice-start').click()
  await expect(page.locator('#voice-note')).toContainText('静态演示')
  await expect(page.locator('#voice-connect')).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.locator('#noema').click()
  await expect(page.locator('#state')).toHaveText('倾听')
  expect(await page.evaluate(()=>Reflect.get(window,'requested'))).toBeUndefined()
  expect(external).toEqual([])
})

test('a missing key blocks capture and cancelling negotiation or a failed call releases the track',async ({page})=>{
  const html=await readFile('dist/index.html')
  const url='http://127.0.0.1:8219/'
  let configured=false
  let attempts=0
  let finish: () => void
  const pending=new Promise<void>(resolve=>{ finish=resolve })
  await page.route('**/*',async route=>{
    const request=route.request()
    if (request.url()===url) return route.fulfill({contentType:'text/html; charset=utf-8',body:html})
    if (request.url()!==url+'api/voice/session') return route.abort()
    if (request.method()==='GET') return route.fulfill({json:{configured}})
    if (++attempts===1) await pending
    return route.fulfill({status:429,json:{error:'请检查 API 额度或稍后重试'}})
  })
  await page.addInitScript(()=>{
    Object.assign(window,{loopback:{}})
    navigator.mediaDevices.getUserMedia=async ()=>{
      loopback.input=new AudioContext().createMediaStreamDestination().stream
      return loopback.input
    }
  })
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto(url)
  const open=page.locator('#voice-start')
  const connect=page.locator('#voice-connect')
  const track=()=>page.evaluate(()=>loopback.input?.getAudioTracks()[0]?.readyState)
  await open.click()
  await expect(page.locator('#voice-note')).toContainText('OPENAI_API_KEY')
  await expect(connect).toBeDisabled()
  expect(await track()).toBeUndefined()
  expect(attempts).toBe(0)
  await page.locator('#voice-back').click()
  configured=true
  await open.click()
  await connect.click()
  await expect.poll(()=>attempts).toBe(1)
  await page.locator('#voice-end').click()
  finish!()
  expect(await track()).toBe('ended')
  await expect(page.locator('#mic-error')).toBeEmpty()
  await open.click()
  await connect.click()
  await expect(page.locator('#mic-error')).toContainText('API 额度')
  expect(await track()).toBe('ended')
  await page.locator('#noema').click()
  await expect(page.locator('#state')).toHaveText('倾听')
  await expect(page.locator('#mic-error')).toBeEmpty()
})
