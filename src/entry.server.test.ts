// entry.server.test.ts: the tests for src/entry.server.ts, the file the
// build uses to write each page as HTML.
//
// These tests do what the build does, for each page: render the app at an
// address, wrap the result in a document, and look at the HTML. Nothing
// here needs a browser, which is the point of a prerendered page.
//
// One thing differs from a real build. A page that a browser can take over
// carries a build id, which says which build drew it, and Foldkit's Vite
// plugin compiles that id in during a build. A test run has none, and
// `renderPage` itself refuses to render without one. So the tests call
// `renderApplication`, the function `renderPage` is built on, and pass an
// id of their own (FINDINGS.md, "The server entry is tested by rendering
// with a build id of its own").
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  DOCUMENT_HEAD,
  NOT_FOUND_PATH,
  pagePaths,
  prerenderPaths,
  renderApplication,
  renderDocument,
} from './entry.server'
import { MANIFEST_PATH, SITE_NAME, THEME_COLOR } from './site'

// What the plugin hands `renderDocument` in a build: the addresses of the
// built script and stylesheet. These stand in for them.
const assets = {
  entryScript: '/assets/app-test.js',
  stylesheets: ['/assets/app-test.css'],
  modulePreloads: [],
}

// How these tests tell that a page holds the tuner: the attribute the view
// puts on the tuner's big note (`noteView` in src/view.ts). It used to be
// the words on the power button, "On / Off". Since 0.9.0 the how-to page
// and the Privacy page say those words in their text, so they no longer
// mean that a tuner is there.
const TUNER_MARK = 'data-tuner-note'

// The whole document for one path, as the build would write it to a file.
// `Effect.runPromise` runs the render, as `renderPage` does.
const documentAt = async (path: string): Promise<string> =>
  renderDocument(
    await Effect.runPromise(
      renderApplication(`https://www.oktuner.com${path}`, 'test-build'),
    ),
    assets,
  )

describe('prerenderPaths', () => {
  // The build writes one HTML file for each of these: the two pages, and
  // the page for an address the site does not have, which the build command
  // then moves to where Vercel looks for it (FINDINGS.md, "The 404 page is
  // prerendered, then moved").
  test('lists the two pages and the not-found page', () => {
    expect(pagePaths).toEqual(['/', '/how-to', '/built-with', '/privacy'])
    expect(NOT_FOUND_PATH).toBe('/404')
    expect(prerenderPaths).toEqual([
      '/',
      '/how-to',
      '/built-with',
      '/privacy',
      '/404',
    ])
  })

  // The guard against a page path that matches no route: the build would
  // write the app's not-found page to that page's file and serve it with
  // status 200.
  test.each(pagePaths)('%s renders a page of its own', async path => {
    expect(await documentAt(path)).not.toContain('Page not found')
  })
})

// The page Vercel sends, with status 404, for any address that has no file.
// It is drawn by the app like the others, so it has the same head, the same
// stylesheet and the same script, and a browser takes it over.
describe('the not-found page, as the build writes it', () => {
  test('has its title, says so, and links to the tuner', async () => {
    const html = await documentAt(NOT_FOUND_PATH)

    expect(html).toContain('<title>Page not found | OK Tuner</title>')
    expect(html).toContain('Page not found')
    expect(html).toContain('There is no page at this address.')
    expect(html).toContain('Back to the Tuner')
    expect(html).toContain('href="/"')
    expect(html).not.toContain(TUNER_MARK)
  })

  // The file is drawn once, at the path above, and served for every unknown
  // address. If the page printed the path, each visitor would be shown
  // "/404" until the script ran and corrected it. So it prints none, and
  // the page is the same whatever address it is drawn for: the browser's
  // drawing matches the file's exactly.
  test('is the same for any address', async () => {
    const built = await documentAt(NOT_FOUND_PATH)
    const elsewhere = await documentAt('/somewhere/else')

    expect(built).not.toContain('/404')
    expect(elsewhere).toBe(built)
  })

  test('carries the same head as every page', async () => {
    const html = await documentAt(NOT_FOUND_PATH)

    expect(html).toContain(DOCUMENT_HEAD)
    expect(html).toContain('href="/assets/app-test.css"')
    expect(html).toContain('src="/assets/app-test.js"')
  })
})

describe('the tuner page, as the build writes it', () => {
  test('has its title, the tuner, and no how-to text', async () => {
    const html = await documentAt('/')

    expect(html).toContain(
      '<title>OK Tuner | Chromatic Instrument Tuner</title>',
    )
    expect(html).toContain('On / Off')
    expect(html).toContain(TUNER_MARK)
    expect(html).toContain('href="/how-to"')
    expect(html).not.toContain('Quick Tips')
  })

  // A browser shows this file before the script has run, when a press on
  // the On / Off button could do nothing. So the button is written disabled,
  // and the app enables it once it is running (FINDINGS.md, "A prerendered
  // page looks ready before it is"). The pattern finds the opening tag of
  // the button whose text is "On / Off".
  test('has the power button disabled', async () => {
    const html = await documentAt('/')
    const powerButton = /<button[^>]*>(?:(?!<\/button>)[^])*On \/ Off/.exec(
      html,
    )

    expect(powerButton?.[0]).toContain('aria-disabled="true"')
  })

  // The tuning picker is written disabled for the same reason. It is the
  // one time it is: once the app is running the picker can be used whether
  // the tuner is on or off.
  // A choice made in a page that is still a drawing would be lost. The
  // pattern finds the opening tag of the picker's button by its id, which
  // the Listbox builds from the id it was given in `init` (`tuning`).
  test('has the tuning picker disabled', async () => {
    const html = await documentAt('/')
    const picker = /<button[^>]*id="tuning-button"[^>]*>/.exec(html)

    expect(picker?.[0]).toContain('aria-disabled="true"')
    expect(picker?.[0]).toContain('data-disabled')
  })

  // The settings button, the three dots beside the picker, is written
  // disabled too, by the same rule in the view (`areControlsDisabled` in
  // src/view.ts). Since 0.10.0 this is the one time it is: once the app is
  // running the menu opens whether the tuner is on or off. A click on it in
  // a page that is still a drawing could open nothing. The Popover builds
  // the button's id from the id it was given in `init` (`a4`). Its name is
  // in the file as well, so a screen reader that arrives early is told what
  // the button is and that it cannot be used yet.
  test('has the settings button disabled, with its name', async () => {
    const html = await documentAt('/')
    const settings = /<button[^>]*id="a4-button"[^>]*>/.exec(html)

    expect(settings?.[0]).toContain('aria-disabled="true"')
    expect(settings?.[0]).toContain('data-disabled')
    expect(settings?.[0]).toContain('aria-label="Tuner settings"')
    expect(settings?.[0]).toContain('aria-expanded="false"')
  })

  // The place where the tuner says it is waiting for the microphone is in
  // the file, empty: a screen reader announces a change to a live region
  // that was there when the page loaded. The line itself belongs to a
  // start that has lasted a while, and the build never starts the tuner.
  test('has the status region, empty, and not the waiting line', async () => {
    const html = await documentAt('/')

    expect(html).toMatch(/<div[^>]*role="status"[^>]*><\/div>/)
    expect(html.match(/role="status"/g)).toHaveLength(1)
    expect(html).not.toContain('Waiting for the microphone')
    expect(html).not.toContain('role="alert"')
  })

  // Since 0.14.0 that region is on the tuner's screen, in the layer laid
  // over the note and the detail line (`messagesView` in src/view.ts). The
  // file is text, so its place is read from the order of three marks: the
  // screen opens, then the layer, then the region as the layer's only
  // child, and all of it before the string chips, which come after the
  // screen has closed.
  test('has the status region inside the screen', async () => {
    const html = await documentAt('/')
    const screenAt = html.indexOf('data-tuner-screen')
    const layerAt = html.indexOf('data-tuner-messages')
    const statusAt = html.indexOf('role="status"')
    const stringsAt = html.indexOf('aria-label="Strings"')

    expect(screenAt).toBeGreaterThan(-1)
    expect(layerAt).toBeGreaterThan(screenAt)
    expect(statusAt).toBeGreaterThan(layerAt)
    expect(stringsAt).toBeGreaterThan(statusAt)
    expect(html).toMatch(
      /<div[^>]*data-tuner-messages[^>]*><div[^>]*role="status"[^>]*><\/div><\/div>/,
    )
  })

  // The same holds for the region that says the note and whether it is
  // flat, in tune or sharp: it is in the file, a polite live region, with
  // nothing in it. It is the only element in the file that carries
  // `aria-live`. The other pages have no tuner and so no such region.
  test('has the announcement region, polite and empty, and no other', async () => {
    const html = await documentAt('/')

    expect(html).toMatch(
      /<div[^>]*aria-live="polite"[^>]*data-tuner-announcement[^>]*><\/div>/,
    )
    expect(html).toMatch(
      /<div[^>]*aria-atomic="true"[^>]*data-tuner-announcement[^>]*><\/div>/,
    )
    expect(html.match(/aria-live=/g)).toHaveLength(1)
    expect(await documentAt('/how-to')).not.toContain('aria-live')
  })

  // The first Model is the same for every visitor, so the page in the file
  // shows the default tuning. A saved one replaces it in the browser.
  // The control that puts the site on a phone's home screen is for some
  // devices only, and the build has no device to ask: `init` says there is
  // nothing to offer, and a Command finds out in the browser. So the file
  // has the row the control will join, with the link to the how-to page in
  // it, and no control. A browser never shows one and then takes it away.
  test('has the row of links, and no Add to Home Screen control', async () => {
    const html = await documentAt('/')
    const row =
      /<div[^>]*data-tuner-links[^>]*>(?:(?!<\/div>)[^])*<\/div>/.exec(html)

    expect(row?.[0]).toContain('href="/how-to"')
    expect(row?.[0]).toContain('Instructions')
    expect(row?.[0]).not.toContain('<button')
    expect(html).not.toContain('Add to Home Screen')
    expect(html).not.toContain('install-note')
  })

  test('shows the default tuning', async () => {
    expect(await documentAt('/')).toContain('Guitar - Standard')
  })

  // The picker's name starts with the word "Tuning", which is in the file
  // and off screen, and each string chip holds its note with the octave.
  test('names the picker and the strings for a screen reader', async () => {
    const html = await documentAt('/')

    expect(html).toMatch(/<span[^>]*id="tuning-name"[^>]*>Tuning<\/span>: /)
    expect(html).toMatch(/<span[^>]*class="sr-only"[^>]*>E2<\/span>/)
    expect(html).toMatch(/<span[^>]*class="sr-only"[^>]*>E4<\/span>/)
  })
})

describe('the how-to page, as the build writes it', () => {
  test('has its title and its text, and no tuner', async () => {
    const html = await documentAt('/how-to')

    expect(html).toContain('<title>How to use the tuner | OK Tuner</title>')
    expect(html).toContain('Quick Tips')
    expect(html).toContain('Nothing is recorded.')
    expect(html).not.toContain(TUNER_MARK)
  })
})

describe('the built-with page, as the build writes it', () => {
  test('has its title and its list, and no tuner', async () => {
    const html = await documentAt('/built-with')

    expect(html).toContain('<title>Built with | OK Tuner</title>')
    expect(html).toContain('href="https://foldkit.dev"')
    expect(html).toContain('Web Audio API')
    expect(html).not.toContain(TUNER_MARK)
  })
})

describe('the privacy page, as the build writes it', () => {
  test('has its title and names the three services', async () => {
    const html = await documentAt('/privacy')

    expect(html).toContain('<title>Privacy | OK Tuner</title>')
    expect(html).toContain('Sentry')
    expect(html).toContain('Vercel Web Analytics')
    expect(html).toContain('Vercel Speed Insights')
    expect(html).not.toContain(TUNER_MARK)
  })
})

// What a search engine and a link preview read: each page's own address,
// its own description, and the tags that make a shared link show a title,
// a sentence and a picture (Open Graph). The site is public, so the pages
// no longer ask not to be indexed.
describe('what a search engine and a link preview read', () => {
  const pages: ReadonlyArray<readonly [string, string, string]> = [
    ['/', 'https://www.oktuner.com/', 'OK Tuner | Chromatic Instrument Tuner'],
    [
      '/how-to',
      'https://www.oktuner.com/how-to',
      'How to use the tuner | OK Tuner',
    ],
    [
      '/built-with',
      'https://www.oktuner.com/built-with',
      'Built with | OK Tuner',
    ],
    ['/privacy', 'https://www.oktuner.com/privacy', 'Privacy | OK Tuner'],
  ]

  // The canonical address is the one true address of a page. It always
  // names the live site, whatever host the page was served from, so a copy
  // of the site at another address points back to the original.
  test.each(pages)('%s names its own address', async (path, address) => {
    const html = await documentAt(path)

    expect(html).toContain(`<link rel="canonical" href="${address}" />`)
    expect(html).toContain(`<meta property="og:url" content="${address}" />`)
  })

  test.each(pages)(
    '%s can be indexed and previewed',
    async (path, _, title) => {
      const html = await documentAt(path)

      expect(html).not.toContain('noindex')
      expect(html).toContain(`<meta property="og:title" content="${title}" />`)
      expect(html).toContain('<meta property="og:type" content="website" />')
      expect(html).toContain(
        '<meta property="og:site_name" content="OK Tuner" />',
      )
      expect(html).toContain(
        '<meta property="og:image" content="https://www.oktuner.com/og-image.png" />',
      )
      expect(html).toContain(
        '<meta name="twitter:card" content="summary_large_image" />',
      )
    },
  )

  // Each page describes itself, in the search result and in the preview
  // alike, and no two pages say the same thing.
  test('every page has a description of its own', async () => {
    const descriptions = await Promise.all(
      pages.map(async ([path]) => {
        const html = await documentAt(path)
        const description =
          /<meta name="description" content="([^"]+)" \/>/.exec(html)?.[1] ?? ''

        expect(html).toContain(
          `<meta property="og:description" content="${description}" />`,
        )

        return description
      }),
    )

    expect(descriptions.every(description => description.length > 40)).toBe(
      true,
    )
    expect(new Set(descriptions).size).toBe(pages.length)
  })

  // The 404 page is the exception. It has no address of its own, and it
  // should never be listed.
  test('the not-found page has no address and asks not to be indexed', async () => {
    const html = await documentAt(NOT_FOUND_PATH)

    expect(html).toContain('<meta name="robots" content="noindex" />')
    expect(html).not.toContain('rel="canonical"')
  })
})

describe('every document', () => {
  // The header, with the brand, is shared too, and each page has one
  // first-level heading of its own.
  test.each(prerenderPaths)('%s has a header and one h1', async path => {
    const html = await documentAt(path)

    expect(html).toContain('<header')
    expect(html.split('<h1').length - 1).toBe(1)
  })

  // The footer is part of what every page shares, so it is in every file
  // the build writes, the 404 page included.
  test.each(prerenderPaths)('%s carries the footer', async path => {
    const html = await documentAt(path)

    expect(html).toContain('<footer')
    expect(html).toContain('Built with Foldkit')
    expect(html).toContain('Ported from')
  })

  // The three icon links are in every head. `DOCUMENT_HEAD` is checked for
  // the tags, and the document is checked for `DOCUMENT_HEAD`, so a
  // `renderDocument` that dropped it would fail here.
  test('links the icons', async () => {
    const html = await documentAt('/')

    expect(DOCUMENT_HEAD).toContain('href="/favicon.svg"')
    expect(DOCUMENT_HEAD).toContain('href="/favicon-48.png"')
    expect(DOCUMENT_HEAD).toContain('href="/apple-touch-icon.png"')
    expect(html).toContain(DOCUMENT_HEAD)
  })

  // What makes the site installable, as far as a page's head goes.
  //   manifest          where the web app manifest is. A browser fetches
  //                     it from this link, on every page.
  //   theme-color       the colour a phone's browser gives its own bars
  //                     round the page: the page's ground.
  //   apple-mobile-web-app-title
  //                     the name iOS puts under the tile. Without it iOS
  //                     takes the page's title, which is long.
  test('links the manifest, and gives the theme colour and the name for a tile', async () => {
    expect(DOCUMENT_HEAD).toContain(
      `<link rel="manifest" href="${MANIFEST_PATH}" />`,
    )
    expect(DOCUMENT_HEAD).toContain(
      `<meta name="theme-color" content="${THEME_COLOR}" />`,
    )
    expect(DOCUMENT_HEAD).toContain(
      `<meta name="apple-mobile-web-app-title" content="${SITE_NAME}" />`,
    )
  })

  // Two older tags are left out on purpose. `apple-mobile-web-app-capable`
  // is deprecated: the manifest's `display` does its job, and with the tag
  // a browser that fails to load the manifest falls back to an app that
  // ignores where it should start. `apple-mobile-web-app-status-bar-style`
  // is documented to do nothing without the first.
  test('carries neither of the deprecated Apple tags', () => {
    expect(DOCUMENT_HEAD).not.toContain('apple-mobile-web-app-capable')
    expect(DOCUMENT_HEAD).not.toContain('apple-mobile-web-app-status-bar-style')
  })

  // Every file the build writes has the same head, the 404 page included:
  // a browser reads the manifest link from whichever page it is on.
  test.each(prerenderPaths)('%s carries the whole head', async path => {
    expect(await documentAt(path)).toContain(DOCUMENT_HEAD)
  })

  // `lang` comes from `renderDocument`. The script and the stylesheet come
  // from the assets it is given. There is no empty container waiting to be
  // filled: the page is in the file.
  test('is in English, loads the built files, and holds the page itself', async () => {
    const html = await documentAt('/how-to')

    expect(html).toContain('<html lang="en">')
    expect(html).toContain('src="/assets/app-test.js"')
    expect(html).toContain('href="/assets/app-test.css"')
    expect(html).not.toContain('id="root"')
  })

  // The mark the browser's runtime looks for when it takes the page over,
  // carrying the build id the render was given.
  test('is marked with the build that drew it', async () => {
    expect(await documentAt('/')).toContain('data-foldkit-build="test-build"')
  })
})
