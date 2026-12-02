// view.ts: every page, as a function of the Model.
//
// Where this file sits. A Foldkit app follows the Elm architecture: a Model
// holds all the state, `update` is the only place the state changes, and
// `view` turns the current Model into a description of the page. The Model,
// the Messages and `update` are in `src/main.ts`. This file is the view.
// Nothing in it changes state, opens the microphone or touches the DOM: every
// function takes data in and returns a description of HTML.
//
// What the runtime does with it. `src/entry.ts` hands `view` to
// `Runtime.makeApplication`. When `update` returns a new Model (a different
// object from the one it was given), the runtime calls `view` again, compares
// the result with the previous one (a virtual DOM) and patches only the
// differences into the page. The very first render is different: the page
// is already there, drawn by the build into the HTML file (the same `view`,
// run by src/entry.server.ts), and the runtime takes those elements over
// where another app would create them. A
// Message that leaves the Model as it was draws nothing. Renders are batched:
// however many Messages arrive between two animation frames, the view runs
// once, with the latest Model. That matters here, because the tuner sends
// about twenty readings a second.
//
// How an event gets back to `update`. The view never handles an event itself.
// It attaches a Message to an element (`onClick: Message.ClickedPower()`), or
// a function that builds a Message from the event's value
// (`onInput: value => Message.UpdatedA4Input({ value })`). When the event
// fires, the runtime dispatches that Message to `update`, `update` returns the
// next Model, and the page is drawn from it. Data flows one way:
// Model -> view -> Message -> update -> Model.
// The attributes that do this are `h.OnClick(message)` and
// `h.OnInput(value => message)`. This file never writes those two out,
// because its interactive parts all go through `@foldkit/ui` components,
// which call them for us with the Messages we pass in. It writes one handler
// by hand, for the Tab key in the settings menu (`leaveOnTab`, near
// `settingsMenuView`).
//
// Derived, not stored. The Model holds only what cannot be worked out: the
// power state, the last reading, the smoothed needle, the chosen tuning, A4.
// The note name and octave, the "sharp / flat / in tune" wording, the needle's
// position, the lit string and whether the A4 field is valid are all computed
// here on every render (the DISPLAY section below). A stored copy could fall
// out of step with the reading it came from. A derived value cannot. The
// design says the same under "Model". One thing on the page is not derived:
// the words a screen reader is told (`announcementView`), which depend on
// the last few readings and so are kept in the Model by `update`.
//
// The pages. The app has three, and the `route` field of the Model says
// which one is showing (src/route.ts). `view` draws what every page shares
// and hands the rest to the page's own view function:
//
//   view                     the title, the page ground, the "OK Tuner" heading
//     tunerPageView          route Tuner: the tuner, in this file
//     HowTo.view             route HowTo: src/page/howTo.ts
//     NotFound.view          route NotFound: src/page/notFound.ts
//
// The tuner's page is by far the largest, and the rest of this file is
// about it. Its layout, top to bottom, and the function that draws each
// part. The drawing in the design ("What is on screen") shows the same
// screen:
//
//   tunerPageView            the tuner, the intro line, the row of links
//     tunerView              the grey pedal body
//       screenView           the dark screen
//         levelView          input level bar             (ui: Meter)
//         powerLightView     the green light
//         readoutView        the middle of the screen
//           noteView         the big note and its octave
//           (inline)         the "Hz, cents, in tune" line
//           messagesView     words in place of a reading
//             startHintView  "Waiting for the microphone", on a slow start
//             failureView    the error line
//         needleView         the needle bar
//         scaleView          -50 / 0 / +50
//       announcementView     what a screen reader is told, off screen
//       stringsView          one chip per string of the tuning
//         stringView
//       controlsView
//         tuningPickerView   the tuning list             (ui: Listbox)
//         settingsMenuView   the three-dot menu          (ui: Popover)
//           a4FieldView      the A4 number field         (ui: Input)
//       powerButtonView      On / Off                    (ui: Button)
//       (inline)             the "OK Tuner 001" badge
//     (inline)               the link to the how-to page
//     installControlView     "Add to Home Screen", on a phone that can
//       installPromptView    the browser's prompt        (ui: Button)
//       installNoteView      the steps, on an iPhone     (ui: Popover)
//
// Conventions you will see throughout (FOLDKIT.md, "View" and "Code Style"):
//   - Every view function takes `h`, the Html builder, as its last parameter.
//   - `h.empty` renders nothing. There is no `null` or `&&` in the markup.
//   - A choice between pieces of markup is an exhaustive match
//     (`Option.match`, `Array.match`, `TunerState.match`): the compiler
//     insists that every case is handled.
//   - Keys appear in one place only: on the items of the mapped list that
//     changes with the Model (`stringView`). The switch between pages is
//     not keyed: each page is its own named view function, and Foldkit's
//     build gives each view function's output its own identity, so changing
//     page replaces the old page's DOM (FOLDKIT.md, "View").
//
// Read `src/main.ts` first: the Model, Message and TunerState used here are
// defined there. Then `src/scene.test.ts`, which drives this file through its
// roles and labels, shows what each part is expected to render.

// Effect ships its own `Array` and `Option` modules. Importing them under
// these names shadows JavaScript's global `Array` in this file, on purpose:
// `Array.map(items, f)` and `Array.match(items, {...})` below are Effect's
// functions, which take the array as their first argument.
// `Option<A>` is Effect's "maybe a value": either `Option.some(a)` or
// `Option.none()`. It stands in for `null` and `undefined`, and whoever reads
// one has to say what happens in both cases.
import { Array, Option } from 'effect'
// `foldkit/html` is the view layer's vocabulary:
//   - `Html`: one node of the virtual DOM, or `null`, which renders nothing.
//     Every view function below returns it.
//   - `Document`: what the top-level `view` returns: the page title together
//     with the `Html` of the body.
//   - `HtmlBuilder<Message>`: the type of `h`. Explained at `view` below.
//   - `childAttributes`: wraps attributes that are handed to a child
//     component. Explained at `tuningPickerView`.
import {
  type Document,
  type Html,
  type HtmlBuilder,
  childAttributes,
} from 'foldkit/html'

// `@foldkit/ui` is Foldkit's library of headless components. Headless means
// they supply behaviour, keyboard handling and ARIA attributes, and no styles:
// the app writes the Tailwind classes. Two kinds are used here.
//   - Button, Input and Meter are stateless helpers. You call
//     `X.view(config, h)` with a `toView` callback, and the helper calls it
//     back with ready-made groups of attributes to spread onto your own
//     elements. They have no Model and no Messages of their own.
//   - Popover, and Listbox (which arrives as `TuningListbox` from main.ts),
//     are Submodels: components with their own Model, Messages and `update`.
//     Their state is kept in our Model and they are embedded with
//     `h.submodel`. See `tuningPickerView` and `settingsMenuView`.
import { Button, Input, Meter, Popover } from '@foldkit/ui'

// The other two pages. Each file exports a function called `view`, so they
// are imported as namespaces: `HowTo.view(h)`.
// The footer and the header, drawn under and over every page.
import * as Footer from './footer'
import * as Header from './header'
// The four icons. Each is a function from a class name to an inline SVG.
import * as Icon from './icon'
// What the "Add to Home Screen" control can offer on this device: the
// tagged union the control is drawn from.
import { InstallOffer } from './install'
// The one rule for "in tune", and the words for what the tuner says aloud.
// `update` reads the same rule, which is why it is in a file of its own and
// not here: see IN TUNE below.
import {
  IN_TUNE_EDGE_CENTS,
  type Intonation,
  announcementText,
  intonationOf,
  intonationWord,
  wholeCents,
} from './intonation'
// The classes of the frame every screen is drawn in: the page ground, the
// `<main>` and the block the content sits in. The crash screen (src/crash.ts) reads the
// same three, so it looks like the site without calling this file.
import { COLUMN_CLASS, MAIN_CLASS, PAGE_CLASS } from './layout'
// From main.ts: the `Model` this file reads, the `Message` constructors it
// attaches to elements, `TunerState` (the tagged union for booting, off,
// starting, listening and failed), `TuningListbox` (the Listbox bound to our
// `Tuning` type) and `AttachA4SelectOnFocus` (a Mount: see `a4FieldView`).
import {
  AttachA4SelectOnFocus,
  Message,
  type Model,
  TunerState,
  TuningListbox,
} from './main'
// Turns the kind of microphone failure held in the Model into the sentence
// shown to the person.
import { failureSentence } from './microphone'
import * as BuiltWith from './page/builtWith'
import * as HowTo from './page/howTo'
import { LINK_CLASS, pageHeadingAttributes, textLink } from './page/link'
import * as NotFound from './page/notFound'
import * as Privacy from './page/privacy'
// Pure note arithmetic: the nearest note to a frequency, the frequency of a
// MIDI note, and a note's name. No Foldkit in there.
import {
  type Note,
  frequencyOfMidi,
  noteFromFrequency,
  noteName,
  spokenNoteLabel,
} from './pitch'
// The limits of the A4 field, and the parser that decides whether what was
// typed is a usable A4.
import { A4_MAX, A4_MIN, parseA4 } from './preferences'
// The routes: `AppRoute` to tell the pages apart, and `howToRouter` to build
// the path of the how-to page for the link to it.
import {
  AppRoute,
  builtWithRouter,
  howToRouter,
  privacyRouter,
  tunerRouter,
} from './route'
// The live site's address, for each page's canonical address.
import { SITE_ORIGIN } from './site'
// The list of tunings, two lookups (a tuning by its id, and the string of a
// tuning that is nearest to a note), and the key of a string chip.
import {
  TUNINGS,
  type Tuning,
  nearestString,
  stringKey,
  tuningById,
} from './tuning'

// CONSTANT

// The needle bar covers 50 cents either side of the note. A cent is a
// hundredth of a semitone, so 50 is halfway to the next note, and
// `noteFromFrequency` never reports more: past that, the next note is nearer.
const NEEDLE_RANGE_CENTS = 50
// The input level runs from 0 to 1. Multiplied by this, it is the width of the
// level bar's fill in per cent, so the loudest input fills half the bar, as
// it does in the original tuner.
const LEVEL_BAR_SCALE = 50
// A non-breaking space (U+00A0), shown in place of the note and of the detail
// line while nothing is heard. An ordinary space on its own would take up no
// room at all. This one is laid out like a letter, so the line keeps its box.
const NON_BREAKING_SPACE = ' '
// What the tuner says when a start has gone on for a while (`startHintView`).
// The usual cause is the browser's permission prompt, which the person may
// not have noticed. The app cannot be sure a prompt is open, hence "if":
// the same line shows when the audio itself is slow to start.
const WAITING_FOR_MICROPHONE =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'
// What the tuning picker is, as a word. It is in the page twice over, both
// times off screen: inside the picker's button, where it starts the
// button's accessible name, and as the name of the open list, which points
// at it by this id (`tuningPickerView`).
const TUNING_NAME = 'Tuning'
const TUNING_NAME_ID = 'tuning-name'
// The name of the settings button, and of the menu it opens.
const SETTINGS_NAME = 'Tuner settings'
// The id of the A4 field. The label's `for` points at it, and the settings
// menu focuses it on opening (`settingsMenuView`).
const A4_INPUT_ID = 'a4-input'

// What the tuner is, in two sentences. It is used twice: as the line under
// the tuner on the home page, and as that page's description for search
// engines and link previews (`pageDescription` below), so the two cannot
// drift apart. The web app manifest says the same sentence a third time
// (public/manifest.webmanifest), and src/site.test.ts holds it to this one.
const TUNER_TEXT =
  'OK Tuner is a free chromatic instrument tuner that works in the browser. Designed for guitar, bass, ukulele and other stringed instruments.'

// The words on the control that puts the site on a phone's home screen,
// and the name of the note it opens on an iPhone. They are Apple's own
// words for the item in its Share menu, and Chrome on Android uses nearly
// the same ("Add to Home screen").
const ADD_TO_HOME_SCREEN = 'Add to Home Screen'
// The id of the note's heading, which the note is named by.
const INSTALL_NOTE_TITLE_ID = 'install-note-title'
// The steps on an iPhone or iPad, kept as data like the how-to page's
// tips. No page can start this there, in any browser, so the person does
// it by hand (the design, "What the sources say").
//
// The words have to hold for every browser on iOS, and for more than one
// version of Safari. Each browser has a Share button, in a different
// place: Chrome's is in the address bar, and Safari's is in its toolbar
// or, in its compact layout, inside a menu button beside the address.
// Apple's own guide calls that button "More" for iOS 26 and "Page Menu"
// for iOS 27, so the step names neither. The item itself is called the
// same in all of them.
const INSTALL_STEPS: ReadonlyArray<string> = [
  'Tap Share in your browser. If you see no Share button, look in the menu beside the address.',
  `Scroll down the list and tap ${ADD_TO_HOME_SCREEN}.`,
  'Tap Add.',
]
// For when the Share list has no such item. In Safari it can be switched
// off, and is switched on again under "Edit Actions" at the end of the
// list (Apple's guide says so). A browser built into another app may not
// offer it at all, nor does any browser but Safari before iOS 16.4.
const INSTALL_FALLBACK = `If ${ADD_TO_HOME_SCREEN} is not in the list, look under Edit Actions at its end, or open this page in Safari.`

// DISPLAY

// This section is the "derive, do not store" step. `toDisplay` turns the Model
// into a flat record shaped for drawing, and the view functions read that
// record, not the Model's tagged union. The case analysis (booting, off, starting,
// listening, failed) then happens in one place and the markup below stays
// free of it. `Heard` and `Display` are plain TypeScript types. The fields of
// the Model must be Effect Schemas, but values derived from it need not be
// (FOLDKIT.md, "Project Conventions").

// What the tuner is hearing right now, when it hears a note at all.
//   frequency    the detected pitch in Hz, straight from the Model.
//   note         the nearest note (name, octave, MIDI number). Derived here
//                from the frequency and the A4 setting.
//   needleCents  how far the needle is from that note, in cents. From the
//                Model: `update` smooths it from reading to reading. Only
//                the needle marker's position reads it.
//   shownCents   derived: the needle as a whole number of cents, which is
//                the number the detail line prints (`wholeCents`).
//   intonation   derived from `shownCents`: flat, in tune or sharp. See IN
//                TUNE below.
//   isInTune     the same answer as a yes or no, for the three places that
//                only choose between two colours.
type Heard = Readonly<{
  frequency: number
  note: Note
  needleCents: number
  shownCents: number
  intonation: Intonation
  isInTune: boolean
}>

// IN TUNE
//
// One rule, in one place, and the place is src/intonation.ts: the needle,
// rounded to a whole cent (`wholeCents`), is flat, in tune or sharp
// (`intonationOf`). It is there and not here because `update` needs the
// same answer, for what a screen reader is told, and src/main.ts cannot
// import this file. The header of that file has the rule in full.
//
// Four things on the page say "in tune": the word in the detail line, the
// needle marker's colour, the lit string chip's colour, and the green zone
// of the needle bar. The first three read `intonation` or `isInTune` from
// the `Heard` record that `toDisplay` builds, and the zone is drawn from
// `IN_TUNE_EDGE_CENTS`. Nothing in this file compares cents with a number.
// Keep it so: a second comparison written somewhere else is how the number
// and the word once came apart.

// Everything the screen needs, whichever state the tuner is in.
// A name that starts with `maybe` holds an `Option`: that is the project's
// convention (FOLDKIT.md, "Code Style"). `maybeHeard` is None when no note is
// sounding, and `maybeFailure` is None unless the microphone failed.
//   isStarting      the On / Off button was pressed and the microphone is
//                   not open yet.
//   isStartingSlow  the same, and it has been so for more than 1.2 seconds
//                   (`isSlow` in the Model's `Starting` state). Never true
//                   unless `isStarting` is.
//   maybeSpoken     the words in the live region for a screen reader, such
//                   as "E2, flat". None while there is nothing to say. It
//                   is not derived from `maybeHeard`: the Model holds it,
//                   because it lags the screen on purpose
//                   (`announcementView`).
type Display = Readonly<{
  isBooting: boolean
  isListening: boolean
  isStarting: boolean
  isStartingSlow: boolean
  level: number
  maybeHeard: Option.Option<Heard>
  maybeSpoken: Option.Option<string>
  maybeFailure: Option.Option<string>
}>

// The display of a tuner that is off: nothing lit, nothing heard, no error.
// The other states are written as this record with their differences spread
// over it.
const quietDisplay: Display = {
  isBooting: false,
  isListening: false,
  isStarting: false,
  isStartingSlow: false,
  level: 0,
  maybeHeard: Option.none(),
  maybeSpoken: Option.none(),
  maybeFailure: Option.none(),
}

// Model -> Display.
//
// `TunerState` was declared in main.ts with Foldkit's `defineTaggedUnion`,
// which gives the union a `match` function: one handler per variant, each
// handed that variant's fields, and a compile error if a variant is left out.
// It does the job of `switch (state._tag)`, and a variant added to the union
// later cannot be forgotten here.
//
// Note what is worked out here and never kept in the Model: the note (from
// the frequency and `model.a4`, so a change of A4 renames the note on the next
// render with no extra code), `shownCents`, `intonation` and `isInTune`.
const toDisplay = (model: Model): Display =>
  TunerState.match(model.tuner, {
    // Drawn like Off, with one difference: the power button, the tuning
    // picker and the settings menu are disabled.
    Booting: () => ({ ...quietDisplay, isBooting: true }),
    Off: () => quietDisplay,
    // `attempt`, the other field of this state, is `update`'s business: the
    // view has no use for which start this is.
    Starting: ({ isSlow }) => ({
      ...quietDisplay,
      isStarting: true,
      isStartingSlow: isSlow,
    }),
    Listening: ({ level, maybeReading, needleCents, announcer }) => ({
      ...quietDisplay,
      isListening: true,
      level,
      // `Option.map(option, f)` applies `f` to the value if there is one and
      // passes None through untouched. So "no reading" becomes "nothing
      // heard" without an `if`.
      // `shownCents`, `intonation` and `isInTune` are worked out here,
      // once, for everything that draws from them (IN TUNE above).
      maybeHeard: Option.map(maybeReading, ({ frequency }) => {
        const shownCents = wholeCents(needleCents)
        const intonation = intonationOf(shownCents)

        return {
          frequency,
          note: noteFromFrequency(frequency, model.a4),
          needleCents,
          shownCents,
          intonation,
          isInTune: intonation === 'InTune',
        }
      }),
      // The one thing here that is read and not worked out: what `update`
      // has decided a screen reader should be told, put into words.
      maybeSpoken: Option.map(announcer.maybeSpoken, announcementText),
    }),
    // The Model stores the kind of failure (refused, unsupported, unexpected)
    // and not a sentence, because `update` has to tell a refusal from a fault
    // to decide whether to report it. The wording is the view's business.
    // FINDINGS.md, "A caught failure is reported by a Command".
    Failed: ({ failure }) => ({
      ...quietDisplay,
      maybeFailure: Option.some(failureSentence(failure)),
    }),
  })

// The line under the note: the frequency, the cents and the word, joined by
// middle dots. The cents are `shownCents`, already a whole number. A
// negative number prints its own minus sign, so only the plus has to be
// added, and zero gets neither: "0 cents".
//
// The last word is "in tune", "sharp" or "flat" (`intonationWord`). It
// comes from `intonation`, which was worked out from the same whole number
// the line prints and never from the needle itself, so the word cannot
// contradict the number beside it.
const detailLine = (heard: Heard): string => {
  const sign = heard.shownCents > 0 ? '+' : ''

  return `${heard.frequency.toFixed(1)} Hz · ${sign}${heard.shownCents} cents · ${intonationWord(heard.intonation)}`
}

// Where the needle marker sits, as a CSS `left` percentage. The cents are
// clamped to the bar's range and then shifted, so that -50 cents is 0%, 0 is
// 50% (the centre line) and +50 is 100%.
const needleLeft = (needleCents: number): string => {
  const clamped = Math.max(
    -NEEDLE_RANGE_CENTS,
    Math.min(NEEDLE_RANGE_CENTS, needleCents),
  )

  return `${NEEDLE_RANGE_CENTS + clamped}%`
}

// VIEW

// `view` is the function Foldkit calls to draw the page. `src/entry.ts` passes
// it to `Runtime.makeApplication({ ..., view })`, and the runtime calls it
// with two arguments.
//
//   model  the current Model, as `update` last returned it.
//   h      the Html builder. Everything on the page is made by calling
//          something on `h`:
//
//            h.div(attributes, children)   an element: one function per tag
//            h.Class('...')                an attribute: capitalised names
//            h.AriaLabel('...')
//            h.OnClick(message)            an event handler is an attribute too
//            h.empty                       nothing at all
//            h.keyed('li')(key, ...)       an element with a key
//            h.submodel({...})             an embedded child component
//
//          An element takes an array of attributes, then an optional array of
//          children. A child is more Html or a plain string, and a string
//          becomes a text node. With no children, leave the second array out:
//          `h.div([h.Class('...')])`.
//
// `h` has the type `HtmlBuilder<Message>`. The type parameter is the set of
// Messages its event handlers may carry, so a handler holding anything that is
// not one of our Messages does not compile. The runtime supplies the builder.
// Application code never constructs one, and a helper view function receives
// it as its last parameter (FOLDKIT.md, "View"), which is why every function
// below ends with `h: HtmlBuilder<Message>`.
//
// The return value is a `Document`, not bare Html, because an app made with
// `makeApplication` owns the whole page:
//
//   title  the runtime writes it to `document.title` after a render, if it
//          differs from the title showing. Here it changes with the page
//          (`pageTitle` below).
//   body   the Html of the page. Its root element, the outer <div>, is the
//          app's root in the document: the build writes it into the HTML
//          file, and the runtime patches it where it stands.
//
// `Document` also has optional `lang`, `dir`, `canonical` and `ogUrl` fields.
// They are left out here, and the runtime leaves alone what it is not given,
// so the `lang="en"` that src/entry.server.ts gives the document stays.
//
// The title is a function of the route, and so is the page: both are an
// exhaustive `AppRoute.match`, so a route added to src/route.ts stops this
// file compiling until it has a title and a page.

// The build writes each page's title into its HTML file from this, and the
// runtime keeps the tab's title in step as the page changes. The tuner's
// page carries the site's full name. The other pages put their own name
// first. `pageTitle` is exported for
// src/view.test.ts: a scene renders the body and cannot see the title.
/** The text of the browser tab for each page. */
export const pageTitle = (route: AppRoute): string =>
  AppRoute.match(route, {
    Tuner: () => 'OK Tuner | Chromatic Instrument Tuner',
    HowTo: () => 'How to use the tuner | OK Tuner',
    BuiltWith: () => 'Built with | OK Tuner',
    Privacy: () => 'Privacy | OK Tuner',
    NotFound: () => 'Page not found | OK Tuner',
  })

// One sentence about each page, for a search result and for the preview of
// a shared link. The view itself does not use it: a description is a tag
// in the document's head, which the build writes (src/entry.server.ts).
// It lives here, beside the title, so that a new page is given both.
/** The description of each page, as search engines and link previews show it. */
export const pageDescription = (route: AppRoute): string =>
  AppRoute.match(route, {
    Tuner: () => TUNER_TEXT,
    HowTo: () =>
      'How to use OK Tuner: switch it on, play one string, and read the note, the needle and the nearest string of your tuning.',
    BuiltWith: () =>
      'What OK Tuner is made of: Foldkit, Effect, the Web Audio API and the rest, all of it open source.',
    Privacy: () =>
      'What OK Tuner does with data: the sound never leaves your device, there are no ads and no cookies, and visits and page speed are measured without identifying anyone.',
    NotFound: () => 'There is no page at this address.',
  })

// The canonical address of a page: the one address that search engines
// should list for it. It is always on the live site (`SITE_ORIGIN`), built
// from the same routers as the links, so it cannot drift from them.
//
// The not-found page has none, which is what `Option.none()` says: it is
// not a page with an address of its own, and it should never be listed.
// Foldkit's `Document` has a `canonical` field for this, and leaves the
// page without one when the view gives none.
/** The canonical address of a page, if it has one. */
export const canonicalOf = (route: AppRoute): Option.Option<string> =>
  AppRoute.match(route, {
    Tuner: () => Option.some(`${SITE_ORIGIN}${tunerRouter()}`),
    HowTo: () => Option.some(`${SITE_ORIGIN}${howToRouter()}`),
    BuiltWith: () => Option.some(`${SITE_ORIGIN}${builtWithRouter()}`),
    Privacy: () => Option.some(`${SITE_ORIGIN}${privacyRouter()}`),
    NotFound: () => Option.none(),
  })

// The body: a dark page ground (`bg-oxford-dark`, a colour defined in
// styles.css) holding three things, one above the other: the header with
// the brand, the `<main>` with the page the route names, and the footer.
// Each fills the width the page leaves and starts at its left edge
// (src/layout.ts). The header and the
// footer sit outside the `<main>`, which is what makes each a landmark of
// its own (src/header.ts, src/footer.ts). All three are the same on every
// page, so they are drawn here once.
//
// Every page draws its own `<h1>`, which names that page. The site's name
// is the brand in the header, not a heading.
//
// The outer `<div>` is a column as tall as the window (`flex min-h-screen
// flex-col`), and the `<main>` takes whatever height the footer leaves
// (`flex-1`), so the footer sits at the bottom of a short page. Those
// classes are the three constants of src/layout.ts.
//
// `Header.view([], h)`: the first argument is extra attributes for the
// brand link. A page needs none. The crash screen passes one
// (src/header.ts).
//
// Composition is a function call. There are no components to register and
// no props objects: a page, or a part of one, is a function that returns
// Html, given what it needs and the builder. `tunerPageView` needs the
// Model, and the other pages and the footer need nothing but the builder.
export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: pageTitle(model.route),
  // The spread adds `canonical` when the page has one and nothing when it
  // has not. The runtime writes it to the page's `<link rel="canonical">`,
  // and the build writes it into the file, with an Open Graph address to
  // match (src/entry.server.ts).
  ...Option.match(canonicalOf(model.route), {
    onNone: () => ({}),
    onSome: canonical => ({ canonical }),
  }),
  body: h.div(
    [h.Class(PAGE_CLASS)],
    [
      Header.view([], h),
      h.main(
        [h.Class(MAIN_CLASS)],
        [
          h.div(
            [h.Class(COLUMN_CLASS)],
            [
              AppRoute.match(model.route, {
                Tuner: () => tunerPageView(model, h),
                HowTo: () => HowTo.view(h),
                BuiltWith: () => BuiltWith.view(h),
                Privacy: () => Privacy.view(h),
                NotFound: () => NotFound.view(h),
              }),
            ],
          ),
        ],
      ),
      Footer.view(h),
    ],
  ),
})

// The tuner's page: its heading, the tuner, and under it two sentences
// about what this is and a row of links: the how-to page and, on a phone
// that can use it, "Add to Home Screen". The tuner comes first: it is what
// a visitor came for, and on a phone it is on screen at once. The how-to
// text itself was here until it moved to a page of its own.
//
// The heading is there and not shown. Every page has one `<h1>` that names
// it, for a screen reader's list of headings and as the place focus moves
// to when the page appears (`pageHeadingAttributes`). The home page needs
// no title above the tuner for someone looking at it, so the heading takes
// Tailwind's `sr-only` class: in the page, read out, and off screen.
//
// The link is an ordinary `<a>` (src/page/link.ts), and `howToRouter()`
// builds its path, `/how-to`.
//
// The paragraph with the two sentences is shown from the `sm` width up
// (640 pixels) and not on a phone, where the first screen is the tuner
// and the link under it (Kevin, 2026-12-02). It is not removed there:
// `sr-only` keeps an element in the page, one pixel in size and clipped,
// so a screen reader still reads it and a search engine still finds it,
// and `sm:not-sr-only` undoes that on a wider window. `sm:mt-7` is the
// space above it, needed only where it shows. The sentences are also the
// page's description in the `<head>` (`pageDescription` below), at every
// width.
//
// The row is a `<div>` after the paragraph, laid out with flexbox: the
// link, then the control to its right, with a gap between. The control is
// not there in the page as the build draws it, and on most devices never
// arrives. When it does, it takes its place at the end of a row that is
// already as tall as a line of text, so nothing under the row moves. The
// row wraps (`flex-wrap`) if a window is ever too narrow for both. At 320
// pixels it is not: the two need 257 of the 288 there are.
//
// The row is not inside the `<p>`, where the link used to be. The note
// that the control opens on an iPhone is a block with a heading and a
// list, which a paragraph may not contain.
//
// `data-tuner-links` is for the tests and the browser checks to find the
// row by.
const tunerPageView = (model: Model, h: HtmlBuilder<Message>): Html =>
  h.div(
    [],
    [
      h.h1([...pageHeadingAttributes(h), h.Class('sr-only')], ['Tuner']),
      tunerView(model, h),
      h.p(
        [
          h.Class(`
            max-w-[600px]
            opacity-90
            sr-only
            sm:not-sr-only
            sm:mt-7`),
        ],
        [TUNER_TEXT],
      ),
      h.div(
        [
          h.DataAttribute('tuner-links', ''),
          h.Class(
            'mt-5 mb-5 flex max-w-[600px] flex-wrap items-baseline gap-x-6 gap-y-2 text-[0.9em] text-blue-200',
          ),
        ],
        [
          textLink(howToRouter(), 'Instructions', h),
          installControlView(model, h),
        ],
      ),
    ],
  )

// ADD TO HOME SCREEN

// The control that puts the site on a phone's home screen, drawn from the
// one field of the Model that says what it can do (`InstallOffer` in
// src/install.ts). `InstallOffer.match` is the union's exhaustive matcher:
// one handler for each of the four states, and a compile error here if a
// fifth is added.
//
//   Unavailable  nothing is drawn. `h.empty` is how a view says so. This
//                is the state of the first Model, so the page the build
//                writes has no control in it, and neither has any page on
//                a desktop.
//   Promptable   a button that shows the browser's own install prompt.
//   Prompting    the same button while that prompt is open, disabled.
//   Explainable  a button that opens a note with the steps (an iPhone).
//
// Each arm is a named view function. Foldkit gives the output of each view
// function an identity of its own, so when the state changes the old
// button is taken out and the new one put in, and nothing of the one
// lingers in the other (FOLDKIT.md, "View").
//
// The view does not ask what the device is. It has no way to: a view is
// given the Model and the builder, and the answer was put in the Model by
// a Command (`DetectInstallOffer` in src/main.ts).
const installControlView = (model: Model, h: HtmlBuilder<Message>): Html =>
  InstallOffer.match(model.installOffer, {
    Unavailable: () => h.empty,
    Promptable: () => installPromptView(false, h),
    Prompting: () => installPromptView(true, h),
    Explainable: () => installNoteView(model, h),
  })

// The look of the control: a button drawn like the text links beside it,
// since that is the company it keeps. `LINK_CLASS` (src/page/link.ts) is
// the look of those links. A `<button>` in this project already has no
// border and no ground, and takes the font and colour of the text around
// it (Tailwind's base styles), so the link's classes are all it needs.
//
// In the row, the button and the link are each as tall as a line of the
// row's text, a little over 24 pixels, which is the least a control
// pressed with a finger should be (WCAG 2.2, 2.5.8).
//
// It is a button and not a link because it does something here, where a
// link goes somewhere. A screen reader says which, and the keyboard
// follows: a button answers to Space as well as Enter.
const INSTALL_CONTROL_CLASS = LINK_CLASS

// The control where the browser lets a page start the installation: Chrome,
// Edge and Samsung Internet on Android.
//
// `Button` from `@foldkit/ui` is the same helper as the On / Off button's.
// A press dispatches `ClickedAddToHomeScreen`, a fact, and `update`
// answers with the Command that calls the browser's `prompt()`. Nothing
// here calls it: the view could not, and does not hold the event.
//
// While the browser's prompt is open the button is disabled, as the On /
// Off button is while the tuner is starting: Button then leaves the click
// handler off and marks the button `aria-disabled="true"`, so a second
// press sends nothing. It stays in the page meanwhile, so that the focus
// has somewhere to be when the prompt closes. The cursor is chosen here,
// because Button does not use the native `disabled` attribute and a
// browser would otherwise go on showing a pointing hand.
const installPromptView = (
  isPrompting: boolean,
  h: HtmlBuilder<Message>,
): Html =>
  Button.view(
    {
      onClick: Message.ClickedAddToHomeScreen(),
      isDisabled: isPrompting,
      toView: attributes =>
        h.button(
          [
            ...attributes.button,
            h.Class(
              `${INSTALL_CONTROL_CLASS} ${isPrompting ? 'cursor-default' : 'cursor-pointer'}`,
            ),
          ],
          [ADD_TO_HOME_SCREEN],
        ),
    },
    h,
  )

// The control on an iPhone or iPad, where no page can start the
// installation: a button that opens a short note saying how.
//
// It is a Popover from `@foldkit/ui`, embedded exactly as the settings
// menu is (`settingsMenuView`, which explains `h.submodel`, the bundles of
// attributes and the Mounts). The Popover brings what the note needs:
//   - the button says whether the note is open (`aria-expanded`), and a
//     second press closes it;
//   - on opening, focus moves into the panel, which is how a screen reader
//     comes to read it. The panel's Mount does that, once it has placed
//     the panel;
//   - Escape closes it, and so does a tap anywhere outside it, which lands
//     on the backdrop;
//   - on closing, focus goes back to the button (the Popover's
//     `FocusButton` Command).
// Its state, open or closed, is the Popover's own Model, `installNote`.
//
// Two things differ from the settings menu.
//
// The button has visible words, so it takes no `ariaLabel`: its name is
// what is on it (AGENTS.md, "Screen readers and keyboard").
//
// And the panel stays where it is drawn: `portal: false` in the anchor.
// By default a Popover moves its open panel to the start of `<body>`, so
// that no ancestor can clip it. That is what made Tab in the settings
// menu jump to the top of the page, and what leaves that menu outside
// every landmark. Nothing round this row clips, so the note does not need
// moving, and left in place it follows its button in the document: Tab
// goes from the button to the note, to Close, and on to the footer, with
// no handler of ours, and the note is inside `<main>`. (Tabbing out of the
// panel closes it, which is the Popover's doing.) The backdrop is still
// moved, by its own Mount: it is an empty layer over the whole window.
//
// `placement: 'top-start'` opens the note above the button with their left
// edges in line, over the paragraph and not over the footer. The Popover
// flips it below when there is no room above, and `padding` keeps it 16
// pixels inside the window's edges. `gap` is the space between the button
// and the note.
const installNoteView = (model: Model, h: HtmlBuilder<Message>): Html =>
  h.submodel({
    slotId: model.installNote.id,
    model: model.installNote,
    view: Popover.view,
    viewInputs: {
      anchor: { placement: 'top-start', gap: 8, padding: 16, portal: false },
      toView: ({ button, panel, backdrop, isVisible }) =>
        // `relative` makes this wrapper what the panel is positioned
        // against.
        h.div(
          [h.Class('relative')],
          [
            h.button(
              [...button, h.Class(`${INSTALL_CONTROL_CLASS} cursor-pointer`)],
              [ADD_TO_HOME_SCREEN],
            ),
            // As in the settings menu: zero or two more children, in the
            // page only while the note is open, with the same z-index
            // classes (`tuningPickerView` explains them).
            ...(isVisible
              ? [
                  h.div([...backdrop, h.Class('fixed inset-0 z-10')]),
                  // The panel can take focus, and focus is put on it when
                  // it opens, so it has a role and a name. `dialog` is the
                  // role of a window over the page that holds something to
                  // read or do. It is named by its own heading
                  // (`aria-labelledby`), so a screen reader that lands on
                  // it says "Add to Home Screen, dialog". It is not a
                  // modal one: the page behind it can still be reached.
                  //
                  // The width is 18rem, or the window less a margin on a
                  // phone narrower than that, so the note fits 320 pixels.
                  h.div(
                    [
                      ...panel,
                      h.Role('dialog'),
                      h.AriaLabelledBy(INSTALL_NOTE_TITLE_ID),
                      h.Class(
                        'z-20 w-72 max-w-[calc(100vw-2rem)] rounded-md bg-oxford px-4 pt-3 pb-4 text-[14px] leading-snug text-blue-100/90 shadow-lg shadow-oxford-950',
                      ),
                    ],
                    [
                      h.h2(
                        [h.Id(INSTALL_NOTE_TITLE_ID), h.Class('font-semibold')],
                        [ADD_TO_HOME_SCREEN],
                      ),
                      // An ordered list: the steps are done in order, and
                      // a screen reader says "1 of 3". Not keyed, because
                      // the list never changes.
                      h.ol(
                        [h.Class('mt-2 list-decimal space-y-1 pl-5')],
                        Array.map(INSTALL_STEPS, step => h.li([], [step])),
                      ),
                      h.p([h.Class('mt-3')], [INSTALL_FALLBACK]),
                      installNoteCloseView(h),
                    ],
                  ),
                ]
              : []),
          ],
        ),
    },
    toParentMessage: message => Message.GotInstallNoteMessage({ message }),
  })

// The note's Close button: the way out for someone who does not know that
// Escape or a tap outside would do. It is our markup inside the Popover's
// panel, so its Message is ours, `ClickedCloseInstallNote`, and `update`
// closes the note with the Popover's own `close`
// (`foldInstallNoteClose` in src/main.ts): the note ends as it does with
// Escape, and focus returns to the control.
const installNoteCloseView = (h: HtmlBuilder<Message>): Html =>
  Button.view(
    {
      onClick: Message.ClickedCloseInstallNote(),
      toView: attributes =>
        h.button(
          [
            ...attributes.button,
            h.Class(
              'mt-3 cursor-pointer rounded-md border border-blue-100/20 bg-blue-300/5 px-3 py-1 hover:bg-blue-300/15',
            ),
          ],
          ['Close'],
        ),
    },
    h,
  )

// The grey pedal body and everything on it.
//
// This is where the Model becomes the two derived values that the rest of the
// view works from: `display` (the DISPLAY section) and `tuning`, the full
// record for the id held in the Model. `tuningById` falls back to standard
// guitar for an id it does not know.
//
// The children are listed in the order they appear on the pedal, top to
// bottom. Each view function is given only what it draws from, so its
// signature says what it depends on.
const tunerView = (model: Model, h: HtmlBuilder<Message>): Html => {
  const display = toDisplay(model)
  const tuning = tuningById(model.tuningId)

  return h.section(
    [
      // An `aria-label` on a <section> makes it a named region, which
      // assistive technology can list and jump to.
      h.AriaLabel('Tuner'),
      // `relative` is what the absolutely positioned badge at the bottom
      // right is placed against. It has a side effect that explains the
      // z-index classes further down: see `tuningPickerView`.
      h.Class(
        'relative min-h-[380px] w-full max-w-[600px] rounded-md bg-slate-400 bg-linear-to-b from-slate-500/10 via-slate-500/60 to-slate-500/80 px-5 py-5 shadow-xl shadow-oxford-950',
      ),
    ],
    [
      screenView(display, h),
      announcementView(display, h),
      stringsView(tuning, model.a4, display, h),
      controlsView(model, tuning, display, h),
      powerButtonView(display, h),
      // The model badge. `pointer-events-none` and `select-none` make it part
      // of the casing: it cannot be clicked or selected.
      h.div(
        [
          h.Class(
            'pointer-events-none absolute right-3 bottom-3 text-[12px] font-semibold text-oxford uppercase opacity-90 select-none',
          ),
        ],
        ['OK Tuner 001'],
      ),
    ],
  )
}

// The dark screen.
//
// Three nested divs draw the bezel: a faint outer border, a black rim, and the
// screen itself. `pointer-events-none`: nothing on the screen is interactive.
// The screen is a one-column grid whose rows are, in order: the level bar with
// the power light, the readout (the note and the detail line, or a line of
// words in their place), the needle and the scale. The screen has a fixed
// height (`h-[165px]`) and so have the rows whose content comes and goes, so
// nothing moves when a note appears or disappears, or when the tuner has
// something to say.
//
// `data-tuner-screen` is for the tests, which check that the waiting line
// and the failure line are drawn inside this element: a bare div has no
// role or name to be found by.
const screenView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('rounded-[8px] border-2 border-blue-200/10')],
    [
      h.div(
        [h.Class('rounded-[7px] bg-black p-[2px]')],
        [
          h.div(
            [
              h.DataAttribute('tuner-screen', ''),
              h.Class(
                'pointer-events-none relative grid h-[165px] place-items-center gap-1 rounded-md bg-oxford-900 bg-linear-to-br from-oxford-900 to-oxford-850 px-4 pt-2 pb-5',
              ),
            ],
            [
              h.div(
                [
                  h.Class(
                    'grid w-full grid-cols-[1fr_auto] items-center gap-3',
                  ),
                ],
                [levelView(display, h), powerLightView(display, h)],
              ),
              readoutView(display, h),
              needleView(display, h),
              scaleView(display, h),
            ],
          ),
        ],
      ),
    ],
  )

// The middle of the screen: the note, the detail line under it, and, laid
// over the two, the place for a line of words (`messagesView`).
//
// It is a grid of its own with the same gap as the screen's (`gap-1`), so
// the note and the detail line sit exactly where they did when they were
// rows of the screen itself: 56 pixels, a gap of 4, and 20. That makes this
// block 80 pixels tall in every state, because both rows have fixed heights
// and show a non-breaking space when there is nothing to show.
//
// `relative` is what the layer of words is placed against. The layer is
// `absolute`, which takes it out of the flow: it covers this block and adds
// nothing to its height. That is how a sentence can appear on the screen
// without the screen, the pedal or the page under it moving at all.
//
// The two never show together. A note is heard only while the tuner is
// listening, and the words belong to starting and to a failure
// (`toDisplay`). So the layer is drawn over rows that are empty whenever it
// has something in it.
const readoutView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('relative grid w-full place-items-center gap-1')],
    [
      noteView(display, h),
      // The detail line. `tabular-nums` gives every digit the same
      // width, so the text does not shimmer as the numbers change.
      // `whitespace-nowrap` keeps it on one line: its row is 20 pixels
      // tall, and a second line was drawn over the needle. That happened
      // on a 320 pixel phone, where the line is wider than the 208 pixels
      // the screen gives it. So below 360 pixels the type is a pixel
      // smaller (`text-[12px] min-[360px]:text-[13px]`), and the last few
      // pixels of the longest line run into the screen's own padding,
      // evenly on both sides, which there is room for.
      h.div(
        [
          h.Class(
            'h-[20px] font-mono text-[12px] whitespace-nowrap tabular-nums opacity-85 min-[360px]:text-[13px]',
          ),
        ],
        [
          // `Option.match` is how an Option is read: one function for
          // "nothing" and one for "something", both returning the
          // same type. Here both return a string, which becomes the
          // div's text. `onSome: detailLine` passes the function
          // itself, since it already takes a `Heard`.
          Option.match(display.maybeHeard, {
            onNone: () => NON_BREAKING_SPACE,
            onSome: detailLine,
          }),
        ],
      ),
      messagesView(display, h),
    ],
  )

// The input level bar, built with `Meter` from `@foldkit/ui`.
//
// Meter is one of the stateless helpers: no Model, no Messages. Button and
// Input further down work the same way, in four steps:
//
//   1. We call `Meter.view(config, h)`, passing our own builder `h`.
//   2. Meter works out the attributes that make the element accessible.
//   3. It calls our `toView` with those attributes, in named groups.
//   4. We return whatever markup we like, spreading each group onto the
//      element it is meant for and adding our classes.
//
// What Meter provides, in the `attributes.meter` group: `role="meter"`,
// `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow` (the value,
// clamped to that range), the `aria-label`, the element's id, and
// `data-value`, `data-min` and `data-max` as hooks for styling. A screen
// reader gets a meter named "Input level" with a value.
// What the app provides: the two divs and their classes.
//
// Meter also offers a `fill` group (an inline width that matches the value)
// and a `label` group (an id for a visible label). Neither is used. The
// fill's width is set by hand so the bar can have its own scale, and there is
// no visible label, which is why `ariaLabel` is passed.
const levelView = (display: Display, h: HtmlBuilder<Message>): Html =>
  Meter.view(
    {
      // Becomes the id of the element that gets the `meter` group.
      id: 'input-level',
      ariaLabel: 'Input level',
      // Meter's range is 0 to 100 unless told otherwise, so the level (0 to
      // 1) is scaled and rounded to a whole per cent.
      value: Math.round(display.level * 100),
      toView: attributes =>
        h.div(
          [
            // The component's attributes first, then our own. When the same
            // attribute is given twice on one element, the later one replaces
            // the earlier, so what follows the spread can override the
            // component. (Event handlers are the exception: all of them run.)
            ...attributes.meter,
            h.Class('h-1 w-full overflow-hidden rounded-lg'),
          ],
          [
            h.div([
              h.Class('h-full rounded bg-blue-100/60'),
              // `h.Style` takes an object of CSS properties and sets them
              // inline. That is the tool for a value that varies
              // continuously: Tailwind cannot generate a class for a width
              // that is only known while the page is running.
              h.Style({ width: `${display.level * LEVEL_BAR_SCALE}%` }),
            ]),
          ],
        ),
    },
    h,
  )

// The power light: green while listening.
//
// The template string chooses between two complete class names. Tailwind
// finds the classes it must generate by scanning the source files as plain
// text, so every name has to appear whole: a name assembled from pieces, such
// as `bg-${colour}-400`, would never be generated. The same pattern recurs in
// most functions below.
//
// `h.div([...])` with no second argument is an element with no children.
const powerLightView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div([
    h.Class(
      `h-3 w-3 rounded-full ${display.isListening ? 'bg-green-400' : 'bg-oxford-800'}`,
    ),
  ])

// The big note name and its octave.
//
// This is ordinary text. Until 0.8.0 it was a live region, so that a
// screen reader read the note out when it changed. That job has moved to
// `announcementView` below, which says the note together with "flat", "in
// tune" or "sharp". A page should say a thing once, so the attributes came
// off here. Someone using a screen reader can still move to this text and
// to the detail line under it and read them, cents included.
//
// `data-tuner-note` is for the tests: the note has no role or label to be
// found by.
//
// The note keeps its blue-white colour when in tune, on purpose: FINDINGS.md,
// "The note name stays blue-white when in tune".
const noteView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.DataAttribute('tuner-note', ''),
      h.Class('h-[56px] text-[56px] leading-none tabular-nums'),
    ],
    // Here `Option.match` produces the whole array of children: a dimmed
    // non-breaking space when nothing is heard, or two spans, the note name
    // and a smaller octave number. Children are Html or strings, so the
    // octave, a number, is turned into a string first.
    Option.match(display.maybeHeard, {
      onNone: () => [h.span([h.Class('opacity-30')], [NON_BREAKING_SPACE])],
      onSome: ({ note }) => [
        h.span([h.Class('inline-block text-blue-100 opacity-95')], [note.name]),
        h.span(
          [h.Class('ml-1 inline-block text-[24px] text-blue-100 opacity-90')],
          [`${note.octave}`],
        ),
      ],
    }),
  )

// What a screen reader is told while the tuner listens: the note and which
// way it is off, such as "E2, flat". Nobody sees this element. It is how a
// player who cannot see the needle learns which way to turn the peg.
//
// `aria-live="polite"` makes the div a live region: when its text changes,
// a screen reader reads the new text out once it has finished what it was
// saying. `aria-atomic="true"` makes it read the whole region and not only
// the part that changed, so "E2, flat" turning into "E2, in tune" is not
// read as a bare "in tune". `h.AriaLive` takes the attribute's string value
// and `h.AriaAtomic` a boolean, which it writes as "true" or "false".
//
// The text changes rarely, and that is the design. The needle moves twenty
// times a second, and a region that followed it would never stop talking.
// The words come from the Model (`maybeSpoken`), where `update` changes
// them only when the note and its state have held steady for about a third
// of a second (the `announcer` in src/main.ts, `stepAnnouncer` in
// src/intonation.ts). The view has no memory, so it could not do this
// itself: it draws what it is given.
//
// NOTE: the div is always in the page, in every state of the tuner, and
// only its text comes and goes. A screen reader announces a change inside a
// live region it already knows about, and may say nothing when a region
// arrives with its text already in it. So the region is here from the first
// render, prerendered file included, and empty. When the sound stops the
// text is removed, which is not read out, and that is what lets the same
// note be announced again when it comes back.
//
// `sr-only` is Tailwind's class for "in the page, read out, and off
// screen": a box one pixel square with its content clipped. It is out of
// the flow (`position: absolute`), so the pedal is laid out as if the
// element were not there.
//
// `data-tuner-announcement` is for the tests, like `data-tuner-note`.
const announcementView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.AriaLive('polite'),
      h.AriaAtomic(true),
      h.DataAttribute('tuner-announcement', ''),
      h.Class('sr-only'),
    ],
    // An array with the words in it, or an empty one: a string child
    // becomes a text node, and with no children the div is empty.
    Option.match(display.maybeSpoken, {
      onNone: () => [],
      onSome: spoken => [spoken],
    }),
  )

// The needle bar: a track, a centre line, a green "in tune" zone, and the
// needle marker.
//
// `aria-hidden="true"` takes the whole bar out of the accessibility tree. It
// is a picture of what the detail line already says in words.
//
// The bar is 100 cents wide (50 either side), so one per cent of its width is
// one cent. The green zone is every place where the needle reads in tune:
// `IN_TUNE_EDGE_CENTS` either side of the centre, which is 5.5, so it starts
// at 44.5% and is 11% wide. It is set with an inline style, worked out from
// that constant, so that the picture follows the rule if the rule changes.
// A Tailwind class could not: a class name has to be written out whole.
// While the tuner is not listening, the track and the centre line are dimmed
// and the zone is fully transparent.
const needleView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.AriaHidden(true),
      h.Class(
        `relative mt-2 h-3 w-full max-w-sm rounded ${display.isListening ? 'bg-blue-300/10' : 'bg-blue-300/5'}`,
      ),
    ],
    [
      h.div([
        h.Class(
          `absolute inset-y-0 left-1/2 w-px ${display.isListening ? 'bg-white/40' : 'bg-white/10'}`,
        ),
      ]),
      h.div([
        // For the tests, like the marker's attribute below.
        h.DataAttribute('in-tune-zone', ''),
        h.Class(
          `absolute inset-y-0 rounded ${display.isListening ? 'bg-green-400/15' : 'bg-green-400/0'}`,
        ),
        h.Style({
          left: `${NEEDLE_RANGE_CENTS - IN_TUNE_EDGE_CENTS}%`,
          width: `${2 * IN_TUNE_EDGE_CENTS}%`,
        }),
      ]),
      // The marker exists only while a note is heard. `h.empty` is Foldkit's
      // "render nothing": it is `null`, and the builder drops it from the
      // list of children. Use it wherever a template language would use an
      // `{#if}` block with no `{:else}`.
      //
      // No key is needed for an element that comes and goes like this. Keys
      // are for mapped lists only: see `stringView`.
      Option.match(display.maybeHeard, {
        onNone: () => h.empty,
        onSome: ({ needleCents, isInTune }) =>
          h.div([
            // Writes `data-needle-marker=""`. It is there for the tests: a
            // bare div has no role or label, so scene.test.ts finds the
            // marker with `selector('[data-needle-marker]')`.
            h.DataAttribute('needle-marker', ''),
            // Colour has two states, so it is a class (green in tune,
            // `maximum-yellow` from styles.css otherwise). Position is
            // continuous, so it is an inline style.
            h.Class(
              `absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded ${isInTune ? 'bg-green-300' : 'bg-maximum-yellow'}`,
            ),
            h.Style({ left: needleLeft(needleCents) }),
          ]),
      }),
    ],
  )

// The numbers under the bar, hidden from assistive technology like the bar.
//
// `h.span([], ['0'])`: attributes always come first, so an element with
// children and no attributes still takes an empty attribute array.
const scaleView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.AriaHidden(true),
      h.Class(
        `flex h-[15px] w-full max-w-sm justify-between font-mono text-[10px] ${display.isListening ? 'opacity-90' : 'opacity-20'}`,
      ),
    ],
    [h.span([], ['−50']), h.span([], ['0']), h.span([], ['+50'])],
  )

// The row of string chips: one per string of the chosen tuning, with the
// string nearest to the note being played lit up.
//
// Two more values are derived here and not stored:
//
//   maybeNearestString  `Option.flatMap` chains two steps that may each come
//                       up empty. There may be no note, and `nearestString`
//                       returns None for a tuning with no strings
//                       (Chromatic). The result is Some only when both are.
//   isInTune            `Option.exists(option, test)` is true only when there
//                       is a value and it passes the test. No note means not
//                       in tune.
const stringsView = (
  tuning: Tuning,
  a4: number,
  display: Display,
  h: HtmlBuilder<Message>,
): Html => {
  const maybeNearestString = Option.flatMap(display.maybeHeard, ({ note }) =>
    nearestString(tuning, note.midi),
  )
  const isInTune = Option.exists(display.maybeHeard, heard => heard.isInTune)

  return h.div(
    // The wrapper keeps its minimum height when there are no chips, so the
    // controls below do not move when Chromatic is chosen.
    [h.Class('min-h-[42px] text-[13px] text-white/60 select-none')],
    [
      // `Array.match` is to a list what `Option.match` is to an Option: one
      // branch for an empty array and one for a non-empty one. FOLDKIT.md
      // asks for it wherever a list may be empty. Chromatic has no strings
      // and renders nothing.
      Array.match(tuning.notes, {
        onEmpty: () => h.empty,
        onNonEmpty: notes =>
          h.ul(
            [
              // A <ul> is a list already. But Tailwind's reset removes list
              // bullets, and Safari with VoiceOver stops announcing a <ul>
              // without bullets as a list. The explicit role puts that back.
              h.Role('list'),
              // Names the list. The tests also use it, to count the chips
              // without counting the how-to list as well
              // (`[aria-label="Strings"] li`; FINDINGS.md, "Scope a locator
              // to the part of the page it is about").
              h.AriaLabel('Strings'),
              // `flex-wrap` is for a tuning with more strings than fit one
              // row. None has that many: six chips fit a 320 pixel phone
              // (see the chip's padding in `stringView`).
              h.Class('mt-3 flex flex-wrap items-center justify-center gap-2'),
            ],
            // Effect's `Array.map(array, f)`, array first. Like the native
            // `map`, it hands `f` the item's position as well, which
            // `stringKey` needs: see `stringView`.
            // `Option.contains(option, value)` is true when the Option holds
            // exactly that value: is this string the nearest one? Two
            // strings on one note would both be lit, which is as much as a
            // tuner can know.
            Array.map(notes, (midi, position) =>
              stringView(
                stringKey(tuning, position),
                midi,
                a4,
                Option.contains(maybeNearestString, midi),
                isInTune,
                display.isListening,
                h,
              ),
            ),
          ),
      }),
    ],
  )
}

// The border and text colour of a chip: dim when it is not the nearest
// string, green when it is and the note is in tune, and yellow (`accent`,
// defined in styles.css) when it is the nearest but not yet in tune.
const stringChipTone = (isNearest: boolean, isInTune: boolean): string => {
  if (!isNearest) {
    return 'border-white/10 text-blue-100/60'
  } else if (isInTune) {
    return 'border-green-400 text-green-400'
  } else {
    return 'border-accent text-accent'
  }
}

// One string chip.
//
// What a chip shows and what it is called differ, on purpose. It shows the
// note's letter, as the original tuner does. But a guitar has two E
// strings, and a banjo two G strings and two D strings, and read out by
// letter alone they could not be told apart. So the chip holds two spans:
// the letter, which is seen and hidden from assistive technology
// (`aria-hidden`), and the note with its octave ("E2", "F sharp 3"), which
// is off screen (`sr-only`) and read. The octave tells low E from high E.
// The name is text inside the chip and not an `aria-label` on it, because a
// chip is a list item and not a control, and a label on a plain list item
// is not reliably read out.
//
// `h.keyed('li')(key, attributes, children)` is the keyed form of `h.li`. A
// key tells the runtime which DOM element belongs to which item of a list, so
// that when the list changes it keeps, moves or replaces the right elements
// and does not simply match old and new items by position. Foldkit's rule
// (FOLDKIT.md, "View") is to key the items of a mapped list by a stable
// identifier, and to key nothing else. Markup that comes and goes, like the
// needle marker above, needs no key, because the build (the Foldkit Vite
// plugin) gives the output of each view function an identity of its own.
//
// The key comes from `stringKey` in src/tuning.ts: the tuning's id and the
// string's place in that tuning, such as `banjo-0`. It is not the note. A
// note is what the chip displays, and two strings of one tuning may be tuned
// to the same note, which would put two chips with one key in the same row.
// `stringKey` has the reasoning in full.
const stringView = (
  key: string,
  midi: number,
  a4: number,
  isNearest: boolean,
  isInTune: boolean,
  isListening: boolean,
  h: HtmlBuilder<Message>,
): Html =>
  h.keyed('li')(
    key,
    [
      h.Class('rounded-[5px] border border-blue-300/10'),
      // `aria-current="true"` marks the chip nearest to the note being
      // played. The lit colour says so to the eye. The attribute says so to
      // assistive technology, and gives the tests something to look for
      // (`[aria-current="true"]`). It is a state any element may carry: a
      // screen reader says "current" when its user moves to the chip. A
      // change of it is not read out, and need not be: the announcement
      // above names the note with its octave.
      // Spreading an array that is either empty or holds one attribute is the
      // usual way to make an attribute conditional.
      ...(isNearest ? [h.AriaCurrent('true')] : []),
    ],
    [
      h.span(
        [
          // The native tooltip: the frequency this string should have at the
          // current A4. One more derived value.
          h.Title(`${frequencyOfMidi(midi, a4).toFixed(2)} Hz`),
          // `px-2 min-[360px]:px-3`: 12 pixels of padding at each side of
          // the letter, and 8 in a window narrower than 360 pixels. Six
          // chips at 12 are 10 pixels wider than a 320 pixel phone's
          // pedal, and the sixth went to a row of its own. At 8 they also
          // fit where a scrollbar takes 15 pixels of that window.
          // `min-[360px]:` is a Tailwind variant made on the spot: the
          // class after it applies from that width up.
          h.Class(
            `block rounded border bg-oxford-900 px-2 py-1 font-mono text-[14px] tabular-nums shadow-inner min-[360px]:px-3 ${stringChipTone(isNearest, isInTune)}`,
          ),
        ],
        [
          // The letter is dimmed while the tuner is not listening, and can
          // still be read: which strings the chosen tuning has is worth
          // knowing before switching on. `opacity-70` is the dimmest that
          // keeps the letter at 3 to 1 against the chip (it measures 3.4).
          // Until 0.8.0 it was at a tenth of its strength, as in the
          // original tuner, which left the row looking empty.
          h.span(
            [
              h.AriaHidden(true),
              h.Class(isListening ? 'opacity-100' : 'opacity-70'),
            ],
            [noteName(midi)],
          ),
          h.span([h.Class('sr-only')], [spokenNoteLabel(midi)]),
        ],
      ),
    ],
  )

// The row with the two controls. It is a two-column grid: the tuning picker
// takes the width that is left (`1fr`) and the settings button its own width
// (`auto`). `min-w-0` lets the picker's cell become narrower than its own
// text, so a long tuning name does not push the row wider: it is cut short
// with an ellipsis, or wraps onto a second line in a window narrower than
// 360 pixels (`min-[360px]:truncate`, in `tuningPickerView`).
// `items-start min-[360px]:items-stretch`: from 360 pixels up each cell is
// stretched to the height of the row, as a grid does unless told otherwise.
// Below that the two buttons are lined up at the top and keep their own
// heights, because there the picker's label can wrap onto a second line,
// and a stretched frame left an empty box under the three dots.
// The border divs are the same thin bezel as round the screen.
// `data-tuner-controls` is for the tests.
//
// Both controls can be used whenever the app is running, whatever the tuner
// is doing: `areControlsDisabled`, below, is the one rule for the row.
// Neither switches the tuner on. The tuning and A4 are preferences, set
// before or while tuning, and only the On / Off button starts the tuner
// (0.11.0).
const controlsView = (
  model: Model,
  tuning: Tuning,
  display: Display,
  h: HtmlBuilder<Message>,
): Html =>
  h.div(
    [
      h.DataAttribute('tuner-controls', ''),
      h.Class(
        'mt-5 grid grid-cols-[1fr_auto] place-content-center items-start gap-3 text-[15px] min-[360px]:items-stretch',
      ),
    ],
    [
      h.div(
        [h.Class('min-w-0 rounded-[7px] border border-blue-200/10')],
        [tuningPickerView(model, tuning, display, h)],
      ),
      h.div(
        [h.Class('rounded-[7px] border border-blue-200/10')],
        [settingsMenuView(model, display, h)],
      ),
    ],
  )

// Whether the two controls of this row, the tuning picker and the settings
// menu, are out of use. They are in one state only, `Booting`: the page as
// the build drew it, before the script has run, when a choice or a typed
// number could not be heard (see `powerButtonView`, which is disabled then
// for the same reason). Once the app is running both work, while the tuner
// is off, starting, listening, or stopped by a failure: neither needs the
// microphone.
//
// The rule is written once, here, and read by everything that depends on
// it: the `isDisabled` input of each component, the classes of each button
// (`tuningPickerLook`, `settingsMenuLook`) and the picker's caret. Until
// 0.10.0 each control wrote its own condition, and the two differed: the
// picker worked while the tuner was off and the menu beside it did not. A
// state added to the tuner later is decided here for both.
//
// The On / Off button is not covered. Its rule is another one: it is also
// disabled while the tuner is starting (`powerButtonView`).
const areControlsDisabled = (display: Display): boolean => display.isBooting

// The classes of the picker's button that depend on whether it can be used.
//   - While the app is running, in every state of the tuner: full-strength
//     text, the pointing hand, and brighter text under the pointer. That
//     includes off. The picker works then, so it must look as if it does:
//     a dimmed control says "not now". What says the tuner is off is the
//     rest of the pedal: the dark light, the empty screen, the dimmed
//     string chips and the unpressed On / Off button.
//   - Before the app is running: dimmed, with the ordinary cursor and no
//     change under the pointer. A Listbox, like a Button, leaves the native
//     `disabled` attribute off, so the browser would go on showing a hand
//     and a hover colour if the classes said so (see `powerButtonLook`).
// The dimmed text can still be read. Which tuning is chosen is information,
// not decoration: it says what the tuner will listen for.
// `text-blue-100/55` measures 5.2 to 1 against the button, above the 4.5
// that text needs, and `text-blue-100/80` measures 10.5. The hover colour
// is the same text at full opacity, so it can only measure higher.
const tuningPickerLook = (display: Display): string =>
  areControlsDisabled(display)
    ? 'cursor-default text-blue-100/55'
    : 'cursor-pointer text-blue-100/80 hover:text-blue-100'

// The same for the settings button, whose content is an icon: the three
// dots take the text colour (the icon is drawn with `currentColor`).
//   - While the app is running, in every state of the tuner: the strength
//     of the picker's text, the pointing hand, and a brighter icon under
//     the pointer. Until 0.10.0 the dots were at full strength only while
//     the tuner was listening.
//   - Before the app is running: a tenth of that, the ordinary cursor and
//     no change under the pointer. The dots can be this faint where the
//     picker's text cannot. They say nothing that has to be read, and a
//     faded icon is what says "not now" (FINDINGS.md, "The chosen tuning
//     can be read while the tuner is off"). The button keeps its name for
//     a screen reader in either case.
// A Popover, like a Listbox, leaves the native `disabled` attribute off its
// button, so the cursor and the hover colour have to be chosen here.
const settingsMenuLook = (display: Display): string =>
  areControlsDisabled(display)
    ? 'cursor-default text-blue-100/10'
    : 'cursor-pointer text-blue-100/80 hover:text-blue-100'

// The tuning picker: a `@foldkit/ui` Listbox, embedded as a Submodel.
//
// A Submodel is a component with its own Model, Messages and `update`. It is
// Foldkit's answer to "this widget has state of its own": is the list open,
// which item is highlighted, what has been typed to search. That state is not
// hidden inside a component instance. The Listbox's Model is a field of our
// Model, and its Messages pass through our `update`, so the open list shows in
// the devtools and can be tested like everything else. Wiring one in takes
// four pieces, and this function is the last:
//
//   main.ts, Model    tuningListbox: Listbox.Model
//   main.ts, Message  GotTuningListboxMessage: { message: Listbox.Message }
//   main.ts, update   `foldTuningListbox` hands the inner message to the
//                     Listbox's own update and stores the Model it returns
//   here              `h.submodel({...})` draws it, and says how its Messages
//                     are wrapped
//
// What `h.submodel` is given:
//
//   slotId           a name for this place in the page, which must differ
//                    from the slotId of every other submodel in this view.
//                    The Listbox's own id is used ('tuning', given to
//                    `Listbox.init` in main.ts).
//   model            the child's Model, taken out of ours.
//   view             the child's view function. `TuningListbox` is
//                    `Listbox.create<Tuning>()` from main.ts: the Listbox's
//                    view and update bound to our item type, so that `items`,
//                    `itemToConfig` and the selected value are all checked
//                    against `Tuning`.
//   viewInputs       what the child needs from us on each render. See the
//                    comments on each field below.
//   toParentMessage  how a Listbox Message becomes one of ours. When someone
//                    clicks an option, the Listbox's handler produces a
//                    `Listbox.Message`. The runtime passes it through this
//                    function, so what `update` receives is
//                    `GotTuningListboxMessage({ message })`. `Got...Message`
//                    is Foldkit's naming convention for these wrappers.
//
// Who owns what. The Listbox owns the interaction: opening and closing, the
// arrow keys, Home and End, typing to search, Enter or Space to choose, Escape,
// a click outside, moving focus into the list and back to the button, and the
// ARIA wiring (`aria-haspopup="listbox"` and `aria-expanded` on the button,
// `role="listbox"` on the panel, `role="option"` and `aria-selected` on each
// item). Each option is named by its content, the tuning's label. It also renders the elements itself: a wrapper, the button, the
// panel, the items and a backdrop.
// The app owns the selection and the looks. Which tuning is chosen lives in
// `model.tuningId`, not in the Listbox. We pass it in as
// `maybeSelectedValue`. When the person picks an item, the Listbox's update
// reports a `Selected` OutMessage (a fact a child hands up to its parent), and
// our `update` stores the new id and saves it, and does nothing else:
// `foldTuningListboxOutMessage` in main.ts.
const tuningPickerView = (
  model: Model,
  tuning: Tuning,
  display: Display,
  h: HtmlBuilder<Message>,
): Html =>
  h.submodel({
    slotId: model.tuningListbox.id,
    model: model.tuningListbox,
    view: TuningListbox.view,
    viewInputs: {
      // There is no `ariaLabel` here, on purpose. The Listbox would write
      // it as an `aria-label` on the button, and an `aria-label` replaces
      // the name the button's content gives: the control was called
      // "Tuning" and nothing said which tuning. With no label attribute the
      // name is the button's own text, and `buttonContent` below starts
      // that text with the word, off screen.
      // Where the open list goes. The Listbox positions the panel against
      // the button with Floating UI. `placement` asks for it below the
      // button with the left edges in line, `gap` is the space between them
      // in pixels, and `padding` is how close to the edge of the window the
      // panel may come before it is flipped to the other side or shifted.
      // The flip is what shows all eleven tunings in a window of ordinary
      // height: under the button there is often too little room, and above
      // it there is enough. See the note at `itemsAttributes` below.
      anchor: { placement: 'bottom-start', gap: 4, padding: 8 },
      // The options, and how to get from an option to the string that
      // identifies it. The items are whole `Tuning` records and the values
      // are their ids. `itemToValue` is required when items are objects.
      items: TUNINGS,
      itemToValue: item => item.id,
      // The current selection, from our Model. It is an Option because a
      // Listbox may have nothing selected. Ours always has a tuning.
      maybeSelectedValue: Option.some(model.tuningId),
      // The picker works whenever the app is running: while the tuner is
      // off, starting, listening, or stopped by a failure. It does not
      // need the microphone, and choosing a tuning is a natural first
      // move. A choice changes the tuning and leaves the tuner as it was:
      // only the On / Off button switches it on. In the original tuner
      // the picker worked only while listening.
      //
      // It is disabled in one state, `Booting`: the page as the build drew
      // it, before the script has run, when a choice could not be heard.
      // The rule is `areControlsDisabled`, shared with the settings menu.
      // A disabled Listbox marks its button `aria-disabled="true"`
      // and `data-disabled` and leaves the handlers off, so it cannot open
      // and sends no Message. It can still take focus and be read, name
      // and all: the native `disabled` attribute is not used.
      isDisabled: areControlsDisabled(display),
      // Called once for each option. The Listbox renders the option's element
      // (with its role, id, `aria-selected` and click handler). We return
      // the classes for that element and the Html to put inside it. The
      // second argument describes the option's state: `isSelected` (it is
      // the current tuning), `isActive` (the keyboard or pointer is on it),
      // `isDisabled` and `isReadOnly`.
      // The Listbox also puts a `data-active` attribute on the active option,
      // which the Tailwind variant `data-[active]:` matches. So the highlight
      // follows the arrow keys with no code here.
      //
      // How tall a row is decides whether the list fits. `py-1.5` makes a
      // row 34.5 pixels tall, and eleven of them, with the list's own
      // padding, need 396. `sm:py-1` takes 4 pixels off each row from 640
      // pixels up (`sm:` is Tailwind's first breakpoint), so the list needs
      // 352 there. That is what lets it open whole above the picker in a
      // window of laptop height, where it has 361 (FINDINGS.md, "The open
      // list's rows are shorter from 640 pixels up"). Below 640 pixels a
      // row keeps its height: on a phone it is pressed with a finger.
      //
      // `min-[360px]:truncate` cuts a label that is too long for its row
      // with an ellipsis, from 360 pixels up, where none is: it is a
      // safeguard for a font with wider letters. Below that the label
      // wraps onto a second line, because there the longest one,
      // "Chromatic: Any Instrument", really is too long, and words on a
      // narrow page should wrap, not be cut.
      itemToConfig: (item, { isSelected }) => ({
        className: `flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-blue-300/10 sm:py-1 data-[active]:bg-blue-300/10 ${isSelected ? 'bg-white/10 font-semibold' : ''}`,
        content: h.span(
          [h.Class('min-w-0 grow min-[360px]:truncate')],
          [item.label],
        ),
      }),
      // What goes inside the button: the word "Tuning" and a colon, off
      // screen, then the label of the chosen tuning, and a caret from
      // icon.ts. A button's accessible name is its text, so a browser
      // computes "Tuning: Guitar - Standard": what the control is, what is
      // chosen, and the words a sighted person sees on it, whole and in
      // order. That last part matters to someone who speaks to their
      // computer: they say what they see. The word sits in a span of its
      // own, with an id, so that the open list can be named by it alone
      // (`itemsAttributes` below). `sr-only` takes the span out of the
      // flex row, so the row is laid out as before. The label wraps below
      // 360 pixels and is cut with an ellipsis from there up, as in the
      // list (`itemToConfig` above): on a 320 pixel phone the button is
      // two lines tall while Chromatic is chosen.
      buttonContent: h.span(
        [h.Class('flex w-full items-center gap-2')],
        [
          h.span(
            [h.Class('sr-only')],
            [h.span([h.Id(TUNING_NAME_ID)], [TUNING_NAME]), ': '],
          ),
          h.span(
            [h.Class('min-w-0 grow min-[360px]:truncate')],
            [tuning.label],
          ),
          // The caret is the sign that the button opens something, so it
          // is the part that fades while the button cannot be opened.
          Icon.caretDown(
            `h-3 w-3 shrink-0 ${areControlsDisabled(display) ? 'opacity-30' : 'opacity-70'}`,
          ),
        ],
      ),
      // Extra attributes for three of the elements the Listbox renders: the
      // button, the panel that holds the options, and the backdrop (an
      // invisible element behind the open list; a click on it closes the
      // list). Only classes are passed.
      //
      // These options are declared as arrays of `ChildAttribute`, and
      // `childAttributes([...])` is what makes one out of ordinary
      // attributes. It stamps each attribute with the dispatcher of the place
      // it was created in, so that a handler inside it still sends its
      // Message through the right component when the attribute ends up on an
      // element built somewhere else. That matters in the other direction,
      // when a child hands handlers to its parent: see `settingsMenuView`.
      // These carry no handlers, so here it is only the wrapper the type
      // asks for. Foldkit's own Listbox demos pass classes the same way.
      //
      // The last part of the class list is `tuningPickerLook`: the text's
      // strength, the cursor and the hover colour, which follow whether
      // the picker can be used.
      buttonAttributes: childAttributes([
        h.Class(
          `flex w-full items-center gap-2 rounded-md bg-oxford-dark px-4 py-2 text-left ${tuningPickerLook(display)}`,
        ),
      ]),
      // The panel's classes. Three of them need explaining.
      //
      // `w-(--button-width)` is Tailwind 4's shorthand for
      // `width: var(--button-width)`. The Listbox's positioning code measures
      // the button and writes its width to that custom property on the
      // panel, so the list is always as wide as the button.
      //
      // `z-20`, with `z-10` on the backdrop below. When the list opens, the
      // Listbox moves the panel and the backdrop out of the tuner and into a
      // `#foldkit-portal-root` element that it adds as the first child of
      // <body>. (This is a "portal". It stops an ancestor's overflow or
      // stacking from clipping the list.) That puts them before the app in
      // the document. The tuner body is `relative`, and positioned elements
      // with no z-index are painted in document order, so the tuner body
      // would be painted over the list. `z-20` lifts the panel above it.
      // `z-10` lifts the backdrop above the tuner body as well, so that a
      // click anywhere on the tuner lands on the backdrop and closes the
      // list. The panel, at 20, stays above the backdrop. FINDINGS.md, "An
      // open list or menu hides behind the tuner body without a z-index".
      //
      // There is no height class and no overflow class, on purpose. The
      // positioning code measures the list at its full height, opens it
      // above the button when it does not fit below (the `padding` of
      // `anchor` is the margin it keeps), and then sets `max-height` (the
      // room left on the side it chose) and `overflow-y: auto` as inline
      // styles on the panel. So the list scrolls only in a window too short
      // to hold it on either side.
      // NOTE: a `max-h-...` class here looks harmless, since the inline
      // style overrides it, and is not. On the first measurement there is
      // no inline style yet, so the class makes the list look short enough
      // to fit below, and it stays below and scrolls with room to spare
      // above. `max-h-64` did that until 0.7.2 (FINDINGS.md, "A height
      // class on the open list stopped it opening upwards").
      //
      // `scroll-cue` is this project's own utility (src/styles.css). In
      // that too-short window it draws a soft dark edge at the top or the
      // bottom of the list while there are more tunings that way, which is
      // the only sign of it where the system hides scrollbars.
      //
      // `aria-labelledby` names the list. The Listbox already sets one,
      // pointing at its button, which would call the list "Tuning: Guitar -
      // Standard" and have a screen reader say the chosen tuning twice on
      // opening: once in the list's name and once as the selected option.
      // These attributes are applied after the Listbox's own, and a later
      // attribute replaces an earlier one of the same name, so this points
      // the list at the word alone. The list is called "Tuning".
      itemsAttributes: childAttributes([
        h.AriaLabelledBy(TUNING_NAME_ID),
        h.Class(
          'scroll-cue z-20 w-(--button-width) rounded bg-oxford pt-1 pb-3 text-[15px] text-blue-100/90 shadow-lg shadow-oxford-950',
        ),
      ]),
      // `fixed inset-0` stretches the backdrop over the whole window.
      backdropAttributes: childAttributes([h.Class('fixed inset-0 z-10')]),
    },
    // `message` here is a `Listbox.Message`. The result is one of ours.
    toParentMessage: message => Message.GotTuningListboxMessage({ message }),
  })

// The three-dot settings menu: a `@foldkit/ui` Popover that holds the A4
// field.
//
// Popover is a Submodel like the Listbox and is wired the same way:
// `a4Popover` in the Model, `GotA4PopoverMessage`, and `foldA4Popover` in
// main.ts. The difference is in who renders. The Listbox renders its own
// elements and asks us for classes. The Popover renders nothing: it calls our
// `toView` with bundles of attributes and we write every element, as with
// Meter's `toView`.
//
// What `toView` receives:
//
//   button     for the trigger: its id, `aria-expanded`, `aria-controls`
//              while open, the `aria-label`, and the pointer, keyboard and
//              click handlers that open and close. With `isDisabled` the
//              handlers are left off and the button gets
//              `aria-disabled="true"` and `data-disabled`.
//   panel      for the floating panel: its id, `tabindex="0"` so that it can
//              take focus, a handler that closes on Escape (wherever in the
//              panel focus is, the A4 field included), a handler that
//              closes when focus leaves the panel, and a Mount (below).
//   backdrop   for an element behind the panel: a click handler that closes
//              the menu, and a Mount.
//   isVisible  whether to render the panel and the backdrop at all.
//
// (A fourth bundle, `arrow`, is for an optional pointer on the panel. It is
// not used.)
//
// These bundles are `ChildAttribute`s. The Popover made them inside its own
// view with `childAttributes`, so although we spread them onto elements that
// we create, their handlers still produce Popover Messages, which reach
// `update` wrapped by `toParentMessage` as `GotA4PopoverMessage`. Our own
// attributes on the same elements, such as `h.Class`, are ordinary ones.
//
// Mounts. A Mount is Foldkit's way to run code against a real DOM element for
// as long as that element is in the page: it starts when the element is
// inserted, and its clean-up runs when the element is removed. The view stays
// a pure description, and the Mount travels as an attribute (`h.OnMount`)
// inside the bundle. The panel's Mount positions the panel against the button
// with Floating UI, moves it into the portal root, and once it is in place
// focuses the A4 field (`focusSelector` below; the panel itself, if none
// were given). The backdrop's Mount moves the backdrop into the portal root. Each
// Mount reports back with a Message (`CompletedAnchorPopover`,
// `CompletedPortalPopoverBackdrop`), which is why scene.test.ts has
// `Mount.resolve(...)` steps for an open menu (FINDINGS.md, "Scene's
// `Mount.resolve` takes the child component's own Message"). The Listbox does
// the same for its panel and backdrop.
//
// `toView` is our function and uses our builder. Foldkit runs a function
// placed at the top level of `viewInputs` in the parent's context, not the
// child's. So `a4FieldView(model, h)` inside the panel is ordinary app markup:
// typing in the field sends `UpdatedA4Input` straight to `update`, with no
// Popover wrapper round it.
//
// What closing does to the field is decided in main.ts: the Popover reports a
// `Closed` OutMessage, and `update` puts the applied A4 back in the field.
//
// What the menu does not do is start the tuner, and neither does the
// picker beside it: only the On / Off button does. The reference pitch is
// a preference. It is also typed a digit at a time, and every value in
// range applies as it is typed, so there is no one moment that is "the
// choice", and a start can bring up the browser's microphone prompt, which
// would open over a half-typed number. Opening the menu, typing in it and
// closing it leave the tuner as it was, in every state (story.test.ts,
// "the settings menu while the tuner is ...").
const settingsMenuView = (
  model: Model,
  display: Display,
  h: HtmlBuilder<Message>,
): Html =>
  h.submodel({
    slotId: model.a4Popover.id,
    model: model.a4Popover,
    view: Popover.view,
    viewInputs: {
      // The button shows only an icon, so this is its whole accessible name.
      // The Popover puts it in the `button` bundle as an `aria-label`.
      // (The tuning picker has visible text and so takes no label: see
      // `tuningPickerView`.)
      ariaLabel: SETTINGS_NAME,
      // Where focus goes when the menu opens: the A4 field, the one thing
      // in it. Left out, the Popover focuses the panel itself, and the
      // person has to press Tab once more to reach the field. The panel's
      // Mount does the focusing, after it has put the panel in place: it
      // looks this selector up in the document and focuses what it finds.
      // Closing with Escape, with the button or by a click outside sends
      // focus back to the button (the Popover's `FocusButton` Command).
      focusSelector: `#${A4_INPUT_ID}`,
      // Below the button, with the right edges in line. The fields mean the
      // same as for the Listbox. Popover requires `anchor`.
      anchor: { placement: 'bottom-end', gap: 4, padding: 8 },
      // The menu works whenever the app is running: while the tuner is
      // off, starting, listening, or stopped by a failure. A returning
      // visitor can see what A4 is set to, and change it, without switching
      // on first. In the original tuner, and here until 0.10.0, it worked
      // only while listening.
      //
      // It is disabled in one state, `Booting`, by the rule it shares with
      // the picker (`areControlsDisabled`). A disabled Popover marks its
      // button `aria-disabled="true"` and `data-disabled` and leaves the
      // handlers off, so the menu cannot open and sends no Message.
      //
      // NOTE: `isDisabled` reaches the button only. The panel is drawn from
      // the Popover's own Model, so a menu that is open stays open and
      // usable whatever this says. That is harmless now: the menu cannot be
      // opened in `Booting`, and no state the tuner moves to afterwards
      // disables it. When the menu worked only while listening, a
      // microphone lost with the menu open left the panel open under a
      // disabled button.
      isDisabled: areControlsDisabled(display),
      // Receives the bundles and returns the markup. The outer div is a
      // positioned wrapper round the button, as in Foldkit's own Popover
      // examples.
      toView: ({ button, panel, backdrop, isVisible }) =>
        h.div(
          [h.Class('relative')],
          [
            // A plain <button> element: the Popover's bundle already carries
            // `type="button"` and the handlers, so `Button.view` is not
            // needed. The spread comes first and our class after it. The
            // last part of the class list is `settingsMenuLook`: the dots'
            // strength, the cursor and the hover colour.
            h.button(
              [
                ...button,
                h.Class(
                  `grid h-[38px] place-items-center rounded-md bg-oxford-dark px-3 py-2 leading-none ${settingsMenuLook(display)}`,
                ),
              ],
              [Icon.dotsThreeVertical('h-4 w-4')],
            ),
            // The backdrop and the panel are in the page only while the menu
            // is open. Spreading an array that may be empty adds zero or two
            // children. Their Mounts start when these elements are inserted
            // and are cleaned up when they are removed.
            // The z-index classes are there for the same reason as on the
            // tuning list: see `tuningPickerView`.
            ...(isVisible
              ? [
                  h.div([...backdrop, h.Class('fixed inset-0 z-10')]),
                  // The panel can take focus (the bundle gives it
                  // `tabindex="0"`), so it is given a role and a name: a
                  // screen reader that lands on it says "Tuner settings,
                  // group" and not nothing.
                  //
                  // The key handler is for Shift+Tab while focus is on
                  // the panel itself, which a click on its padding can
                  // cause. See `leaveOnTab`.
                  h.div(
                    [
                      ...panel,
                      h.Role('group'),
                      h.AriaLabel(SETTINGS_NAME),
                      h.OnKeyDownSelfPreventDefault((key, { shiftKey }) =>
                        shiftKey ? leaveOnTab(key) : Option.none(),
                      ),
                      h.Class(
                        'z-20 w-56 rounded-md bg-oxford px-4 pt-3 pb-4 text-blue-100/90 shadow-lg shadow-oxford-950',
                      ),
                    ],
                    [a4FieldView(model, h)],
                  ),
                ]
              : []),
          ],
        ),
    },
    // `message` here is a `Popover.Message`. The result is one of ours.
    toParentMessage: message => Message.GotA4PopoverMessage({ message }),
  })

// Tab in the settings menu: the one event handler this file writes by hand.
//
// The trouble it solves. The open panel is not in the document where it is
// drawn. The Popover moves it to the start of <body> (the portal described
// at `tuningPickerView`), and the Tab key follows the document. So Tab from
// the A4 field went to the first link of the page, and Shift+Tab to the
// last, with the menu closing behind. Someone using the keyboard was thrown
// to the far end of the page for having set A4.
//
// What it does. `h.OnKeyDownPreventDefault(handler)` calls the handler with
// the key's name on every key press. When the handler returns
// `Option.some(message)`, Foldkit calls `preventDefault` on the event,
// which stops the browser from moving focus, and dispatches the Message.
// When it returns `Option.none()`, the key is the browser's as usual, so
// digits and the arrow keys still work in the field. `update` answers the
// Message by closing the menu, which sends focus back to the settings
// button (`PressedTabInSettingsMenu` in src/main.ts). From there Tab and
// Shift+Tab carry on through the page in the order it is drawn.
//
// It is attached in two places. On the A4 field, for Tab in either
// direction: the field is the only stop in the menu, so both lead out of
// it. And on the panel, for Shift+Tab only, and only when the panel itself
// has focus (`h.OnKeyDownSelfPreventDefault` ignores keys that come up from
// a child): Tab from the panel goes forward into the field, as it should.
// A second control in the menu would need this rethought: Tab from the
// field would then have somewhere to go.
//
// Escape is not handled here. The Popover's own handler on the panel sees
// it, since a key press in the field travels up through the panel.
const leaveOnTab = (key: string): Option.Option<Message> =>
  key === 'Tab'
    ? Option.some(Message.PressedTabInSettingsMenu())
    : Option.none()

// The A4 field inside the settings menu, built with `Input` from
// `@foldkit/ui`: a stateless helper, used the same way as Meter.
//
// What Input provides:
//   attributes.label  `for="a4-input"`, which ties the <label> to the field.
//                     A click on the label focuses the field, and the label's
//                     text is the field's accessible name. The tests find the
//                     field by it: `label('A4 (Hz)')`.
//   attributes.input  the id, the `type`, the `value`, the input handler, and,
//                     when `isInvalid` is true, `aria-invalid="true"` and
//                     `data-invalid`.
// What the app provides: the elements, the classes, the `min`, `max` and
// `step` of a number field, and a handler for the Tab key.
//
// This is a controlled input, and the place to see the whole loop in small:
//
//   1. The field shows `model.a4Input`, the text as typed.
//   2. A keystroke fires the browser's `input` event. Input's handler calls
//      our `onInput` with the field's new text, and the runtime dispatches
//      the Message it returns: `UpdatedA4Input({ value })`.
//   3. `update` stores the text in `a4Input`. If the text is a usable A4
//      that differs from the current one, it also sets `a4` and saves it
//      (`applyA4Input` in main.ts).
//   4. The view runs again and the field shows the new `a4Input`.
//
// The Model keeps two fields because they can differ: `a4Input` is what has
// been typed, which may be empty or out of range, and `a4` is the last value
// that was applied. Whether the text is invalid is not stored at all. It is
// derived below, by parsing the text again. The design covers the behaviour
// under "Controls".
const a4FieldView = (model: Model, h: HtmlBuilder<Message>): Html =>
  Input.view(
    {
      // The id of the <input>, and what the label's `for` points at.
      id: A4_INPUT_ID,
      type: 'number',
      value: model.a4Input,
      // `parseA4` returns an Option: Some(number) for a number from 400 to
      // 480, None otherwise. `Option.isNone` asks only "is it empty?".
      isInvalid: Option.isNone(parseA4(model.a4Input)),
      // A function from the field's text to a Message. Compare Button's
      // `onClick` below, which is a Message and not a function: a click has
      // no value to carry.
      onInput: value => Message.UpdatedA4Input({ value }),
      toView: attributes =>
        h.div(
          [h.Class('grid grid-cols-[auto_1fr] items-center gap-2 text-[13px]')],
          [
            h.label(
              [...attributes.label, h.Class('whitespace-nowrap')],
              ['A4 (Hz)'],
            ),
            // <input> is a void element, so `h.input` takes attributes only.
            // `h.Min`, `h.Max` and `h.Step` take strings, hence the template
            // strings round the numeric limits.
            // `data-[invalid]:border-red-400` is a Tailwind variant that
            // applies while the element has the `data-invalid` attribute,
            // which Input adds when `isInvalid` is true. A headless
            // component reports its state through attributes like this, and
            // the app decides what the state looks like.
            // `leaveOnTab` takes the Tab key from the browser: see above.
            // `h.OnMount` attaches a Mount of our own, which selects the
            // field's text whenever the field takes focus, so that typing
            // replaces the number (`AttachA4SelectOnFocus` in main.ts).
            h.input([
              ...attributes.input,
              h.OnKeyDownPreventDefault(leaveOnTab),
              h.OnMount(AttachA4SelectOnFocus()),
              h.Min(`${A4_MIN}`),
              h.Max(`${A4_MAX}`),
              h.Step('1'),
              h.Class(
                'h-8 w-full rounded-md border border-blue-100/20 bg-blue-300/5 px-3 py-1 text-[15px] tabular-nums data-[invalid]:border-red-400',
              ),
            ]),
          ],
        ),
    },
    h,
  )

// The On / Off button, built with `Button` from `@foldkit/ui`: the third
// stateless helper.
//
// What Button provides, in `attributes.button`: `type="button"`,
// `tabindex="0"`, and a click handler that dispatches the `onClick` Message.
// When `isDisabled` is true it leaves the click handler off and adds
// `aria-disabled="true"` and `data-disabled`. It does not use the native
// `disabled` attribute, so a disabled button can still be reached with the
// keyboard and is still announced by a screen reader.
// What the app provides: the element, its content, its classes, and the two
// ARIA states that only the app knows about.
//
// A disabled button must not look pressable. Because Button leaves the
// native `disabled` attribute off, the browser does nothing about that by
// itself: the pointer still becomes a hand over the button if the classes
// say so, and a `hover:` class still applies. So the cursor and the hover
// colour are chosen here, by `powerButtonLook`, from the state.
//
// Before the app is running the button is drawn disabled and dimmed. The
// page is prerendered, so this view is also what the build writes into the
// HTML file, and a browser shows that file before the script has loaded. A
// press then could do nothing. The tuner's first state is `Booting`, and it
// moves to `Off` with the first Message the running app sends itself
// (`TunerState` in src/main.ts), so the button comes alive the moment a
// press can be heard. On a fast connection that is before the page is first
// painted, and nobody sees the dimmed state.
//
// This is the one place in the file where a click becomes a Message of ours
// directly. `Message.ClickedPower()` builds the Message value while the view
// runs. Nothing is sent then. The value is kept with the click handler, and
// the runtime dispatches it to `update` when the button is clicked. The name
// says what happened ("the power button was clicked"), not what should
// happen: `update` decides, from the tuner's state, whether that means start
// or stop (FOLDKIT.md: Messages are facts, not commands).

// The classes that depend on whether the button can be pressed.
//   - Before the app is running: the ordinary cursor, and dimmed.
//   - Starting: the ordinary cursor, and not dimmed. The button is busy, not
//     out of use, and the spinner in it already says so.
//   - Otherwise: the pointing hand, and a darker ground under the pointer.
// It is an `if` chain, like `stringChipTone`, because three cases would
// otherwise be one ternary inside another. Each class name is written
// whole, as Tailwind needs (see `powerLightView`).
const powerButtonLook = (display: Display): string => {
  if (display.isBooting) {
    return 'cursor-default opacity-50'
  } else if (display.isStarting) {
    return 'cursor-default'
  } else {
    return 'cursor-pointer hover:bg-slate-900'
  }
}

// The outer div is the thin bezel, as round the screen and the controls.
// It is a block, which would be as wide as the pedal: `max-w-fit` keeps it
// to the button's width. `mt-8` is the space above it. The button is the
// foot of the pedal and has it to itself: from 0.7.2 to 0.14.0 it shared a
// row with a block that kept room for a line of words, which are now on
// the screen (`messagesView`). `data-tuner-power` is for the test that
// says nothing else is drawn here.
const powerButtonView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.DataAttribute('tuner-power', ''),
      h.Class('mt-8 max-w-fit rounded-[7px] border border-blue-200/10'),
    ],
    [
      Button.view(
        {
          onClick: Message.ClickedPower(),
          // Disabled while starting, when the browser may be asking for the
          // microphone, and before the app is running. A click then sends
          // no Message at all.
          isDisabled: display.isStarting || display.isBooting,
          toView: attributes =>
            h.button(
              [
                ...attributes.button,
                // `aria-pressed` makes this a toggle button: a screen reader
                // announces it as pressed or not pressed. `h.AriaPressed`
                // takes the attribute's value as a string.
                h.AriaPressed(display.isListening ? 'true' : 'false'),
                // `aria-busy` says that the button is in the middle of
                // changing: it is true while the tuner is starting.
                h.AriaBusy(display.isStarting),
                // The last part of the class list is the cursor and the
                // hover colour, which a disabled button does without.
                h.Class(
                  `flex items-center gap-2 rounded-md bg-slate-800 px-3 py-2 text-[15px] shadow ${display.isListening ? 'text-blue-100/80' : 'text-blue-100/70'} ${powerButtonLook(display)}`,
                ),
              ],
              [
                // While starting, the icon is a spinner (`animate-spin` is
                // Tailwind's rotation animation) and the text changes. The
                // icons are hidden from assistive technology, so the text is
                // the button's name.
                display.isStarting
                  ? Icon.spinner('h-[15px] w-[15px] animate-spin')
                  : Icon.power('h-[15px] w-[15px]'),
                h.span(
                  [h.Class('text-[14px]')],
                  [display.isStarting ? 'Starting…' : 'On / Off'],
                ),
              ],
            ),
        },
        h,
      ),
    ],
  )

// MESSAGES ON THE SCREEN
//
// The tuner has two things to say in words: that it is waiting for the
// microphone, and that the microphone could not be opened. Both are drawn
// on the dark screen, in the place of the note and the detail line.
//
// Why there. The two lines belong to two states, `Starting` and `Failed`,
// and in exactly those states the screen has no reading on it: no note, no
// detail line, no needle marker. The screen has a fixed height, so words
// drawn on it cannot move the page, and no room has to be kept for them
// anywhere else. From 0.7.2 to 0.14.0 they had a block of their own by the
// On / Off button, which made a phone's pedal 68 pixels taller all the
// time for lines that are rarely there, and which the open settings menu
// could cover (FINDINGS.md, "The waiting line and the failure line are on
// the tuner's screen").

// The classes the two lines share.
//   - `font-mono text-[12px] min-[360px]:text-[13px]` is the face and size
//     of the detail line, the other line of text on the screen: 13 pixels,
//     and 12 in a window narrower than 360. `leading-4` sets the height of
//     a line to 16 pixels at either size.
//   - `line-clamp-5` cuts the text after five lines and ends it with an
//     ellipsis. Five lines of 16 pixels are the 80 the layer has. The
//     app's own sentences never reach the cut: the longest (`BUSY` in
//     src/microphone.ts) is five lines in a 320 pixel window, with or
//     without a scrollbar taking room, which is what the smaller type
//     there is for. What can reach the cut is a message from the browser
//     itself, which an `Unexpected` failure shows as it came and which
//     can be any length. The cut is for the eye only: the whole text is
//     still in the page, and a screen reader is given all of it.
//   - `wrap-anywhere` lets a word too long for the line break inside
//     itself (an address, say), which it otherwise would not.
//   - `pointer-events-auto` gives the words back to the pointer, which the
//     screen takes away from everything on it (`pointer-events-none` in
//     `screenView`), so a message can be selected and copied.
const MESSAGE_CLASS =
  'pointer-events-auto line-clamp-5 font-mono text-[12px] leading-4 wrap-anywhere min-[360px]:text-[13px]'

// The layer the two lines are drawn in.
//
// `absolute inset-0` stretches it over the block it is in, the readout
// (`readoutView`, which is `relative`), and takes it out of the flow: it
// has the readout's 80 pixels and can never make them more. `flex flex-col
// justify-center` centres what is in it from top to bottom, and
// `text-center` centres each line of text. `overflow-hidden` is the
// backstop: text that still outgrew the layer would be cut at its edge and
// not drawn over the level bar or the needle. That can only happen in a
// font with much wider letters than the ones it was measured with.
//
// The layer is in the page in every state, like the status region inside
// it. When neither line shows it is empty to the eye, and the note and the
// detail line show through it.
//
// Nothing round it hides it from a screen reader or speaks for it. The
// screen has no `aria-hidden`, no role and no `aria-live` (the needle bar
// and its numbers are hidden, and they are siblings of the readout, not
// parents of this). The region that says the note, `announcementView`, is
// outside the screen altogether. So the page still has three live
// regions, each with its own job, and none inside another.
//
// `data-tuner-messages` is for the tests: an empty layer has no role, name
// or text to be found by.
//
// The two lines are never on the page together: one belongs to `Starting`
// and the other to `Failed` (`toDisplay`).
const messagesView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.DataAttribute('tuner-messages', ''),
      h.Class(
        'absolute inset-0 flex flex-col justify-center overflow-hidden text-center',
      ),
    ],
    [startHintView(display, h), failureView(display, h)],
  )

// The place where the tuner says what it is waiting for.
//
// A start usually takes a fraction of a second. When the browser has to ask
// for permission it takes as long as the person does, and all the button
// says meanwhile is "Starting…". Someone who has not noticed the prompt
// sees a tuner that seems stuck. So once a start has lasted 1.2 seconds
// (`update` marks it slow: WaitBeforeSlowStartHint in src/main.ts), a line
// here says that the tuner is waiting for the microphone and what to do.
// When the start ends, in any way, the line goes.
//
// `role="status"` makes the div a polite live region: a screen reader reads
// out what appears in it once it has finished what it was saying. That is
// the right weight for a hint. The failure line below is an `alert`, which
// interrupts.
//
// NOTE: the div is always in the page, empty, and only the paragraph inside
// it comes and goes. `failureView` below adds and removes its whole
// element, and this one must not copy it. A screen reader announces a
// change inside a live region it already knows about, and may say nothing
// when a region arrives with its text already in it. An `alert` is the
// exception browsers make. `h.empty` is dropped from the list of children,
// so the div really is empty, and an empty div takes no room in the layer.
//
// `opacity-85` is the strength of the detail line, in the same colour: the
// light text of the page (`text-slate-200`, set on the page's outer
// element), which the screen's own text inherits.
const startHintView = (display: Display, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Role('status')],
    [
      display.isStartingSlow
        ? h.p(
            [h.Class(`${MESSAGE_CLASS} opacity-85`)],
            [WAITING_FOR_MICROPHONE],
          )
        : h.empty,
    ],
  )

// The error line, present only when the microphone failed.
//
// `role="alert"` makes the paragraph an assertive live region: a screen
// reader announces its text as soon as it appears, interrupting what it was
// saying. That suits a failure the person must act on, where the note is
// only `polite`. It works because the element is absent (`h.empty`) until
// there is a failure and is then inserted with its text.
//
// `text-failure` is this project's own colour (src/styles.css): a light
// red, for the screen's dark ground. The colour is not the only thing that
// says something is wrong. The sentence says it in words, it stands where
// a note would be, and the power light beside it is dark.
const failureView = (display: Display, h: HtmlBuilder<Message>): Html =>
  Option.match(display.maybeFailure, {
    onNone: () => h.empty,
    onSome: reason =>
      h.p(
        [h.Role('alert'), h.Class(`${MESSAGE_CLASS} text-failure`)],
        [reason],
      ),
  })
