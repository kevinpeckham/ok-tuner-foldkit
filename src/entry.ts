// entry.ts: the browser's entry module. (Effect UI spike port.)
//
// An entry module defines no components and provides platform Layers only:
// here, the browser Router. `BrowserHost.mount` returns a Layer, and the tree
// stays mounted while that Layer is built: `Layer.launch` builds it and never
// lets go. This takes the place of `Runtime.makeApplication` and
// `Runtime.hydrate`.
//
// Sentry starts first, as before: an import with a side effect.
import './instrument'
import { Effect, Layer, Option } from 'effect'
import { MessageLog, Router } from 'effect/ui'
import {
  BrowserHost,
  BrowserRouter,
  type Html,
  HtmlHydrate,
} from 'effect/ui/html'

import { startAnalytics, startSpeedInsights } from './analytics'
import * as Crash from './crash'
import { App } from './main'
import { startOffline } from './offline'
import { BrowserPlatform } from './platform'
import { AppRoute, addressTheRouterKeeps } from './route'
import { reportCrash } from './sentry'
import './styles.css'

// The address, before anything reads it. The Router rewrites an address
// with a trailing slash, and drops its query string as it does. This makes
// the same change first and keeps the query string and the fragment, so the
// Router finds nothing to rewrite: see `addressTheRouterKeeps` in
// src/route.ts. It comes before the visit counter starts, so the counter
// and the Router read the same address. `replaceState` changes the address
// bar and nothing else: no page load, no new entry for Back.
Option.match(addressTheRouterKeeps(window.location), {
  onNone: () => undefined,
  onSome: address =>
    window.history.replaceState(window.history.state, '', address),
})

startAnalytics(window.location.hostname)
startSpeedInsights(window.location.hostname)

const container = document.getElementById('root')

// The state the server put in the page beside the HTML it drew:
// `<script type="application/json" id="state">`. It is data, not a script,
// so the Content Security Policy's `script-src 'self'` has nothing to say
// about it.
const stateElement = document.getElementById('state')

if (container !== null) {
  const options = {
    // The root's fallback is the crash screen, for a failure of the root
    // itself. (A failed tuner is the root's business: see `FailedTuner` in
    // src/main.ts.) It draws and does not report: every failure, the root's
    // included, is reported by the log below.
    fallback: (_failure: unknown, h: Html.H<never>) => {
      Crash.keepTitle(Crash.CRASH_TITLE)
      return Crash.view(h)
    },
  }

  // A prerendered page is hydrated: each instance adopts the server's Model
  // and DOM nodes. A page with no state (there is none today) is mounted,
  // into an emptied container: `mount` adds to what a container holds, so
  // mounting over a prerendered page would draw the page twice.
  const Mounted =
    stateElement === null
      ? Layer.suspend(() => {
          container.replaceChildren()
          return BrowserHost.mount(
            App,
            Router.props(AppRoute),
            container,
            options,
          )
        })
      : HtmlHydrate.hydrate(
          App,
          Router.props(AppRoute),
          container,
          JSON.parse(stateElement.textContent ?? '{}'),
          options,
        )

  // The log that reports crashes: see the comment where it is provided,
  // below.
  const ReportingLog = Layer.sync(MessageLog.MessageLog, () =>
    Crash.reportingLog(reportCrash),
  )

  // In development the devtools want the same log (vite.config.ts, the
  // devtools plugin). `MessageLog` is one service, and one service has one
  // provider: with only the line above, the devtools' inspector would stay
  // empty, because the plugin leaves alone a root that brings a log of its
  // own. `MessageLog.fanout` is the framework's answer: it builds each
  // Layer it is given and provides one log that passes every entry to all
  // of them.
  //
  // `import.meta.env.DEV` is a constant Vite writes into the code: `true`
  // under `vite dev`, `false` in a build. In a build the first branch can
  // never run, so the bundler drops it, and the `import(...)` inside it with
  // it: none of the devtools reaches a visitor. `await import(...)` is the
  // dynamic form of `import`, which is what lets it sit inside a branch.
  const Log = import.meta.env.DEV
    ? MessageLog.fanout([
        ReportingLog,
        (await import('@effect/ui-devtools')).DevTools.layer(),
      ])
    : ReportingLog

  const Main = Mounted.pipe(
    Layer.provide(
      // The app moves focus to the new page's heading itself, as it always
      // has, so the Router's own focus reset and its spoken page title are
      // switched off.
      //
      // It still scrolls: to the top on a new page, and back to where the
      // reader was on Back. For that it keeps each page's scroll position
      // in the tab's session storage, which the Privacy page says
      // (src/page/privacy.ts).
      //
      // `restore: false` stops the Router's other kind of memory. By
      // default it also saves every component's Model into the history
      // entry when a page is left, and starts the components from that copy
      // on Back, Forward and a reload. Nothing in this app is worth bringing
      // back that way, and two things would be wrong if it were: a tuner
      // restored as listening would open the microphone with no press of
      // On / Off, and a page restored as "the tuner has failed" would say
      // so over a tuner that works.
      BrowserRouter.layer({
        routes: AppRoute,
        focus: false,
        announce: false,
        restore: false,
      }),
    ),
    // The store for the preferences and the microphone.
    Layer.provide(BrowserPlatform),
    // Crash reports. The runtime writes every mount, every `update` and
    // every failure to the `MessageLog` service, which by default is a log
    // that is switched off. This one remembers each mounted component's
    // Model and the Messages a failure could be traced to, and calls
    // `reportCrash` when a component fails: see `reportingLog` in
    // src/crash.ts. `Layer.sync` makes the log when the Layer is built, so
    // its memory belongs to this one mount.
    Layer.provide(Log),
  )

  Effect.runFork(Layer.launch(Main))
}

// The service worker: on a built site only.
startOffline(import.meta.env.PROD)
