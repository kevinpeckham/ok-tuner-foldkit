// NOTE: this import must stay first. Imports are evaluated in order, and
// Sentry has to be listening before the rest of the app loads.
import './instrument'
import { Runtime } from 'foldkit'

import { startAnalytics, startSpeedInsights } from './analytics'
// The crash screen. Its file exports a function called `view`, like a page,
// so it is imported as a namespace: `Crash.view`.
import * as Crash from './crash'
// The recipe for the one service the app's Commands share: the place the
// browser's install event is kept. See `resources` below.
import { installPromptsLayer } from './install'
import {
  Message,
  Model,
  init,
  managedResources,
  subscriptions,
  update,
} from './main'
// What a crash has to close, since a crashed runtime releases nothing.
import { closeOpenMicrophones } from './microphone'
// Registers the service worker that lets the site open with no
// connection. Called last, at the foot of this file.
import { startOffline } from './offline'
import { reportCrash } from './sentry'
import { view } from './view'
// The stylesheet. Vite sees this import in a build, compiles the file with
// the Tailwind plugin, writes it to a hashed file, and gives its address to
// the document (src/entry.server.ts). In a build nothing is imported into
// the script: the line is here only so that the build finds the
// stylesheet. In development Vite does load it through the script, so the
// page the dev server draws is unstyled until the script has run. The file
// itself explains the theme.
import './styles.css'

// entry.ts: the one file that starts something.
//
// Every page the build writes loads this module and no other (the build
// adds the script tag: src/entry.server.ts). Everything else under src is
// definitions. src/main.ts declares the Model, the Messages, `update` and the
// rest, and src/view.ts declares the view, but neither of them runs anything.
// This file gathers those definitions into one configuration, hands it to the
// Foldkit runtime and starts it.
//
// Keeping the start here and out of main.ts is a Foldkit convention
// (FOLDKIT.md, "File Organization"). Tests import main.ts and view.ts freely.
// They never import this file, so they never boot an app, and never start
// Sentry by accident.
//
// The runtime is the part of Foldkit that does things. Once started it owns
// the loop: it renders the Model with `view`, turns events in the page into
// Messages, calls `update` with each one, runs the Commands that `update`
// returns, opens and closes the microphone, and starts and stops the
// readings. The app's own code is only ever called by it.
//
// Reading order: this file first, then src/main.ts, where the names
// imported from it above are declared and explained, then src/view.ts.
// src/instrument.ts explains the first import.

// How many Messages the Foldkit DevTools keep in their history. The default
// is 100, which at twenty readings a second is about five seconds. 500 is the
// most Foldkit allows (it clamps the value to between 20 and 500) and holds
// about twenty-five seconds (FINDINGS.md, "The microphone is a managed
// resource and the readings a subscription").
const DEVTOOLS_MAX_ENTRIES = 500

// Starts counting visits and measuring page speed, before the app itself
// starts. Both are plain code run once, not part of the Foldkit app: each
// function in src/analytics.ts adds one script tag on the live site and
// does nothing anywhere else. The hostname is passed in so that "where" can
// be tested without a browser's address. Neither call can throw, so
// neither can keep the app below from starting.
startAnalytics(window.location.hostname)
startSpeedInsights(window.location.hostname)

// `Runtime.makeApplication` assembles the app from its parts and returns a
// program. Nothing is rendered and nothing runs yet: `Runtime.hydrate` below
// starts it.
//
// "Application" means the app owns the whole page. Its view returns a
// Document (the body, and things such as the page's title), and the runtime
// keeps the real page in step with it. Foldkit's other constructor,
// `Runtime.makeElement`, is for an app that lives inside a page it does not
// own.
//
const application = Runtime.makeApplication({
  // The Schema of the Model. The runtime uses it in development, to save the
  // Model before a reload and to restore it afterwards.
  Model,
  // Builds the first Model, from the address the page was opened at.
  init,
  // (Model, Message) -> the next Model and Commands. The runtime calls it
  // for every Message, one at a time, and runs the Commands it returns.
  update,
  // Model -> the page. The runtime calls it after the Model has changed, at
  // most once per animation frame, and patches the DOM to match the result.
  view,
  // The microphone. The runtime opens and closes it as the Model requires.
  managedResources,
  // The readings, and the browser's two install events. The runtime starts
  // and stops each stream as the Model requires, and sends each Message it
  // emits to `update`.
  subscriptions,
  // A resource is a service that lives as long as the app does: the
  // runtime builds it once, from this Layer, and provides the same
  // instance to every Command and Subscription that asks for it. This app
  // has one, `InstallPrompts` (src/install.ts): the Subscription that
  // hears the browser's install event puts the event there, and the
  // Command that shows the prompt takes it out. It is how two pieces of
  // code that never call each other share one live object, without that
  // object being in the Model, where it cannot go, or in a module
  // variable, where nothing would own it.
  //
  // The compiler holds this to the app's own types. `update` says its
  // Commands may need `InstallPrompts` (`AppServices` in src/main.ts), so
  // leaving this option out is a compile error on this call.
  resources: installPromptsLayer,
  // Routing: the app has more than one page (src/route.ts). The address bar
  // is outside the app, so the runtime watches it, and these two functions
  // say which Message to make of what it sees.
  //   onUrlRequest  a link in the page was clicked. The runtime has stopped
  //                 the browser from loading it. It leaves alone a click
  //                 with a modifier key or another mouse button, a link
  //                 that opens in another tab, and a download link.
  //   onUrlChange   the address changed: after the app asked for a new one,
  //                 or because of the back or forward button.
  // The presence of this option is also what lets `init` take the address
  // as its argument (src/main.ts, INIT): the runtime passes it the address
  // the page was opened at.
  routing: {
    onUrlRequest: request => Message.ClickedLink({ request }),
    onUrlChange: url => Message.ChangedUrl({ url }),
  },
  // The element an app started with `Runtime.run` is rendered into. This
  // app is not: the build drew it into the HTML, and marked its root, the
  // outer <div>, for the runtime to find. So there is no element with this id,
  // the call returns null, and Foldkit uses the root it found. The option
  // is required all the same, and Foldkit's own prerendered example passes
  // it this way.
  container: document.getElementById('root'),
  // What to do when the app crashes. Foldkit catches an error thrown in
  // `update`, in the view, in a Command, in a subscription or in a managed
  // resource's lifecycle. It stops the app and shows a crash screen, so the
  // error never reaches `window.onerror` and Sentry's own handlers never see
  // it. The runtime calls both functions with the same thing: the error, the
  // Model as it was, and the Message being handled if there was one.
  //   report  called first, before anything is drawn. It does two things,
  //           joined by `Crash.reportThenClose` (src/crash.ts). First
  //           `reportCrash` (src/sentry.ts) sends all three to Sentry
  //           (FINDINGS.md, "Foldkit catches crashes itself, so Sentry's own
  //           handlers never see them"). Then `closeOpenMicrophones`
  //           (src/microphone.ts) stops the microphone if the tuner was
  //           listening. The runtime will not: after a crash it handles no
  //           more Messages, so the Model never stops asking for the
  //           microphone and the managed resource is never released. The
  //           closing runs even if the report throws.
  //   view    called next, to draw the crash screen in place of the page.
  //           Without it Foldkit draws its own, which shows the error and is
  //           written for a developer. `Crash.view` (src/crash.ts) is for a
  //           visitor: it says the tuner has stopped and offers a link that
  //           loads the page again. If it were ever to throw, Foldkit would
  //           fall back to its own screen.
  // The two are independent: the screen says nothing about the report, and
  // the report is made whether or not the screen can be drawn.
  crash: {
    view: Crash.view,
    report: Crash.reportThenClose(reportCrash, closeOpenMicrophones),
  },
  // The Foldkit DevTools: a panel that lists every Message as it happens,
  // with the Model after it and the Commands `update` returned for it, and
  // that can show the page as it was at an earlier Message. With no `show`
  // option they are on only under Vite's dev server, so the deployed site
  // has none.
  devTools: {
    // The Schema of the Messages. With it, an AI agent connected through
    // the DevTools MCP server can send Messages to the running app, and
    // Foldkit checks each one against the Schema first. Without it an agent
    // can look but not send.
    Message,
    // See DEVTOOLS_MAX_ENTRIES above.
    maxEntries: DEVTOOLS_MAX_ENTRIES,
  },
})

// Starts the app, for as long as the page lives.
//
// `hydrate` and not `run`, because the page is already there: the build
// drew it into the HTML file the browser has just loaded (see
// src/entry.server.ts). `run` would draw the page from nothing into the
// container. `hydrate` takes over the HTML it finds: it calls `init` with
// the page's address, draws the first Model in memory, matches the result
// to the elements in the page and keeps them, attaching their event
// handlers. Then it runs the two Commands that `init` returned, which read
// the saved preferences and look at the device, and begins the loop. From
// here on everything happens inside the runtime.
//
// The takeover is strict. If the page holds no server-drawn root, or one
// from another deployment's build, Foldkit stops and makes the page inert
// sooner than run a script against HTML it does not match.
//
// In development there is one difference. When Vite reloads the page after
// an edit, Foldkit's Vite plugin hands back the Model it saved, and the
// runtime starts from that without running `init` (FINDINGS.md, "In
// development the page can boot already 'listening'").
Runtime.hydrate(application)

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
