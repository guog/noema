import { test, expect, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'

const url = pathToFileURL('dist/index.html').href
const waitForState = (page: Page, state: string) => expect(page.locator('#state')).toHaveText(state,{timeout:10_000})

async function start(page: Page) {
  await page.context().setOffline(true)
  await page.goto(url)
  await expect(page.locator('#error')).toBeHidden()
  await expect(page.locator('#state')).not.toBeEmpty()
}

// Measure what is displayed, including the composite and the dark space, not
// the analytic control mesh. A text-only or black canvas must fail this check.
async function silhouette(page: Page) {
  const pixels = await page.screenshot({type:'png'})
  return page.evaluate(async data => {
    const blob=await (await fetch('data:image/png;base64,'+data)).blob()
    const bitmap=await createImageBitmap(blob)
    const w=bitmap.width, h=bitmap.height
    const canvas=document.createElement('canvas')
    canvas.width=w; canvas.height=h
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(bitmap,0,0)
    const image=ctx.getImageData(0,0,w,h).data
    const k=Math.min(w,h)
    let x1=w,x2=0,y1=h,y2=0,n=0,hot=0
    for (let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const index=(y*w+x)*4
      if (image[index+2]! < 76) continue
      n++
      if (image[index]! > 240) hot++
      x1=Math.min(x,x1); x2=Math.max(x,x2)
      y1=Math.min(y,y1); y2=Math.max(y,y2)
    }
    return {width:(x2-x1)/k,height:(y2-y1)/k,area:n/(k*k),clipped:hot/n,x1,x2,y1,y2}
  },pixels.toString('base64'))
}

test('offline launch, skip, click, interrupt, return to listening and hold',async ({page}) => {
  const external: string[] = [], failures: string[] = []
  page.on('request', req=>{ if (/^https?:/.test(req.url())) external.push(req.url()) })
  page.on('pageerror', e=>failures.push(e.message))
  page.on('console', msg=> {if(msg.type()==='error' || msg.text().includes('GL_INVALID')) failures.push(msg.text())})
  await start(page)
  await waitForState(page,'诞生')
  await page.mouse.click(550,380)
  await waitForState(page,'待机')
  await page.mouse.down()
  await page.waitForTimeout(680)
  await page.mouse.up()
  await waitForState(page,'待机')
  await page.mouse.click(550,380)
  await waitForState(page,'倾听')
  await page.mouse.click(550,380)
  await waitForState(page,'打断')
  await waitForState(page,'倾听')
  await expect(page.locator('#panel')).toBeHidden()
  expect(external).toEqual([])
  expect(failures).toEqual([])
})

test('the offline microphone reacts to sound, releases its track and can restart',async ({page})=>{
  await page.addInitScript(()=>{
    // Exercise the real Web Audio analyser without touching a physical microphone.
    const tracks: MediaStreamTrack[]=[]
    Object.assign(window,{micTracks:tracks})
    navigator.mediaDevices.getUserMedia=async options=>{
      if (!options?.audio || options.video) throw new Error('Expected audio only')
      const context=new AudioContext()
      const tone=context.createOscillator()
      const gain=context.createGain()
      const output=context.createMediaStreamDestination()
      gain.gain.value=0
      tone.connect(gain).connect(output)
      tone.start()
      Object.assign(window,{micGain:gain.gain})
      tracks.push(...output.stream.getAudioTracks())
      await context.resume()
      return output.stream
    }
  })
  const tracks=()=>page.evaluate(()=>(Reflect.get(window,'micTracks') as MediaStreamTrack[]).map(t=>t.readyState))
  const setVolume=(value:number)=>page.evaluate(v=>{ Reflect.get(window,'micGain').value=v },value)
  const level=()=>page.locator('#mic-level').evaluate((el:HTMLMeterElement)=>el.value)
  const mic=page.locator('#microphone')
  await start(page)
  await page.mouse.click(550,380)
  await expect(mic).toContainText('开启麦克风')
  expect(await tracks()).toEqual([])
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed','true')
  await waitForState(page,'倾听')
  await expect.poll(level).toBeLessThan(.05)
  await setVolume(.2)
  await expect.poll(level).toBeGreaterThan(.3)
  await setVolume(0)
  await expect.poll(level).toBeLessThan(.05)
  await mic.click()
  await waitForState(page,'待机')
  expect(await tracks()).toEqual(['ended'])
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed','true')
  expect(await tracks()).toEqual(['ended','live'])
  await page.keyboard.press('3')
  await waitForState(page,'思考')
  expect(await tracks()).toEqual(['ended','ended'])
})

test('microphone denial allows retry and a cancelled request releases a late stream',async ({page})=>{
  await page.addInitScript(()=>{
    let denied=false
    navigator.mediaDevices.getUserMedia=async ()=>{
      if (!denied) {
        denied=true
        throw new DOMException('Denied','NotAllowedError')
      }
      const stream=new AudioContext().createMediaStreamDestination().stream
      await new Promise<void>(grant=>Object.assign(window,{grant,lateTrack:stream.getAudioTracks()[0]}))
      return stream
    }
  })
  await start(page)
  await page.mouse.click(550,380)
  const mic=page.locator('#microphone')
  await mic.click()
  await expect(page.locator('#mic-error')).not.toBeEmpty()
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await mic.click()
  await expect(mic).toContainText('取消')
  await mic.click()
  await page.evaluate(()=>Reflect.get(window,'grant')())
  await expect.poll(()=>page.evaluate(()=>Reflect.get(window,'lateTrack').readyState)).toBe('ended')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await page.mouse.click(550,380)
  await waitForState(page,'倾听')
})

test('disconnecting the microphone or hiding the page ends listening until explicitly restarted',async ({page})=>{
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async ()=>{
      const stream=new AudioContext().createMediaStreamDestination().stream
      Object.assign(window,{inputTrack:stream.getAudioTracks()[0]})
      return stream
    }
  })
  await start(page)
  await page.keyboard.press('d')
  const mic=page.locator('#microphone')
  await mic.click()
  await expect(page.locator('#mode')).toHaveText('麦克风已开启')
  await page.evaluate(()=>Reflect.get(window,'inputTrack').dispatchEvent(new Event('ended')))
  await expect(page.locator('#mic-error')).toContainText('断开')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('d')
  await expect(mic).toBeVisible()
  await page.evaluate(()=>{
    for (const hidden of [true,false]) {
      Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  await waitForState(page,'待机')
  await expect(mic).toHaveAttribute('aria-pressed','false')
  expect(await page.evaluate(()=>Reflect.get(window,'inputTrack').readyState)).toBe('ended')
})

async function trackCues(page: Page) {
  await page.addInitScript(()=>{
    // Keep native decoding and playback. Count only cues with audible samples.
    const probe=Object.assign(window,{cueCount:0})
    const play=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args) {
      play.apply(this,args)
      const buffer=this.buffer
      if (!buffer) return
      const [,offset=0,duration]=args
      const end=duration===undefined ? buffer.duration : offset+duration
      const samples=buffer.getChannelData(0).subarray(offset*buffer.sampleRate,end*buffer.sampleRate)
      if (samples.some(value=>Math.abs(value)>.001)) probe.cueCount++
    }
  })
  return ()=>page.evaluate(()=>Reflect.get(window,'cueCount') as number)
}

test('offline cues follow replay and interruption, and mute survives reload',async ({page})=>{
  const cues=await trackCues(page)
  const sound=page.locator('#sound')
  await start(page)
  await page.keyboard.press('m')
  await expect(sound).toHaveAttribute('aria-pressed','false')
  await page.reload()
  await page.keyboard.press('d')
  await expect(sound).toHaveAttribute('aria-pressed','false')
  await page.keyboard.press('3')
  await waitForState(page,'思考')
  await page.keyboard.press('4')
  await waitForState(page,'回答')
  expect(await cues()).toBe(0)

  await sound.click()
  await expect(sound).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('2')
  await waitForState(page,'倾听')
  await expect.poll(cues).toBeGreaterThan(0)
  const before=await cues()
  await page.keyboard.press('5')
  await waitForState(page,'打断')
  await waitForState(page,'倾听')
  await expect.poll(cues).toBe(before+2)
  await page.keyboard.press('0')
  await expect.poll(cues).toBe(before+3)
  await page.keyboard.press('0')
  await expect.poll(cues).toBe(before+4)
})

test('a blocked opening can be replayed with sound, and idle breaths respect pause',async ({page})=>{
  const cues=await trackCues(page)
  await page.addInitScript(()=>{
    window.AudioContext=class extends AudioContext {
      constructor() {
        super()
        void this.suspend()
      }
    }
  })
  await page.clock.install()
  await start(page)
  const replay=page.getByRole('button',{name:'有声重播'})
  await expect(replay).toBeVisible()
  expect(await cues()).toBe(0)
  await replay.click()
  await expect(replay).toBeHidden()
  await expect.poll(cues).toBe(1)
  await page.keyboard.press('1')
  await waitForState(page,'待机')
  await expect.poll(cues).toBe(2)
  await page.keyboard.press('Space')
  await page.clock.fastForward(30_000)
  expect(await cues()).toBe(2)
  await page.keyboard.press('Space')
  await page.clock.fastForward(19_000)
  await expect.poll(cues).toBe(3)
  await page.clock.fastForward(5_000)
  expect(await cues()).toBe(3)
  await page.clock.fastForward(22_000)
  await expect.poll(cues).toBe(4)
})

test('without Web Audio the conversation and controls remain usable',async ({page})=>{
  await page.addInitScript(()=>{
    Reflect.deleteProperty(window,'AudioContext')
    Reflect.deleteProperty(window,'webkitAudioContext')
  })
  await start(page)
  await page.keyboard.press('d')
  await expect(page.locator('#panel')).toBeVisible()
  await expect(page.locator('#sound')).toBeHidden()
  await page.locator('#microphone').click()
  await expect(page.locator('#mic-error')).toContainText('不支持')
  await page.locator('#demo').click()
  await waitForState(page,'倾听')
  await expect(page.locator('#mic-error')).toBeHidden()
})

test('separate reading silhouettes with dark margins at every pose',async ({page})=>{
  await start(page)
  const poses=[]
  for (const [key,state] of [['1','待机'],['2','倾听'],['3','思考'],['4','回答']]) {
    await page.keyboard.press(key!)
    await waitForState(page,state!)
    await page.waitForTimeout(1550)
    await page.keyboard.press('Space')
    const pose=await silhouette(page)
    expect(pose.area).toBeGreaterThan(.047)
    expect(pose.clipped).toBeLessThan(.15)
    expect(pose.y1).toBeGreaterThan(6)
    expect(pose.y2).toBeLessThan(754)
    expect(pose.x1).toBeGreaterThan(170)
    expect(pose.x2).toBeLessThan(930)
    poses.push(pose)
  }
  const [idle,listen,think,speak]=poses
  expect(idle!.width).toBeLessThan(.59)
  expect(listen!.area).toBeGreaterThan(idle!.area*1.13)
  expect(think!.area).toBeLessThan(listen!.area*.74)
  expect(speak!.width).toBeGreaterThan(.62)
  expect(speak!.width).toBeGreaterThan(think!.width)
})

test('panel controls work on the standalone file and an automatic turn finishes once', async ({page})=>{
  await start(page)
  await page.keyboard.press('1')
  await page.keyboard.press('d')
  await expect(page.locator('#panel')).toBeVisible()
  await page.getByRole('button',{name:'回答',exact:true}).click()
  await waitForState(page,'回答')
  await page.getByRole('button',{name:'暂停',exact:true}).click()
  await expect(page.locator('#mode')).toHaveText('已暂停')
  await page.waitForTimeout(650)
  const freeze = await page.screenshot({clip:{x:120,y:100,width:520,height:520}})
  await page.waitForTimeout(180)
  expect(freeze.equals(await page.screenshot({clip:{x:120,y:100,width:520,height:520}}))).toBe(true)
  await page.getByRole('button',{name:'继续',exact:true}).click()
  await page.locator('#quality').selectOption('low')
  await page.locator('#intensity').fill('1.2')
  await expect(page.locator('#intensity-value')).toHaveText('120%')
  await page.locator('#speed').fill('2')
  await expect(page.locator('#speed-value')).toHaveText('2.00×')
  await page.locator('#demo').click()
  for(const state of ['倾听','思考','回答','待机']) await waitForState(page,state)
  await page.locator('#reset').click()
  await expect(page.locator('#speed')).toHaveValue('1')
  await expect(page.locator('#intensity')).toHaveValue('1')
  await expect(page.locator('#quality')).toHaveValue('auto')
  await page.locator('#birth').click()
  await waitForState(page,'诞生')
  await expect(page.locator('#panel')).toBeHidden()
})

test('touch, small screens and reduced motion preserve a visible object',async ({browser})=>{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'})
  await start(page)
  await waitForState(page,'待机')
  await page.touchscreen.tap(195,422)
  await waitForState(page,'倾听')
  await page.touchscreen.tap(25,55)
  await page.locator('#reveal').tap()
  await expect(page.locator('#panel')).toBeVisible()
  await page.locator('button[data-form=speak]').tap()
  await waitForState(page,'回答')
  await page.waitForTimeout(1700)
  const top=await page.locator('#panel').evaluate(panel=>panel.getBoundingClientRect().top)
  const visible=await silhouette(page)
  expect(visible.y1).toBeGreaterThan(10)
  expect(visible.y1).toBeLessThan(top-90)
  await page.touchscreen.tap(195,top/2)
  await waitForState(page,'打断')
  await page.locator('#close').tap()
  await page.setViewportSize({width:844,height:390})
  await page.waitForTimeout(740)
  await expect(page.locator('#panel')).toBeHidden()
  const pose=await silhouette(page)
  expect(pose.width).toBeGreaterThan(.31)
  await page.close()
})

test('the same shaders can fall back when float render targets are missing',async ({page})=>{
  await page.addInitScript(()=>{
    const original=WebGL2RenderingContext.prototype.getExtension
    WebGL2RenderingContext.prototype.getExtension=new Proxy(original,{
      apply(target, receiver, args) {
        return args[0]==='EXT_color_buffer_float' ? null : Reflect.apply(target,receiver,args)
      },
    })
  })
  await start(page)
  await page.keyboard.press('1')
  await waitForState(page,'待机')
  const frame=await silhouette(page)
  expect(frame.area).toBeGreaterThan(.07)
})

test('restores an interrupted graphics context with controls intact',async ({page})=>{
  await start(page)
  await page.keyboard.press('3')
  await waitForState(page,'思考')
  const lost=await page.evaluate(()=>{
    const gl=document.querySelector('canvas')!.getContext('webgl2')!
    const ext=gl.getExtension('WEBGL_lose_context')
    if(!ext)return false
    gl.canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),160),{once:true})
    ext.loseContext()
    return true
  })
  test.skip(!lost,'No WebGL_lose_context extension')
  await expect(page.locator('#error')).toBeVisible()
  await expect(page.locator('#error')).toBeHidden()
  await page.keyboard.press('2')
  await waitForState(page,'倾听')
  await page.keyboard.press('d')
  await expect(page.locator('#panel')).toBeVisible()
})

test('opening the project entry directly reaches the offline build',async ({page})=>{
  const errors:string[]=[]
  page.on('console', message=>{if(message.type()==='error')errors.push(message.text())})
  await page.context().setOffline(true)
  await page.goto(pathToFileURL('index.html').href,{waitUntil:'commit'})
  await expect(page).toHaveURL(url)
  await expect(page.locator('#state')).not.toBeEmpty()
  await expect(page.locator('#error')).toBeHidden()
  expect(errors).toEqual([])
})

test('browsers without WebGL 2 show recovery guidance',async ({page})=>{
  await page.addInitScript(()=>{
    HTMLCanvasElement.prototype.getContext=new Proxy(HTMLCanvasElement.prototype.getContext,{
      apply(target,receiver,args) {
        return args[0]==='webgl2' ? null : Reflect.apply(target,receiver,args)
      },
    })
  })
  await page.goto(url)
  await expect(page.getByRole('alert')).toContainText('WebGL 2')
  await expect(page.getByRole('alert')).toContainText('硬件加速')
})
