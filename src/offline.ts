// offline.ts: the page's side of working without a connection.
//
// What this file is. The tuner needs no network once it is loaded: the
// microphone and the pitch detection are in the browser. What does need
// the network is loading the page, its script and its stylesheet. A
// service worker (src/worker/) keeps those on the device, so that the
// site opens with no connection after it has been opened once with one.
// This file is the page's whole part in that: it asks the browser to
// register the worker. Everything after that happens in the worker, which
// the browser runs by itself.
//
// It is plain code, not a Command, a Subscription or anything else of the
// Effect UI app's, for the reason src/analytics.ts gives for itself: this
// is not part of what the app does. Nothing in the Model depends on it
// and nothing on the page shows it. The app does not know whether it is
// being served from the network or from the device, and has no need to.
// src/entry.ts calls `startOffline` once, after the app has started.
//
// The one setting. `OFFLINE_MODE` below is also the switch for the way
// out: see its comment, and AGENTS.md, "Offline".
//
// Read next: src/worker/kept.ts, which introduces the worker.
// Background: docs/superpowers/specs/2026-11-26-offline-design.md.
import { WORKER_PATH } from './worker/kept'

// The two things the site can be doing about its worker.
//   Keeping   the normal state. The build writes the real worker
//             (src/worker/sw.ts) to `/sw.js`, and every page registers it.
//   Retiring  the way out. The build writes the retiring worker
//             (src/worker/retire.ts) to the same address, and no page
//             registers anything. A browser that holds the real worker
//             finds the other one there on its next visit, and is left
//             with no worker and no kept files.
/** What the site does about its service worker. */
export type OfflineMode = 'Keeping' | 'Retiring'

// THE SWITCH. Change this one word to 'Retiring', and deploy, to remove
// the service worker from every visitor's browser. Two places read it:
// `startOffline` below, and the build step (scripts/offline.ts), which
// chooses which worker to write.
//
// Retire the worker if it is ever found to be serving something wrong
// and the fix is not obvious: a site with no worker is the site as it
// was before 0.16.0, which worked. AGENTS.md, "Offline", has the steps,
// and what else to change with it (a test, the Privacy page, a tip).
//
// The annotation is needed. Without it TypeScript would give the constant
// the type 'Keeping', and every comparison with 'Retiring' would be an
// error for being always false.
/** Whether the worker is being kept or retired. */
export const OFFLINE_MODE: OfflineMode = 'Keeping'

// Asks the browser to register the worker. `register` fetches the file,
// and if the browser has no worker for this site, or has one whose file
// differs by a single byte, installs it in the background. If it has the
// same one already, the call does nothing. So this runs on every page
// load without harm.
//
//   scope           which pages the worker may control. '/' is the whole
//                   site, and is also the default for a worker whose file
//                   is at the top level. It is written out because the
//                   site depends on it.
//   updateViaCache  'none' tells the browser never to take the worker's
//                   file, or anything it imports, from the HTTP cache
//                   when it looks for a newer one. Browsers already
//                   ignore the cache for the file itself. This says so,
//                   whatever a header says.
//
// `register` returns a promise, which rejects if the browser refuses: a
// setting that blocks site storage, a private window in some browsers, a
// worker file that failed to load. `catch` swallows that, and the `try`
// swallows a `register` that throws outright. Nothing is shown and
// nothing is reported: the site works the same without its worker, only
// not offline, and a refusal is the visitor's own browser's business.
// (Blocked site storage is treated the same way: AGENTS.md, "Error
// reporting".)
const register = (
  serviceWorker: Pick<ServiceWorkerContainer, 'register'>,
): void => {
  try {
    serviceWorker
      .register(WORKER_PATH, { scope: '/', updateViaCache: 'none' })
      .catch(() => {
        // Nothing to do: the site works the same without its worker.
      })
  } catch {
    // The same.
  }
}

// Registers the worker once the page has loaded, if this is a place for
// one. It is not when:
//
//   - the site is not built. `isBuiltSite` is false on the dev server. A
//     worker there would answer page loads with files kept from some
//     earlier build, and get in the way of hot reload.
//   - the worker is being retired (`mode`).
//   - the browser has no service workers. `navigator.serviceWorker` is
//     missing in an old browser, on a page not served over HTTPS (or
//     `localhost`), and in some private windows.
//
// "Once the page has loaded" is for a first visit. The worker's install
// downloads every page of the site, and that should not compete with the
// page the visitor is waiting for. `load` fires when the page and
// everything it names have arrived. This function is called from a
// module script, which normally runs before that, so it waits for the
// event. If the page has already loaded (`readyState` is 'complete') the
// event will not come again, and it registers at once.
//
// `mode` has a default so that the caller passes nothing and the tests
// can pass either value.
//
// Why `isBuiltSite` is an argument. Its value is `import.meta.env.PROD`,
// which Vite replaces with `true` in a build and `false` on the dev
// server. Taking it as an argument keeps this file free of anything only
// Vite understands, and lets a test say which it is.
/** Registers the service worker, on a built site, in a browser that has them. Never throws. */
export const startOffline = (
  isBuiltSite: boolean,
  mode: OfflineMode = OFFLINE_MODE,
): void => {
  if (!isBuiltSite || mode === 'Retiring' || !('serviceWorker' in navigator)) {
    return
  }

  const { serviceWorker } = navigator

  if (document.readyState === 'complete') {
    register(serviceWorker)
  } else {
    window.addEventListener('load', () => register(serviceWorker), {
      once: true,
    })
  }
}
