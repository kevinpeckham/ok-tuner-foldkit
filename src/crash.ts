// crash.ts: what a visitor sees when the app has failed. (Effect UI spike.)
//
// In Effect UI every component is a failure boundary: a failed child shows
// its `fallback` and the rest of the page goes on. This screen is the root's
// own fallback, a `MountOptions` field in `src/entry.ts`: it is drawn when
// the root itself fails, or a child with no fallback of its own takes the
// root down with it.
//
// The tuner is a child component, so a failure in it (a reading that throws,
// a bug in its `update` or view) stops the tuner only: the root draws `panel`
// in its place, inside the page's frame, and the header and footer go on
// working. Foldkit had one runtime, so any failure took the whole page.
//
// What differs from Foldkit's `crash.view`:
//   - The builder has no Messages (`Html.H<never>`), as before.
//   - A failed instance is closed by the runtime: its Scope, its Commands and
//     its Subscriptions, so the microphone is released without the app's
//     help. `reportThenClose` and `closeOpenMicrophones` are gone.
//   - There is no `crash.report` hook. `src/entry.ts` reports from the
//     fallback function itself.
//   - A fallback has no `head`, so the title is set by the caller.
import { type Html } from 'effect/ui/html'

import * as Header from './header'
import { COLUMN_CLASS, MAIN_CLASS, PAGE_CLASS } from './layout'
import { LINK_CLASS, tokens } from './page/link'
import { ISSUES_URL, VERSION } from './site'

const HEADING = 'The tuner has stopped'

const EXPLANATION =
  'Something went wrong and the tuner had to stop. Reloading the page starts it again.'

export const CRASH_TITLE = `${HEADING} | OK Tuner`

// An empty address is the page itself: following it reloads.
const SAME_PAGE = ''

const RELOAD_CLASS =
  'inline-block rounded-md border border-slate-300 px-4 py-2 font-semibold text-slate-50 hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'

// Every link here carries `target="_top"`: the browser Router leaves a link
// with a `target` to the browser, so each is a full page load.
const TOP = '_top'

// What the screen says: the alert, the way out, where to tell us, the
// version. Drawn inside the page's frame when the tuner alone has failed
// (`panel`), and inside a frame of its own when the root has (`view`).
export const panel = <M>(h: Html.H<M>) =>
  h.div(
    h.div
      .attr('role', 'alert')
      .children(
        h.h1.class('mt-8 font-semibold text-slate-50').children(HEADING),
        h.p.class('mt-3 text-slate-200').children(EXPLANATION),
      ),
    h.p
      .class('mt-6')
      .children(
        h.a
          .attrs({ href: SAME_PAGE, target: TOP })
          .class(RELOAD_CLASS)
          .children('Reload the page'),
      ),
    h.p.class('mt-6 text-slate-200').children(
      'If it keeps happening, ',
      h.a
        .attrs({ href: ISSUES_URL, target: TOP })
        .class(...tokens(LINK_CLASS))
        .children('tell us about it on GitHub'),
      '.',
    ),
    h.p.class('mt-12 font-mono text-xs text-slate-300').children(`v${VERSION}`),
  )

export const view = (h: Html.H<never>) =>
  h.div
    .class(...tokens(PAGE_CLASS))
    .children(
      h.header
        .class('mb-6 pt-8 lg:pt-12')
        .children(Header.brandLink(h).attr('target', TOP)),
      h.main
        .class(MAIN_CLASS)
        .children(h.div.class(COLUMN_CLASS).children(panel(h))),
    )
