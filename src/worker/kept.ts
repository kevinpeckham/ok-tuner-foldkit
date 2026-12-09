// kept.ts: which of the site's files are kept on a visitor's device.
//
// What this folder is. src/worker/ is the site's service worker: a second,
// very small program that the browser runs beside the page, and that can
// answer the page's requests from files it has kept on the device. It is
// what lets the tuner open with no connection. It is not part of the
// Effect UI app, and the app does not know it exists: the page registers it
// (src/offline.ts) and from then on the browser runs it by itself.
//
// The folder's files, in reading order:
//   kept.ts     this file: what is kept, and under what name
//   decide.ts   what to do with a request: a pure function
//   work.ts     what the worker does, as functions that are handed the
//               browser's objects, so that tests can hand them stand-ins
//   sw.ts       the worker itself: three event listeners
//   retire.ts   a second worker, whose only job is to remove the first
//
// What this file is. The rules for the list of kept files, and the names
// of the caches they are kept in. Three programs use it:
//   - the build step (scripts/offline.ts) makes the list from the files a
//     build wrote, checks it, and writes it into the worker;
//   - the worker reads the cache names;
//   - the page (src/offline.ts) reads the worker's address.
//
// NOTE: nothing in this folder imports Effect or Effect UI, or anything
// else. Everything here is bundled into the worker, which has to be
// fetched and started by every visitor's browser, so it is plain
// TypeScript: arrays, strings and `undefined`, where the app would use
// `Array`, `Option` and a Schema. That is on purpose, and it stops at
// this folder's edge.
//
// Background: docs/superpowers/specs/2026-11-26-offline-design.md.

// THE WORKER'S ADDRESS

// Where the worker's file is served. Two things depend on it being a file
// at the top level:
//   - A worker may control only the pages in its own folder and below
//     (MDN, `ServiceWorkerContainer.register()`). At the top it controls
//     the whole site.
//   - `vercel.json` lets a browser keep anything under `/assets/` for a
//     year. The worker's file has a fixed name and changes with every
//     deploy, so it must never be there (a test in src/site.test.ts).
//
// NOTE: this address can never change. A browser that has the worker
// looks for a newer one at this address and nowhere else, and the only
// way to remove a worker from a browser is to serve another at the same
// address (retire.ts).
/** Where the service worker's file is served. */
export const WORKER_PATH = '/sw.js'

// THE CACHES

// A worker keeps files with the browser's Cache API: named caches, each a
// map from an address to a response. This site keeps one cache per build,
// named for the build. A new build fills a new cache and then deletes the
// old one, so a cache is always one build's files, whole.
//
// The prefix is how a worker knows which caches are this site's. Every
// worker of ours deletes the caches with this prefix that are not its
// own, and the retiring worker deletes them all.
//
// NOTE: the prefix must never change either. A cache made under another
// prefix would never be found, and so never deleted.
/** What the name of every cache of ours starts with. */
export const CACHE_PREFIX = 'ok-tuner-'

/** The name of the cache that holds one build's files. */
export const cacheNameOf = (version: string): string =>
  `${CACHE_PREFIX}${version}`

/** Whether a cache is one of ours, of this build or any other. */
export const isOurCache = (name: string): boolean =>
  name.startsWith(CACHE_PREFIX)

// WHAT IS KEPT

// The kept files of one build, by address, in three groups, because the
// worker treats the three differently (decide.ts):
//   pages         asked for by a page load. Network first.
//   notFoundPage  the page for an address the site does not have.
//   files         the script, the stylesheet, the icons and the manifest.
//                 Kept copy first.
/** The addresses of the files a worker keeps. */
export type Kept = Readonly<{
  pages: ReadonlyArray<string>
  notFoundPage: string
  files: ReadonlyArray<string>
}>

// The file the build writes for an address the site does not have
// (FINDINGS.md, "The 404 page is prerendered, then moved"). The host
// answers this address itself with status 200, which matters: the worker
// can only keep an answer that is a success.
/** The address of the not-found page's file. */
export const NOT_FOUND_PAGE = '/404.html'

// Files the build writes and the worker never keeps. All three are for
// someone other than a visitor's browser: crawlers read `robots.txt` and
// the sitemap, and other sites fetch the picture for a link preview.
/** Built files that are never kept. */
export const NEVER_KEPT: ReadonlyArray<string> = [
  '/og-image.png',
  '/robots.txt',
  '/sitemap.xml',
]

// What a page's file is called. After a build each page is a folder
// holding one of these (scripts/pages.ts moves them there).
const INDEX_FILE = '/index.html'

// Whether a built file is one the worker must not keep:
//   - a name on the list above;
//   - the worker itself;
//   - a source map, which exists only to be uploaded to Sentry;
//   - anything under `/_vercel/`. The build writes nothing there, but that
//     is where Vercel serves its analytics scripts, and those are never
//     kept (decide.ts).
const isNeverKept = (file: string): boolean =>
  NEVER_KEPT.includes(file) ||
  file === WORKER_PATH ||
  file.endsWith('.map') ||
  file.startsWith('/_vercel/')

// The address a page's file is served at: its folder. `/index.html` is
// `/`, and `/how-to/index.html` is `/how-to`.
const addressOfPage = (file: string): string =>
  file === INDEX_FILE ? '/' : file.slice(0, -INDEX_FILE.length)

// Makes the list from the files a build wrote. `files` are paths inside
// the output folder, each starting with a slash: `/index.html`,
// `/assets/app-Kfsgk4KN.css`.
//
// Each group is sorted. The list is written into the worker's file, and a
// browser installs a new worker whenever that file's bytes change, so the
// list must come out the same for the same files, in whatever order the
// file system listed them.
//
// The not-found page is always in the result, whether or not the build
// wrote it. `problemsWith` below is what notices that it did not.
/** The kept files of a build, from the files the build wrote. */
export const keptOf = (files: ReadonlyArray<string>): Kept => {
  const wanted = files.filter(file => !isNeverKept(file))
  const pageFiles = wanted.filter(file => file.endsWith(INDEX_FILE))

  return {
    pages: pageFiles.map(addressOfPage).sort(),
    notFoundPage: NOT_FOUND_PAGE,
    files: wanted
      .filter(file => !pageFiles.includes(file) && file !== NOT_FOUND_PAGE)
      .sort(),
  }
}

/** Every kept address: what the worker fetches when it installs. */
export const addressesOf = (kept: Kept): ReadonlyArray<string> => [
  ...kept.pages,
  kept.notFoundPage,
  ...kept.files,
]

// CHECKING THE LIST

// The addresses of this site that a page's HTML names: every `href` and
// `src` that starts with a single slash. Those are the stylesheet, the
// script, the icons, the manifest, and the links to the other pages.
//
// Left out, because a browser showing the page fetches none of them from
// this site: a full address (`https://...`), which is another site or,
// for the canonical link and the preview picture, something only a
// crawler reads; `//host/...`, which is another site too; and `#...`, a
// place in the same page.
//
// A query string and a fragment are dropped, and so is a trailing slash,
// so that each address is named once and in the form the list uses.
//
// This reads HTML with a regular expression, which is only safe because
// the HTML is our own build's: attributes are always written with double
// quotes.
/** The addresses of this site named in a page's HTML, each once. */
export const referencesOf = (html: string): ReadonlyArray<string> => [
  ...new Set(
    [...html.matchAll(/\s(?:href|src)="(\/(?!\/)[^"]*)"/g)].map(match =>
      withoutTrailingSlash((match[1] ?? '').replace(/[?#].*$/, '')),
    ),
  ),
]

// `/how-to/` is `/how-to`. The root stays `/`.
const withoutTrailingSlash = (address: string): string =>
  address.length > 1 && address.endsWith('/') ? address.slice(0, -1) : address

// A value read from JSON is `unknown` until it is looked at. These two
// narrow it without a type assertion, which the lint refuses.
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null

const isString = (value: unknown): value is string => typeof value === 'string'

// The addresses the web app manifest names: where an installed app
// starts, and its icons. A phone fetches them when the app is installed
// and may again later.
/** The addresses named in the web app manifest's text. */
export const manifestReferencesOf = (text: string): ReadonlyArray<string> => {
  const manifest: unknown = JSON.parse(text)

  if (!isRecord(manifest)) {
    return []
  }

  const icons: ReadonlyArray<unknown> = Array.isArray(manifest['icons'])
    ? manifest['icons']
    : []

  return [
    manifest['start_url'],
    ...icons.map(icon => (isRecord(icon) ? icon['src'] : undefined)),
  ].filter(isString)
}

// The kept files under `/assets/` that a page's HTML does not name.
//
// A file under `/assets/` has a hash of its contents in its name, so its
// name changes with the build, and a page that names it is tied to that
// build. This is the one rule for "this page and these files are from
// the same build", and it is asked in two places:
//
//   - in the browser, when the worker installs (`fill` in work.ts). A
//     deploy can land between two of the install's requests, and the
//     pages then name another build's script. The install fails on that.
//   - in the build step (scripts/offline.ts), on the pages the build
//     wrote. There it catches something else: a file under `/assets/`
//     that no page names at all, such as a font that only the stylesheet
//     names. The install's check would fail on that in every browser,
//     every time, with nothing to show for it but a site that does not
//     work offline. So the build fails first, and says why.
//
// Whoever adds such a file has to decide what this rule should then say.
//
// The search is plain text, `includes`, and not `referencesOf` above: a
// name with a hash in it does not turn up in a page by accident.
/** The kept files under `/assets/` that a page's HTML does not name. */
export const assetsNotNamedBy = (
  kept: Kept,
  html: string,
): ReadonlyArray<string> =>
  kept.files.filter(file => file.startsWith('/assets/') && !html.includes(file))

// What is wrong with a list, as sentences, or an empty list when nothing
// is. The build step fails on any of them, so that a worker is never
// shipped that would fail to install or leave a page without something it
// needs.
//
//   built       the files the build wrote
//   references  the addresses the kept pages and the manifest name
//
// The first four are about the build: a worker needs a not-found page, a
// home page, a script and a stylesheet to be of any use, and installing
// fails altogether if a listed file is not there to fetch. The last is
// the guard this function exists for: something a page needs that the
// list lacks.
/** Sentences saying what is wrong with a list of kept files. */
export const problemsWith = (
  kept: Kept,
  built: ReadonlyArray<string>,
  references: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const all = addressesOf(kept)
  const hasFileEnding = (ending: string): boolean =>
    kept.files.some(
      file => file.startsWith('/assets/') && file.endsWith(ending),
    )

  return [
    ...(built.includes(NOT_FOUND_PAGE)
      ? []
      : [
          `the build wrote no ${NOT_FOUND_PAGE}, the page kept for an unknown address`,
        ]),
    ...(kept.pages.includes('/') ? [] : ['the build wrote no page for /']),
    ...(hasFileEnding('.js')
      ? []
      : ['the build wrote no script under /assets/']),
    ...(hasFileEnding('.css')
      ? []
      : ['the build wrote no stylesheet under /assets/']),
    ...references
      .filter(reference => !all.includes(reference))
      .map(
        reference =>
          `${reference} is named by a page or the manifest and is not kept`,
      ),
  ]
}
