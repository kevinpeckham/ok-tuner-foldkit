import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { ssr } from 'effect/ui/html/testing'
import { TestHost } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

// entry.server.test.ts: the pages as the build writes them. (Spike port.)
//
// The Foldkit tests called `renderApplication` and `renderDocument`. Here a
// page is drawn by `HtmlServer.renderToHtml` at the route `Router.static`
// gives for the address, and poured into `index.html` by
// `HtmlServer.document`: the two steps `layerHttp` and the Vite plugin take
// in a build (`src/render.testing.ts`). The last test hydrates what the
// server drew, with Effect UI's `ssr`, which fails if the two sides disagree.
//
// Not ported: "is marked with the build that drew it". There is no build id.
import { assert, it } from '@effect/vitest'

import { App } from './main'
import { NOT_FOUND_PATH, pagePaths, prerenderPaths } from './pages'
import { ServerPlatform } from './platform'
import { documentAt, renderedAt } from './render.testing'
import { AppRoute } from './route'
import { MANIFEST_PATH, SITE_NAME, SITE_ORIGIN, THEME_COLOR } from './site'

// A document, parsed, to ask it questions as a browser would.
// (Without the two tags that name the built files: happy-dom would go and
// fetch them.)
const parsed = async (path: string): Promise<Document> =>
  new DOMParser().parseFromString(
    (await documentAt(path))
      .replace(/<script type="module"[^>]*><\/script>/, '')
      .replace(/<link rel="stylesheet"[^>]*>/, ''),
    'text/html',
  )

const metaOf = (document: Document, selector: string): string | null =>
  document.head.querySelector(selector)?.getAttribute('content') ?? null

describe('prerenderPaths', () => {
  test('lists the four pages and the not-found page', () => {
    expect(pagePaths).toEqual(['/', '/how-to', '/built-with', '/privacy'])
    expect(prerenderPaths).toEqual([...pagePaths, NOT_FOUND_PATH])
  })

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
    expect(document.querySelector('main a')?.getAttribute('href')).toBe('/')
  })

  test('is the same for any address', async () => {
    const strip = (html: string) => html.replace(/"\*":"[^"]*"/, '"*":""')
    expect(strip(await documentAt('/nope'))).toBe(
      strip(await documentAt(NOT_FOUND_PATH)),
    )
  })

  test('has no address and asks not to be indexed', async () => {
    const document = await parsed(NOT_FOUND_PATH)
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(metaOf(document, 'meta[name="robots"]')).toBe('noindex')
  })
})

describe('the tuner page, as the build writes it', () => {
  test('has its title, the tuner, and no how-to text', async () => {
    const document = await parsed('/')
    expect(document.title).toBe('OK Tuner | Chromatic Instrument Tuner')
    expect(document.querySelector('section[aria-label="Tuner"]')).not.toBeNull()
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
    expect(picker?.textContent).toContain('Guitar - Standard')
  })

  test('has the settings button disabled, with its name', async () => {
    const settings = (await parsed('/')).querySelector('#a4-button')
    expect(settings?.hasAttribute('disabled')).toBe(true)
    expect(settings?.getAttribute('aria-label')).toBe('Tuner settings')
  })

  test('has the status region, empty, inside the screen', async () => {
    const document = await parsed('/')
    const status = document.querySelector('[data-tuner-screen] [role="status"]')
    expect(status).not.toBeNull()
    expect(status?.textContent).toBe('')
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  test('has the announcement region, polite and empty, and no other', async () => {
    const document = await parsed('/')
    const regions = document.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.getAttribute('aria-live')).toBe('polite')
    expect(regions[0]?.getAttribute('aria-atomic')).toBe('true')
    expect(regions[0]?.textContent).toBe('')
  })

  test('has the row of links, and no Add to Home Screen control', async () => {
    const row = (await parsed('/')).querySelector('[data-tuner-links]')
    expect(row?.querySelector('a')?.getAttribute('href')).toBe('/how-to')
    expect(row?.textContent).not.toContain('Add to Home Screen')
  })

  test('names the strings for a screen reader', async () => {
    const document = await parsed('/')
    expect(
      document.querySelectorAll('ul[aria-label="Strings"] li'),
    ).toHaveLength(6)
    expect(
      document.querySelector('ul[aria-label="Strings"]')?.textContent,
    ).toContain('E2')
  })
})

describe('the other pages, as the build writes them', () => {
  test.each([
    ['/how-to', 'How to use the tuner | OK Tuner', 'Quick Tips'],
    ['/built-with', 'Built with | OK Tuner', 'Web Audio API'],
    ['/privacy', 'Privacy | OK Tuner', 'Vercel Speed Insights'],
  ])(
    '%s has its title and its text, and no tuner',
    async (path, title, text) => {
      const document = await parsed(path)
      expect(document.title).toBe(title)
      expect(document.body.textContent).toContain(text)
      expect(document.querySelector('section[aria-label="Tuner"]')).toBeNull()
    },
  )
})

describe('what a search engine and a link preview read', () => {
  test.each(pagePaths)('%s names its own address', async path => {
    const document = await parsed(path)
    const address = `${SITE_ORIGIN}${path}`
    expect(
      document.head
        .querySelector('link[rel="canonical"]')
        ?.getAttribute('href'),
    ).toBe(address)
    expect(metaOf(document, 'meta[property="og:url"]')).toBe(address)
  })

  test.each(pagePaths)(
    '%s has its title and description for a preview',
    async path => {
      const document = await parsed(path)
      const description = metaOf(document, 'meta[name="description"]')
      expect(description).not.toBeNull()
      expect(metaOf(document, 'meta[property="og:title"]')).toBe(document.title)
      expect(metaOf(document, 'meta[property="og:description"]')).toBe(
        description,
      )
      expect(metaOf(document, 'meta[property="og:site_name"]')).toBe(SITE_NAME)
      expect(metaOf(document, 'meta[property="og:image"]')).toBe(
        `${SITE_ORIGIN}/og-image.png`,
      )
      expect(metaOf(document, 'meta[name="twitter:card"]')).toBe(
        'summary_large_image',
      )
    },
  )

  test('every page has a description of its own', async () => {
    const descriptions = await Promise.all(
      prerenderPaths.map(async path =>
        metaOf(await parsed(path), 'meta[name="description"]'),
      ),
    )
    expect(new Set(descriptions).size).toBe(prerenderPaths.length)
  })
})

describe('every document', () => {
  test.each(prerenderPaths)(
    '%s has a header, one h1, the footer, one title and one description',
    async path => {
      const document = await parsed(path)
      expect(document.querySelectorAll('header')).toHaveLength(1)
      expect(document.querySelectorAll('h1')).toHaveLength(1)
      expect(document.querySelector('footer')?.textContent).toContain('ad-free')
      expect(document.head.querySelectorAll('title')).toHaveLength(1)
      expect(
        document.head.querySelectorAll('meta[name="description"]'),
      ).toHaveLength(1)
    },
  )

  test('links the icons and the manifest, and gives the theme colour', async () => {
    const document = await parsed('/')
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(2)
    expect(
      document.head.querySelector('link[rel="apple-touch-icon"]'),
    ).not.toBeNull()
    expect(
      document.head.querySelector('link[rel="manifest"]')?.getAttribute('href'),
    ).toBe(MANIFEST_PATH)
    expect(metaOf(document, 'meta[name="theme-color"]')).toBe(THEME_COLOR)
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
    // The state is data in a script the browser does not run.
    const state = document.querySelector('script#state')
    expect(state?.getAttribute('type')).toBe('application/json')
    expect(JSON.parse(state?.textContent ?? '{}')['/App'].route._tag).toBe(
      'HowTo',
    )
  })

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
  // `ssr` renders on the server, then hydrates in a fresh document, and
  // fails with `SsrError` when the two sides disagree. A passing call is the
  // assertion. Foldkit had no such check: the app's hydration was only ever
  // tried in a browser.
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
