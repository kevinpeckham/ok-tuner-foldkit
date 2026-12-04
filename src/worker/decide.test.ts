// decide.test.ts: tests for the service worker's request rules.
//
// `decide` (src/worker/decide.ts) is a pure function: a description of a
// request goes in, and what the worker should do with it comes out. So
// every rule can be tried here with no browser and no worker. The worker
// itself (src/worker/sw.ts) only carries out the decision.
//
// The three answers:
//   LeaveAlone    the worker does not answer. The browser makes the request
//                 as if there were no worker.
//   KeptFirst     the copy on the device, or the network if there is none.
//   NetworkFirst  the network, or the copy on the device if the network
//                 gives no answer in time.
import { Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { pagePaths } from '../pages'
import { hrefToAppRoute, pathToAppRoute } from '../route'
import { type RequestFacts, decide } from './decide'
import { type Kept } from './kept'

const ORIGIN = 'https://www.oktuner.com'

// The kept set of a build, with stand-in names for the two hashed files.
const kept: Kept = {
  pages: pagePaths,
  notFoundPage: '/404.html',
  files: [
    '/assets/app-NEWHASH.css',
    '/assets/app-NEWHASH.js',
    '/apple-touch-icon.png',
    '/favicon-48.png',
    '/favicon.svg',
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png',
    '/manifest.webmanifest',
  ],
}

// A page load: the browser asking for a document to show.
const navigation = (address: string): RequestFacts => ({
  method: 'GET',
  url: `${ORIGIN}${address}`,
  isNavigation: true,
})

// Any other GET: a script, a stylesheet, a picture, a `fetch()`.
const subresource = (address: string): RequestFacts => ({
  method: 'GET',
  url: `${ORIGIN}${address}`,
  isNavigation: false,
})

const decisionFor = (request: RequestFacts) => decide(request, kept, ORIGIN)

const LEAVE_ALONE = { _tag: 'LeaveAlone' }

describe('page loads', () => {
  test.each(pagePaths)(
    '%s goes to the network first, then its kept page',
    path => {
      expect(decisionFor(navigation(path))).toEqual({
        _tag: 'NetworkFirst',
        address: path,
        status: 200,
      })
    },
  )

  // The app's router ignores a trailing slash, a query string and a
  // fragment (FINDINGS.md, "What a path matches"), and the host answers
  // `/how-to/` with the same file as `/how-to`. So does the worker. A
  // doubled slash is ignored by the router too, and the host redirects
  // such an address to the clean one.
  test.each([
    ['/?utm_source=x', '/'],
    ['/how-to/', '/how-to'],
    ['/how-to?x=1', '/how-to'],
    ['/how-to/?x=1', '/how-to'],
    ['/how-to#tips', '/how-to'],
    ['/privacy/', '/privacy'],
    ['/how-to//', '/how-to'],
    ['//how-to', '/how-to'],
  ])('%s is the page %s', (address, page) => {
    expect(decisionFor(navigation(address))).toEqual({
      _tag: 'NetworkFirst',
      address: page,
      status: 200,
    })
  })

  // An address that is no page still goes to the network first: the host
  // answers 404 with the not-found page. Offline the worker does the same
  // from its kept copy.
  test.each(['/nope', '/How-To', '/how-to/extra', '/404', '/a/b/c'])(
    '%s is no page: the network, then the kept not-found page as a 404',
    address => {
      expect(decisionFor(navigation(address))).toEqual({
        _tag: 'NetworkFirst',
        address: '/404.html',
        status: 404,
      })
    },
  )

  // The worker's idea of which page an address is must be the router's.
  // If they differed, the kept page for an address would not be the page
  // the app then draws there, and the runtime would rebuild it
  // (FINDINGS.md, "What prerendering asks of the code").
  test.each([
    '/',
    '/how-to',
    '/how-to/',
    '/how-to?x=1',
    '/built-with',
    '/privacy',
    '/privacy/',
    '/nope',
    '/How-To',
    '/how-to/extra',
    '/how-to//',
    '/404',
  ])('agrees with the app’s router about %s', address => {
    const route = Option.getOrElse(hrefToAppRoute(`${ORIGIN}${address}`), () =>
      pathToAppRoute(address),
    )
    const decision = decisionFor(navigation(address))

    expect(decision._tag).toBe('NetworkFirst')
    expect(decision._tag === 'NetworkFirst' && decision.status === 404).toBe(
      route._tag === 'NotFound',
    )
  })

  // The rule that tells a page's address from a file's is "no dot in the
  // last part". It holds only while no page has one.
  // NOTE (Effect UI spike): a difference the port brings. Foldkit's router
  // read `//how-to` as the how-to page, and the worker's rules, which the
  // port does not touch, still do: they answer it with the kept how-to page.
  // Effect UI's router reads `//how-to` as an unknown address. So for this
  // one address the worker and the app now disagree: the how-to page's file
  // would be served, and the app would draw "Page not found" over it. A real
  // port has to change one side.
  test('//how-to: the worker still takes it for the how-to page, and the app no longer does', () => {
    const decision = decisionFor(navigation('//how-to'))
    expect(decision._tag === 'NetworkFirst' && decision.status).toBe(200)
    expect(pathToAppRoute('//how-to')._tag).toBe('NotFound')
  })

  test('no page of the site has a dot in the last part of its address', () => {
    expect(
      pagePaths.filter(path => path.slice(path.lastIndexOf('/')).includes('.')),
    ).toEqual([])
  })

  // The host redirects these to the page itself (`vercel.json`). The
  // worker stays out of it: the redirect is the browser's to follow.
  test.each(['/index.html', '/how-to/index.html'])(
    '%s, which the host redirects, is left alone',
    address => {
      expect(decisionFor(navigation(address))).toEqual(LEAVE_ALONE)
    },
  )

  // Typed into the address bar, these are page loads too. They are files
  // the worker does not keep, so they are the network's business.
  test.each(['/robots.txt', '/sitemap.xml', '/og-image.png', '/404.html'])(
    '%s opened as a page is left alone',
    address => {
      expect(decisionFor(navigation(address))).toEqual(LEAVE_ALONE)
    },
  )

  // A script asking for a page's address with `fetch()` is not a page
  // load, and gets no page from the worker.
  test('a page’s address asked for by a script is left alone', () => {
    expect(decisionFor(subresource('/how-to'))).toEqual(LEAVE_ALONE)
  })
})

describe('kept files', () => {
  test.each(kept.files)('%s is answered from the device first', address => {
    expect(decisionFor(subresource(address))).toEqual({
      _tag: 'KeptFirst',
      address,
    })
  })

  // Opening a kept file in a tab of its own is a page load of a file.
  test('a kept file opened as a page is still the kept file', () => {
    expect(decisionFor(navigation('/favicon.svg'))).toEqual({
      _tag: 'KeptFirst',
      address: '/favicon.svg',
    })
  })

  test('a query string does not hide a kept file', () => {
    expect(decisionFor(subresource('/favicon.svg?v=2'))).toEqual({
      _tag: 'KeptFirst',
      address: '/favicon.svg',
    })
  })

  // A page from an older build, still open, names that build's script.
  // This worker does not have it, and must not answer with its own: the
  // request goes to the network, by the name it was asked for.
  test.each(['/assets/app-OLDHASH.js', '/assets/app-OLDHASH.css'])(
    '%s, a hashed file this build does not have, is left alone',
    address => {
      expect(decisionFor(subresource(address))).toEqual(LEAVE_ALONE)
    },
  )
})

describe('what is never touched', () => {
  // Vercel's two scripts and what they send. Kept, a script would go
  // stale and a count would never arrive.
  test.each([
    '/_vercel/insights/script.js',
    '/_vercel/insights/view',
    '/_vercel/speed-insights/script.js',
    '/_vercel/speed-insights/vitals',
  ])('%s is left alone', address => {
    expect(decisionFor(subresource(address))).toEqual(LEAVE_ALONE)
    expect(decisionFor(navigation(address))).toEqual(LEAVE_ALONE)
  })

  test.each(['POST', 'HEAD', 'PUT', 'DELETE', 'OPTIONS'])(
    'a %s is left alone, even to a page or a kept file',
    method => {
      expect(decisionFor({ ...navigation('/'), method })).toEqual(LEAVE_ALONE)
      expect(decisionFor({ ...subresource('/favicon.svg'), method })).toEqual(
        LEAVE_ALONE,
      )
      expect(
        decisionFor({ ...subresource('/_vercel/insights/view'), method }),
      ).toEqual(LEAVE_ALONE)
    },
  )

  // Sentry is the only other origin the page talks to. Its path can look
  // like anything, a page or a kept file included.
  test.each([
    'https://o4505247956860928.ingest.us.sentry.io/api/1/envelope/',
    'https://example.com/',
    'https://example.com/favicon.svg',
    'http://www.oktuner.com/',
    'https://oktuner.com/how-to',
  ])('%s, on another origin, is left alone', url => {
    expect(decisionFor({ method: 'GET', url, isNavigation: false })).toEqual(
      LEAVE_ALONE,
    )
    expect(decisionFor({ method: 'GET', url, isNavigation: true })).toEqual(
      LEAVE_ALONE,
    )
  })

  test.each([
    '/robots.txt',
    '/sitemap.xml',
    '/og-image.png',
    '/sw.js',
    '/nope.png',
  ])('%s is left alone', address => {
    expect(decisionFor(subresource(address))).toEqual(LEAVE_ALONE)
  })

  // The function is called for every request the page makes, so it must
  // not throw on one it cannot read. A throw inside the worker's `fetch`
  // listener would be survivable (the browser then makes the request
  // itself), but nothing should rest on that.
  test('an address that cannot be read is left alone', () => {
    expect(
      decisionFor({ method: 'GET', url: 'not an address', isNavigation: true }),
    ).toEqual(LEAVE_ALONE)
  })
})
