import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { ssr } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'

// THE PAGES AS THE BUILD WRITES THEM
//
// The site is prerendered: at build time each page is drawn once, on the
// server side of the library, and written to a file of HTML. That file is
// what a search engine reads, what a link preview is made from, and what a
// person looks at until the script has loaded. So it has to be a whole
// page: the right title and address, the text, and a tuner that is drawn
// and plainly not yet usable.
//
// Two steps make a file, and `src/render.testing.ts` takes the same two:
//
//   1. `HtmlServer.renderToHtml` draws the root component at the route the
//      address names. It returns the page's HTML, its head tags, and the
//      Model it drew from, which goes into the file as data.
//   2. `HtmlServer.document` pours those into `index.html`, the template.
//
// In the browser the app then HYDRATES: it does not draw the page again but
// adopts the elements that are there, starting from the Model in the file.
// The last tests here do that too, and fail if the browser's first draw
// would differ from the server's.
//
// These tests read the file as text where the exact markup matters, and as
// a parsed document where a question is easier to ask of one.
import { assert, describe, expect, it, test } from '@effect/vitest'

import { App } from './main'
import { NOT_FOUND_PATH, pagePaths, prerenderPaths } from './pages'
import { ServerPlatform } from './platform'
import { documentAt, renderedAt } from './render.testing'
import { AppRoute } from './route'
import { MANIFEST_PATH, SITE_NAME, SITE_ORIGIN, THEME_COLOR } from './site'

// A document, parsed, to ask it questions as a browser would. The two tags
// that name the built files are taken out first: happy-dom would go and
// fetch them.
const parsed = async (path: string): Promise<Document> =>
  new DOMParser().parseFromString(
    (await documentAt(path))
      .replace(/<script type="module"[^>]*><\/script>/, '')
      .replace(/<link rel="stylesheet"[^>]*>/, ''),
    'text/html',
  )

const metaOf = (document: Document, selector: string): string | null =>
  document.head.querySelector(selector)?.getAttribute('content') ?? null

// Something only the tuner draws. A page that has it has the tuner.
const TUNER_MARK = 'section[aria-label="Tuner"]'

describe('prerenderPaths', () => {
  // The build writes one file for each of these. `/404` is the file the
  // host serves for any address that has no file of its own.
  test('lists the four pages and the not-found page', () => {
    expect(pagePaths).toEqual(['/', '/how-to', '/built-with', '/privacy'])
    expect(prerenderPaths).toEqual([...pagePaths, NOT_FOUND_PATH])
  })

  // `failures` lists the components that failed while the page was drawn.
  // A page with one would be written with a hole in it, and the build
  // would not otherwise say so.
  test.each(pagePaths)(
    '%s renders a page of its own, with no failure',
    async path => {
      const rendered = await renderedAt(path)
      expect(rendered.failures).toEqual([])
      expect(rendered.html).toContain('id="page-heading"')
      expect(rendered.model?.route).toEqual(
        path === '/'
          ? AppRoute.Tuner()
          : path === '/how-to'
            ? AppRoute.HowTo()
            : path === '/built-with'
              ? AppRoute.BuiltWith()
              : AppRoute.Privacy(),
      )
    },
  )
})

describe('the not-found page, as the build writes it', () => {
  test('has its title, says so, and links to the tuner', async () => {
    const document = await parsed(NOT_FOUND_PATH)
    expect(document.title).toBe('Page not found | OK Tuner')
    expect(document.querySelector('h1')?.textContent).toBe('Page not found')
    expect(document.body.textContent).toContain(
      'There is no page at this address.',
    )
    const back = document.querySelector('main a')
    expect(back?.textContent).toBe('Back to the Tuner')
    expect(back?.getAttribute('href')).toBe('/')
    expect(document.querySelector(TUNER_MARK)).toBeNull()
  })

  // One file answers for every unknown address, so nothing in what a
  // person sees may depend on the address. The one place the address
  // appears is the state the browser starts from, which is data.
  test('is the same for any address', async () => {
    const strip = (html: string) => html.replace(/"\*":"[^"]*"/, '"*":""')
    expect(strip(await documentAt('/nope'))).toBe(
      strip(await documentAt(NOT_FOUND_PATH)),
    )
    const document = await parsed('/somewhere/else')
    expect(document.body.querySelector('#root')?.textContent).not.toContain(
      'somewhere',
    )
  })

  test('has no address and asks not to be indexed', async () => {
    const document = await parsed(NOT_FOUND_PATH)
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(metaOf(document, 'meta[name="robots"]')).toBe('noindex')
  })
})

// The tuner as a person first sees it, before the script has run. Every
// control is drawn, so the page does not jump when the app starts, and
// every control is disabled, because a press could not do anything yet.
describe('the tuner page, as the build writes it', () => {
  test('has its title, the tuner, and no how-to text', async () => {
    const document = await parsed('/')
    expect(document.title).toBe('OK Tuner | Chromatic Instrument Tuner')
    expect(document.querySelector(TUNER_MARK)).not.toBeNull()
    expect(document.body.textContent).not.toContain('Quick Tips')
  })

  test('has the power button disabled', async () => {
    const power = (await parsed('/')).querySelector('[data-tuner-power] button')
    expect(power?.getAttribute('aria-disabled')).toBe('true')
    expect(power?.getAttribute('aria-pressed')).toBe('false')
    expect(power?.textContent).toContain('On / Off')
  })

  test('has the tuning picker disabled, showing the default tuning', async () => {
    const picker = (await parsed('/')).querySelector('#tuning-button')
    expect(picker?.hasAttribute('disabled')).toBe(true)
    expect(picker?.hasAttribute('data-disabled')).toBe(true)
    expect(picker?.getAttribute('aria-expanded')).toBe('false')
    expect(picker?.textContent).toContain('Guitar - Standard')
  })

  test('has the settings button disabled, with its name', async () => {
    const settings = (await parsed('/')).querySelector('#a4-button')
    expect(settings?.hasAttribute('disabled')).toBe(true)
    expect(settings?.hasAttribute('data-disabled')).toBe(true)
    expect(settings?.getAttribute('aria-label')).toBe('Tuner settings')
    expect(settings?.getAttribute('aria-expanded')).toBe('false')
  })

  // The region is in the file, empty, so that a screen reader is already
  // watching it when the app first has something to say.
  test('has the status region, empty, and neither the waiting line nor a failure', async () => {
    const html = await documentAt('/')
    const document = await parsed('/')
    expect(html).toMatch(/<div[^>]*role="status"[^>]*><\/div>/)
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(html).not.toContain('Waiting for the microphone')
    expect(html).not.toContain('role="alert"')
  })

  test('has the status region inside the screen, before the strings', async () => {
    const html = await documentAt('/')
    const screenAt = html.indexOf('data-tuner-screen')
    const layerAt = html.indexOf('data-tuner-messages')
    const statusAt = html.indexOf('role="status"')
    const stringsAt = html.indexOf('aria-label="Strings"')
    expect(screenAt).toBeGreaterThan(-1)
    expect(layerAt).toBeGreaterThan(screenAt)
    expect(statusAt).toBeGreaterThan(layerAt)
    expect(stringsAt).toBeGreaterThan(statusAt)
    expect(
      (await parsed('/')).querySelector(
        '[data-tuner-screen] [data-tuner-messages] > [role="status"]',
      ),
    ).not.toBeNull()
  })

  test('has the announcement region, polite and empty, and no other', async () => {
    const document = await parsed('/')
    const regions = document.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.hasAttribute('data-tuner-announcement')).toBe(true)
    expect(regions[0]?.getAttribute('aria-live')).toBe('polite')
    expect(regions[0]?.getAttribute('aria-atomic')).toBe('true')
    expect(regions[0]?.textContent).toBe('')
    // It is the tuner's, so a page without the tuner has none.
    expect(await documentAt('/how-to')).not.toContain('aria-live')
  })

  // The build has no device to look at, so it offers nothing: the control
  // appears, if it does, once the browser has looked.
  test('has the row of links, and no Add to Home Screen control', async () => {
    const html = await documentAt('/')
    const row = (await parsed('/')).querySelector('[data-tuner-links]')
    expect(row?.querySelector('a')?.getAttribute('href')).toBe('/how-to')
    expect(row?.querySelector('a')?.textContent).toBe('Instructions')
    expect(row?.querySelector('button')).toBeNull()
    expect(html).not.toContain('Add to Home Screen')
    expect(html).not.toContain('install-note')
  })

  // The word "Tuning" and the octave of each string are in the file, off
  // screen, for a screen reader. The picker's button is named by that word,
  // which sits beside the button and not inside it.
  test('names the picker and the strings for a screen reader', async () => {
    const html = await documentAt('/')
    const document = await parsed('/')
    expect(html).toMatch(/<span[^>]*id="tuning-name"[^>]*>Tuning<\/span>/)
    expect(document.querySelector('#tuning-button #tuning-name')).toBeNull()
    expect(
      document.querySelector('#tuning-button')?.getAttribute('aria-labelledby'),
    ).toBe('tuning-name')
    expect(
      document.querySelectorAll('ul[aria-label="Strings"] li'),
    ).toHaveLength(6)
    expect(html).toMatch(/<span[^>]*class="sr-only"[^>]*>E2<\/span>/)
    expect(html).toMatch(/<span[^>]*class="sr-only"[^>]*>E4<\/span>/)
  })
})

describe('the other pages, as the build writes them', () => {
  test.each([
    [
      '/how-to',
      'How to use the tuner | OK Tuner',
      ['Quick Tips', 'Nothing is recorded.'],
    ],
    [
      '/built-with',
      'Built with | OK Tuner',
      ['Web Audio API', 'href="https://ui.effect.website"'],
    ],
    [
      '/privacy',
      'Privacy | OK Tuner',
      ['Sentry', 'Vercel Web Analytics', 'Vercel Speed Insights'],
    ],
  ])(
    '%s has its title and its text, and no tuner',
    async (path, title, texts) => {
      const html = await documentAt(path)
      const document = await parsed(path)
      expect(document.title).toBe(title)
      for (const text of texts) {
        expect(html).toContain(text)
      }
      expect(document.querySelector(TUNER_MARK)).toBeNull()
    },
  )
})

// The tags in the head that no person reads. A canonical address tells a
// search engine which address is the page's own, whatever address it was
// reached by; the `og:` tags are what a chat or a social site makes a
// preview card from.
describe('what a search engine and a link preview read', () => {
  const titles: Readonly<Record<string, string>> = {
    '/': 'OK Tuner | Chromatic Instrument Tuner',
    '/how-to': 'How to use the tuner | OK Tuner',
    '/built-with': 'Built with | OK Tuner',
    '/privacy': 'Privacy | OK Tuner',
  }

  test.each(pagePaths)('%s names its own address', async path => {
    const document = await parsed(path)
    const address = `${SITE_ORIGIN}${path}`
    expect(address.startsWith('https://www.oktuner.com/')).toBe(true)
    expect(
      document.head
        .querySelector('link[rel="canonical"]')
        ?.getAttribute('href'),
    ).toBe(address)
    expect(metaOf(document, 'meta[property="og:url"]')).toBe(address)
  })

  test.each(pagePaths)('%s can be indexed and previewed', async path => {
    const html = await documentAt(path)
    const document = await parsed(path)
    const description = metaOf(document, 'meta[name="description"]')
    expect(html).not.toContain('noindex')
    expect(document.title).toBe(titles[path])
    expect(description).not.toBeNull()
    expect(metaOf(document, 'meta[property="og:title"]')).toBe(titles[path])
    expect(metaOf(document, 'meta[property="og:description"]')).toBe(
      description,
    )
    expect(metaOf(document, 'meta[property="og:type"]')).toBe('website')
    expect(metaOf(document, 'meta[property="og:site_name"]')).toBe('OK Tuner')
    expect(metaOf(document, 'meta[property="og:image"]')).toBe(
      'https://www.oktuner.com/og-image.png',
    )
    expect(metaOf(document, 'meta[name="twitter:card"]')).toBe(
      'summary_large_image',
    )
  })

  // A description shared by every page tells a search engine nothing about
  // any of them, and it may then write its own.
  test('every page has a description of its own, of some length', async () => {
    const descriptions = await Promise.all(
      prerenderPaths.map(async path =>
        metaOf(await parsed(path), 'meta[name="description"]'),
      ),
    )
    expect(new Set(descriptions).size).toBe(prerenderPaths.length)
    const ofThePages = descriptions.slice(0, pagePaths.length)
    expect(
      ofThePages.every(
        description => description !== null && description.length > 40,
      ),
    ).toBe(true)
  })
})

describe('every document', () => {
  test.each(prerenderPaths)(
    '%s has a header, one h1, the footer, one title and one description',
    async path => {
      const document = await parsed(path)
      expect(document.querySelectorAll('header')).toHaveLength(1)
      expect(document.querySelectorAll('h1')).toHaveLength(1)
      const footer = document.querySelector('footer')?.textContent
      expect(footer).toContain('ad-free')
      expect(footer).toContain('Built with Effect UI')
      expect(footer).toContain('Ported from')
      expect(document.head.querySelectorAll('title')).toHaveLength(1)
      expect(
        document.head.querySelectorAll('meta[name="description"]'),
      ).toHaveLength(1)
    },
  )

  // The part of the head that is the same on every page comes from the
  // template, `index.html`. A page drawn without it would have no icon and
  // would not be installable.
  test.each(prerenderPaths)('%s carries the whole head', async path => {
    const document = await parsed(path)
    const hrefs = (selector: string) =>
      Array.from(document.head.querySelectorAll(selector)).map(link =>
        link.getAttribute('href'),
      )
    expect(document.head.querySelector('meta[charset]')).not.toBeNull()
    expect(metaOf(document, 'meta[name="viewport"]')).toBe(
      'width=device-width, initial-scale=1.0',
    )
    expect(hrefs('link[rel="icon"]')).toEqual([
      '/favicon-48.png',
      '/favicon.svg',
    ])
    expect(hrefs('link[rel="apple-touch-icon"]')).toEqual([
      '/apple-touch-icon.png',
    ])
    expect(hrefs('link[rel="manifest"]')).toEqual([MANIFEST_PATH])
    expect(metaOf(document, 'meta[name="theme-color"]')).toBe(THEME_COLOR)
  })

  // The name an iPhone puts under the icon on the home screen. Without the
  // tag it uses the page's title, cut short.
  test('gives the name for a home screen tile', async () => {
    expect(
      metaOf(await parsed('/'), 'meta[name="apple-mobile-web-app-title"]'),
    ).toBe(SITE_NAME)
  })

  // `apple-mobile-web-app-capable` is deprecated in favour of the manifest,
  // and Safari warns about it in the console. The status bar tag only
  // means anything with it.
  test('carries neither of the deprecated Apple tags', async () => {
    const html = await documentAt('/')
    expect(html).not.toContain('apple-mobile-web-app-capable')
    expect(html).not.toContain('apple-mobile-web-app-status-bar-style')
  })

  test('is in English, loads the built files, and holds the page and its state', async () => {
    const html = await documentAt('/how-to')
    const document = await parsed('/how-to')
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    expect(html).toContain('<script type="module" crossorigin src="/assets/')
    expect(html).toContain('<link rel="stylesheet" crossorigin href="/assets/')
    expect(document.querySelector('#root h1')?.textContent).toBe(
      'How to Use the Tuner',
    )
    // The state is data in a script the browser does not run. The app
    // reads it to start from the Model the server drew from.
    const state = document.querySelector('script#state')
    expect(state?.getAttribute('type')).toBe('application/json')
    expect(JSON.parse(state?.textContent ?? '{}')['/App'].route._tag).toBe(
      'HowTo',
    )
  })

  // The site's Content Security Policy allows scripts and styles from its
  // own files only. An inline script or a `<style>` element in a
  // prerendered page would be refused by the browser, and the page would
  // arrive broken with nothing in the build to say so.
  test('has no inline script and no inline style element, which the Content Security Policy would refuse', async () => {
    for (const path of prerenderPaths) {
      const document = await parsed(path)
      const scripts = Array.from(document.querySelectorAll('script'))
      expect(
        scripts.filter(
          script =>
            !script.hasAttribute('src') &&
            script.getAttribute('type') !== 'application/json',
        ),
      ).toEqual([])
      expect(document.querySelectorAll('style')).toHaveLength(0)
    }
  })
})

describe('hydration', () => {
  // `ssr` draws the page as the server does, then hydrates it in a fresh
  // document, and fails with `SsrError` when the browser's first draw
  // would not match the server's markup. A passing call is the assertion.
  // A mismatch in a real browser is not an error anyone sees: the page is
  // quietly drawn again, or an element is left with the wrong handlers.
  //
  // `it.effect` (from `@effect/vitest`) runs the test on the TestClock,
  // which `ssr` asks for.
  it.effect.each([...prerenderPaths])(
    '%s: the browser adopts what the server drew',
    path =>
      Effect.gen(function* () {
        const result = yield* ssr(App, Router.props(AppRoute))
        assert.include(result.adopted, '/App')
        if (path === '/') {
          assert.include(result.html, 'data-tuner-power')
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: path }),
            ServerPlatform,
          ).pipe(Layer.provideMerge(TestHost.layer())),
        ),
      ),
  )
})
