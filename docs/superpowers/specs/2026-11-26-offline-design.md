# The tuner works offline: design

Agreed by Kevin on 2026-11-30 as the change to follow "Add to Home Screen", and briefed on 2026-12-01 with the main decisions made (marked "given" below). Written and built on 2026-12-01. Version 0.16.0.

## Intent

A tuner is used in rehearsal rooms and basements. Since 0.15.0 the site can be a tile on a phone's home screen, and a tile that needs a connection to open is a poor tile: without one it shows the browser's own error page. The tuner itself needs no network once it is loaded: the microphone and the pitch detection are local. Keep the site's own pages and files on the device, so that it opens with no connection after it has been opened once with one.

This is the change that adds a service worker, and a broken service worker is the one kind of web bug that can strand visitors on a bad version after the site has been fixed. So the design is conservative, and the way out is built and tested before the way in is shipped.

## Goals

- After one visit with a connection, every page of the site opens without one, and the tuner works there (given).
- A page and its script always come from the same build (given).
- With a connection, a visitor gets the newest pages exactly as they do today: page loads go to the network first (given).
- A phone on one bar of signal is not left waiting: a page that has not started to arrive after about three seconds is answered from the device (given).
- Nothing that is measured or reported is touched: analytics, Speed Insights and Sentry go to the network as before and are never kept (given).
- The worker is hand-written, small and commented for teaching. No Workbox, no library (given).
- The list of kept files is made by the build (given).
- A worker that can be retired: a second worker that removes the first, switched to by one setting, and proven in a browser before the pull request is opened (given).
- The Privacy page says what is now kept on the device, in the same commit (given).

## Not goals

- Background sync, push, keeping analytics for later sending, an update prompt, keeping the link-preview picture (given).
- Anything on the tuner's face: no "offline ready" badge, no notice of a new version (given).
- Knowing in the Model whether the device is offline. Nothing the app draws depends on it.
- Asking the browser for persistent storage (`navigator.storage.persist()`). What is kept can be fetched again.

## What the sources say

Fetched on 2026-12-01 with curl into a scratch folder: MDN's pages from its source repository (`github.com/mdn/content`), web.dev and Chrome for Developers as HTML, and the Service Workers specification (W3C, `w3.org/TR/service-workers/`) where MDN is silent. Each claim names where it comes from.

### Life of a worker

- **Where it may run.** "Service workers are only available in secure contexts: this means that their document is served over HTTPS, although browsers also treat `http://localhost` as a secure context" (MDN, "Service Worker API"). Registration can also fail when "browser-specific settings are enabled, such as blocking all cookies, private browsing mode" (MDN, "Using Service Workers"). So the page must expect `navigator.serviceWorker` to be missing and `register()` to reject.
- **Scope.** "The default `scope` for a service worker registration is the directory where the service worker script is located" (MDN, `ServiceWorkerContainer.register()`). A worker at `/sw.js` therefore covers the whole site with no `Service-Worker-Allowed` header, which exists only "to broaden the path restriction" (MDN, `Service-Worker-Allowed`).
- **Install.** "If the promise passed to `waitUntil()` rejects, the install is considered a failure, and the installing service worker is discarded. This is primarily used to ensure that a service worker is not considered installed until all of the core caches it depends on are successfully populated" (MDN, `ExtendableEvent.waitUntil()`).
- **A failed update leaves the old worker.** "If your new worker has a non-ok status code (for example, 404), fails to parse, throws an error during execution, or rejects during install, the new worker is thrown away, but the current one remains active" (web.dev, "The service worker lifecycle").
- **`Cache.addAll()` is all or nothing.** It rejects with a `TypeError` when "the Response status is not in the 200 range" (MDN, `Cache.addAll()`). The specification has it wait for every response before it writes any ("Let p be the result of getting a promise to wait for all of responsePromises"), reject if any response "is not an ok status or is 206", and write them as one batch: "When an exception is thrown, the implementation does undo (roll back) any changes made to the cache storage during the batch operation job" (Service Workers, 5.4.4 and "Batch Cache Operations").
- **When a browser looks for a new worker.** "An update is triggered if any of the following happens: a navigation to an in-scope page ..." and "Your service worker is considered updated if it's byte-different to the one the browser already has" (web.dev, same article). `ServiceWorkerRegistration.update()` on MDN says the same: "if the new worker is not byte-by-byte identical to the current worker, it installs the new worker".
- **The worker's file and the HTTP cache.** "Most browsers, including Chrome 68 and later, default to ignoring caching headers when checking for updates of the registered service worker script" (web.dev). The registration option `updateViaCache` says which: `imports`, the default, "the HTTP cache is not consulted for updates to the service worker script"; `none`, "the HTTP cache is never consulted" (MDN, `ServiceWorkerRegistration.updateViaCache`).
- **Taking over at once.** `skipWaiting()` "forces the waiting service worker to become the active service worker" (MDN). `clients.claim()` "allows an active service worker to set itself as the controller for all clients within its scope" (MDN). The caution with both: "`skipWaiting()` means that your new service worker is likely controlling pages that were loaded with an older version ... If this might break things, don't use `skipWaiting()`" (web.dev). "Updates" below argues that it does not break things here.
- **`activate`** is where old caches are deleted: `waitUntil()` there "gives the service worker time to update database schemas and delete outdated caches" (MDN, `waitUntil()`), and MDN's example for the event is exactly `caches.keys()` then `caches.delete()`.

### Answering requests

- **A request the worker does not answer is the browser's.** "If `respondWith()` is not called in the handler, then the user agent automatically makes the original network request" (MDN, `fetch` event).
- **A page load is told apart by its mode:** `navigate`, "a mode for supporting navigation ... created only while navigating between documents" (MDN, `Request.mode`).
- **A kept copy is found by address,** and `Cache.match()` takes `ignoreVary`, which finds it whatever headers the server said the answer varies by (MDN, `Cache.match()`).
- **Network first, with a limit:** "use a network first strategy with a timeout to prioritize updated content, but only if the response appears within a threshold you set" (web.dev, "Learn PWA: Serving").
- **A worker's own fetches do not come back to it.** For `addAll()` the specification sets the request's "service-workers mode to none" when it is made from a worker.

### Getting rid of one

- **The no-op worker.** "All it usually takes to deal with a buggy service worker is to deploy a basic no-op service worker that installs and activates immediately without a fetch event handler ... be certain that the service worker URL remains unchanged! ... When a service worker doesn't handle requests, those requests pass through to the browser as if no service worker was present ... it's a good idea to keep a no-op service worker on hand that can be swapped in if needed" (Chrome for Developers, "Removing buggy service workers").
- **Unregistering.** `ServiceWorkerRegistration.unregister()`: "The service worker will finish any ongoing operations before it is unregistered" (MDN).
- **Deleting the file does not do it.** A 404 for the worker's address is one of the failures after which "the current one remains active" (web.dev, quoted above).

### Policy, storage, timing

- **Content Security Policy.** `worker-src` "specifies valid sources for Worker, SharedWorker, or ServiceWorker scripts", and when it is absent "the user agent will first look for the `child-src` directive, then the `script-src` directive, then finally for the `default-src` directive" (MDN, `worker-src`). Ours has `script-src 'self'`. Inside the worker, the page's policy does not apply: "to specify a content security policy for the worker, set a `Content-Security-Policy` response header for the request which requested the worker script itself" (MDN, `Content-Security-Policy`, "CSP in workers"). `vercel.json` sends the policy with every address, the worker's included, so the worker's `fetch()` is under `connect-src 'self' ...` (MDN, `connect-src`, lists `fetch()`).
- **What the browser may clear.** Data is "best-effort by default", and "when an origin's data is evicted by the browser, all of its data, not parts of it, is deleted at the same time". Safari alone clears it ahead of need: "if an origin has no user interaction, such as click or tap, in the last seven days of browser use, its data created from script will be deleted" (MDN, "Storage quotas and eviction criteria"). A home-screen app is exempt in practice: "Web applications added to the home screen are not part of Safari and thus have their own counter of days of use ... We do not expect the first-party in such a web application to have its website data deleted" (WebKit blog, "Full Third-Party Cookie Blocking and More", 2020).
- **When to register.** "Delaying service worker registration until after the load event" keeps a first visit's own downloads from competing with the worker's (web.dev, "Service worker registration").

### This project's own facts

- **A page names its script by a hash of the script's contents,** so a page can only ever load the script it was built with (`FINDINGS.md`, "Three things rename the script on a deploy that did not change it"). Foldkit's documentation says the same of a cache: "A page cached whole usually references its original content-hashed bundle. Old HTML then loads old JavaScript, the ids match, and Foldkit does not refuse it. If the old assets have been deleted, the client script returns 404 and nothing boots" (`repos/foldkit/packages/website/src/page/core/serverRendering.md`, "Stale HTML and caches"). The danger it names is "service workers that retain an application shell" serving stale HTML with current JavaScript.
- **The app is one script and one stylesheet.** A build writes exactly two files under `assets/`. A page that is running asks for nothing more.
- **What Vercel sends today** (read from the live site with curl on 2026-12-01): every static file, the pages included, `Cache-Control: public, max-age=0, must-revalidate`; `/how-to` and `/how-to/` both 200, with no redirect; `/404.html` 200; an unknown address 404 with the same file; `/index.html` 308 to `/`.

## Approaches

### 1. How the worker is written

- **A. One plain JavaScript file, served as written.** Nothing to build. But the request rules could not be imported by a test (a classic worker script has no `export`), the file would be outside typecheck and lint like `vite.config.ts`, and its comments would be served to every visitor.
- **B. TypeScript under `src/worker/`, put together by the post-build step. Chosen.** The rules are ordinary modules with tests. Two small entry files do the wiring. The step bundles one of them into a single classic script with Bun's bundler, which the build already runs under, unminified so that the served file can still be read. The cost is one more thing the build does, and that the served file is not the file in the repository.
- **C. A second Vite build for the worker.** A third pass through Vite and a second configuration, for one small file.

### 2. Which files are kept

- **A. A list typed by hand.** Ruled out (given): the script's name changes with every build.
- **B. Walk the output and keep everything but a short list of names. Chosen.** `og-image.png`, `robots.txt` and `sitemap.xml` are for other sites and crawlers, and the worker never keeps itself. A new file in `public/` is kept unless it is added to that list.
- **C. Keep only what the pages name.** Exact, but then nothing checks the list: it is right by construction, and wrong whenever the parsing is. The parsing is used the other way: as the check on B.

### 3. One set from one build

`addAll()` fetches the set together, but "together" is still several requests, and a deploy can land between two of them: the new build's pages beside the old build's script. The page would then open offline and never start.

- **A. Trust the timing.** The window is under a second per visitor per deploy.
- **B. Check a hash of every file against the build's.** Exact. But it refuses any answer the host has touched, and Vercel adds its toolbar to a preview's pages.
- **C. Check the one pairing that matters. Chosen.** After fetching, every kept page must name every kept file under `/assets/`. If one does not, the install fails, the old worker stays, and the next visit finds the next worker.

### 4. Where a page load goes

Given: the network first. Cache first would be faster on a repeat visit and is how a stale page gets stuck: Foldkit's own warning above. Network first means a visitor with a connection sees exactly what they would without a worker.

### 5. The limit on waiting

- **A. Abort the request after three seconds** (`AbortSignal`). Passing a signal means making a new request from the browser's navigation request, which changes its mode, and an abort after the answer has begun would cut the page off part-way.
- **B. A race. Chosen.** The request is passed on untouched, beside a three-second timer. If the timer wins, the kept page is used and the late answer is thrown away. The wait covers only the time until the answer starts.

### 6. What switches to the retiring worker

- **A. A variable in the build's environment.** Nothing to commit, but it is a setting in Vercel that only Kevin can change, and nothing under `src` reads the environment.
- **B. A constant in the source. Chosen.** `OFFLINE_MODE` in `src/offline.ts`: `'Keeping'` or `'Retiring'`. The build step reads it to choose the worker, and the page reads it to decide whether to register. It is changed by pull request, like anything else.

## Design

### The files

| File                   | What it is                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/offline.ts`       | The page's side: the worker's address, the one setting, and `startOffline`, which registers the worker.                                          |
| `src/worker/kept.ts`   | What is kept: which built files, at which addresses, under which cache name, and the check that the pages' references are all in the list. Pure. |
| `src/worker/decide.ts` | The request rules: a pure function from a description of a request to a decision.                                                                |
| `src/worker/work.ts`   | What the worker does, as functions that are handed the browser's objects: fill the cache, drop older caches, answer a request, retire.           |
| `src/worker/sw.ts`     | The worker: three event listeners that call the above.                                                                                           |
| `src/worker/retire.ts` | The retiring worker: two listeners, and no `fetch` listener.                                                                                     |
| `scripts/offline.ts`   | The post-build step: lists `dist/client`, checks it, works out the version, and writes `dist/client/sw.js`.                                      |

The three modules in the middle import nothing, not even Effect: they are bundled into the worker, which is a second program and should be small. `sw.ts` and `retire.ts` need the types of a worker's global scope, which the app's TypeScript settings do not load, so they have a `tsconfig.json` of their own and `bun run typecheck` runs both.

### What is kept

From `dist/client`, after the build has moved `404.html`:

- every `index.html`, as a page, at its folder's address (`/`, `/how-to`, `/built-with`, `/privacy`);
- `404.html`, as the not-found page;
- everything else (the two files under `assets/`, the icons, the manifest), except `og-image.png`, `robots.txt`, `sitemap.xml`, the worker itself, any source map, and anything under `_vercel/`.

The step then reads every kept page and the manifest, collects every same-site address they name (`href`, `src`, the manifest's icons and start address), and fails the build if one is not in the list. A unit test does the same over the real pages, drawn by `renderDocument`, and the real contents of `public/`.

The version is the first 16 hex digits of a SHA-256 over each kept file's address and contents and over the worker's own code. So a build that changed nothing ships a byte-identical worker, and a change to any kept file, or to the worker, ships a new one under a new cache name. The cache is named `ok-tuner-<version>`. The prefix never changes: it is how the worker, and the retiring worker, know which caches are ours.

### Install

`keep` opens the build's cache and calls `addAll` with every kept address. The hashed files are asked for in the ordinary way, so a first visit takes the script and stylesheet it has just downloaded from the browser's HTTP cache. Everything else is asked for with `cache: 'no-cache'`, which makes the browser check with the server whatever the headers say. Then the pairing check (approach 3). The promise goes to `waitUntil`.

**How "the previous worker and cache stay" is guaranteed.** Three facts together: `addAll` rejects if any file is missing and then writes nothing (the specification, above); a rejected install discards the new worker and leaves the old one active (MDN, web.dev); and old caches are deleted only in `activate`, which a worker that failed to install never reaches. A worker only ever reads the cache named for its own version, so a half-made cache from a failed install is never read.

### Requests

`decide(request, kept, origin)` returns one of three decisions. In order:

1. Not a `GET`: left alone.
2. Another origin (Sentry): left alone.
3. Under `/_vercel/`: left alone.
4. One of the kept files: the kept copy, or the network if it is somehow gone.
5. A page load whose address does not name a file (no dot in its last part): the network first. The kept page for it is found the way the app's router finds it, with the empty parts of the path dropped and any query string ignored. An address that is no page gets the kept not-found page, with status 404.
6. Anything else: left alone. That covers `robots.txt`, `sitemap.xml`, `og-image.png`, a script from an older build, and an address such as `/index.html`, which Vercel redirects.

"Left alone" means `respondWith` is not called, so the browser does what it would do with no worker, and offline that is a quiet failure.

A network answer is used as it is, whatever its status, and is never written to the cache: the kept set stays whole, one build's files. The kept copy is used only when the network gives no answer (the request fails) or none within three seconds.

### Updates

A deploy changes the script's name, so it changes the list, so it changes the worker. On the next visit with a connection the page comes from the network, new, and the browser fetches the new worker in the background. It installs (the whole new set, or nothing), calls `skipWaiting`, and in `activate` deletes every `ok-tuner-` cache but its own and calls `clients.claim`.

**Why taking over at once is safe here.** The usual danger is a page from the old build asking the new worker for one of its own files. Go through what an open page from build A can ask for after B has taken over and A's cache is gone:

- Its script and stylesheet: already loaded. The app is one script, with no part loaded later.
- A link inside the app: no request at all. The runtime changes the address itself.
- The icons and the manifest: fixed names, kept by B too.
- Analytics and Sentry: left alone by every version.
- A full page load (a reload, a typed address): the network first, so B's page, which names B's script. Offline: B's kept page and B's kept script.

Nothing A needs was only in A's cache. And no rule ever answers a request for one address with another address's contents except a page load, which always gets a whole page.

If the app is ever split into several scripts, this argument has to be made again: an old page could then ask for a part that only its own cache held.

### The way out

`src/worker/retire.ts` is a worker that calls `skipWaiting` on install and, on `activate`, deletes every `ok-tuner-` cache and unregisters itself. It has no `fetch` listener. To use it, set `OFFLINE_MODE` to `'Retiring'` and deploy: the build then writes the retiring worker to `/sw.js`, and the page no longer registers anything. A browser that holds the real worker finds a different file at the same address on its next visit and installs it. A browser that holds none never asks for it.

### Registration

`startOffline(isBuiltSite)` in `src/offline.ts`, called from `src/entry.ts` after `Runtime.hydrate`. It does nothing unless: the site is built, the mode is `'Keeping'`, and `navigator.serviceWorker` exists. It registers once the page has loaded, with `updateViaCache: 'none'`. It never throws, and a rejected registration is swallowed: the site works the same without it.

**`import.meta.env.PROD` and the rule that nothing under `src` reads the environment.** The rule is in `AGENTS.md` as "Nothing under `src` imports `varlock/env`. Doing so changes what tests and `SKIP_VARLOCK` builds need". `import.meta.env.PROD` is not that: Vite replaces it with `true` or `false` while it builds, it is no secret and no setting of ours, and it needs nothing from Varlock, so tests and `SKIP_VARLOCK` builds need nothing new. It is passed in as an argument from `src/entry.ts`, the one file that starts things, so `src/offline.ts` itself reads nothing and can be tested with either value. `import.meta.hot`, which Foldkit uses for the same question, was the alternative: it says "hot reload is on", which is nearly the same thing and not what is meant.

### Headers

No change to `vercel.json`. The worker is at the top level, so no rule gives it a `Cache-Control` and it gets Vercel's default, `public, max-age=0, must-revalidate`. A test holds that it is not under `/assets/`. `script-src 'self'` covers loading it and `connect-src 'self'` covers its fetches.

### Words

- Privacy, "What is Saved on Your Device", a second paragraph: the site's own pages and files are kept so that the tuner opens without a connection, nothing about the visitor is in them, and clearing the site's data removes them.
- How-to, a tip: the tuner works without a connection once it has been opened with one.

## Calls made for Kevin

1. **Any answer from the network is used, a server error included.** Only no answer falls back to the kept page. Cost if wrong: during an outage at the host a visitor sees its error page though a kept copy was there.
2. **An address that names a file is never treated as a page.** `/index.html` offline is the browser's error page, not ours. Cost: none seen, since nothing links to such an address.
3. **The kept not-found page is served with status 404.** Cost: none.
4. **The pairing check.** Cost if wrong: an install fails that would have been fine, and offline use waits for the next deploy. It fails safe.
5. **The worker registers on every built site,** previews and `localhost` included, not only the live hostnames. Cost: a preview's files are kept in a reviewer's browser.
6. **Retiring is a setting in the source, not in Vercel.** Cost: retiring takes a commit and a deploy, a few minutes more than a switch in a dashboard.
7. **The worker file is bundled, not served as written.** Cost: the build depends on Bun's bundler, whose version on Vercel is not ours to choose.
8. **The how-to tip warns that a browser may clear what it keeps.** Safari does, for a site that is only a tab. Cost: a sentence of caution on a page of tips.

## Left to the builder

The exact words on the two pages, the shape of the decision type, and how much of the worker can be tested without a browser.

## Checking it

Unit tests for the rules, the list, the worker's functions with stand-ins for the browser's objects, and the registration. Then headless Chrome against builds served with the site's headers: a first visit, offline after it, an update from one real build to another, an install that fails, a slow network, the way out, and the regression scripts. The script is `offline.ts` in the session's smoke folder.

## Changes during the build

- **The worker's reading of an address became the router's.** The design said "one trailing slash ignored". A test that runs a list of addresses through the worker's rule and the app's router found that the router drops every empty part of a path, so `/how-to//` is the how-to page to it. The worker now does the same.
- **A failed install deletes the cache it opened.** The design said a half-made cache is never read, which is true, and left it lying. `caches.open` makes the cache before anything is fetched, so every failed install left one, empty. `keep` now deletes it and passes the failure on. No other worker can be reading that cache: its name holds a hash of the worker's own code.
- **The setting is pinned by a test.** `OFFLINE_MODE` is `'Keeping'` in `src/offline.test.ts`, so that it cannot be committed as `'Retiring'` by accident. Retiring the worker means changing that line too. Cost: one more line to change on the day.
- **`URL.canParse` was taken out of the first draft of `decide`.** iOS 16 does not have it, and a `fetch` listener that throws answers nothing.
- **The kept page is always given as a new `Response`,** not only the not-found page: for the status, and so that the page keeps the address that was asked for.
- **The bundle is an `iife`.** The first try used Bun's default format, which turned every top-level `const` into a global `var`.
- **The display mode could not be emulated** for the "installed app" check. Chrome accepts the feature over its protocol and ignores it. The check replaces `matchMedia`'s answer instead, and says so.
- **The reference check reports each missing file once.** Every page names the same stylesheet and script.
- **Checked on the live hostname as well,** pointed at the local server, because on `localhost` neither analytics nor Sentry starts: offline, Vercel's two scripts fail to load and nothing else happens.

## What was checked, and what was not

Checked in headless Chrome 150 against builds served on `localhost` with the site's headers (91 checks, all passing): every item under "Checking it", the way out included. The build step ran on Vercel's machine for the pull request's preview (Bun 1.4.4, "14 files kept" in the build log). Not checked: anything on a real phone, Safari and Firefox at all, and `/sw.js` as Vercel serves it, which a preview hides behind Vercel's sign-in. `FINDINGS.md`, "What is still untried on a real phone", has the list for a person.
