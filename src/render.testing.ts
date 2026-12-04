// render.testing.ts: draws a page the way the build does, for tests.
// (Effect UI spike.)
//
// `HtmlServer.renderToHtml` is what `layerHttp` runs for each request:
// the root component, at the route `Router.static` gives it for the address.
// `HtmlServer.document` then pours the result into `index.html`, which is
// what `virtual:effect/ui/document` does in a build.
import { Effect, Layer } from 'effect'
import { Router } from 'effect/ui'
import { HtmlServer } from 'effect/ui/html'

import template from '../index.html?raw'
import { App } from './main'
import { ServerPlatform } from './platform'
import { AppRoute } from './route'

export const INDEX_HTML: string = template

// The page at a path: its HTML, its head tags and the state the browser
// adopts. `static: true`, as the plugin sets it for a prerender.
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
