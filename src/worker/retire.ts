// retire.ts: the service worker that removes the service worker.
//
// What this file is. The way out. A service worker cannot be taken back
// by deleting its file: a browser that has one keeps it, and when it
// looks for a newer one and finds the file gone, it carries on with the
// one it has (web.dev, "The service worker lifecycle"). The only thing a
// browser will replace a worker with is another worker at the same
// address. This is that other worker. It does nothing but undo:
//
//   install   take over at once, without waiting for tabs to close
//   activate  delete every cache of ours, then unregister
//
// and it has no `fetch` listener at all. A worker without one answers no
// requests: every request goes to the network as if no worker were there
// (Chrome for Developers, "Removing buggy service workers", which
// recommends keeping exactly this file to hand).
//
// How it is used. It is not served unless the site is retiring its
// worker. `OFFLINE_MODE` in src/offline.ts is the switch: set to
// 'Retiring', the build step (scripts/offline.ts) writes this file to
// `/sw.js` in place of the real worker, and the page stops registering
// anything. A browser that holds the real worker finds different bytes
// at the same address on its next visit, installs this, and is left with
// no worker and no caches. A browser that never had the worker never
// asks for this file. The steps are in AGENTS.md, "Offline".
//
// It was written, and tried in a browser against a page controlled by
// the real worker, before the real worker was first shipped (FINDINGS.md,
// "The way out was built first").
//
// NOTE: keep this file as small as it is. It is the one that has to work
// when something else has gone wrong, so it imports one function and
// uses nothing the build writes in: no list, no version.
import { retire } from './work'

// See sw.ts for what this line does.
declare const self: ServiceWorkerGlobalScope

// Take over as soon as installed. There is nothing to fetch first, so
// the install cannot fail. Without `skipWaiting` this worker would wait
// for every tab under the old worker to close, and the old worker is the
// one being got rid of.
self.addEventListener('install', () => {
  void self.skipWaiting()
})

// In charge now, in place of the old worker. `retire` (work.ts) deletes
// the caches and unregisters. Pages that are open stay open: with no
// `fetch` listener their requests simply go to the network. The browser
// finishes removing the registration when those pages are gone, and the
// next visit starts with no worker.
self.addEventListener('activate', event => {
  event.waitUntil(retire(self.caches, self.registration))
})
