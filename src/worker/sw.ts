// sw.ts: the site's service worker.
//
// What this file is. A service worker is a script the browser runs beside
// the site's pages, in a thread of its own, with no page to draw on and
// no `window`. The page asks for it once (src/offline.ts registers it).
// After that the browser keeps it, starts it whenever a page of the site
// makes a request, and stops it when it has been idle a while. Its global
// object is `self`, and all it can do is listen for events on it.
//
// What it is for. It keeps the site's own pages and files on the device,
// so that the tuner opens with no connection, and with a poor one.
//
// It listens for three events:
//   install   a browser has fetched this file for the first time, or
//             found that it has changed. The worker fetches every kept
//             file into a cache. If any is missing, the install fails
//             and the browser throws this worker away.
//   activate  this worker takes over from the one before it. It deletes
//             the older caches.
//   fetch     a page of the site is making a request. The worker decides
//             whether to answer, and how.
//
// This file is only the wiring. The rules are in decide.ts and the work
// is in work.ts, where they can be tested: nothing here can run in a
// test. Read kept.ts first, then those two, then this.
//
// How it reaches the browser. This file is not served as it is. After a
// build has written the site, scripts/offline.ts bundles this file and
// what it imports into one script, writes the list of kept files and the
// build's version into it, and saves it as `sw.js` at the top of the
// site. The two `declare const` lines below are where those are written
// in.
//
// The types. `ServiceWorkerGlobalScope`, `ExtendableEvent` and
// `FetchEvent` belong to TypeScript's "WebWorker" library, which the
// rest of the app does not load (the app's code runs in a page). So this
// file and retire.ts are checked with settings of their own,
// src/worker/tsconfig.json, and `bun run typecheck` runs both.
//
// NOTE: a mistake here is not like a mistake in the app. A broken page
// is fixed by the next deploy. A broken worker is kept by every browser
// that fetched it, and can go on answering requests, wrongly, after the
// site is fixed. Before changing this file read AGENTS.md, "Offline",
// which has the rules and the way to retire the worker altogether.
//
// Background: docs/superpowers/specs/2026-11-26-offline-design.md, which
// names the source for each statement about service workers.
import { decide } from './decide'
import { type Kept } from './kept'
import { type Browser, answer, dropOlder, keep } from './work'

// In a worker, `self` is the worker's global scope. TypeScript's library
// types it as the scope every kind of worker shares. This line says which
// kind this is. `declare` produces no code: it only tells the compiler.
// Because this file is a module (it has imports), the declaration is
// local to the file and does not clash with the library's own.
declare const self: ServiceWorkerGlobalScope

// The two values the build step writes into the bundle, in place of
// these names (`define` in scripts/offline.ts).
//   __OFFLINE_VERSION__  the build's version: a hash of every kept file's
//                        contents and of the worker's own code
//   __OFFLINE_KEPT__     the list of kept files, by address
declare const __OFFLINE_VERSION__: string
declare const __OFFLINE_KEPT__: Kept

// Each is read once, here, so that the bundle holds one copy of the list
// and not one at every place it is used.
const VERSION = __OFFLINE_VERSION__
const KEPT = __OFFLINE_KEPT__

// The parts of the browser that answering a request uses, for work.ts.
// `fetch` is wrapped in a function so that it is called on `self`, as the
// browser requires.
const browser: Browser = {
  caches: self.caches,
  fetch: request => self.fetch(request),
  wait: milliseconds =>
    new Promise(resolve => {
      self.setTimeout(resolve, milliseconds)
    }),
}

// INSTALL
//
// `event.waitUntil` takes a promise and holds the worker in the
// "installing" state until it settles. If it rejects, the install has
// failed: the browser throws this worker away and keeps the one it had
// (work.ts, `keep`, says why that makes a half-fetched set impossible).
//
// `skipWaiting` is about what happens after a successful install. By
// default a new worker then waits until every tab controlled by the old
// one has closed, which for an app on a home screen can be days. With
// this call it takes over at once. It only sets a flag, so its place in
// this listener does not matter: nothing is activated before the install
// is done. Why taking over at once is safe for this site is argued in
// the design, "Updates": a page that is already open needs nothing from
// the old worker's cache.
//
// `void` marks a promise that is deliberately not waited for.
self.addEventListener('install', event => {
  void self.skipWaiting()
  event.waitUntil(keep(self.caches, VERSION, KEPT))
})

// ACTIVATE
//
// This worker is now the one in charge. Older builds' caches are deleted
// first. Then `clients.claim` makes it the controller of the pages that
// are already open: without it, a page that was loaded with no worker
// (every first visit) would stay without one until it was loaded again.
// During `waitUntil` here the browser holds back `fetch` events, so no
// request is answered before the old caches are gone.
self.addEventListener('activate', event => {
  event.waitUntil(
    dropOlder(self.caches, VERSION).then(() => self.clients.claim()),
  )
})

// FETCH
//
// Fired for every request made by a page this worker controls: the page
// itself, its script and stylesheet, its icons, what the analytics
// scripts send, and what the app sends to Sentry.
//
// `decide` says what to do. For `LeaveAlone` the listener returns
// without calling `respondWith`, and the browser then makes the request
// itself, as if there were no worker. Otherwise `respondWith` is given a
// promise of the answer.
//
// `respondWith` has to be called before the listener returns, which is
// why the deciding is a plain function and not a promise.
self.addEventListener('fetch', event => {
  const decision = decide(
    {
      method: event.request.method,
      url: event.request.url,
      isNavigation: event.request.mode === 'navigate',
    },
    KEPT,
    self.location.origin,
  )

  if (decision._tag === 'LeaveAlone') {
    return
  }

  event.respondWith(answer(decision, event.request, VERSION, browser))
})
