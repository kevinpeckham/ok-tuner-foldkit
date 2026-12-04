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

import { Cause, Effect, Layer, Option } from 'effect'
import { Router } from 'effect/ui'
import { BrowserHost, BrowserRouter } from 'effect/ui/html'

import { startAnalytics, startSpeedInsights } from './analytics'
import * as Crash from './crash'
import { App } from './main'
import { startOffline } from './offline'
import { AppRoute } from './route'
import { reportCrash } from './sentry'
import './styles.css'

startAnalytics(window.location.hostname)
startSpeedInsights(window.location.hostname)

const container = document.getElementById('root')

if (container !== null) {
  const Main = BrowserHost.mount(App, Router.props(AppRoute), container, {
    // The root's fallback is the crash screen. There is no separate report
    // hook, so the report is made here, before the screen is drawn. The
    // failed instance has already been closed by the runtime, which is what
    // releases the microphone.
    fallback: (failure, h) => {
      reportCrash({
        error: toError(Cause.squash(failure.cause)),
        model: undefined,
        message: Option.none(),
      })
      document.title = Crash.CRASH_TITLE
      return Crash.view(h)
    },
  }).pipe(
    Layer.provide(
      // The app moves focus to the new page's heading itself, as it always
      // has, so the Router's own focus reset and its spoken page title are
      // switched off. It still scrolls: to the top on a new page, and back
      // to where the reader was on Back.
      BrowserRouter.layer({ routes: AppRoute, focus: false, announce: false }),
    ),
  )

  Effect.runFork(Layer.launch(Main))
}

function toError(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new Error(String(thrown))
}

// The service worker: on a built site only.
startOffline(import.meta.env.PROD)
