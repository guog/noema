import {captureStage} from './stage.mjs'
import {writeFile} from 'node:fs/promises'

const {page,browser}=await captureStage(540,540)
for (const [mode,wait] of [['early',5.65],['late',28.8],['very-late',86.2]]) {
  const src=await page.evaluate(async start=>{
    const {m,advance,draw,canvas}=window.stage
    const count=6, size=210
    const grid=document.createElement('canvas')
    grid.width=count*size
    grid.height=5*size
    const c=grid.getContext('2d')
    advance(start-1.4)
    m.go('idle')
    advance(start)
    m.go('listen',true)
    const nodes=[0,5.4,10,17.4,19]
    for(let i=0; i<5; i++) {
      if(i===4) m.go('speak')
      for(let j=0; j<count; j++) {
        advance(start+nodes[i]+j*.23)
        draw()
        c.drawImage(canvas,j*size,i*size,size,size)
      }
    }
    return grid.toDataURL().split(',')[1]
  },wait)
  await writeFile('.artifacts/'+mode+'.png', Buffer.from(src,'base64'))
}
await browser.close()
