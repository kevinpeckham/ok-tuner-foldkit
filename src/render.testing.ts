// render.testing.ts: draws a page the way the build does, for tests.
//
// What this file is. A helper for the tests, not part of the app: nothing
// the browser loads imports it. src/entry.server.ts cannot be imported by a
// test, because it imports a module only the Vite plugin provides, so the
// tests make the same two calls themselves.
//
// `HtmlServer.renderToHtml` is what `layerHttp` runs for each request:
// the root component, at the route `Router.static` gives it for the address.
// `HtmlServer.document` then pours the result into `index.html`, which is
// what `virtual:effect/ui/document` does in a build.
import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { HtmlServer } from 'effect/ui/html'

// `?raw` is Vite's way of importing a file as the text it holds.
import template from '../index.html?raw'
import { App } from './main'
import { ServerPlatform } from './platform'
import { AppRoute } from './route'

// The project's one HTML file, as text, for the tests that read it.
export const INDEX_HTML: string = template

// The page at a path: its HTML, its head tags and the state the browser
// adopts. `static: true`, as the plugin sets it for a prerender.
// `Router.static` is the Router for server rendering, given the one address
// to draw. The other Layers are the build's own (`ServerPlatform`).
export const renderedAt = (path: string) =>
  Effect.runPromise(
    HtmlServer.renderToHtml(App, Router.props(AppRoute), {
      static: true,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Router.static({ routes: AppRoute, url: path }),
          ServerPlatform,
        ),
      ),
    ),
  )

// The addresses of the two built files a page links to.
export type Assets = Readonly<{ script: string; stylesheet: string }>

// The whole file the build writes for a path, with the built files' tags
// where Vite puts them.
export const documentAt = async (
  path: string,
  assets: Assets = {
    script: '/assets/index-TESTHASH.js',
    stylesheet: '/assets/index-TESTHASH.css',
  },
): Promise<string> =>
  HtmlServer.document(
    template
      .replace('<script type="module" src="/src/entry.ts"></script>', '')
      .replace(
        '</head>',
        `<script type="module" crossorigin src="${assets.script}"></script>\n<link rel="stylesheet" crossorigin href="${assets.stylesheet}">\n</head>`,
      ),
    await renderedAt(path),
  )
