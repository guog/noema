import { chromium } from '@playwright/test'
import {mkdir} from 'node:fs/promises'

export async function captureStage(width=800,height=800,quality='high') {
  const browser = await chromium.launch({
    channel: process.env.BROWSER ?? 'chrome',
    args: ['--enable-gpu', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
  })
  const page=await browser.newPage({viewport:{width,height}})
  page.on('console', msg => {
    if (msg.type() === 'warning' || msg.type() === 'error') console.log(msg.text())
  })
  page.on('pageerror',error=>console.error(error))
  await mkdir('.artifacts',{recursive:true})
  await page.route('**/__capture.html',r=>r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><canvas id="art"></canvas>'}))
  await page.goto((process.env.NOEMA_URL ?? 'http://127.0.0.1:5173')+'/__capture.html')
  await page.evaluate(async (quality) => {
    const [{Motion},{Renderer},{Framing}] = await Promise.all([
      import('/src/motion.ts'), import('/src/render.ts'), import('/src/framing.ts'),
    ])
    const canvas = document.getElementById('art')
    const gl = canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false,powerPreference:'high-performance'})
    const renderer = new Renderer(canvas,gl)
    renderer.setQuality(quality)
    const framing = new Framing()
    const m = new Motion()
    function advance(t) {
      while(m.time < t-.000001) m.step(Math.min(1/120,t-m.time))
    }
    window.stage = { m, renderer, advance, canvas, draw: () => renderer.draw(m,framing) }
  },quality)
  return {browser,page}
}
