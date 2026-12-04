// page/howTo.ts: the "How to use the tuner" page, at `/how-to`.
//
// What this file is. One page of the app: a view function, and nothing
// else. The page is static text, so it has no state of its own, no Messages
// and no `update`, and its view takes only the builder. A page that did have
// state would be a Submodel, with its own Model, Message and update folded
// into the app's, as the Listbox and the Popover are in src/main.ts
// (FOLDKIT.md, "Update").
//
// Where it sits. `view` in src/view.ts looks at the route in the Model and
// calls this function when it is `HowTo`. The heading and the page ground
// around it are drawn there, and are the same on every page.
//
// The file lives under src/page because the view is split by page, which is
// how Foldkit's larger examples are laid out (FOLDKIT.md, "File
// Organization"). The text was on the tuner's page until 2026-11-25, and
// moved here unchanged.

// Effect's `Array` module, which shadows JavaScript's global `Array` in this
// file: `Array.map(items, f)` takes the array as its first argument.
import { Array } from 'effect'
import { type Html } from 'effect/ui/html'

import { AppRoute } from '../route'
import { pageHeading, textLink } from './link'

// The tips, kept as data. `view` maps them to list items. The first names
// the tunings in words, so it changes when `TUNINGS` in src/tuning.ts does.
// A test in src/scene.test.ts fails when the list has an instrument that
// this page does not name.
// The last says the tuner works without a connection, which the service
// worker makes true (src/worker/). It has to stay true: the first visit
// needs a connection, and a browser can clear what a site keeps. If the
// worker is ever retired (AGENTS.md, "Offline"), the tip goes.
// `ReadonlyArray<string>` is the house spelling of `readonly string[]`
// (FOLDKIT.md, "Code Style").
const HOW_TO_TIPS: ReadonlyArray<string> = [
  'Pick your tuning from the menu: guitar standard, drop D, a half step down, DADGAD, open G, bass, five-string bass, ukulele, mandolin or five-string banjo.',
  'Choose Chromatic for any other instrument or tuning: it just names whatever it hears.',
  'The menu beside the tuning sets A4 if your band tunes to 442 Hz; the tuning and the reference pitch are remembered on this device.',
  'Play one string at a time and let it ring: the needle settles rather than jitters.',
  // The control this names is on the home page, on phones that can use it
  // (`installControlView` in src/view.ts). The sentence has to be true on
  // an iPhone and on Android alike, and where the control is absent, so it
  // names the control and the browser's own menu and neither platform.
  'On a phone or tablet you can add the tuner to your home screen, where it opens like an app: use Add to Home Screen under the tuner if it is there, or look for it in your browser’s menu.',
  'The tuner works without a connection once it has been opened with one, so it can be used in a rehearsal room with no signal. A browser may clear what it keeps for a site that has not been opened in a while: open the tuner once before you go, to be sure.',
]

// VIEW

export const view = <M>(h: Html.H<M>) =>
  h.div(
    h.section
      .class('leading-relaxed max-w-prose')
      .children(
        pageHeading(h)
          .class('font-semibold text-[24px] outline-none')
          .children('How to Use the Tuner'),
        h.p
          .class('mt-3 opacity-90')
          .children(
            'You can choose your tuning and reference pitch first. Then press On / Off to switch the tuner on. The first time, your browser asks to use the microphone. Play a single string or note. The nearest note shows large, the needle reads how many cents sharp or flat it is (green within five), and the string of your tuning it is closest to lights up. Nothing is recorded.',
          ),
        h.div
          .class('border px-4 mt-5 pt-4 pb-5 rounded-sm')
          .children(
            h.h2.class('font-semibold text-[18px]').children('Quick Tips'),
            h.ul
              .class('mt-3 list-disc space-y-2 pl-5 opacity-90')
              .children(Array.map(HOW_TO_TIPS, tip => h.li(tip))),
          ),
      ),
    h.p
      .class('mt-6')
      .children(textLink(h, AppRoute.Tuner.href(), 'Back to the Tuner')),
  )
