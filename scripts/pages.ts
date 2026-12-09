// pages.ts: moves each prerendered page into a folder of its own.
//
// What this file is. A build step, the second of three in the `build`
// script of package.json: `vite build`, then this, then
// `scripts/offline.ts`. It is run by Bun and is not part of the app.
//
// Why it exists. Effect UI's Vite plugin writes the page at `/how-to` to
// `dist/client/how-to.html`. The site is served from folders
// (`dist/client/how-to/index.html`): `vercel.json` has no `cleanUrls`, and the
// service worker's build step (`scripts/offline.ts`) reads the pages from
// that layout. Asking the plugin for `/how-to/` does not work, for the
// reason given at `prerender` in src/entry.server.ts. So this step runs
// between the two and moves the files. See FINDINGS.md, "The build writes
// a page as a file, and a script moves it into a folder".
import { mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

// Where the build writes the site. `import.meta.dir` is Bun's name for the
// folder this file is in.
const CLIENT = join(import.meta.dir, '..', 'dist', 'client')

// The pages that are folders. The tuner's page is `index.html` already, and
// `404.html` stays a file.
//
// NOTE: a new page has to be added here by hand (AGENTS.md, "Pages").
// Nothing asks for it: the list is not read from src/pages.ts.
const FOLDERS: ReadonlyArray<string> = ['how-to', 'built-with', 'privacy']

// Each page in turn: make its folder, move the file in as `index.html`, and
// say so in the build's output. A top-level `await` waits for each step, so
// a move that fails stops the build with its error.
for (const name of FOLDERS) {
  await mkdir(join(CLIENT, name), { recursive: true })
  await rename(join(CLIENT, `${name}.html`), join(CLIENT, name, 'index.html'))
  console.log(`  moved /${name}.html to /${name}/index.html`)
}
