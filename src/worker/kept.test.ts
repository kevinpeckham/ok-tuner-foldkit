// kept.test.ts: tests for the list of files the service worker keeps.
//
// The list is made by the build (scripts/offline.ts), from the files it
// finds in `dist/client`, by the rules in src/worker/kept.ts. These tests
// run the same rules without a build. Two kinds:
//
//   - the rules themselves, on lists of file names written here;
//   - the rules against the real site: the pages as the build would write
//     them (drawn here with `renderDocument`, as src/entry.server.test.ts
//     does), the real web app manifest, and the real contents of public/.
//     Every address a page or the manifest names must be in the list. That
//     is the guard against a file a page needs being left off the device.
//
// The one thing a test cannot know is the hashed names of the script and
// the stylesheet, which only a build gives. The pages are drawn with
// stand-in names, and the stand-ins are added to the list of files. The
// build runs the same check on the real names and fails if it does not
// hold.
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import manifestText from '../../public/manifest.webmanifest?raw'
import {
  NOT_FOUND_PATH,
  pagePaths,
  renderApplication,
  renderDocument,
} from '../entry.server'
import {
  CACHE_PREFIX,
  NEVER_KEPT,
  NOT_FOUND_PAGE,
  WORKER_PATH,
  addressesOf,
  assetsNotNamedBy,
  cacheNameOf,
  isOurCache,
  keptOf,
  manifestReferencesOf,
  problemsWith,
  referencesOf,
} from './kept'

// What a build of this site writes, with stand-in names for the two hashed
// files. Written the way the build step sees it: paths under `dist/client`,
// each starting with a slash.
const SCRIPT = '/assets/app-TESTHASH.js'
const STYLESHEET = '/assets/app-TESTHASH.css'

// Every file in public/, by name. `import.meta.glob` is Vite's way to
// import every file a pattern fits. Only the names are wanted here, so the
// files are not loaded (the default is to give a function that would).
const publicFiles = Object.keys(import.meta.glob('../../public/**/*')).map(
  path => path.replace('../../public', ''),
)

// A page's file: the build writes each page as a folder holding an
// `index.html`, and the tuner's page as the `index.html` at the top.
const fileOfPage = (path: string): string =>
  path === '/' ? '/index.html' : `${path}/index.html`

const builtFiles: ReadonlyArray<string> = [
  ...pagePaths.map(fileOfPage),
  NOT_FOUND_PAGE,
  SCRIPT,
  STYLESHEET,
  ...publicFiles,
]

const kept = keptOf(builtFiles)

const documentAt = async (path: string): Promise<string> =>
  renderDocument(
    await Effect.runPromise(
      renderApplication(`https://www.oktuner.com${path}`, 'test-build'),
    ),
    { entryScript: SCRIPT, stylesheets: [STYLESHEET], modulePreloads: [] },
  )

describe('keptOf', () => {
  // A page is kept at the address a visitor types, not at its file's.
  test('keeps every page, at its address', () => {
    expect(kept.pages).toEqual([...pagePaths].sort())
    expect(kept.pages).toEqual(['/', '/built-with', '/how-to', '/privacy'])
  })

  test('keeps the not-found page apart from the pages', () => {
    expect(kept.notFoundPage).toBe('/404.html')
    expect(kept.pages).not.toContain(kept.notFoundPage)
    expect(kept.files).not.toContain(kept.notFoundPage)
  })

  test('keeps the script, the stylesheet, the icons and the manifest', () => {
    expect([...kept.files].sort()).toEqual(
      [
        SCRIPT,
        STYLESHEET,
        '/apple-touch-icon.png',
        '/favicon-48.png',
        '/favicon.svg',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-512.png',
        '/manifest.webmanifest',
      ].sort(),
    )
  })

  // These three are for crawlers and for other sites' link previews. A
  // visitor's own browser never asks for them.
  test('does not keep the link-preview picture, robots.txt or the sitemap', () => {
    expect(NEVER_KEPT).toEqual(['/og-image.png', '/robots.txt', '/sitemap.xml'])
    expect(publicFiles).toEqual(expect.arrayContaining([...NEVER_KEPT]))
    expect(addressesOf(kept).filter(a => NEVER_KEPT.includes(a))).toEqual([])
  })

  // The worker's own file is the one thing that must always come from the
  // server: fetching it again is how a browser finds a newer worker.
  test('never keeps the worker itself, a source map, or anything of Vercel’s', () => {
    const more = keptOf([
      ...builtFiles,
      WORKER_PATH,
      '/assets/app-TESTHASH.js.map',
      '/_vercel/insights/script.js',
      '/_vercel/speed-insights/script.js',
    ])

    expect(more).toEqual(kept)
  })

  // The order of the list is part of the worker's bytes, and the browser
  // installs a new worker whenever those change. So the order must not
  // depend on the order the file system happens to list a folder in.
  test('gives the same list whatever order the files come in', () => {
    expect(keptOf([...builtFiles].reverse())).toEqual(kept)
  })

  test('addressesOf is everything: the pages, the not-found page, the files', () => {
    expect(addressesOf(kept)).toEqual([
      ...kept.pages,
      kept.notFoundPage,
      ...kept.files,
    ])
    expect(addressesOf(kept)).toHaveLength(14)
  })
})

describe('referencesOf', () => {
  test('finds every address of the site that a page names', () => {
    const html = [
      '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
      '<link rel="stylesheet" crossorigin href="/assets/app-x.css">',
      '<a href="/how-to">Instructions</a>',
      '<a href="/">OK Tuner</a>',
      '<script type="module" src="/assets/app-x.js"></script>',
    ].join('\n')

    expect(referencesOf(html)).toEqual([
      '/favicon.svg',
      '/assets/app-x.css',
      '/how-to',
      '/',
      '/assets/app-x.js',
    ])
  })

  // An address on another site is not ours to keep, and neither is a
  // full address of our own site: the canonical link and `og:image` are
  // read by crawlers, and a browser showing the page fetches neither.
  test('leaves out other sites, full addresses, and addresses that are not links', () => {
    const html = [
      '<link rel="canonical" href="https://www.oktuner.com/how-to" />',
      '<meta property="og:image" content="https://www.oktuner.com/og-image.png" />',
      '<a href="https://github.com/kevinpeckham/ok-tuner-foldkit">GitHub</a>',
      '<a href="//example.com/x">x</a>',
      '<a href="#page-heading">skip</a>',
    ].join('\n')

    expect(referencesOf(html)).toEqual([])
  })

  test('names each address once, without its query string or fragment', () => {
    expect(
      referencesOf(
        '<a href="/how-to?x=1">a</a><a href="/how-to#tips">b</a><a href="/how-to/">c</a>',
      ),
    ).toEqual(['/how-to'])
  })
})

describe('manifestReferencesOf', () => {
  test('finds the start address and every icon', () => {
    expect(manifestReferencesOf(manifestText)).toEqual([
      '/',
      '/icon-192.png',
      '/icon-512.png',
      '/icon-maskable-512.png',
    ])
  })

  test('finds nothing in a file that is not a manifest', () => {
    expect(manifestReferencesOf('[]')).toEqual([])
    expect(manifestReferencesOf('{"icons":"none"}')).toEqual([])
  })
})

// The guard the build runs, here on the real pages. A page that named a
// file the worker did not keep would load without it offline: a missing
// icon at best, a page with no script at worst.
describe('the real site against the list', () => {
  test.each([...pagePaths, NOT_FOUND_PATH])(
    'everything %s names is kept',
    async path => {
      const references = referencesOf(await documentAt(path))

      // The check is only worth something if it sees the references: the
      // script, the stylesheet, the manifest, an icon, a link to a page.
      expect(references).toEqual(
        expect.arrayContaining([
          SCRIPT,
          STYLESHEET,
          '/manifest.webmanifest',
          '/favicon.svg',
          '/',
        ]),
      )
      expect(problemsWith(kept, builtFiles, references)).toEqual([])
    },
  )

  test('everything the manifest names is kept', () => {
    expect(
      problemsWith(kept, builtFiles, manifestReferencesOf(manifestText)),
    ).toEqual([])
  })

  // The other direction: every kept file under `/assets/` is named by
  // every page. The worker's install checks exactly this in the browser
  // and fails without it (`fill` in work.ts).
  test.each([...pagePaths, NOT_FOUND_PATH])(
    '%s names every kept file under /assets/',
    async path => {
      expect(assetsNotNamedBy(kept, await documentAt(path))).toEqual([])
    },
  )
})

describe('assetsNotNamedBy', () => {
  // What this is for. Say a font is added, and the stylesheet names it.
  // The build puts it under `/assets/`, so it is kept, but no page's HTML
  // names it. The install would then fail in every browser, and nothing
  // would say so: the site would only stop working offline. The build
  // step fails on this list instead (scripts/offline.ts).
  test('names a kept file under /assets/ that the page does not name', async () => {
    const font = '/assets/mono-TESTHASH.woff2'
    const withFont = keptOf([...builtFiles, font])

    expect(assetsNotNamedBy(withFont, await documentAt('/'))).toEqual([font])
  })

  test('names the script of a build the page is not from', async () => {
    const other = keptOf(
      builtFiles.map(file =>
        file === SCRIPT ? '/assets/app-NEXTHASH.js' : file,
      ),
    )

    expect(assetsNotNamedBy(other, await documentAt('/'))).toEqual([
      '/assets/app-NEXTHASH.js',
    ])
  })

  // An icon is kept and has a fixed name. Whether a page names it is the
  // page's business: only the files whose names change with the build tie
  // a page to a build.
  test('leaves out a kept file that is not under /assets/', () => {
    expect(assetsNotNamedBy(kept, `${SCRIPT} ${STYLESHEET}`)).toEqual([])
  })
})

describe('problemsWith', () => {
  test('names a file that a page needs and the list lacks', async () => {
    const withoutIcon = keptOf(
      builtFiles.filter(file => file !== '/favicon.svg'),
    )
    const references = referencesOf(await documentAt('/'))

    expect(problemsWith(withoutIcon, builtFiles, references)).toEqual([
      '/favicon.svg is named by a page or the manifest and is not kept',
    ])
  })

  // The names on the never-kept list are refused even when the file is
  // there: a page that came to need one would have to take it off the
  // list first.
  test('names a file that a page needs and the rules refuse', () => {
    expect(problemsWith(kept, builtFiles, ['/og-image.png'])).toEqual([
      '/og-image.png is named by a page or the manifest and is not kept',
    ])
  })

  test('says so when the build wrote no not-found page', () => {
    const files = builtFiles.filter(file => file !== NOT_FOUND_PAGE)

    expect(problemsWith(keptOf(files), files, [])).toEqual([
      'the build wrote no /404.html, the page kept for an unknown address',
    ])
  })

  test('says so when the build wrote no home page, script or stylesheet', () => {
    const files = [NOT_FOUND_PAGE, '/favicon.svg']

    expect(problemsWith(keptOf(files), files, [])).toEqual([
      'the build wrote no page for /',
      'the build wrote no script under /assets/',
      'the build wrote no stylesheet under /assets/',
    ])
  })
})

describe('cache names', () => {
  test('a cache is named for its build', () => {
    expect(cacheNameOf('0123456789abcdef')).toBe('ok-tuner-0123456789abcdef')
  })

  // The prefix is how a worker tells this site's caches from anything
  // else, and how the retiring worker finds them all. A cache made under
  // an old prefix would never be deleted.
  test('the prefix never changes', () => {
    expect(CACHE_PREFIX).toBe('ok-tuner-')
  })

  test('only a cache with the prefix is ours', () => {
    expect(isOurCache(cacheNameOf('abc'))).toBe(true)
    expect(isOurCache('ok-tuner-')).toBe(true)
    expect(isOurCache('someone-elses')).toBe(false)
    expect(isOurCache('not-ok-tuner-abc')).toBe(false)
  })

  // The worker's address decides how much of the site it may control: a
  // worker at the top level controls every page. Under `/assets/` it would
  // control only that folder, and be kept by browsers for a year.
  test('the worker is a file at the top level', () => {
    expect(WORKER_PATH).toBe('/sw.js')
  })
})
