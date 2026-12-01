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
import { type Html, type HtmlBuilder } from 'foldkit/html'

// A type-only import. This file needs the Message type for the builder, and
// nothing from main.ts at run time.
import { type Message } from '../main'
import { tunerRouter } from '../route'
import { pageHeadingAttributes, textLink } from './link'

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

// The page: its heading and opening paragraph, the tips in a box, then a
// link back to the tuner. `h.div` with no attributes is only a wrapper,
// there so that the function returns one Html. `max-w-prose` holds the text
// to a line length that reads comfortably, now that the page is as wide as
// the window (src/layout.ts).
//
// The tips are mapped from `HOW_TO_TIPS` with Effect's `Array.map`. They are
// not keyed: the list never changes, so there is nothing for a key to keep
// track of.
//
// The first paragraph gives the order of things: the tuning and the
// reference pitch can be chosen first, On / Off switches the tuner on, and
// the browser then asks for the microphone. It has to stay true to the
// ClickedPower handler in src/main.ts, the one place the tuner is started:
// someone who presses the button gets the browser's permission prompt, and
// should have been able to read why. Choosing a tuning or an A4 asks for
// nothing.
//
// `tunerRouter()` builds the path of the tuner's page, `/`.
/** The "How to use the tuner" page. */
export const view = (h: HtmlBuilder<Message>): Html =>
  h.div(
    [],
    [
      h.section(
        [h.Class('leading-relaxed max-w-prose')],
        [
          // The heading that names this page: focus moves here when the
          // page appears (src/page/link.ts, `pageHeadingAttributes`).
          h.h1(
            [
              ...pageHeadingAttributes(h),
              h.Class('font-semibold text-[24px] outline-none'),
            ],
            ['How to Use the Tuner'],
          ),
          h.p(
            [h.Class('mt-3 opacity-90')],
            [
              'You can choose your tuning and reference pitch first. Then press On / Off to switch the tuner on. The first time, your browser asks to use the microphone. Play a single string or note. The nearest note shows large, the needle reads how many cents sharp or flat it is (green within five), and the string of your tuning it is closest to lights up. Nothing is recorded.',
            ],
          ),
          h.div(
            [h.Class('border px-4 mt-5 pt-4 pb-5 rounded-sm')],
            [
              h.h2([h.Class('font-semibold text-[18px]')], ['Quick Tips']),
              h.ul(
                [h.Class('mt-3 list-disc space-y-2 pl-5 opacity-90')],
                Array.map(HOW_TO_TIPS, tip => h.li([], [tip])),
              ),
            ],
          ),
        ],
      ),
      h.p([h.Class('mt-6')], [textLink(tunerRouter(), 'Back to the Tuner', h)]),
    ],
  )
