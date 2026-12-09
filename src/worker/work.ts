// work.ts: what the service worker does, once it is decided.
//
// What this file is. The worker's work, as five functions:
//
//   keep       on install: fetch every kept file into this build's cache
//   dropOlder  on activate: delete the caches of other builds
//   answer     on fetch: carry out a decision from decide.ts
//   retire     for the retiring worker: delete every cache, unregister
//   requestsFor  how each kept file is asked for (used by `keep`)
//
// None of them touches the browser by itself. Each is handed what it
// needs: the caches, a `fetch`, a timer. In the worker those are the real
// things (sw.ts hands them over). In a test they are stand-ins made of a
// `Map` and a few promises (work.test.ts), which is the only way any of
// this can be tested short of a real browser: there is no service worker
// in Vitest.
//
// An Effect UI app gets the same benefit from Commands: `update` issues a
// description of the work, and the runtime does it, so a test can check
// the description. A worker has no runtime to do that for it, so the
// handing-over is written out here as plain function arguments.
//
// Everything is a promise, not an Effect: see the note in kept.ts.
//
// Background: docs/superpowers/specs/2026-11-26-offline-design.md.
import { type Decision } from './decide'
import { type Kept, assetsNotNamedBy, cacheNameOf, isOurCache } from './kept'

// WHAT IS HANDED IN

// One cache, as much of it as this file uses. The browser's own type is
// `Cache`, which has seven methods. Naming only these two does two
// things. A test's stand-in need only have these two. And the functions
// below cannot call the others: there is no `put` here, so nothing in
// this file can write a single response into a cache. The only way in is
// `addAll`, which takes a whole set or nothing.
/** A cache of kept files: filled all at once, then only read. */
export type KeptCache = Readonly<{
  addAll: (requests: ReadonlyArray<Request>) => Promise<void>
  match: (
    address: string,
    options?: CacheQueryOptions,
  ) => Promise<Response | undefined>
}>

// The browser's `caches` object, as much of it as this file uses: named
// caches that can be opened, listed and deleted. The browser's own
// `CacheStorage` fits this type, so the worker passes `self.caches`
// straight in.
/** The browser's named caches. */
export type CacheShelf = Readonly<{
  open: (name: string) => Promise<KeptCache>
  keys: () => Promise<ReadonlyArray<string>>
  delete: (name: string) => Promise<boolean>
}>

// What `answer` needs besides a decision.
//   caches  the caches, to read a kept copy from
//   fetch   makes a request on the network. In the worker this is the
//           browser's own `fetch`. A request made from inside a worker
//           does not come back to the worker's own `fetch` listener.
//   wait    a promise that settles after so many milliseconds
/** The parts of the browser that answering a request uses. */
export type Browser = Readonly<{
  caches: CacheShelf
  fetch: (request: Request) => Promise<Response>
  wait: (milliseconds: number) => Promise<void>
}>

// A kept copy is found by its address alone. `ignoreVary` says so to the
// Cache API. A server can mark an answer as depending on a header of the
// request (`Vary: Accept-Encoding`, say), and the cache would then refuse
// to give the copy to a request whose header differs. There is one copy
// of each file here and it is the right one for every request.
const BY_ADDRESS_ALONE: CacheQueryOptions = { ignoreVary: true }

// The kept copy of a file, from this build's cache and no other. A file
// of the same name in another build's cache may be another file.
//
// NOTE: `caches.open` makes the cache if it is not there. So after the
// browser has cleared the site's data this gives an empty cache and
// `undefined` for every file, and the callers below fall back to the
// network. The worker then behaves as if it were not there, until the
// next deploy fills a cache again.
const keptCopy = async (
  caches: CacheShelf,
  version: string,
  address: string,
): Promise<Response | undefined> => {
  const cache = await caches.open(cacheNameOf(version))

  return cache.match(address, BY_ADDRESS_ALONE)
}

// INSTALL

// How one kept file is asked for when the worker installs.
//
// `cache` here is the option of that name on a request: how far the
// browser may use its ordinary HTTP cache, which is a different thing
// from the Cache API above.
//   default   use the HTTP cache by its usual rules. Right for a file
//             under `/assets/`: its name holds a hash of its contents,
//             the host says to keep it for a year, and on a first visit
//             the browser has downloaded it a moment ago for the page
//             itself. Asked for this way it is not downloaded twice.
//   no-cache  check with the server before using any copy. Right for
//             everything with a fixed name: the pages, the icons and the
//             manifest. The host's own headers ask for the same check,
//             and this asks for it whatever the headers say.
/** How each kept file is fetched on install, in the order they are fetched. */
export const requestsFor = (
  kept: Kept,
): ReadonlyArray<Readonly<{ address: string; cache: RequestCache }>> =>
  [...kept.pages, kept.notFoundPage, ...kept.files].map(address => ({
    address,
    cache: address.startsWith('/assets/') ? 'default' : 'no-cache',
  }))

// Fetches every kept file into the cache, then checks that the pages and
// the files belong together. The first half of `keep`, apart so that
// `keep` can clean up after it.
//
// The check is for something `addAll` cannot see. Its requests are
// separate, and a deploy can land between two of them: the pages then
// come from the newer build and name that build's script, while this
// worker's list has the older one. Offline, such a page would open and
// never start, because the script it names is not kept. So every kept
// page must name every kept file under `/assets/`. The rule itself is
// `assetsNotNamedBy` in kept.ts, which the build step asks too, so that a
// build whose own pages would fail it here is never shipped.
const fill = async (cache: KeptCache, kept: Kept): Promise<void> => {
  await cache.addAll(
    requestsFor(kept).map(
      ({ address, cache: mode }) => new Request(address, { cache: mode }),
    ),
  )

  const mismatches = await Promise.all(
    [...kept.pages, kept.notFoundPage].map(async page => {
      const response = await cache.match(page, BY_ADDRESS_ALONE)
      const html = response === undefined ? '' : await response.text()

      return assetsNotNamedBy(kept, html).map(
        file => `${page} does not name ${file}`,
      )
    }),
  )

  if (mismatches.flat().length > 0) {
    throw new Error(
      `The pages and the files are not from one build: ${mismatches.flat().join(', ')}`,
    )
  }
}

// Fills this build's cache. The promise it returns is what the worker
// gives to `event.waitUntil` in its `install` listener, and that is the
// whole of the safety here:
//
//   - `addAll` fetches every address, and if any one of them fails or is
//     answered with anything but a success, it rejects and stores
//     NOTHING. It is one step, not a loop of single writes (the Service
//     Workers specification, "Batch Cache Operations").
//   - If this promise rejects, the browser counts the install as failed
//     and throws the new worker away. The worker before it, if there is
//     one, stays in charge, and its cache is untouched: older caches are
//     only ever deleted by `dropOlder`, which runs on activate, and a
//     worker that did not install is never activated.
//
// So a visitor has either a whole set of one build's files, or the
// previous whole set, or none. Never a part.
//
// When the install fails, the cache this function opened is deleted
// again, and the failure is passed on (`throw` in a `catch` rethrows).
// Without that, each failed install would leave a cache behind, empty or
// mismatched, until the next worker that did install cleared it out.
// Deleting it can hurt no other worker: the cache's name holds a hash of
// this worker's own code as well as of the files (scripts/offline.ts), so
// no other worker reads a cache by this name.
/** Fetches every kept file into this build's cache. Rejects, leaving nothing, unless all of it worked. */
export const keep = async (
  caches: CacheShelf,
  version: string,
  kept: Kept,
): Promise<void> => {
  const name = cacheNameOf(version)

  try {
    await fill(await caches.open(name), kept)
  } catch (error) {
    await caches.delete(name)
    throw error
  }
}

// ACTIVATE

// Deletes the caches of every other build. This runs when a new worker
// takes over, which is the first moment the old build's files are no
// longer needed by anyone: from here on this worker answers every
// request. A cache that is not ours, by its name, is left alone.
/** Deletes every cache of ours but this build's. */
export const dropOlder = async (
  caches: CacheShelf,
  version: string,
): Promise<void> => {
  const names = await caches.keys()

  await Promise.all(
    names
      .filter(name => isOurCache(name) && name !== cacheNameOf(version))
      .map(name => caches.delete(name)),
  )
}

// FETCH

// How long a page load may wait for the network to begin answering
// before the kept page is used instead. A phone on one bar of signal is
// worse off than one with none: its request neither fails nor answers.
// Three seconds is long enough for a slow connection that is working and
// short enough that someone opening the tuner does not give up.
/** Milliseconds a page load waits for the network before the kept page is used. */
export const NETWORK_WAIT_MS = 3000

// A kept page, as the answer to a page load. It is copied into a new
// `Response` and not handed over as it came from the cache, for two
// reasons:
//   - the status. The not-found page was fetched from its own address,
//     where the host answers 200. For an address the site does not have,
//     the honest status is 404, as the host itself would send.
//   - the address. A response from the cache remembers the address it
//     was fetched from, and a new one has none, so the page keeps the
//     address that was asked for: `/how-to/?x=1` stays that, and is not
//     turned into `/how-to`.
// The body and the headers are passed on as they are. The headers matter:
// one of them is the Content Security Policy the host sent with the
// page, which therefore still applies offline.
const asPage = (kept: Response, status: 200 | 404): Response =>
  new Response(kept.body, {
    status,
    statusText: status === 404 ? 'Not Found' : 'OK',
    headers: kept.headers,
  })

// A page load: the network first.
//
// The request is passed to the network as the browser made it, and a
// timer is started beside it. `Promise.race` settles with whichever is
// first. Both sides are turned into "an answer, or `undefined` for no
// answer": a request that fails gives `undefined` through its `catch`,
// and the timer gives `undefined` when it runs out.
//
//   - The network answered in time, with anything: that answer is used
//     as it is, whatever its status. It is not written into the cache.
//   - No answer (the request failed, or the timer ran out): the kept
//     page, if there is one.
//   - No answer and nothing kept: the network's own outcome, however
//     long it takes. That is what the visitor would have had with no
//     worker.
//
// The timer covers only the wait for the answer to begin. Once `fetch`
// has settled, the page's bytes arrive at the network's own pace.
//
// NOTE: when the timer wins, the request is not cancelled. It may still
// finish later, and its answer is then thrown away. Cancelling would
// need the request to be made again with an abort signal attached, and a
// page load remade that way is no longer quite the browser's own
// request. A late page is at most a few kilobytes.
const answerPage = async (
  address: string,
  status: 200 | 404,
  request: Request,
  version: string,
  browser: Browser,
): Promise<Response> => {
  const network = browser.fetch(request)
  const inTime = await Promise.race([
    network.catch(() => undefined),
    browser.wait(NETWORK_WAIT_MS).then(() => undefined),
  ])

  if (inTime !== undefined) {
    return inTime
  }

  const kept = await keptCopy(browser.caches, version, address)

  return kept === undefined ? network : asPage(kept, status)
}

// A kept file: the copy on the device, and the network only if the copy
// is gone.
const answerFile = async (
  address: string,
  request: Request,
  version: string,
  browser: Browser,
): Promise<Response> =>
  (await keptCopy(browser.caches, version, address)) ?? browser.fetch(request)

// Carries out a decision. The worker passes the promise this returns to
// `event.respondWith`. If it rejects, the page sees a failed request,
// exactly as it would with no connection and no worker.
//
// `Exclude` takes one member out of a union: this function is only for
// the two decisions that answer. The worker never calls it for
// `LeaveAlone`, and the type makes that a compile error.
/** Answers a request the way `decide` said to. */
export const answer = (
  decision: Exclude<Decision, { _tag: 'LeaveAlone' }>,
  request: Request,
  version: string,
  browser: Browser,
): Promise<Response> =>
  decision._tag === 'KeptFirst'
    ? answerFile(decision.address, request, version, browser)
    : answerPage(decision.address, decision.status, request, version, browser)

// THE WAY OUT

// What the retiring worker does when it takes over (retire.ts): delete
// every cache of ours, then remove the worker's registration, so that
// the browser has nothing of the worker left. `registration` is the
// worker's own (`self.registration`).
//
// `finally` runs whether or not the deleting worked. The registration
// goes either way: a worker that is gone answers nothing, and a cache
// with no worker to read it is only disk space.
/** Deletes every cache of ours and unregisters the worker. */
export const retire = async (
  caches: CacheShelf,
  registration: Readonly<{ unregister: () => Promise<boolean> }>,
): Promise<void> => {
  try {
    const names = await caches.keys()

    await Promise.all(names.filter(isOurCache).map(name => caches.delete(name)))
  } finally {
    await registration.unregister()
  }
}
