// pages.ts: moves each prerendered page into a folder of its own.
// (Effect UI spike.)
//
// Effect UI's Vite plugin writes the page at `/how-to` to
// `dist/client/how-to.html`. The site is served from folders
// (`dist/client/how-to/index.html`): `vercel.json` has no `cleanUrls`, and the
// service worker's build step (`scripts/offline.ts`) reads the pages from
// that layout. This step runs between the two, and replaces the
// `mv dist/client/404/index.html dist/client/404.html` that the Foldkit build
// needed the other way round.
import { mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

const CLIENT = join(import.meta.dir, '..', 'dist', 'client')

// The pages that are folders. The tuner's page is `index.html` already, and
// `404.html` stays a file.
const FOLDERS: ReadonlyArray<string> = ['how-to', 'built-with', 'privacy']

for (const name of FOLDERS) {
  await mkdir(join(CLIENT, name), { recursive: true })
  await rename(join(CLIENT, `${name}.html`), join(CLIENT, name, 'index.html'))
  console.log(`  moved /${name}.html to /${name}/index.html`)
}
