import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const [width, height] = (process.env.SIZE || '1200x900').split('x').map(Number)
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  args: ['--enable-gpu','--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
})
const page = await browser.newPage({viewport: {width,height}})
page.on('console', msg => { if (msg.type() === 'error' || msg.type() === 'warning') console.log(msg.text()) })
page.on('pageerror', error => console.log(error))
await mkdir('.artifacts', {recursive:true})
const views = process.argv.slice(2)
for(const f of views.length ? views : ['idle','listen','think','speak']) {
  const [pose, t='2.6', q='high'] = f.split('-')
  await page.goto((process.env.NOEMA_URL ?? 'http://127.0.0.1:5173')+'/?pose='+pose+'&t='+t+'&q='+q)
  await page.waitForFunction(() => document.querySelector('#state')?.textContent || !document.querySelector('#error')?.hidden, undefined, {timeout: 9000})
  const path = '.artifacts/'+f+'.png'
  await page.screenshot({path})
  console.log(path)
}
await browser.close()
