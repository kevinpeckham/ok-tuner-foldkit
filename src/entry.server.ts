// entry.server.ts: the build's entry, which draws each page as a file.
// (Effect UI spike port.)
//
// `effect/ui/html/HtmlServerVite` (see vite.config.ts) imports this module in
// Node during `vite build`. It reads two things from it:
//
//   - `default`: a Layer that adds the app's pages to an `HttpRouter`.
//     `layerHttp` renders the same root component the browser mounts, at the
//     route the request names, and answers 404 for the catch-all route.
//   - `prerender`: the paths to ask that router for. A 200 is written to
//     `<path>.html` and the 404 to `404.html`.
//
// The page is poured into `index.html` (`virtual:effect/ui/document`): the
// static head tags are in that file, and the tags that follow the page (the
// title, the description, the canonical address) come from the root
// component's `head`. Foldkit's `renderDocument`, `pageHead` and the escaping
// they did by hand have no counterpart here.
/// <reference types="effect/ui/html/HtmlServerViteDocument" />
import { layerHttp } from 'effect/ui/html/HtmlServerHttp'
import { document } from 'virtual:effect/ui/document'

import { App } from './main'
import { AppRoute } from './route'

// Every page the site has. `src/site.test.ts` holds the sitemap to it.
export const pagePaths: ReadonlyArray<string> = [
  AppRoute.Tuner.href(),
  AppRoute.HowTo.href(),
  AppRoute.BuiltWith.href(),
  AppRoute.Privacy.href(),
]

// An address no route has. The router answers it with the not-found page and
// a 404, which the plugin writes to `404.html`.
export const NOT_FOUND_PATH = '/404'

// NOTE: the plugin writes `/how-to` to `how-to.html`. It would write
// `/how-to/` to `how-to/index.html`, the layout the service worker's build
// step and Vercel expect, but the router answers a trailing slash with a 301
// to the path without it, and the plugin fails the build on any answer but
// 200 and 404. So the pages are written flat and the `build` script in
// package.json moves each one into its folder (`scripts/pages.ts`).
export const prerender: ReadonlyArray<string> = [...pagePaths, NOT_FOUND_PATH]

export default layerHttp(App, { routes: AppRoute, document })
