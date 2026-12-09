// route.ts: the app's pages, as data.
//
// What this file is. A route is a value that says which page is showing.
// The root component is given the first one as a prop and keeps the
// current one in its Model (`route` in src/main.ts), and its view draws
// the page the route names. This file declares the routes and the two-way
// mapping between a route and an address:
//
//   - address to route: `AppRoute.parse` reads a path and gives the route
//     it names. The Router does this for the address the app was opened
//     at, and for every address it moves to afterwards;
//   - route to address: `AppRoute.HowTo.href()` gives the path of its page,
//     `'/how-to'`, and links are written with it.
//
// One definition does both jobs: a path is described once, as a template,
// and the description can be read and printed, and the two agree. A path
// is therefore spelled once, here, and nowhere else.
//
// The routes are in a file of their own because many files need them:
// src/main.ts for the root's props, Model and view, the pages under src/page
// and the header and footer for links, src/pages.ts for the build, and
// src/analytics.ts.
//
// Read the ROUTING part of the header of src/main.ts for how an address
// change travels through the app, and EFFECT-UI.md, "Routing".
import { Option } from 'effect'
// `Route` is Effect UI's module for route definitions. It knows nothing of
// a browser: reading the address bar and listening for clicks is the
// Router's work (`BrowserRouter.layer` in src/entry.ts).
import { Route } from 'effect/ui'

// ROUTE

// `Route.union` takes one object: each key is a route's name, each value a
// route made from a path template with `Route.make`. It returns a Schema
// for the whole union (a `Schema.TaggedUnion`), which is what lets a route
// be a prop and a field of a Model, with a member for each route and the union's own
// `match`, `parse`, `printPath` and `resolve`.
//
//   Tuner     the tuner, at `/`.
//   HowTo     "How to use the tuner", at `/how-to`.
//   BuiltWith what the app is made of, at `/built-with`.
//   Privacy   what the site does with data, at `/privacy`.
//   NotFound  any other address. `/*` is the catch-all template: the `*`
//             takes the rest of the path, and the route carries it as the
//             param named `'*'`.
//
// A route value is `{ _tag: 'HowTo', params: {}, search: {} }`. None of
// these routes has parameters of its own. A route with some, such as a page
// per tuning, would name them in its template (`/tunings/:id`) and give a
// Schema for each.
//
// What matches, by the library's rules, with the cases this app leans on
// pinned in src/route.test.ts. A literal path beats the catch-all whatever
// the order they are declared in. A trailing slash is stripped, so
// `/how-to/` is the how-to page. Capitals count: `/How-To` is not found.
// NotFound is a route like the others and not an error, which is why the
// app always has a page to draw.
export const AppRoute = Route.union({
  Tuner: Route.make('/'),
  HowTo: Route.make('/how-to'),
  BuiltWith: Route.make('/built-with'),
  Privacy: Route.make('/privacy'),
  NotFound: Route.make('/*'),
})
// The same name again, as a type: the usual pairing for a Schema
// (src/tuner.ts, the note at `TunerState`).
export type AppRoute = typeof AppRoute.Type

// The id of the heading that names the page showing. Every page's view
// puts it on one `<h1>` (`pageHeading` in src/page/link.ts), and the root
// moves focus to that heading when the page changes. It lives in this file
// because the views and the tests both need it, and both already import
// from here.
export const PAGE_HEADING_ID = 'page-heading'

// PARSE

// The route a path names. `/*` makes the parse total, so the fallback is
// never reached. It is there because `parse` returns an Option.
export const pathToAppRoute = (path: string): AppRoute =>
  Option.getOrElse(AppRoute.parse(path), () =>
    AppRoute.NotFound({ params: { '*': path } }),
  )

// The three parts of an address the browser keeps apart, as
// `window.location` gives them: `/how-to/`, `?from=bookmark`, `#mic`.
type AddressParts = Readonly<{
  pathname: string
  search: string
  hash: string
}>

// The address the Router will leave alone, when the one the visitor came
// with is not it. `None` means the address needs no change.
//
// Why this exists. The Router does not keep an address with a trailing slash
// (`/how-to/`) or a doubled one (`//how-to`): it counts it as a redirect and
// puts the route's printed form in the address bar. A printed route holds
// the path and the query fields the route declares, and these routes declare
// none. So `/how-to/?utm_source=x` became `/how-to`, and the campaign fields
// a visitor arrived with were lost: Vercel's visit counter reads the address
// after the Router has started, and a reload asks for the shortened address.
// (An address with no slash to remove keeps its query string: the Router
// only reprints an address it redirects.)
//
// So the entry module (src/entry.ts) makes the same change first, and keeps
// what the Router would drop. `resolve` says whether the Router would
// redirect, and `printPath` gives the path it would redirect to, so the two
// cannot disagree about which addresses change or what they change to. The
// query string and the fragment are put back as they came.
export const addressTheRouterKeeps = ({
  pathname,
  search,
  hash,
}: AddressParts): Option.Option<string> =>
  Option.flatMap(AppRoute.resolve(pathname), resolved =>
    resolved.redirected
      ? Option.some(`${AppRoute.printPath(resolved.route)}${search}${hash}`)
      : Option.none(),
  )

// The route a full address names. `parse` takes a path, not an address: it
// reads `http://host/how-to` as an unknown path.
export const hrefToAppRoute = (href: string): Option.Option<AppRoute> =>
  URL.canParse(href)
    ? Option.some(pathToAppRoute(new URL(href).pathname))
    : Option.none()
