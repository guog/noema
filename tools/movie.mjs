import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {mkdir, writeFile} from 'node:fs/promises'
import {captureStage} from './stage.mjs'

// Export the GPU frames at a fixed time step so an encoder never slows the
// choreography. Nothing here is bundled with the application.
const width=1920, height=1080, fps=60, duration=28
await mkdir('preview',{recursive:true})
const {page,browser}=await captureStage(width,height,'ultra')
const encoder=spawn(process.env.FFMPEG ?? 'ffmpeg', [
  '-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','png','-i','pipe:0',
  '-an','-c:v','libx264','-preset','medium','-crf','15','-threads','6',
  '-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
  '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
  '-movflags','+faststart','-metadata','title=NOEMA','preview/NOEMA.mp4'
],{stdio:['pipe','ignore','inherit'],windowsHide:true})
const done=once(encoder,'close')
const stills = new Map([[278,'rest'],[604,'listen'],[896,'think'],[1212,'speak']])
try {
  for(let frame=0; frame<duration*fps; frame++) {
    const data=await page.evaluate(({frame,fps})=>{
      const {m,advance,draw,canvas}=window.stage
      const t=frame/fps
      if(t>=4.2 && t<5.25) {
        const f=(t-4.2)/1.05
        const x=.92-.96*f
        m.move(x,.18-.1*Math.cos(f*6.28),x<.44)
      }
      if(frame===5.25*fps) m.press()
      if(frame===Math.round(6.55*fps)) m.release(false)
      if(frame===7*fps) m.leave()
      if(frame===7.5*fps) m.activate()
      if(frame===23.5*fps) m.activate()
      if(frame===26*fps) m.go('idle')
      advance(t)
      draw()
      return canvas.toDataURL('image/png').split(',')[1]
    },{frame,fps})
    const image=Buffer.from(data,'base64')
    if(stills.has(frame))await writeFile('preview/'+stills.get(frame)+'.png',image)
    if(!encoder.stdin.write(image))await once(encoder.stdin,'drain')
    if(frame%(fps*2)===0)console.log('Rendered '+(frame/fps)+' / '+duration+' s')
  }
  encoder.stdin.end()
  const [status]=await done
  if(status!==0)throw new Error('FFmpeg exited with code '+status)
  console.log('Created preview/NOEMA.mp4')
} finally {
  if(!encoder.stdin.writableEnded)encoder.kill()
  await browser.close()
}
