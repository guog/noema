import { readFile, writeFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'

// Make the production build work on file:// as well as static hosting.
const root = new URL('../dist/', import.meta.url)
let html = await readFile(new URL('index.html', root), 'utf8')
if (html.includes('location.replace')) throw new Error('Unexpected development redirect in offline build')
const resources = Array.from(html.matchAll(/<(script|link)\s+[^>]*(?:src|href)="\/assets\/([^"]+)"[^>]*>(?:<\/script>)?/g))
if (!resources.some(([,tag]) => tag === 'script')) throw new Error('Missing entry script')
for (const [markup, tag, asset] of resources) {
  const url = new URL(join('assets', basename(asset)).replaceAll('\\', '/'), root)
  const code = await readFile(url, 'utf8')
  const inline = tag === 'script'
    ? '<script type="module">' + code.replaceAll('</script', '<\\/script') + '</script>'
    : '<style>' + code + '</style>'
  html = html.replace(markup, () => inline)
  await rm(url)
}
await writeFile(new URL('index.html', root), html)
console.log('Offline build: dist/index.html (' + Math.ceil(Buffer.byteLength(html) / 1024) + ' KiB)')
