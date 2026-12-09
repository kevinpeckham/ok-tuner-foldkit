// decide.ts: what the service worker does with a request.
//
// What this file is. One pure function, `decide`: a description of a
// request goes in, and one of three decisions comes out. It reads nothing
// but its arguments and does nothing, so every rule can be tested without
// a browser (decide.test.ts). The worker (sw.ts) calls it for every
// request a page makes and then carries the decision out (work.ts).
//
// This is the same split the Effect UI app makes between `update`, which
// decides, and the runtime, which does. Here it is done by hand, because
// a service worker is not an Effect UI app.
//
// The rules, in order. The first that fits decides.
//
//   1. Not a GET                    left alone
//   2. Another site (Sentry)        left alone
//   3. Under /_vercel/              left alone: Vercel's analytics
//   4. A kept file                  the kept copy first
//   5. A page load, of an address   the network first, then the kept page
//      that does not name a file    (or the kept not-found page)
//   6. Anything else                left alone
//
// "Left alone" is the important one. The worker then does not answer at
// all, and the browser makes the request exactly as it would with no
// worker (MDN, the `fetch` event). Offline that request fails, quietly,
// as it always did. The worker touches as little as it can: only what it
// has a kept copy for.
//
// Why a page load goes to the network first. A page names its script, by
// a name that changes with every deploy. Answering a page load from the
// device first would show yesterday's page until the worker itself was
// replaced, and a worker that does that is how a site gets stuck on an
// old version. Network first means a visitor with a connection gets what
// they would get with no worker. The kept page is for when there is no
// answer.
//
// Why a kept file is answered from the device first. The script and the
// stylesheet have a hash of their contents in their names, so a name
// never means other bytes. The icons and the manifest do have fixed
// names, and a kept copy of one is replaced only when a new build's
// worker takes over, which is on the next visit after any deploy.
//
// Background: docs/superpowers/specs/2026-11-26-offline-design.md,
// "Requests" and "Updates".
import { type Kept } from './kept'

// What the worker tells `decide` about a request. A plain record, not the
// browser's `Request`, so that a test can write one out.
//   method        'GET', 'POST' and so on
//   url           the full address
//   isNavigation  whether this is a page load: the browser asking for a
//                 document to show, because of a typed address, a
//                 reload, a bookmark, or a link the app did not handle.
//                 The browser marks such a request with the mode
//                 `navigate`.
/** A request, as far as the rules need to know it. */
export type RequestFacts = Readonly<{
  method: string
  url: string
  isNavigation: boolean
}>

// The three decisions. A union of records told apart by `_tag`, the same
// shape the app's Messages have, written out by hand.
//   LeaveAlone    do not answer. The browser makes the request itself.
//   KeptFirst     answer with the kept copy at `address`, or from the
//                 network if there is none.
//   NetworkFirst  answer from the network. If it gives no answer in time,
//                 answer with the kept page at `address`, with `status`:
//                 200 for a page, 404 for the not-found page.
/** What the worker should do with a request. */
export type Decision =
  | Readonly<{ _tag: 'LeaveAlone' }>
  | Readonly<{ _tag: 'KeptFirst'; address: string }>
  | Readonly<{ _tag: 'NetworkFirst'; address: string; status: 200 | 404 }>

const LEAVE_ALONE: Decision = { _tag: 'LeaveAlone' }

// Where Vercel serves its two measuring scripts and takes what they send
// (src/analytics.ts). The worker never answers for any of it.
const VERCEL_PREFIX = '/_vercel/'

// Whether an address names a file: the last part of its path has a dot,
// as in `/robots.txt` or `/how-to/index.html`. No page of the site has
// one (a test holds that), so a page load of such an address is someone
// opening a file, and it is left to the network.
const namesFile = (pathname: string): boolean =>
  pathname.slice(pathname.lastIndexOf('/')).includes('.')

// The page an address asks for, as the app's router reads it: the path is
// cut at its slashes and the empty parts are dropped, so `/how-to/` and
// even `/how-to//` are `/how-to`, and `/` stays `/`. The app's routes read
// an address the same way (src/route.ts), and the two must agree: the kept
// page for an address has to be the page the app then draws at that
// address, or the browser would be handed a page that is not the one its
// own drawing gives (FINDINGS.md, "Hydration repairs a page that does not
// match"). A test compares the two on a list of addresses
// (decide.test.ts).
const pageAddressOf = (pathname: string): string =>
  `/${pathname
    .split('/')
    .filter(part => part !== '')
    .join('/')}`

// Reads an address, or gives `undefined` for a string that is not one. A
// browser never hands a worker such a request, so this is only what makes
// `decide` total.
//
// `new URL` throws on a string it cannot read, hence the `try`. There is
// a newer way to ask first, `URL.canParse`, and it is avoided on purpose:
// an iPhone on iOS 16 does not have it, the call would throw on every
// request, and the worker would quietly answer nothing at all.
const parse = (url: string): URL | undefined => {
  try {
    return new URL(url)
  } catch {
    return undefined
  }
}

// The rules above, in code. `origin` is the worker's own: the scheme, the
// host and the port it was served from. Only requests to that origin are
// ever answered.
//
// The query string plays no part: `url.pathname` leaves it out. So
// `/how-to?x=1` is the how-to page, as it is to the router.
/** Decides what the worker does with a request. Pure, and never throws. */
export const decide = (
  request: RequestFacts,
  kept: Kept,
  origin: string,
): Decision => {
  const url = parse(request.url)

  if (
    url === undefined ||
    request.method !== 'GET' ||
    url.origin !== origin ||
    url.pathname.startsWith(VERCEL_PREFIX)
  ) {
    return LEAVE_ALONE
  }

  if (kept.files.includes(url.pathname)) {
    return { _tag: 'KeptFirst', address: url.pathname }
  }

  if (!request.isNavigation || namesFile(url.pathname)) {
    return LEAVE_ALONE
  }

  const page = pageAddressOf(url.pathname)

  return kept.pages.includes(page)
    ? { _tag: 'NetworkFirst', address: page, status: 200 }
    : { _tag: 'NetworkFirst', address: kept.notFoundPage, status: 404 }
}
