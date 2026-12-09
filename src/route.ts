// route.ts: the pages of the site, as typed routes. (Effect UI spike port.)
//
// A `Route.union` is a tagged union with a parser and a printer that agree.
// `AppRoute.HowTo.href()` prints a path; `/*` is the catch-all, so every
// address parses. This replaces Foldkit's `defineRouteUnion`, the four
// routers, `Route.oneOf` and `parseUrlWithFallback`.
import { Option } from 'effect'
import { Route } from 'effect/ui'

export const AppRoute = Route.union({
  Tuner: Route.make('/'),
  HowTo: Route.make('/how-to'),
  BuiltWith: Route.make('/built-with'),
  Privacy: Route.make('/privacy'),
  NotFound: Route.make('/*'),
})
export type AppRoute = typeof AppRoute.Type

// The id of every page's `<h1>`, where focus goes when a page appears.
export const PAGE_HEADING_ID = 'page-heading'

// The route a path names. `/*` makes the parse total, so the fallback is
// never reached; it is there because `parse` returns an Option.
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
