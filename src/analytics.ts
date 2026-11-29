// analytics.ts: what the live site measures, with Vercel's two packages.
//
// What this file is. The one place that touches `@vercel/analytics` and
// `@vercel/speed-insights`, as src/sentry.ts is for Sentry. It measures two
// things, on the live site only:
//
//   - visits, with Vercel Web Analytics (`startAnalytics`);
//   - how fast the pages load and respond, with Vercel Speed Insights
//     (`startSpeedInsights`).
//
// It is plain code, not a Foldkit app's Model, Messages or Commands:
// measuring is not part of what the app does, and nothing in the Model
// depends on it. src/entry.ts calls the two start functions once each,
// before the app starts. The one thing borrowed from the app is its router
// (src/route.ts), to give a page's measurements the page's name.
//
// What each start function does. It asks its package to add one script tag
// to the page. Both scripts are served by Vercel from addresses on the site
// itself (`/_vercel/insights/script.js` and
// `/_vercel/speed-insights/script.js`), and both send to the site's own
// address, which is what "first-party" means here: the browser talks to no
// other site, and the Content Security Policy (`vercel.json`) needs no
// allowance for either.
//
// Visits. From then on the analytics script reports each page view by
// itself, a fresh page load and a change of page inside the app alike (it
// listens for the address changing), so there is no Message and no Command
// for it. A page view carries, by Vercel's documentation: the page's
// address, the referring site, the time, an approximate location, and the
// kind of device, operating system and browser. Visitors are told apart by
// a hash made from the request, which is thrown away after 24 hours.
//
// Page speed. The Speed Insights script takes the browser's own timings of
// the page (the "web vitals": how long until the first byte, the first
// paint and the largest paint, how much the layout shifted, how long a
// press took to show) and posts them. It sends the first two as soon as it
// has both, and holds the rest until the page is hidden or left, or for
// thirty seconds. Where the browser reports a change of page inside an app
// (some Chromium browsers do), it measures that as well, without help. What
// it cannot know is the page's name, its "route": see `measuredRouteOf` and
// `startSpeedInsights` below. A measurement carries, by Vercel's
// documentation: the page's address and route, the timing and the page
// element it came from, the speed of the connection, the country, and the
// kind of device, operating system and browser. Vercel says it is not tied
// to a visitor or an IP address.
//
// Neither script sets a cookie, and neither saves anything in the browser
// as this app uses them. (The analytics script would save a user's or a
// group's id if the app ever gave it one. This app never does.) The
// Privacy page (src/page/privacy.ts) tells visitors all of this: if this
// file changes what is collected, change that page in the same commit.
//
// NOTE: each of the two has to be switched on for the project in Vercel as
// well. Until Web Analytics was, its script's address answered 404 and
// nothing was counted (FINDINGS.md, "Vercel Web Analytics is two switches"
// and "Speed Insights is two switches, and only a person could flip the
// second").
//
// NOTE: both scripts send nothing from an automated or headless browser, so
// a test that wants to see a request has to present as an ordinary one
// (FINDINGS.md, "Vercel's analytics script ignores automated browsers" and
// "What the Speed Insights script does, read from the script").

// `Option` is Effect's "value that may be absent". `fromString` below
// returns one.
import { Option } from 'effect'
// Turns a string into Foldkit's `Url`, the plain record the app's router
// reads. The Foldkit runtime builds the same record from the address bar
// before it calls `init` or sends `ChangedUrl`.
import { fromString } from 'foldkit/url'

import { inject } from '@vercel/analytics'
import { injectSpeedInsights } from '@vercel/speed-insights'

import {
  AppRoute,
  builtWithRouter,
  howToRouter,
  privacyRouter,
  tunerRouter,
  urlToAppRoute,
} from './route'
import { environmentOf } from './sentry'

// WHERE

// The site is measured on the live site and nowhere else: `environmentOf`
// is the same hostname check that tags an error report `production`
// (src/sentry.ts). The dev server and `localhost` have no such scripts to
// load, and a preview is not the site. One rule serves both start
// functions, so the visit counts and the page speeds always come from the
// same hosts.
/** Whether this hostname is measured: its visits counted, its pages timed. */
export const measuresFrom = (hostname: string): boolean =>
  environmentOf(hostname) === 'production'

// VISITS

// `mode: 'production'` says to load the real script. Left to itself the
// package guesses the mode from the build, and in its development mode it
// loads a debugging script from another site, which this app never wants.
//
// The `try` is there because counting is a convenience. Whatever goes wrong
// in someone else's package, the tuner must still start.
/** Starts counting page views, on the live site only. Never throws. */
export const startAnalytics = (hostname: string): void => {
  if (!measuresFrom(hostname)) {
    return
  }

  try {
    inject({ mode: 'production' })
  } catch {
    // Nothing to do: the site works the same uncounted.
  }
}

// PAGE SPEED

// The address of the measuring script, on the site itself. It is the
// address the package picks for a production build, written down so that
// it is picked in every build.
//
// NOTE: the package has no `mode` option, unlike the analytics one. Left to
// choose, it reads `process.env.NODE_ENV`, and for `development` or `test`
// it loads a debugging script from `va.vercel-scripts.com`. A `scriptSrc`
// wins over that guess.
/** Where Vercel serves the Speed Insights script. Exported for the test. */
export const SPEED_INSIGHTS_SCRIPT = '/_vercel/speed-insights/script.js'

// The route for every address that is not a page. The square brackets are
// how Vercel writes a route that stands for many addresses: its own
// `computeRoute` writes a catch-all as `/[...name]`. It cannot collide with
// a page, because no page's path has a bracket in it.
/** The route that a measurement of the not-found page is filed under. */
export const NOT_FOUND_ROUTE = '/[...not-found]'

// What a route is, to Vercel. Each measurement carries two things that say
// where it was taken: the address, which the script reads for itself, and a
// route, which is the page as the app names it. Vercel's dashboard can list
// the measurements either way. The script has no way to work the route out,
// so the app says it.
//
// The route comes from the app's own router, in two steps. `urlToAppRoute`
// (src/route.ts) is the function that decides which page an address is, for
// `init` and for `ChangedUrl`, so `/how-to/` and `/how-to?x=1` are the
// how-to page here because they are there. Then each page's router, called
// with no arguments, builds that page's path: the same call that writes the
// links.
//
// `AppRoute.match` has to name every route. A page added to the app is a
// compile error here until it has a line.
//
// `fromString` gives `Option.none()` for a string that is no address at
// all. A browser's own address always is one, so that arm is only there to
// keep the function total.
/** The route a measurement taken at this address is filed under. */
export const measuredRouteOf = (href: string): string =>
  Option.match(fromString(href), {
    onNone: () => NOT_FOUND_ROUTE,
    onSome: url =>
      AppRoute.match(urlToAppRoute(url), {
        Tuner: () => tunerRouter(),
        HowTo: () => howToRouter(),
        BuiltWith: () => builtWithRouter(),
        Privacy: () => privacyRouter(),
        NotFound: () => NOT_FOUND_ROUTE,
      }),
  })

// How the script is kept told. `injectSpeedInsights` adds the script and
// returns a handle whose `setRoute` writes the route onto the script's own
// tag, which is where the script reads it. It returns `null` when it added
// nothing, and then there is no script to tell.
//
// The route given at the start is the route of the address the page was
// opened at. After that the address changes without a page load whenever a
// link inside the app is followed, and the script files the new page's
// measurements under the route it finds on its tag. So the route is written
// again on every change of address.
//
// The change is heard from the browser, not from the app.
// `window.navigation` is the browser's Navigation API, and its
// `currententrychange` event fires whenever the address changes, whoever
// changed it: the Foldkit runtime following a link, or the back button. It
// is the event the script itself listens to. A Foldkit app would normally
// do this with a Command returned from `update` on `ChangedUrl`. That was
// decided against for the same reason the visit counts are not a Command:
// measuring is not part of the app (FINDINGS.md, "Page speed is measured,
// on the live site only").
//
// NOTE: this listener is added before the script's own. A script added to
// the page from code is fetched and run later, never inside the call that
// adds it. Listeners run in the order they were added, so when the address
// changes the new route is on the tag by the time the script looks. The
// script also watches the tag for a new route, so the order is a second
// safeguard and not the only one.
//
// NOTE: a browser without the Navigation API gets no listener, and needs
// none (`?.` skips the call). Only Chromium browsers measure a change of
// page, and they all have the API. Everywhere else the page load is all
// that is measured, and the route given at the start is that load's route.
//
// The `try` is there for the same reason as in `startAnalytics`, and it is
// a separate one, so that neither package can stop the other.
/** Starts measuring page speed, on the live site only. Never throws. */
export const startSpeedInsights = (hostname: string): void => {
  if (!measuresFrom(hostname)) {
    return
  }

  try {
    const maybeHandle = injectSpeedInsights({
      scriptSrc: SPEED_INSIGHTS_SCRIPT,
      route: measuredRouteOf(window.location.href),
    })

    if (maybeHandle === null) {
      return
    }

    window.navigation?.addEventListener('currententrychange', () => {
      maybeHandle.setRoute(measuredRouteOf(window.location.href))
    })
  } catch {
    // Nothing to do: the site works the same unmeasured.
  }
}
