import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const browser=await chromium.launch({channel: process.env.BROWSER || 'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1800,height:540},offline:true})
  const shots = await Promise.all(['listen','think','speak'].map(async s =>
    '<img alt="'+s+'" src="data:image/png;base64,'+await readFile('preview/'+s+'.png','base64')+'">'))
  await page.setContent('<!DOCTYPE html><html><head><style>'+
    'body{margin:0;background:#060713;display:grid;grid-template-columns:repeat(3,1fr)}'+
    'img{display:block;width:100%;height:100vh;object-fit:cover;mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent)}'+
    '</style></head><body>'+shots.join('')+'</body></html>')
  await page.evaluate(()=>Promise.all(Array.from(document.images, img=>img.decode())))
  await page.screenshot({path:'preview/compare.png'})
} finally { await browser.close() }
