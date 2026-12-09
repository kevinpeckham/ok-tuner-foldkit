// entry.ts: the one file that starts something.
//
// Every page the build writes loads this module and no other (the script's
// tag is in `index.html`, and the build points it at the built file).
// Everything else under src is definitions. src/main.ts declares the root
// component, src/tuner.ts the tuner's logic and src/view.ts its view, but
// none of them runs anything. This file gives the root component to Effect
// UI's runtime, with the services that depend on where the app runs, and
// starts it.
//
// Keeping the start here is an Effect UI convention (EFFECT-UI.md, "Entry
// modules"): an entry module defines no components and provides platform
// Layers only. Here those are the browser's Router, the store for the
// preferences, the microphone and the log that reports crashes. What
// belongs to one component is provided by that component, with
// `Component.provide` (see LAYER in src/main.ts). Tests import the
// components freely. They never import this file, so they never start an
// app, and never start Sentry by accident.
//
// The runtime is the part of Effect UI that does things. Once started it
// owns the loop: it draws each component from its Model with its view, turns
// events in the page into Messages, calls `update` with each one, runs the
// Commands that `update` issues, and starts and stops the Subscriptions,
// the microphone among them. The app's own code is only ever called by it.
//
// How an app is started. There is no `run` function. `BrowserHost.mount`
// and `HtmlHydrate.hydrate` each return a Layer, and the component tree is
// mounted for as long as that Layer is built. A Layer is Effect's recipe
// for building something that may need other things and may have to be
// closed. So the app's needs are given to it the way any Layer's are, with
// `Layer.provide`, and `Layer.launch` at the foot of the file builds the
// whole and never lets go.
//
// Reading order: this file first, then src/main.ts, src/tuner.ts and
// src/view.ts. src/instrument.ts explains the first import.

// NOTE: this import must stay first. Imports are evaluated in order, and
// Sentry has to be listening before the rest of the app loads.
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
// The crash screen. Its file exports a function called `view`, like a page,
// so it is imported as a namespace: `Crash.view`.
import * as Crash from './crash'
import { App } from './main'
// Registers the service worker that lets the site open with no
// connection. Called last, at the foot of this file.
import { startOffline } from './offline'
import { BrowserPlatform } from './platform'
import { AppRoute, addressTheRouterKeeps } from './route'
import { reportCrash } from './sentry'
// The stylesheet. Vite sees this import in a build, compiles the file with
// the Tailwind plugin, writes it to a hashed file, and adds a link to it to
// every page. In a build nothing is imported into the script: the line is
// here only so that the build finds the stylesheet. In development Vite
// does load it through the script, so the page the dev server draws is
// unstyled until the script has run. The file itself explains the theme.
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

// Starts counting visits and measuring page speed, before the app itself
// starts. Both are plain code run once, not part of the Effect UI app: each
// function in src/analytics.ts adds one script tag on the live site and
// does nothing anywhere else. The hostname is passed in so that "where" can
// be tested without a browser's address. Neither call can throw, so
// neither can keep the app below from starting.
startAnalytics(window.location.hostname)
startSpeedInsights(window.location.hostname)

// The element the app is drawn into: `<div id="root">` in `index.html`. In
// a built page it already holds the page, drawn by the build.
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
    // src/main.ts.) It is given the failure and a builder that can send no
    // Message, and returns what to draw. It draws and does not report:
    // every failure, the root's included, is reported by the log below.
    fallback: (_failure: unknown, h: Html.H<never>) => {
      Crash.keepTitle(Crash.CRASH_TITLE)
      return Crash.view(h)
    },
  }

  // The app, as a Layer. Both calls take the root component, its props, the
  // container and the options.
  //
  // The props are `Router.props(AppRoute)`: an Effect that asks the Router
  // where the page is and gives `{ route }`. The runtime runs it once,
  // before the root's `init`, which is how the root starts on the right
  // page.
  //
  // A prerendered page is hydrated: each component starts from the Model
  // the server drew it from and keeps the elements that are already there,
  // attaching its event handlers. `init` is run again only to recover its
  // Commands, which the build never ran. A page with no state (there is
  // none today) is mounted, into an emptied container: `mount` adds to what
  // a container holds, so mounting over a prerendered page would draw the
  // page twice. `Layer.suspend` puts the emptying off until the Layer is
  // built. See FINDINGS.md, "Hydration repairs a page that does not match".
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
  //
  // NOTE: anything else that provides a `MessageLog` to the root without
  // going through `fanout` replaces the reporting log, and crash reports
  // stop with nothing to say so (FINDINGS.md, "One `MessageLog`, shared
  // with the devtools").
  const Log = import.meta.env.DEV
    ? MessageLog.fanout([
        ReportingLog,
        (await import('@effect/ui-devtools')).DevTools.layer(),
      ])
    : ReportingLog

  // The app with everything it needs. Each `Layer.provide` gives the Layer
  // before it the services of the Layer it names. The compiler holds this
  // to the app's own types: leave one out, and `Layer.launch` below is
  // given a Layer that still needs something and `Effect.runFork` does not
  // compile.
  const Main = Mounted.pipe(
    Layer.provide(
      // The Router for a browser. It reads the address, listens for clicks
      // on links and for Back and Forward, and tells the root of each new
      // address (see ROUTING in src/main.ts).
      //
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
      // so over a tuner that works. See FINDINGS.md, "The Router has two
      // kinds of memory".
      BrowserRouter.layer({
        routes: AppRoute,
        focus: false,
        announce: false,
        restore: false,
      }),
    ),
    // The store for the preferences and the microphone (src/platform.ts).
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

  // Starts the app, for as long as the page lives. `Layer.launch` turns a
  // Layer into an Effect that builds it and then never ends, and
  // `Effect.runFork` runs that Effect in the background. From here on
  // everything happens inside the runtime.
  Effect.runFork(Layer.launch(Main))
}

// Last, and after the app has started so that it can never hold the tuner
// up: ask the browser to register the service worker, which keeps the
// site's pages and files on the device so that it opens with no
// connection (src/offline.ts, then src/worker/). Like the two calls at
// the top of this file it is plain code run once, and it cannot throw.
//
// It does nothing on the dev server, where a worker would serve files
// from an earlier build and break hot reload. `import.meta.env.PROD` is
// how it knows: Vite replaces those words with `true` while it builds the
// site and with `false` on the dev server, so in the built script this
// line reads `startOffline(true)`.
//
// NOTE: despite its name this is not the environment that AGENTS.md
// keeps out of `src` ("Environment and secrets"). That rule is about
// `varlock/env`: values that come from `.env.schema` and 1Password, which
// tests and `SKIP_VARLOCK` builds would then need. This is a constant of
// the build tool, the same for everyone who builds, and it needs nothing.
// It is read here, in the one file that starts things, and passed in, so
// that src/offline.ts can be tested with either value.
startOffline(import.meta.env.PROD)
