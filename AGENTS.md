# Repository Guidelines

## Project Structure & Module Organization

NOEMA simulates a conversation through silent WebGL 2 animation. Keep the demo self-contained and usable offline, without microphone access or network services.

- `src/main.ts` connects the animation loop to the state machine in `motion.ts` and the WebGL renderer in `render.ts`.
- `src/shaders/` contains vertex and fragment shaders plus shared GLSL. Start with `shape.glsl` for changes to the object's geometry.
- `src/controls.ts` and `src/framing.ts` handle input and layout. Panel markup and styles live in `src/panel.html` and `src/panel.css`.
- `tests/` holds Playwright specs. `tools/` contains packaging and capture scripts. `preview/` holds the screenshots used by the README.

## Build, Test, and Development Commands

Use Node.js 24 to match GitHub Actions. Run `npm ci` to install locked dependencies.

- `npm run dev` starts Vite at `http://127.0.0.1:5173`. Append `/?pose=think&t=3&q=ultra` to inspect a repeatable frame in development.
- `npm run check` runs strict TypeScript checks without emitting files.
- `npm run build` checks types, bundles with Vite, and runs `tools/pack.mjs` to produce a standalone `dist/index.html`.
- `npm run preview` serves the production build locally.
- `npm test` rebuilds the project and runs the full Playwright suite.

## Coding Style & Naming Conventions

Use two spaces, single quotes, and no trailing semicolons in TypeScript. Use four spaces in GLSL. Name classes and types in PascalCase, functions and variables in camelCase, and modules in lowercase. Follow surrounding formatting. The project has no configured linter or formatter.

## Testing Guidelines

Playwright defaults to installed Chrome on Windows. On other platforms, run `npx playwright install chromium` before testing.

Name tests `tests/*.spec.ts` and describe observable behavior in each test title. Extend `motion.spec.ts` for timing and transitions. Use `web.spec.ts` for offline rendering, controls, and WebGL recovery. No numeric coverage threshold is configured.

## Commits & Pull Requests

Follow the recent `type: summary` pattern, as in `ci: publish NOEMA to GitHub Pages from main`. Describe the change, link related issues, and report test results. For visual changes, include before-and-after captures at the same pose and time. Run `npm test` before merging because pushes to `main` automatically deploy to GitHub Pages.
