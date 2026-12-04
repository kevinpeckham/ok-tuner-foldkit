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

// The route a full address names. `parse` takes a path, not an address: it
// reads `http://host/how-to` as an unknown path.
export const hrefToAppRoute = (href: string): Option.Option<AppRoute> =>
  URL.canParse(href)
    ? Option.some(pathToAppRoute(new URL(href).pathname))
    : Option.none()
