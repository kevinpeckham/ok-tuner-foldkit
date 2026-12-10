// entry.server.ts: how each page becomes an HTML file at build time.
//
// What this file is. The site is prerendered: the build runs the app once
// for each page and writes what it draws to a file (`index.html`,
// `how-to/index.html`, and `404.html` for an address the site does not
// have), so a visitor's browser shows the page before any script has run.
// This file is what the build runs to do it. Nothing here runs in the
// browser, and there is no server at run time: Vercel serves the files it
// was given.
//
// How it is used. `vite.config.ts` names this file as the server entry of
// Effect UI's Vite plugin (`effect/ui/html/HtmlServerVite`). A build then
// builds the browser's script from src/entry.ts, runs this module in Node,
// and reads two things from it:
//
//   - `default`: a Layer that adds the app's pages to an `HttpRouter`,
//     Effect's HTTP router. `layerHttp` answers a request by rendering the
//     same root component the browser mounts, at the route the request's
//     path names, and answers 404 when that route is the catch-all.
//   - `prerender`: the paths to ask that router for. An answer of 200 is
//     written to `<path>.html` and a 404 to `404.html`. Any other answer
//     fails the build.
//
// The dev server sends every page request to the same Layer, so
// development draws pages the way the build does.
//
// What a file holds. The page is poured into `index.html`, the project's
// one HTML file, at its `<!--app-html-->` marker. That is what `document`
// from `virtual:effect/ui/document` does. The module is virtual: it is not
// a file, the plugin supplies it when this one is bundled. The head tags
// that are the same on every page are written in `index.html`. The ones
// that follow the page (the title, the description, the canonical address)
// come from the root component's `head`, which the server prints into the
// same file. Beside the HTML goes the Model of every component the page was
// drawn from, as JSON, for the browser to start from.
//
// What happens in the browser. The script does not draw the page again.
// `HtmlHydrate.hydrate` in src/entry.ts takes over the HTML that is there,
// and from then on the app runs as it always has. For that to work, the
// build and the browser must draw the same thing from the same Model. That
// is why nothing the build draws depends on what a browser has saved: a
// saved tuning is read by a Command, and no Command runs here.
//
// NOTE: Effect UI marks all of this experimental. After an upgrade of
// `effect`, run a build and the browser check before anything else
// (AGENTS.md, "Upgrading `effect`", and FINDINGS.md, "The build writes a
// page as a file, and a script moves it into a folder").
//
// Read next: src/entry.ts, the browser's half, and src/platform.ts.

// The line below is not a comment to the compiler: three slashes and
// `reference` tell TypeScript where the types of the virtual module are.
/// <reference types="effect/ui/html/HtmlServerViteDocument" />
import { Layer } from 'effect'
import { layerHttp } from 'effect/ui/html/HtmlServerHttp'
import { document } from 'virtual:effect/ui/document'

import { App } from './main'
import { prerenderPaths } from './pages'
import { ServerPlatform } from './platform'
import { AppRoute } from './route'

// The paths the build asks for: every page, and the one that draws the
// not-found page (src/pages.ts).
//
// NOTE: the plugin writes `/how-to` to `how-to.html`. It would write
// `/how-to/` to `how-to/index.html`, the layout the service worker's build
// step and Vercel expect, but the router answers a trailing slash with a 301
// to the path without it, and the plugin fails the build on any answer but
// 200 and 404. So the pages are written flat and the `build` script in
// package.json moves each one into its folder (`scripts/pages.ts`).
export const prerender: ReadonlyArray<string> = prerenderPaths

// The pages, as a Layer. `App` is the same component the browser mounts:
// nothing about it is particular to the build, which is the point. The
// Layer is given the build's stand-ins for what the app needs from a
// browser (`ServerPlatform` in src/platform.ts). A build renders each
// component's first Model and stops: it runs no Command and no
// Subscription, so the stand-ins are never used.
export default layerHttp(App, { routes: AppRoute, document }).pipe(
  Layer.provide(ServerPlatform),
)
