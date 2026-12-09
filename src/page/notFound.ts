// page/notFound.ts: the page for an address the app does not have.
//
// Every address has to become some page, because the view must always
// return something. The routes in src/route.ts end with a catch-all, `/*`,
// which turns an address no other route matches into the `NotFound` route.
// The route carries the path that was asked for, and the root's view in
// src/main.ts calls this function for it.
//
// Like the how-to page, this one is static: a view function and nothing
// more.
//
// On the live site this is also the 404 page. The site is prerendered, and
// the build draws this view once and writes it to `404.html`
// (`NOT_FOUND_PATH` in src/pages.ts, and src/entry.server.ts). An address
// with no file gets status 404, and Vercel sends that file with it. The
// browser then takes the page over like any other, so the link below
// changes page without a page load.
//
// NOTE: the page does not say which address was asked for, although the
// route carries it. The one file is served for every unknown address, and
// the build drew it for the address `/404`. A page that printed the path
// would show every visitor "/404" until the script had run and corrected
// it, and the browser would find a page that does not match its own
// drawing. A page that is the same for every address matches exactly.
import { type Html } from 'effect/ui/html'

import { AppRoute } from '../route'
import { pageHeading, textLink } from './link'

export const NOT_FOUND_TEXT = 'There is no page at this address.'

// VIEW

// The page a visitor gets at an address the site does not have. A view
// function of `h`: no Messages, so `Html.H<M>` for any `M`.
export const view = <M>(h: Html.H<M>) =>
  h.div(
    pageHeading(h, 'not-found')
      .class('mt-8 font-semibold text-slate-50 outline-none')
      .children('Page not found'),
    h.p.class('mt-3 text-slate-200').children(NOT_FOUND_TEXT),
    h.p
      .class('mt-6')
      .children(textLink(h, AppRoute.Tuner.href(), 'Back to the Tuner')),
  )
