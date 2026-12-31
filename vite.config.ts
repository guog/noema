import { defineConfig } from 'vite'

// A double click on the project entry should load the offline build without
// letting the browser try to fetch a TypeScript module from the file system.
export default defineConfig({
  plugins: [{
    name: 'noema-browser-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/<script data-source-entry>[\s\S]*?<\/script>/,
          '<script type="module" src="/src/main.ts"></script>')
      },
    },
  }],
})
