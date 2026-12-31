import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import { voiceSession } from './server/voice.ts'

function installVoice(server: ViteDevServer | PreviewServer) {
  const {mode,envDir} = server.config
  server.middlewares.use(voiceSession(loadEnv(mode,envDir,'OPENAI_')))
}

// A double click on the project entry should load the offline build without
// letting the browser try to fetch a TypeScript module from the file system.
export default defineConfig({
  plugins: [{
    name: 'noema-local-voice',
    configureServer: installVoice,
    configurePreviewServer: installVoice,
  }, {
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
