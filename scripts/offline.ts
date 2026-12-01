// offline.ts: the last step of a build. It writes the service worker.
//
// What this file is. A script the `build` command in package.json runs
// after Vite has written the site into `dist/client` and the not-found
// page has been moved to `404.html`:
//
//   vite build && mv ... && rmdir ... && bun scripts/offline.ts
//
// It writes one more file there, `sw.js`: the service worker that keeps
// the site's pages and files on a visitor's device, so that the tuner
// opens with no connection (src/worker/kept.ts introduces the worker).
//
// Why it has to come last, and be a script. The worker carries a list of
// the files to keep, and two of those have names only a finished build
// knows: the script and the stylesheet, each named with a hash of its
// contents. So the list cannot be typed by hand, and cannot be made
// before the build is done.
//
// What it does:
//   1. lists every file in `dist/client`;
//   2. sorts them into kept and not kept, by the rules in
//      src/worker/kept.ts;
//   3. checks the list: every address a kept page or the manifest names
//      must be on it, and every kept file under `/assets/` must be named
//      by every page. If either is not so, the build fails here;
//   4. works out the build's version, from the contents of every kept
//      file and of the worker's own code;
//   5. bundles the worker (src/worker/sw.ts and what it imports) into
//      one script, with the list and the version written in, and saves
//      it as `dist/client/sw.js`.
//
// With `OFFLINE_MODE` in src/offline.ts set to 'Retiring' it skips all
// that and writes the retiring worker (src/worker/retire.ts) to the same
// address: the way out (AGENTS.md, "Offline").
//
// The version. A browser installs a new worker whenever the file at
// `/sw.js` differs by a byte from the one it has. The version is a hash
// of what the worker keeps, so:
//   - a build that changed nothing writes the same `sw.js`, byte for
//     byte, and no browser does anything;
//   - a build that changed any kept file, or the worker, writes another,
//     and every browser fetches the whole new set on its next visit.
// In practice every deploy is the second kind, because every deploy
// renames the script (FINDINGS.md, "Three things rename the script on a
// deploy that did not change it").
//
// Bun does the bundling. `Bun.build` is the bundler built into Bun, the
// program that runs this script and `bun run build` itself, so nothing
// is installed for it. The worker is small and is not minified: `sw.js`
// can be opened and read.
//
// This file is outside src, so it is not type-checked or linted, like
// the other scripts and vite.config.ts. What it does that could be wrong
// is in src/worker/kept.ts, which is, and has tests. Bun runs TypeScript
// as it is.
import { createHash } from 'node:crypto'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { OFFLINE_MODE } from '../src/offline'
import {
  WORKER_PATH,
  addressesOf,
  assetsNotNamedBy,
  keptOf,
  manifestReferencesOf,
  problemsWith,
  referencesOf,
} from '../src/worker/kept'

// Where the build wrote the site, and where the worker's source is.
const CLIENT = fileURLToPath(new URL('../dist/client/', import.meta.url))
const WORKER_SOURCE = fileURLToPath(
  new URL('../src/worker/sw.ts', import.meta.url),
)
const RETIRING_SOURCE = fileURLToPath(
  new URL('../src/worker/retire.ts', import.meta.url),
)

// The manifest's address, as src/site.ts has it. It is written again here
// so that this script imports nothing from the app but the worker's own
// modules.
const MANIFEST = '/manifest.webmanifest'

// The first line of the served file, for whoever opens `/sw.js` to see
// what a browser has. It is also the quickest check after a deploy:
// `curl -s https://www.oktuner.com/sw.js | head -1`.
const banner = (what: string): string =>
  `// OK Tuner: ${what}. Built from src/worker/ in https://github.com/kevinpeckham/ok-tuner-foldkit\n`

// Bundles one worker file, with everything it imports, into the text of
// one script.
//   target   'browser': the code runs in a browser, not in Bun or Node.
//   format   'iife': the whole bundle is wrapped in one function that is
//            called at once. A service worker here is a classic script,
//            not a module, so it cannot hold `import` or `export`, and
//            the wrapper keeps the bundle's names out of the worker's
//            global scope, where a name such as `origin` or `caches`
//            already means something.
//   minify   off, so that the result can be read.
//   define   replaces a name in the source with a value: how the list
//            and the version get into the worker (the two `declare const`
//            lines in src/worker/sw.ts). Each value is given as the text
//            of a JavaScript expression, which `JSON.stringify` makes.
const bundle = async (
  entry: string,
  define: Record<string, string>,
): Promise<string> => {
  const result = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'iife',
    minify: false,
    define,
  })
  const [output] = result.outputs

  if (!result.success || output === undefined || result.outputs.length !== 1) {
    throw new Error(
      `Bundling ${entry} failed: ${result.logs.map(String).join('\n')}`,
    )
  }

  return output.text()
}

const write = async (text: string): Promise<void> =>
  writeFile(join(CLIENT, WORKER_PATH), text)

// THE WAY OUT
//
// The retiring worker needs no list and no version, so nothing of the
// build is read. Its bytes are the same in every build, which is right:
// a browser that has already been retired by it has no worker left to
// compare with.
if (OFFLINE_MODE === 'Retiring') {
  await write(
    banner('the retiring service worker, which removes the one before it') +
      (await bundle(RETIRING_SOURCE, {})),
  )
  console.log(`  wrote ${WORKER_PATH}: the RETIRING worker (OFFLINE_MODE)`)
  process.exit(0)
}

// 1. Every file the build wrote, as a path from the top of the site with
// a leading slash: `/index.html`, `/assets/app-Kfsgk4KN.css`.
// `recursive` walks the folders and gives every path below, folders
// included, so each is then asked whether it is a file.
const isFile = async (path: string): Promise<boolean> =>
  (await stat(join(CLIENT, path))).isFile()
const found = await readdir(CLIENT, { recursive: true })
const areFiles = await Promise.all(found.map(isFile))
const built = found
  .filter((_, index) => areFiles[index])
  .map(path => `/${path.split(sep).join('/')}`)

// 2. The list.
const kept = keptOf(built)

// The file behind a kept address. A page's address is its folder, and
// its file is the `index.html` inside.
const fileAt = (address: string): string =>
  join(
    CLIENT,
    kept.pages.includes(address) ? join(address, 'index.html') : address,
  )

// 3. The check. Every address named by a kept page or by the manifest
// must be kept. Reading a file that is not there throws, which fails the
// build too.
const pages = [...kept.pages, kept.notFoundPage].filter(
  address => address !== kept.notFoundPage || built.includes(address),
)
const documents = await Promise.all(
  pages.map(async page => ({
    page,
    html: await readFile(fileAt(page), 'utf8'),
  })),
)
const references = [
  ...documents.flatMap(({ html }) => referencesOf(html)),
  ...(built.includes(MANIFEST)
    ? manifestReferencesOf(await readFile(fileAt(MANIFEST), 'utf8'))
    : []),
]
// And the other way round: every kept file under `/assets/` must be named
// by every page. The worker checks exactly this when it installs, in the
// browser, and fails without it. A build that could not pass that check
// must fail here, where someone will see it (`assetsNotNamedBy` in
// src/worker/kept.ts).
const unnamed = documents.flatMap(({ page, html }) =>
  assetsNotNamedBy(kept, html).map(
    file =>
      `${file} is kept and ${page} does not name it, so the worker's install would fail in every browser`,
  ),
)
// Every page names the stylesheet and the script, so a `Set` first: each
// problem is then reported once.
const problems = [
  ...problemsWith(kept, built, [...new Set(references)]),
  ...unnamed,
]

if (problems.length > 0) {
  throw new Error(
    `The service worker was not written:\n${problems.map(problem => `  - ${problem}`).join('\n')}\nSee src/worker/kept.ts.`,
  )
}

// 4. The version. First the worker is bundled with an empty version, to
// get the code it will be made of. Then one hash is taken over that code
// and over every kept file's address and contents, in the list's order.
// Sixteen hex digits of it are plenty to tell two builds apart.
//
// The worker's own code is part of it so that a change to the worker
// alone also gives a new version, and with it a cache of its own: two
// different workers never share a cache.
const defineWith = (version: string): Record<string, string> => ({
  __OFFLINE_VERSION__: JSON.stringify(version),
  __OFFLINE_KEPT__: JSON.stringify(kept),
})
const hash = createHash('sha256')
const contents = await Promise.all(
  addressesOf(kept).map(address => readFile(fileAt(address))),
)

hash.update(await bundle(WORKER_SOURCE, defineWith('')))
addressesOf(kept).forEach((address, index) => {
  hash.update(address)
  hash.update(contents[index] ?? '')
})

const version = hash.digest('hex').slice(0, 16)

// 5. The worker itself, now with its version.
await write(
  banner(`the service worker of build ${version}`) +
    (await bundle(WORKER_SOURCE, defineWith(version))),
)
console.log(
  `  wrote ${WORKER_PATH}: ${addressesOf(kept).length} files kept, version ${version}`,
)
