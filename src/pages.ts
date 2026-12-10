// pages.ts: the list of the site's pages.
//
// What this file is. The paths the build draws a file for. The build reads
// the list through src/entry.server.ts, and the tests read it too: the
// sitemap check (src/site.test.ts), the service worker's rules
// (src/worker/) and the visit counter's (src/analytics.test.ts).
//
// It is a file of its own, apart from src/entry.server.ts, because that
// module imports `virtual:effect/ui/document`, which only the Vite plugin
// can resolve. A test that imported it would not load.
//
// The paths come from the routes in src/route.ts, so a path is still
// spelled in one place only.
import { AppRoute } from './route'

// Every page the site has.
//
// A page added to src/route.ts must be added here too, and to `FOLDERS` in
// scripts/pages.ts. Nothing asks for either. Leave it out here and the
// build writes no file for it, so opening its address directly is a 404
// (AGENTS.md, "Pages").
export const pagePaths: ReadonlyArray<string> = [
  AppRoute.Tuner.href(),
  AppRoute.HowTo.href(),
  AppRoute.BuiltWith.href(),
  AppRoute.Privacy.href(),
]

// The path the not-found page is drawn at: an address no route has.
//
// A static host answers an address that has no file with status 404, and
// Vercel sends a file named `404.html` with it, if the output has one. That
// page should look like the rest of the site, so the app draws it: only the
// catch-all route matches this path, so the build's router answers with the
// not-found page (src/page/notFound.ts) and a 404, and the plugin writes a
// 404 to `404.html`.
export const NOT_FOUND_PATH = '/404'

// What the build asks for: the pages, and the not-found page.
export const prerenderPaths: ReadonlyArray<string> = [
  ...pagePaths,
  NOT_FOUND_PATH,
]
