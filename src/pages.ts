// pages.ts: the list of the site's pages. (Effect UI spike.)
//
// Apart from `src/entry.server.ts`, because that module imports
// `virtual:effect/ui/document`, which only the Vite plugin can resolve, and
// the tests, the sitemap check and the service worker's rules all need the
// list.
import { AppRoute } from './route'

// Every page the site has.
export const pagePaths: ReadonlyArray<string> = [
  AppRoute.Tuner.href(),
  AppRoute.HowTo.href(),
  AppRoute.BuiltWith.href(),
  AppRoute.Privacy.href(),
]

// An address no route has. The server answers it with the not-found page and
// a 404, which the build writes to `404.html`.
export const NOT_FOUND_PATH = '/404'

export const prerenderPaths: ReadonlyArray<string> = [
  ...pagePaths,
  NOT_FOUND_PATH,
]
