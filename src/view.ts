// view.ts: the tuner's face, and the tuner as a component for the browser.
//
// Where this file sits. An Effect UI component is a Model, an `update` and
// a view. src/tuner.ts holds the tuner's Model, its Messages and `update`,
// with no view. This file is the view, and it is also where the two are
// put together into a component a browser can show (THE TUNER, FOR THE
// BROWSER below). Nothing in it changes state, opens the microphone or
// touches the DOM: every function takes data in and returns a description
// of HTML.
//
// What the runtime does with it. The runtime calls the view to draw the
// tuner, and again when a Message has been handled. It compares the result
// with the one before (a virtual DOM) and changes only what differs in the
// page. The very first render is different: the page is already there,
// drawn by the build into the HTML file with this same view
// (src/entry.server.ts), and the runtime takes those elements over where
// another app would create them (src/entry.ts).
//
// A Message redraws the component that received it and no other. That
// matters here, because the tuner hears about twenty readings a second:
// each runs this view again, and the root's view, with the header and the
// footer, is left alone.
//
// How an event gets back to `update`. The view never handles an event
// itself. It attaches a Message to an element, or a function that builds
// one:
//   .on('click', () => TunerMessage.ClickedPower())
//   .on('input', ({ value }) => TunerMessage.UpdatedA4Input({ value }))
// A handler is given plain data and never the browser's event object: for
// `input` that is the field's text. When the event fires, the runtime
// sends the Message to `update`, `update` returns the next Model, and the
// page is drawn from it. A handler that returns `undefined` sends nothing.
// Data flows one way:
// Model -> view -> Message -> update -> Model.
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
// The layout, top to bottom, and the function that draws each part. The
// drawing in the design ("What is on screen") shows the same screen:
//
//   the tuner's `view`       the tuner, the intro line, the row of links
//     (inline)               the grey pedal body
//       screenView           the dark screen
//         levelView          input level bar
//         powerLightView     the green light
//         readoutView        the middle of the screen
//           noteView         the big note and its octave
//           (inline)         the "Hz, cents, in tune" line
//           messagesView     words in place of a reading
//         needleView         the needle bar
//         scaleView          -50 / 0 / +50
//       announcementView     what a screen reader is told, off screen
//       stringsView          one chip per string of the tuning
//         stringView
//       (inline)             the row with the two controls
//         tuningPickerView   the tuning list             (kit: Select)
//         settingsMenuView   the three-dot menu          (kit: Popover)
//           a4FieldView      the A4 number field
//       powerButtonView      On / Off
//       (inline)             the "OK Tuner 001" badge
//     (inline)               two sentences about the tuner
//     (inline)               the row of links, with the how-to page's
//       installControlView   "Add to Home Screen", on a phone that can
//         installPromptView  the browser's prompt
//         installNoteView    the steps, on an iPhone     (kit: Popover)
//
// Conventions you will see throughout (EFFECT-UI.md, "View" and "Code
// style"):
//   - Every view function takes `h`, the builder, as its first parameter.
//   - An element is a chain: `h.div` starts it, `.attr`, `.class`, `.on`
//     and the rest add to it, and `.children(...)` comes last.
//   - `false`, `null` and `undefined` among an element's children draw
//     nothing. So `condition && element` leaves an element out, and a
//     branch that has nothing to draw returns `null`.
//   - A choice between pieces of markup that follows a union or an Option
//     is an exhaustive match (`Option.match`, `TunerState.match`): the
//     compiler insists that every case is handled.
//   - Keys appear in two places: on the items of the mapped list that
//     changes with the Model (`stringView`), and on child components.
//
// The file also holds three functions about the document's head (HEAD
// below). The view does not use them. The root's `head` does
// (src/main.ts), and they are here so that a page's title and description
// sit beside the text they repeat.
//
// Read src/tuner.ts first: the Model, the Messages and `TunerState` used
// here are defined there. Then src/tuner.scene.test.ts, which drives this
// file through its roles and labels, shows what each part is expected to
// render.

// Effect ships its own `Array` and `Option` modules. Importing them under
// these names shadows JavaScript's global `Array` in this file, on purpose:
// `Array.map(items, f)` below is Effect's function, which takes the array
// as its first argument. `Option<A>` is Effect's "maybe a value": either
// `Option.some(a)` or `Option.none()`. It stands in for `null` and
// `undefined`, and whoever reads one has to say what happens in both cases.
import { Array, Effect, Layer, Option } from 'effect'
// From the framework's core: `Component`, for providing Layers and for the
// value that sends no Message, and `Mount`, for work done on a real
// element (see MOUNT below).
import { Component, Mount } from 'effect/ui'
// `Html` is the HTML vocabulary: it finishes a component with a view that
// draws elements, and types the builder `h`.
import { Html } from 'effect/ui/html'
// `effect/ui/kit` is Effect UI's library of headless components. Headless
// means they supply behaviour, keyboard handling and ARIA attributes, and
// no styles: the app writes the elements and the Tailwind classes. Two are
// used here, `Select` for the tuning list and `Popover` for the settings
// menu and the iPhone's note. Each is a component with state of its own,
// drawn as a child of the tuner: see `tuningPickerView` and
// `settingsMenuView`.
import { Popover, Select } from 'effect/ui/kit'

// The four icons. Each is a function from `h` and a class name to an
// inline SVG.
import * as Icon from './icon'
// What the "Add to Home Screen" control can offer on this device: the
// tagged union the control is drawn from.
import { type InstallOffer } from './install'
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
// Turns the kind of microphone failure held in the Model into the sentence
// shown to the person.
import { failureSentence } from './microphone'
// What every page's links share: their look, the link itself, and `tokens`,
// which splits a class string written over several lines.
import { LINK_CLASS, textLink, tokens } from './page/link'
// Pure note arithmetic: the nearest note to a frequency, the frequency of a
// MIDI note, and a note's name. No Effect UI in there.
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
// The routes: `AppRoute` tells the pages apart and prints the path of each.
import { AppRoute } from './route'
// The live site's address, for each page's canonical address.
import { SITE_ORIGIN } from './site'
// From src/tuner.ts: the logic this file gives a view (`TunerLogic`), the
// Model it reads, the Message constructors it attaches to elements,
// `TunerState` (the tagged union for booting, off, starting, listening and
// failed), and the three Commands whose Layers the tuner provides.
import {
  LoadPreferences,
  ReportProblem,
  SavePreferences,
  TunerLogic,
  TunerMessage,
  type TunerModel,
  TunerState,
} from './tuner'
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
// What the tuner says when a start has gone on for a while (`messagesView`).
// The usual cause is the browser's permission prompt, which the person may
// not have noticed. The app cannot be sure a prompt is open, hence "if":
// the same line shows when the audio itself is slow to start.
const WAITING_FOR_MICROPHONE =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'
// What the tuning picker is, as a word. It is in the page once, off screen,
// in an element with this id. The picker's button and the open list are
// both named by pointing at it (`tuningPickerView`).
const TUNING_NAME = 'Tuning'
const TUNING_NAME_ID = 'tuning-name'
// The name of the settings button, and of the menu it opens.
const SETTINGS_NAME = 'Tuner settings'
// The id of the A4 field, which the label's `for` points at
// (`a4FieldView`).
const A4_INPUT_ID = 'a4-input'

// What the tuner is, in two sentences. It is used twice: as the line under
// the tuner on the home page, and as that page's description for search
// engines and link previews (`pageDescription` below), so the two cannot
// drift apart. The web app manifest says the same sentence a third time
// (public/manifest.webmanifest), and src/site.test.ts holds it to this one.
export const TUNER_TEXT =
  'OK Tuner is a free chromatic instrument tuner that works in the browser. Designed for guitar, bass, ukulele and other stringed instruments.'

// The words on the control that puts the site on a phone's home screen,
// and the name of the note it opens on an iPhone. They are Apple's own
// words for the item in its Share menu, and Chrome on Android uses nearly
// the same ("Add to Home screen").
const ADD_TO_HOME_SCREEN = 'Add to Home Screen'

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
// (EFFECT-UI.md, "Project conventions").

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
// same answer, for what a screen reader is told, and src/tuner.ts cannot
// import this file, which imports it. The header of src/intonation.ts has
// the rule in full.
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
// convention (EFFECT-UI.md, "Code style"). `maybeHeard` is None when no note
// is sounding, and `maybeFailure` is None unless the microphone failed.
//   isBooting       the page has been drawn and the tuner is not running
//                   yet (`Booting` in src/tuner.ts).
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
// `TunerState` is declared in src/tuner.ts with `UiSchema.TaggedEnum`,
// which gives the union a `match` function: one handler per variant, each
// handed that variant's fields, and a compile error if a variant is left out.
// It does the job of `switch (state._tag)`, and a variant added to the union
// later cannot be forgotten here.
//
// Note what is worked out here and never kept in the Model: the note (from
// the frequency and `model.a4`, so a change of A4 renames the note on the next
// render with no extra code), `shownCents`, `intonation` and `isInTune`.
const toDisplay = (model: TunerModel): Display =>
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
    // The Model stores the kind of failure (one of six: `MicrophoneFailure`
    // in src/microphone.ts) and not a sentence, because `update` has to tell
    // a refusal from a fault to decide whether to report it. The wording is
    // the view's business. FINDINGS.md, "A caught failure is reported by a
    // Command, not where it is caught".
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

// HEAD

// Three functions of the route, for the document's `<head>`. None of them
// is called in this file. The root component's `head` option calls all
// three and turns the answers into head entries (src/main.ts, HEAD): the
// build prints them into each page's HTML file, and in the browser the
// host keeps the document in step as the page changes.

// The tuner's page carries the site's full name. The other pages put their
// own name first.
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
// a shared link. It lives here, beside the title, so that a new page is
// given both: `AppRoute.match` is exhaustive, so a route added to the
// union does not compile until each of the three functions answers for it.
/** The description of each page, as search engines and link previews show it. */
export const pageDescription = (route: AppRoute): string =>
  AppRoute.match(route, {
    Tuner: () => TUNER_TEXT,
    HowTo: () =>
      'How to use OK Tuner: switch it on, play one string, and read the note, the needle and the nearest string of your tuning.',
    BuiltWith: () =>
      'What OK Tuner is made of: Effect UI, Effect, the Web Audio API and the rest, all of it open source.',
    Privacy: () =>
      'What OK Tuner does with data: the sound never leaves your device, there are no ads and no cookies, and visits and page speed are measured without identifying anyone.',
    NotFound: () => 'There is no page at this address.',
  })

// The canonical address of a page: the one address that search engines
// should list for it. It is always on the live site (`SITE_ORIGIN`), built
// from the same routes as the links, so it cannot drift from them:
// `AppRoute.HowTo.href()` prints the path of a route.
//
// The not-found page has none, which is what `Option.none()` says: it is
// not a page with an address of its own, and it should never be listed.
// The root's `head` writes a `<link rel="canonical">` for a page that has
// one, and asks search engines not to index a page that has not.
/** The canonical address of a page, if it has one. */
export const canonicalOf = (route: AppRoute): Option.Option<string> =>
  AppRoute.match(route, {
    Tuner: () => Option.some(`${SITE_ORIGIN}${AppRoute.Tuner.href()}`),
    HowTo: () => Option.some(`${SITE_ORIGIN}${AppRoute.HowTo.href()}`),
    BuiltWith: () => Option.some(`${SITE_ORIGIN}${AppRoute.BuiltWith.href()}`),
    Privacy: () => Option.some(`${SITE_ORIGIN}${AppRoute.Privacy.href()}`),
    NotFound: () => Option.none(),
  })

// MOUNT

// A mount is Effect UI's way to run code against a real DOM element. A view
// only describes elements and never holds one, so work that needs the
// element itself (measuring it, drawing on it, listening on it) is declared
// apart from the view and attached to the element by name.
//
// `Mount.make(name, { args }, body)` returns a factory. The view calls the
// factory and gives the result to an element's `.onMount(...)`
// (`a4FieldView` below). The runtime runs the body once, when the element
// is in the page, and hands it the element. The body is an Effect, and it
// runs in a Scope that closes when the element leaves the page. This one
// takes no args, hence the empty object.

// Selects the A4 field's text whenever the field takes focus, so that typing
// replaces the number.
//
// `Effect.acquireRelease(acquire, release)` is Effect's pair for a thing
// that must be undone: the first Effect adds the listener, and the second
// is registered with the Scope and removes it when the Scope closes. So the
// listener lives exactly as long as the field does, and there is no clean-up
// to remember. The field is in the page only while the settings menu is
// open.
//
// A mount's body ends with a result, which the view can map to a Message.
// This one has nothing to tell `update`, so it ends in `Component.noop`,
// the value that sends none. The annotation on `node` says which kind of
// element the mount is for: `.onMount` on anything but an `<input>` would
// not compile.
export const AttachA4SelectOnFocus = Mount.make(
  'AttachA4SelectOnFocus',
  {},
  (node: HTMLInputElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const selectText = () => node.select()
        node.addEventListener('focus', selectText)
        return selectText
      }),
      selectText =>
        Effect.sync(() => node.removeEventListener('focus', selectText)),
    ).pipe(Effect.as(Component.noop)),
)

// THE TUNER, FOR THE BROWSER

// `Html.component(TunerLogic)` takes the logic from src/tuner.ts, which has
// everything but a view, and adds the HTML vocabulary to it. `.make({ view
// })` then finishes the component. The same logic could be given another
// view for another kind of screen. Here there is one.
//
// `view` is called with two things:
//   - `h`, the builder. `h.div`, `h.section`, `h.button` and the rest each
//     start an element. It is typed with the tuner's Message union, so an
//     event handler that returned some other component's Message would not
//     compile. It also carries the tuner's props, as `h.props`.
//   - the Model.
// It returns one element. A component has one root node, which is why the
// three pieces of the tuner's page sit in a `<div>` that has nothing else
// to do.
//
// The name ends in `NoDeps` because the component still requires its three
// Commands and the `Microphone` service. A test of the tuner alone uses
// this one and provides fakes of its own (src/tuner.scene.test.ts).
export const TunerNoDeps = Html.component(TunerLogic).make({
  // The tuner's page, under its heading: the tuner, two sentences about
  // what this is, and a row of links: the how-to page and, on a phone that
  // can use it, "Add to Home Screen". The tuner comes first: it is what a
  // visitor came for, and on a phone it is on screen at once. The page's
  // `<h1>` is not here: the root draws it, because the root is what moves
  // focus to it (`PageHeading` in src/page/link.ts).
  view: (h, model) => {
    // This is where the Model becomes the two derived values that the rest
    // of the view works from: `display` (the DISPLAY section) and `tuning`,
    // the full record for the id held in the Model. `tuningById` falls back
    // to standard guitar for an id it does not know.
    const display = toDisplay(model)
    const tuning = tuningById(model.tuningId)
    // Composition is a function call. A part of the view is a function
    // that returns an element, given the builder and what it draws from,
    // so its signature says what it depends on. `h.div(a, b, c)` is an
    // element with children and no attributes.
    return h.div(
      // The grey pedal body and everything on it, in the order it appears,
      // top to bottom.
      //
      // An `aria-label` on a `<section>` makes it a named region, which
      // assistive technology can list and jump to. `.attr(name, value)`
      // sets one attribute.
      //
      // `relative` is what the absolutely positioned badge at the bottom
      // right is placed against.
      h.section
        .attr('aria-label', 'Tuner')
        .class(
          'relative min-h-[380px] w-full max-w-[600px] rounded-md bg-slate-400 bg-linear-to-b from-slate-500/10 via-slate-500/60 to-slate-500/80 px-5 py-5 shadow-xl shadow-oxford-950',
        )
        .children(
          screenView(h, display),
          announcementView(h, display),
          stringsView(h, tuning, model.a4, display),
          // The row with the two controls. It is a two-column grid: the
          // tuning picker takes the width that is left (`1fr`) and the
          // settings button its own width (`auto`). `min-w-0` lets the
          // picker's cell become narrower than its own text, so a long
          // tuning name does not push the row wider: it is cut short with
          // an ellipsis, or wraps onto a second line in a window narrower
          // than 360 pixels (`min-[360px]:truncate`, in
          // `tuningPickerView`).
          //
          // `items-start min-[360px]:items-stretch`: from 360 pixels up
          // each cell is stretched to the height of the row, as a grid does
          // unless told otherwise. Below that the two buttons are lined up
          // at the top and keep their own heights, because there the
          // picker's label can wrap onto a second line, and a stretched
          // frame left an empty box under the three dots.
          //
          // The border divs are the same thin bezel as round the screen.
          // `data-tuner-controls` is for the tests: an attribute with an
          // empty value is written `.attr(name, '')`.
          //
          // Both controls can be used whenever the app is running, whatever
          // the tuner is doing: `areControlsDisabled`, below, is the one
          // rule for the row. Neither switches the tuner on. The tuning and
          // A4 are preferences, set before or while tuning, and only the
          // On / Off button starts the tuner (0.11.0).
          h.div
            .attr('data-tuner-controls', '')
            .class(
              'mt-5 grid grid-cols-[1fr_auto] place-content-center items-start gap-3 text-[15px] min-[360px]:items-stretch',
            )
            .children(
              h.div
                .class('min-w-0 rounded-[7px] border border-blue-200/10')
                .children(tuningPickerView(h, model, tuning, display)),
              h.div
                .class('rounded-[7px] border border-blue-200/10')
                .children(settingsMenuView(h, model, display)),
            ),
          powerButtonView(h, display),
          // The model badge. `pointer-events-none` and `select-none` make
          // it part of the casing: it cannot be clicked or selected.
          h.div
            .class(
              'pointer-events-none absolute right-3 bottom-3 text-[12px] font-semibold text-oxford uppercase opacity-90 select-none',
            )
            .children('OK Tuner 001'),
        ),
      // The paragraph with the two sentences is shown from the `sm` width
      // up (640 pixels) and not on a phone, where the first screen is the
      // tuner and the link under it (Kevin, 2026-12-02). It is not removed
      // there: `sr-only` keeps an element in the page, one pixel in size
      // and clipped, so a screen reader still reads it and a search engine
      // still finds it, and `sm:not-sr-only` undoes that on a wider window.
      // `sm:mt-7` is the space above it, needed only where it shows. The
      // sentences are also the page's description in the `<head>`
      // (`pageDescription` above), at every width.
      //
      // `.class(...)` takes any number of class strings and joins them
      // with a space. `tokens` (src/page/link.ts) splits a string written
      // over several lines into its names, for a list that reads better
      // one name to a line.
      h.p
        .class(
          ...tokens(`
            max-w-[600px]
            opacity-90
            sr-only
            sm:not-sr-only
            sm:mt-7`),
        )
        .children(TUNER_TEXT),
      // The row is a `<div>` after the paragraph, laid out with flexbox:
      // the link, then the control to its right, with a gap between. The
      // control is not there in the page as the build draws it, and on
      // most devices never arrives. When it does, it takes its place at
      // the end of a row that is already as tall as a line of text, so
      // nothing under the row moves. The row wraps (`flex-wrap`) if a
      // window is ever too narrow for both. At 320 pixels it is not: the
      // two need 257 of the 288 there are.
      //
      // The row is not inside the `<p>`. The note that the control opens
      // on an iPhone is a block with a heading and a list, which a
      // paragraph may not contain.
      //
      // The link is an ordinary `<a>` (`textLink` in src/page/link.ts),
      // and `AppRoute.HowTo.href()` prints its path, `/how-to`. The
      // browser's Router follows it without a page load.
      //
      // `h.props.installOffer` is the tuner's one prop, which the root
      // passes down. The view reads props from `h`, as `update` reads
      // them from `$`.
      //
      // `data-tuner-links` is for the tests and the browser checks to find
      // the row by.
      h.div
        .attr('data-tuner-links', '')
        .class(
          'mt-5 mb-5 flex max-w-[600px] flex-wrap items-baseline gap-x-6 gap-y-2 text-[0.9em] text-blue-200',
        )
        .children(
          textLink(h, AppRoute.HowTo.href(), 'Instructions'),
          installControlView(h, h.props.installOffer, model),
        ),
    )
  },
})

// The type of `h` in the functions below: a builder for HTML whose event
// handlers send the tuner's Messages. The component's own `h`, which also
// carries the props, can be passed wherever this is asked for.
type TunerH = Html.H<TunerMessage>

// The tuner the app uses. `Component.provide` attaches Layers to a
// component: here the Layers of the tuner's three Commands, so the root
// that draws the tuner knows nothing of them. The runtime builds them when
// a tuner is mounted.
//
// What is left to require is the platform: a `KeyValueStore` for the
// preferences and the `Microphone`. The entry modules provide those
// (src/platform.ts): the browser's, the build's stand-ins, or a test's
// fakes.
export const Tuner = TunerNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      LoadPreferences.layer,
      SavePreferences.layer,
      ReportProblem.layer,
    ),
  ),
)

// ADD TO HOME SCREEN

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

// The control that puts the site on a phone's home screen, drawn from the
// tuner's one prop, which says what it can do (`InstallOffer` in
// src/install.ts):
//
//   Unavailable  nothing is drawn: `null` is how a view says so. This is
//                the state of the root's first Model, so the page the build
//                writes has no control in it, and neither has any page on
//                a desktop.
//   Promptable   a button that shows the browser's own install prompt.
//   Prompting    the same button while that prompt is open, disabled.
//   Explainable  a button that opens a note with the steps (an iPhone).
//
// The view does not ask what the device is. It has no way to: a view is
// given the Model and the props, and the answer was put in the root's
// Model by a Command (`DetectInstallOffer` in src/main.ts).
//
// NOTE: this is a `switch`, where the project's rule is the union's own
// `match` (EFFECT-UI.md, "Code style"), and the difference is real. A
// `match` does not compile until every state has a handler. This `switch`
// would: a fifth state added to `InstallOffer` would fall out of the end
// of the function, which then returns `undefined`, and `undefined` among
// an element's children draws nothing. The new state would show no control
// and no error would say so.
const installControlView = (
  h: TunerH,
  installOffer: InstallOffer,
  model: TunerModel,
) => {
  switch (installOffer._tag) {
    case 'Unavailable':
      return null
    case 'Promptable':
      return installPromptView(h, false)
    case 'Prompting':
      return installPromptView(h, true)
    case 'Explainable':
      return installNoteView(h, model)
  }
}

// The control where the browser lets a page start the installation: Chrome,
// Edge and Samsung Internet on Android.
//
// A press sends `ClickedAddToHomeScreen`, a fact. The tuner's `update`
// passes it to the root as an event, and the root answers with the Command
// that calls the browser's `prompt()` (src/main.ts). Nothing here calls
// it: the view could not, and does not hold the browser's event.
//
// While the browser's prompt is open the button is disabled, as the On /
// Off button is while the tuner is starting, and in the same way
// (`powerButtonView` has the reasons): it is marked `aria-disabled="true"`
// and its handler returns `undefined`, so a second press sends nothing. It
// stays in the page and in the tab order meanwhile, so that the focus has
// somewhere to be when the prompt closes. The cursor is chosen here,
// because the native `disabled` attribute is not used and a browser would
// otherwise go on showing a pointing hand.
//
// `.attrs({...})` sets several attributes at once. An attribute whose value
// is `undefined` is left off the element, which is how one is made to
// depend on a condition.
const installPromptView = (h: TunerH, isPrompting: boolean) =>
  h.button
    .attrs({
      type: 'button',
      'aria-disabled': isPrompting ? 'true' : undefined,
      'data-disabled': isPrompting ? '' : undefined,
    })
    .class(
      ...tokens(INSTALL_CONTROL_CLASS),
      isPrompting ? 'cursor-default' : 'cursor-pointer',
    )
    .on('click', () =>
      isPrompting ? undefined : TunerMessage.ClickedAddToHomeScreen(),
    )
    .children(ADD_TO_HOME_SCREEN)

// The control on an iPhone or iPad, where no page can start the
// installation: a button that opens a short note saying how.
//
// It is the kit's `Popover`, drawn exactly as the settings menu is
// (`settingsMenuView`, which explains how a kit component is called and
// what its parts are). The Popover brings what the note needs:
//   - the button says whether the note is open (`aria-expanded`), and a
//     second press asks to close it;
//   - on opening, focus moves into the note, which is how a screen reader
//     comes to read it;
//   - Escape asks to close it, and so does a tap anywhere outside it,
//     which lands on the backdrop;
//   - Tab moves through the note and then on into the page, and leaving
//     the note that way asks to close it too;
//   - on closing, focus goes back to the button, unless it has already
//     gone somewhere in the page by Tab or by a press there.
// Whether it is open is `isInstallNoteOpen` in the tuner's Model, and the
// two `Requested...` events are how the Popover asks for that to change.
//
// Two things differ from the settings menu.
//
// The button has visible words, so it takes no `aria-label`: its name is
// what is on it (AGENTS.md, "Screen readers and keyboard").
//
// And the note has a Close button, the way out for someone who does not
// know that Escape or a tap outside would do. `popover.close(...)` is the
// part for it: a press asks to close like any other way out, so the note
// ends as it does with Escape and focus returns to the control. No Message
// of ours is needed for it.
//
// `side: 'top'` and `align: 'start'` open the note above the button with
// their left edges in line, over the paragraph and not over the footer.
// The Popover flips it below when there is no room above, and
// `collisionPadding` keeps it 16 pixels inside the window's edges.
// `sideOffset` is the space between the button and the note.
const installNoteView = (h: TunerH, model: TunerModel) =>
  Popover(h, {
    key: 'install-note',
    props: {
      // The id of the popup element. The Popover writes it there, and
      // points the control's `aria-controls` at it while the note is open.
      id: 'install-note-panel',
      open: model.isInstallNoteOpen,
      side: 'top',
      align: 'start',
      sideOffset: 8,
      collisionPadding: 16,
    },
    onEmit: {
      RequestedOpen: () => TunerMessage.RequestedOpenInstallNote(),
      RequestedClose: () => TunerMessage.RequestedCloseInstallNote(),
      Settled: () => undefined,
    },
    view: popover =>
      h.div.class('relative').children(
        popover
          .trigger({
            element: h.button
              .id('install-note-button')
              .class(...tokens(INSTALL_CONTROL_CLASS), 'cursor-pointer'),
          })
          .children(ADD_TO_HOME_SCREEN),
        // As in the settings menu: the portal is in the page only while
        // the note is open, with the same z-index classes.
        popover.portal(PORTAL(h))?.children(
          popover.backdrop(h.div.class('fixed inset-0 z-10')),
          popover.positioner(h.div.class('z-20')).children(
            // The popup is the note itself. The Popover gives it the role
            // `dialog`, the role of a window over the page that holds
            // something to read or do, and `popover.title(...)` below
            // names it by its own heading, so a screen reader that lands
            // on it says "Add to Home Screen, dialog". It is not a modal
            // one: the page behind it can still be reached.
            //
            // The width is 18rem, or the window less a margin on a phone
            // narrower than that, so the note fits 320 pixels.
            //
            // `popover.initialFocus(...)` marks the element that takes
            // focus when the note opens. Here it is the note itself, so a
            // screen reader starts at its name. Left alone, the Popover
            // puts focus on the first thing Tab reaches, which would be
            // the Close button. A part wraps an element and returns it,
            // so two parts can be put on one element, one inside the
            // other.
            popover
              .initialFocus(
                popover.popup(
                  h.div.class(
                    'w-72 max-w-[calc(100vw-2rem)] rounded-md bg-oxford px-4 pt-3 pb-4 text-[14px] leading-snug text-blue-100/90 shadow-lg shadow-oxford-950',
                  ),
                ),
              )
              .children(
                popover
                  .title(h.h2.class('font-semibold'))
                  .children(ADD_TO_HOME_SCREEN),
                // An ordered list: the steps are done in order, and a
                // screen reader says "1 of 3". Not keyed, because the list
                // never changes. An array among the children is spread
                // into them.
                h.ol
                  .class('mt-2 list-decimal space-y-1 pl-5')
                  .children(Array.map(INSTALL_STEPS, step => h.li(step))),
                h.p.class('mt-3').children(INSTALL_FALLBACK),
                popover
                  .close(
                    h.button.class(
                      'mt-3 cursor-pointer rounded-md border border-blue-100/20 bg-blue-300/5 px-3 py-1 hover:bg-blue-300/15',
                    ),
                  )
                  .children('Close'),
              ),
          ),
        ),
      ),
  })

// THE SCREEN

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
const screenView = (h: TunerH, display: Display) =>
  h.div.class('rounded-[8px] border-2 border-blue-200/10').children(
    h.div.class('rounded-[7px] bg-black p-[2px]').children(
      h.div
        .attr('data-tuner-screen', '')
        .class(
          'pointer-events-none relative grid h-[165px] place-items-center gap-1 rounded-md bg-oxford-900 bg-linear-to-br from-oxford-900 to-oxford-850 px-4 pt-2 pb-5',
        )
        .children(
          h.div
            .class('grid w-full grid-cols-[1fr_auto] items-center gap-3')
            .children(levelView(h, display), powerLightView(h, display)),
          readoutView(h, display),
          needleView(h, display),
          scaleView(h, display),
        ),
    ),
  )

// The middle of the screen: the note, the detail line under it, and, laid
// over the two, the place for a line of words (`messagesView`).
//
// It is a grid of its own with the same gap as the screen's (`gap-1`), so
// the note and the detail line sit 4 pixels apart: 56 pixels, a gap of 4,
// and 20. That makes this block 80 pixels tall in every state, because both
// rows have fixed heights and show a non-breaking space when there is
// nothing to show.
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
const readoutView = (h: TunerH, display: Display) =>
  h.div.class('relative grid w-full place-items-center gap-1').children(
    noteView(h, display),
    // The detail line. `tabular-nums` gives every digit the same width, so
    // the text does not shimmer as the numbers change. `whitespace-nowrap`
    // keeps it on one line: its row is 20 pixels tall, and a second line
    // was drawn over the needle. That happened on a 320 pixel phone, where
    // the line is wider than the 208 pixels the screen gives it. So below
    // 360 pixels the type is a pixel smaller (`text-[12px]
    // min-[360px]:text-[13px]`), and the last few pixels of the longest
    // line run into the screen's own padding, evenly on both sides, which
    // there is room for.
    h.div
      .class(
        'h-[20px] font-mono text-[12px] whitespace-nowrap tabular-nums opacity-85 min-[360px]:text-[13px]',
      )
      .children(
        // `Option.match` is how an Option is read: one function for
        // "nothing" and one for "something", both returning the same type.
        // Here both return a string, and a string among the children is
        // the element's text. `onSome: detailLine` passes the function
        // itself, since it already takes a `Heard`.
        Option.match(display.maybeHeard, {
          onNone: () => NON_BREAKING_SPACE,
          onSome: detailLine,
        }),
      ),
    messagesView(h, display),
  )

// The input level bar: two divs, a track and a fill.
//
// The attributes on the track are what make it a meter to assistive
// technology: `role="meter"`, the range (`aria-valuemin`, `aria-valuemax`),
// the value now, and a name, since there is no visible label. A screen
// reader gets a meter named "Input level" with a value. The `data-`
// attributes repeat the numbers as hooks for styling and for the tests.
// They are written by hand. The kit has a `Meter`, which would draw
// different markup from the one the tests and the browser checks know, and
// six attributes do not need a component.
//
// `.attrs` checks `role` and the `aria-` attributes against what HTML
// allows, so a misspelt role or a value that attribute cannot have does
// not compile.
//
// The meter's range is 0 to 100, so the level (0 to 1) is scaled and
// rounded to a whole per cent. Attribute values are strings, hence the
// template string.
const levelView = (h: TunerH, display: Display) => {
  const value = `${Math.round(display.level * 100)}`
  return h.div
    .id('input-level')
    .attrs({
      role: 'meter',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': value,
      'aria-label': 'Input level',
      'data-value': value,
      'data-min': '0',
      'data-max': '100',
    })
    .class('h-1 w-full overflow-hidden rounded-lg')
    .children(
      // `.style({...})` takes an object of CSS properties and sets them
      // inline. That is the tool for a value that varies continuously:
      // Tailwind cannot generate a class for a width that is only known
      // while the page is running. The width has its own scale
      // (`LEVEL_BAR_SCALE`), so it is not the meter's value.
      h.div
        .class('h-full rounded bg-blue-100/60')
        .style({ width: `${display.level * LEVEL_BAR_SCALE}%` }),
    )
}

// The power light: green while listening.
//
// `.class` is given two strings, and the second chooses between two
// complete class names. Tailwind finds the classes it must generate by
// scanning the source files as plain text, so every name has to appear
// whole: a name assembled from pieces would never be generated. The same
// pattern recurs in most functions below.
//
// An element with no `.children(...)` has none.
const powerLightView = (h: TunerH, display: Display) =>
  h.div.class(
    'h-3 w-3 rounded-full',
    display.isListening ? 'bg-green-400' : 'bg-oxford-800',
  )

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
const noteView = (h: TunerH, display: Display) =>
  h.div
    .attr('data-tuner-note', '')
    .class('h-[56px] text-[56px] leading-none tabular-nums')
    .children(
      // Here `Option.match` produces the whole list of children: a dimmed
      // non-breaking space when nothing is heard, or two spans, the note
      // name and a smaller octave number. Children are elements or
      // strings, so the octave, a number, is turned into a string first.
      Option.match(display.maybeHeard, {
        onNone: () => [h.span.class('opacity-30').children(NON_BREAKING_SPACE)],
        onSome: ({ note }) => [
          h.span
            .class('inline-block text-blue-100 opacity-95')
            .children(note.name),
          h.span
            .class('ml-1 inline-block text-[24px] text-blue-100 opacity-90')
            .children(`${note.octave}`),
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
// read as a bare "in tune".
//
// The text changes rarely, and that is the design. The needle moves twenty
// times a second, and a region that followed it would never stop talking.
// The words come from the Model (`maybeSpoken`), where `update` changes
// them only when the note and its state have held steady for about a third
// of a second (the `announcer` in src/tuner.ts, `stepAnnouncer` in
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
//
// `Option.getOrNull` gives the words, or `null`. A string child is the
// element's text, and `null` draws nothing, so with nothing to say the div
// is empty.
const announcementView = (h: TunerH, display: Display) =>
  h.div
    .attrs({
      'aria-live': 'polite',
      'aria-atomic': 'true',
      'data-tuner-announcement': '',
    })
    .class('sr-only')
    .children(Option.getOrNull(display.maybeSpoken))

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
const needleView = (h: TunerH, display: Display) =>
  h.div
    .attr('aria-hidden', 'true')
    .class(
      'relative mt-2 h-3 w-full max-w-sm rounded',
      display.isListening ? 'bg-blue-300/10' : 'bg-blue-300/5',
    )
    .children(
      h.div.class(
        'absolute inset-y-0 left-1/2 w-px',
        display.isListening ? 'bg-white/40' : 'bg-white/10',
      ),
      // `data-in-tune-zone` is for the tests, like the marker's attribute
      // below.
      h.div
        .attr('data-in-tune-zone', '')
        .class(
          'absolute inset-y-0 rounded',
          display.isListening ? 'bg-green-400/15' : 'bg-green-400/0',
        )
        .style({
          left: `${NEEDLE_RANGE_CENTS - IN_TUNE_EDGE_CENTS}%`,
          width: `${2 * IN_TUNE_EDGE_CENTS}%`,
        }),
      // The marker exists only while a note is heard. `null` is "draw
      // nothing": use it wherever a template language would use an `{#if}`
      // block with no `{:else}`.
      //
      // No key is needed for an element that comes and goes like this.
      // Keys are for the items of a mapped list: see `stringView`.
      //
      // `data-needle-marker` is there for the tests: a bare div has no
      // role or label to be found by.
      //
      // Colour has two states, so it is a class (green in tune,
      // `maximum-yellow` from styles.css otherwise). Position is
      // continuous, so it is an inline style.
      Option.match(display.maybeHeard, {
        onNone: () => null,
        onSome: ({ needleCents, isInTune }) =>
          h.div
            .attr('data-needle-marker', '')
            .class(
              'absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded',
              isInTune ? 'bg-green-300' : 'bg-maximum-yellow',
            )
            .style({ left: needleLeft(needleCents) }),
      }),
    )

// The numbers under the bar, hidden from assistive technology like the bar.
// `h.span('0')` is an element with one child, a string, and no attributes.
const scaleView = (h: TunerH, display: Display) =>
  h.div
    .attr('aria-hidden', 'true')
    .class(
      'flex h-[15px] w-full max-w-sm justify-between font-mono text-[10px]',
      display.isListening ? 'opacity-90' : 'opacity-20',
    )
    .children(h.span('−50'), h.span('0'), h.span('+50'))

// THE STRINGS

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
  h: TunerH,
  tuning: Tuning,
  a4: number,
  display: Display,
) => {
  const maybeNearestString = Option.flatMap(display.maybeHeard, ({ note }) =>
    nearestString(tuning, note.midi),
  )
  const isInTune = Option.exists(display.maybeHeard, heard => heard.isInTune)
  // The wrapper keeps its minimum height when there are no chips, so the
  // controls below do not move when Chromatic is chosen.
  return h.div
    .class('min-h-[42px] text-[13px] text-white/60 select-none')
    .children(
      // Chromatic has no strings, and then there is no list at all:
      // `false` among the children draws nothing.
      //
      // A `<ul>` is a list already. But Tailwind's reset removes list
      // bullets, and Safari with VoiceOver stops announcing a `<ul>`
      // without bullets as a list. The explicit role puts that back.
      //
      // The `aria-label` names the list. The tests also use it, to count
      // the chips without counting another list as well
      // (`[aria-label="Strings"] li`; FINDINGS.md, "Scope a locator to the
      // part of the page it is about").
      //
      // `flex-wrap` is for a tuning with more strings than fit one row.
      // None has that many: six chips fit a 320 pixel phone (see the
      // chip's padding in `stringView`).
      Array.isReadonlyArrayNonEmpty(tuning.notes) &&
        h.ul
          .attrs({ role: 'list', 'aria-label': 'Strings' })
          .class('mt-3 flex flex-wrap items-center justify-center gap-2')
          .children(
            // Effect's `Array.map(array, f)`, array first. Like the native
            // `map`, it hands `f` the item's position as well, which
            // `stringKey` needs: see `stringView`.
            //
            // `Option.contains(option, value)` is true when the Option
            // holds exactly that value: is this string the nearest one?
            // Two strings on one note would both be lit, which is as much
            // as a tuner can know.
            Array.map(tuning.notes, (midi, position) =>
              stringView(
                h,
                stringKey(tuning, position),
                midi,
                a4,
                Option.contains(maybeNearestString, midi),
                isInTune,
                display.isListening,
              ),
            ),
          ),
    )
}

// The border and text colour of a chip: dim when it is not the nearest
// string, green when it is and the note is in tune, and yellow (`accent`,
// defined in styles.css) when it is the nearest but not yet in tune. It is
// an `if` chain because three cases would otherwise be one ternary inside
// another. Each class name is written whole, as Tailwind needs (see
// `powerLightView`).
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
// `.key(key)` gives the element a key. A key tells the runtime which DOM
// element belongs to which item of a list, so that when the list changes
// it keeps, moves or replaces the right elements and does not simply match
// old and new items by position. It has to be unique among the element's
// siblings. The rule (EFFECT-UI.md, "View") is to key the items of a
// mapped list by a stable identifier, never by the position alone.
//
// The key comes from `stringKey` in src/tuning.ts: the tuning's id and the
// string's place in that tuning, such as `banjo-0`. It is not the note. A
// note is what the chip displays, and two strings of one tuning may be tuned
// to the same note, which would put two chips with one key in the same row.
// `stringKey` has the reasoning in full.
const stringView = (
  h: TunerH,
  key: string,
  midi: number,
  a4: number,
  isNearest: boolean,
  isInTune: boolean,
  isListening: boolean,
) =>
  h.li
    .key(key)
    .class('rounded-[5px] border border-blue-300/10')
    // `aria-current="true"` marks the chip nearest to the note being
    // played. The lit colour says so to the eye. The attribute says so to
    // assistive technology, and gives the tests something to look for
    // (`[aria-current="true"]`). It is a state any element may carry: a
    // screen reader says "current" when its user moves to the chip. A
    // change of it is not read out, and need not be: the announcement
    // above names the note with its octave.
    //
    // An attribute set to `undefined` is left off the element, which is
    // the usual way to make an attribute conditional.
    .attr('aria-current', isNearest ? 'true' : undefined)
    .children(
      // The native tooltip: the frequency this string should have at the
      // current A4. One more derived value.
      //
      // `px-2 min-[360px]:px-3`: 12 pixels of padding at each side of the
      // letter, and 8 in a window narrower than 360 pixels. Six chips at
      // 12 are 10 pixels wider than a 320 pixel phone's pedal, and the
      // sixth went to a row of its own. At 8 they also fit where a
      // scrollbar takes 15 pixels of that window. `min-[360px]:` is a
      // Tailwind variant made on the spot: the class after it applies
      // from that width up.
      h.span
        .attr('title', `${frequencyOfMidi(midi, a4).toFixed(2)} Hz`)
        .class(
          'block rounded border bg-oxford-900 px-2 py-1 font-mono text-[14px] tabular-nums shadow-inner min-[360px]:px-3',
          stringChipTone(isNearest, isInTune),
        )
        .children(
          // The letter is dimmed while the tuner is not listening, and can
          // still be read: which strings the chosen tuning has is worth
          // knowing before switching on. `opacity-70` is the dimmest that
          // keeps the letter at 3 to 1 against the chip (it measures 3.4).
          // Until 0.8.0 it was at a tenth of its strength, as in the
          // original tuner, which left the row looking empty.
          h.span
            .attr('aria-hidden', 'true')
            .class(isListening ? 'opacity-100' : 'opacity-70')
            .children(noteName(midi)),
          h.span.class('sr-only').children(spokenNoteLabel(midi)),
        ),
    )

// THE CONTROLS

// Whether the two controls of this row, the tuning picker and the settings
// menu, are out of use. They are in one state only, `Booting`: the page as
// the build drew it, before the script has run, when a choice or a typed
// number could not be heard (see `powerButtonView`, which is disabled then
// for the same reason). Once the app is running both work, while the tuner
// is off, starting, listening, or stopped by a failure: neither needs the
// microphone.
//
// The rule is written once, here, and read by everything that depends on
// it: the `disabled` input of each component, the classes of each button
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
//     change under the pointer.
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
const settingsMenuLook = (display: Display): string =>
  areControlsDisabled(display)
    ? 'cursor-default text-blue-100/10'
    : 'cursor-pointer text-blue-100/80 hover:text-blue-100'

// THE TOP LAYER. Both kit components show what they open as a `popover`
// element: an element with the HTML `popover` attribute, which a browser
// draws in its top layer, above everything else in the page, whatever the
// stacking or clipping of the elements round it. So an open list or menu
// needs no moving to another place in the document, and stays where the
// view drew it. The two constants below are what that costs.

// The Select's backdrop and positioner are `popover` elements. A browser
// gives a popover a border, padding, a background and `overflow: auto`.
// These classes take them off again, as the kit's documentation asks.
const POPOVER_RESET = 'border-0 bg-transparent p-0 overflow-visible'

// The element a `Popover`'s portal is drawn as. The kit makes it a `popover`
// element, so that it shows in the browser's top layer. Chrome gives a
// `popover` element the role "group" unless it has one of its own, which put
// a group with no name round the dialog in the accessibility tree. The kit
// marks its own popover elements `presentation` (the Select's two are). This
// one is ours to mark. It holds the backdrop and the dialog and means nothing
// itself.
const PORTAL = (h: TunerH) => h.div.attr('role', 'presentation')

// The options as the Select wants them: every option's value, a string,
// and its label, in the order they are drawn. The Select reads this list
// for the arrow keys and for typing a letter to choose. The values are the
// tunings' ids.
const TUNING_ITEMS = Array.map(TUNINGS, ({ id, label }) => ({
  value: id,
  label,
}))

// The tuning picker: the kit's `Select`, drawn as a child component.
//
// A kit component is a component like the tuner: it has a Model, Messages
// and an `update` of its own, which the runtime holds. That is Effect UI's
// answer to "this widget has state of its own": which option the arrow
// keys have reached, what has been typed to search, where the open list
// was placed. None of it is in the tuner's Model, and the tuner never sees
// the Select's Messages.
//
// What the tuner does own is the state that matters to it. The Select is
// controlled: it is open when its `open` prop says so and shows the value
// its `value` prop holds, and it changes neither. When the person presses
// the button or picks an option, it emits an event that asks, and the
// tuner's `update` answers by changing the Model, which comes back down as
// the props of the next render:
//
//   src/tuner.ts, Model    isTuningOpen, tuningId
//   src/tuner.ts, Message  RequestedOpenTuningSelect,
//                          RequestedCloseTuningSelect, PickedTuningSelect
//   here                   `Select(h, {...})` draws it, passes the props
//                          down, and maps its events to those Messages
//
// What `Select(h, {...})` is given:
//
//   key     the child's name under the tuner. The tuner has one Select, and
//           the key keeps its instance apart from the two Popovers.
//   props   what the Select needs from us on each render. See the comments
//           on the fields below.
//   onEmit  one handler for each event the Select can emit. A handler
//           returns the tuner's Message for that event, or `undefined` for
//           an event the tuner has no use for.
//   view    our markup. The Select calls it with `select`, an object of
//           parts.
//
// A part is a function that takes an element of ours and returns it with
// the Select's attributes and handlers added: `select.trigger(h.button...)`
// is our button, with our classes, made into the thing that opens the
// list. We write every element and every class, and the Select supplies
// the behaviour. The parts used here: `trigger`, the button; `backdrop`,
// an invisible layer behind the open list; `positioner`, the element the
// Select places against the button; `popup`, the list; `item`, one option;
// and `itemText`, the option's label.
//
// Who owns what. The Select owns the interaction: opening and closing, the
// arrow keys, Home and End, typing to search, Enter or Space to choose,
// Escape, a press outside, moving focus into the list and back to the
// button, and the ARIA wiring (`role="combobox"`, `aria-haspopup="listbox"`
// and `aria-expanded` on the button, `role="listbox"` on the popup,
// `role="option"` and `aria-selected` on each item). Its attributes win
// over ours where both set one.
// The app owns the selection and the looks. Which tuning is chosen lives in
// `model.tuningId`. When the person picks an item, the Select emits
// `Picked`, and the tuner's `update` stores the new id, saves it and closes
// the list, and does nothing else (`PickedTuningSelect` in src/tuner.ts).
const tuningPickerView = (
  h: TunerH,
  model: TunerModel,
  tuning: Tuning,
  display: Display,
) =>
  Select(h, {
    key: 'tuning',
    props: {
      // The two controlled props, from the tuner's Model. `value` is the
      // current selection: the Select marks that option as selected, and
      // moves focus to it when the list opens.
      open: model.isTuningOpen,
      value: model.tuningId,
      items: TUNING_ITEMS,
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
      // A disabled Select puts the native `disabled` attribute on its
      // button, so it cannot open, takes no focus and sends nothing.
      disabled: areControlsDisabled(display),
      // The id of the button.
      id: 'tuning-button',
      // Where the open list goes. Left to itself the Select lays the list
      // over its button, with the selected option on top of the button's
      // text, as a native `<select>` does on some systems.
      // `alignItemWithTrigger: false` asks for it next to the button
      // instead, and the next four fields say where: below, with the left
      // edges in line, 4 pixels away, and never nearer than 8 pixels to
      // the edge of the window. When it does not fit below, the Select
      // flips it to the other side. The flip is what shows all the tunings
      // in a window of ordinary height: under the button there is often
      // too little room, and above it there is enough.
      alignItemWithTrigger: false,
      // A modal Select stops the page from scrolling and hides the rest of
      // it from a screen reader while the list is open. This one leaves
      // the page as it is.
      modal: false,
      side: 'bottom',
      align: 'start',
      sideOffset: 4,
      collisionPadding: 8,
    },
    onEmit: {
      RequestedOpen: () => TunerMessage.RequestedOpenTuningSelect(),
      RequestedClose: () => TunerMessage.RequestedCloseTuningSelect(),
      // `value` is the whole new selection. For a Select that allows
      // several it is a list, and the event's type covers both kinds, so
      // the handler says what it does with each: a string is the chosen
      // tuning's id, and a list, which this Select never sends, becomes no
      // Message.
      Picked: ({ value }) =>
        typeof value === 'string'
          ? TunerMessage.PickedTuningSelect({ tuningId: value })
          : undefined,
      // The list's opening or closing transition has ended. Nothing here
      // waits for that.
      Settled: () => undefined,
    },
    view: select =>
      h.div(
        // The picker's name, for a screen reader: the word "Tuning", off the
        // screen. The trigger is a `combobox`. A combobox says two things:
        // its name, which has to be given (its content does not name it, as
        // a button's does), and what it holds, which a browser reads from
        // the text inside it. So the name sits BESIDE the button and not in
        // it. Inside, it was read twice: "Tuning, combo box, Tuning: Guitar
        // - Standard" (seen in Chrome's accessibility tree). Here the picker
        // reads as a labelled `<select>` does: "Tuning, combo box, Guitar -
        // Standard". The list is named by the same word.
        h.span.id(TUNING_NAME_ID).class('sr-only').children(TUNING_NAME),
        // The button. The part is put on our `<button>`, and the children
        // are chained on what the part returns. The Select points the
        // button's `aria-labelledby` at a `label` part when one is drawn,
        // and leaves alone one that the element already has, as here.
        //
        // The last part of the class list is `tuningPickerLook`: the
        // text's strength, the cursor and the hover colour, which follow
        // whether the picker can be used.
        //
        // What goes inside the button: the label of the chosen tuning, and
        // a caret from src/icon.ts. The label wraps below 360 pixels and is
        // cut with an ellipsis from there up, as in the list below: on a
        // 320 pixel phone the button is two lines tall while Chromatic is
        // chosen. The caret is the sign that the button opens something,
        // so it is the part that fades while the button cannot be opened.
        select
          .trigger(
            h.button
              .attr('aria-labelledby', TUNING_NAME_ID)
              .class(
                'flex w-full items-center gap-2 rounded-md bg-oxford-dark px-4 py-2 text-left',
                tuningPickerLook(display),
              ),
          )
          .children(
            h.span
              .class('flex w-full items-center gap-2')
              .children(
                h.span
                  .class('min-w-0 grow min-[360px]:truncate')
                  .children(tuning.label),
                Icon.caretDown(
                  h,
                  `h-3 w-3 shrink-0 ${areControlsDisabled(display) ? 'opacity-30' : 'opacity-70'}`,
                ),
              ),
          ),
        // The backdrop: an invisible layer behind the open list.
        // `fixed inset-0` stretches it over the whole window.
        //
        // NOTE: `z-10` here and `z-20` on the positioner look as if they
        // put the list above the page and above its backdrop. They do
        // not. Both elements are in the browser's top layer while the
        // list is open, which is above the whole page, and a browser
        // stacks the elements of the top layer in the order they were
        // shown, whatever their z-index. The classes are from when the
        // open list was an ordinary positioned element, which the tuner's
        // body would have been painted over (FINDINGS.md, "An open list
        // or menu hides behind the tuner body without a z-index").
        select.backdrop(h.div.class(POPOVER_RESET, 'fixed inset-0 z-10')),
        // The positioner is the element the Select places: it measures the
        // button and the window and sets this element's position. The
        // popup inside it is the list itself, and the one to style.
        select.positioner(h.div.class(POPOVER_RESET, 'z-20')).children(
          select
            .popup(
              h.div
                // `aria-labelledby` names the list by the word alone, so
                // it is called "Tuning". The Select would otherwise leave
                // the list without a name here, since no `label` part is
                // drawn.
                .attr('aria-labelledby', TUNING_NAME_ID)
                // The popup's classes. Three of them need explaining.
                //
                // `w-(--anchor-width)` is Tailwind 4's shorthand for
                // `width: var(--anchor-width)`. The Select measures the
                // button and writes its width to that custom property on
                // the positioner, so the list is always as wide as the
                // button.
                //
                // `max-h-(--available-height)` with `overflow-y-auto`.
                // `--available-height` is the room the Select measured
                // between the button and the edge of the window, on the
                // side it chose. The Select does not size the list. The
                // popup is given its limit here, and scrolls inside it, so
                // the list scrolls only in a window too short to hold it
                // on either side.
                //
                // `scroll-cue` is this project's own utility
                // (src/styles.css). In that too-short window it draws a
                // soft dark edge at the top or the bottom of the list
                // while there are more tunings that way, which is the only
                // sign of it where the system hides scrollbars.
                .class(
                  'scroll-cue max-h-(--available-height) w-(--anchor-width) overflow-y-auto rounded bg-oxford pt-1 pb-3 text-[15px] text-blue-100/90 shadow-lg shadow-oxford-950',
                ),
            )
            .children(
              // One `item` part for each option. It takes an options
              // object: our element, and the value this option stands for,
              // which has to be one of `items`. The Select keys the
              // element by the value, so no `.key` is written here.
              //
              // The Select reports an option's state through attributes,
              // and the app decides what the state looks like:
              // `data-selected` is on the current tuning and
              // `data-highlighted` on the option the keyboard or the
              // pointer is on. The Tailwind variants `data-[selected]:`
              // and `data-[highlighted]:` match them, so the highlight
              // follows the arrow keys with no code here.
              //
              // How tall a row is decides whether the list fits. `py-1.5`
              // makes a row 34.5 pixels tall, and eleven of them, with the
              // list's own padding, need 396. `sm:py-1` takes 4 pixels off
              // each row from 640 pixels up (`sm:` is Tailwind's first
              // breakpoint), so the list needs 352 there. That is what
              // lets it open whole above the picker in a window of laptop
              // height, where it has 361 (FINDINGS.md, "The open list's
              // rows are shorter from 640 pixels up"). Below 640 pixels a
              // row keeps its height: on a phone it is pressed with a
              // finger.
              Array.map(TUNINGS, item =>
                select
                  .item({
                    element: h.div.class(
                      'flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-blue-300/10 sm:py-1 data-[highlighted]:bg-blue-300/10 data-[selected]:bg-white/10 data-[selected]:font-semibold',
                    ),
                    value: item.id,
                  })
                  .children(
                    // The option's label, in the `itemText` part.
                    // `min-[360px]:truncate` cuts a label that is too long
                    // for its row with an ellipsis, from 360 pixels up,
                    // where none is: it is a safeguard for a font with
                    // wider letters. Below that the label wraps onto a
                    // second line, because there the longest one,
                    // "Chromatic: Any Instrument", really is too long, and
                    // words on a narrow page should wrap, not be cut.
                    select
                      .itemText(
                        h.div.class('min-w-0 grow min-[360px]:truncate'),
                      )
                      .children(item.label),
                  ),
              ),
            ),
        ),
      ),
  })

// The three-dot settings menu: the kit's `Popover`, with the A4 field in it.
//
// A Popover is a child component like the Select and is wired the same
// way: `isSettingsOpen` in the tuner's Model, the two `Requested...`
// Messages, and an `open` prop that passes the Model's answer back down
// (`tuningPickerView` has the whole of it). What it is: a non-modal dialog
// placed next to the button that opens it.
//
// The parts, in the order they nest:
//
//   trigger     the button. The Popover gives it `aria-haspopup="dialog"`,
//               `aria-expanded`, `aria-controls` while open, and the
//               handlers that ask to open and close. It takes an options
//               object, with our element in it, and here `disabled` too.
//   portal      a `<div>` round everything that opens, which the Popover
//               shows in the browser's top layer (THE TOP LAYER above).
//               `portal(...)` returns `undefined` while the menu is
//               closed, so nothing of the menu is in the page then. That
//               is what the `?.` is for: `undefined?.children(...)` is
//               `undefined`, which draws nothing.
//   backdrop    a layer over the whole window, behind the menu.
//   positioner  the element the Popover places against the button.
//   popup       the menu itself: the element with the role `dialog`.
//
// What happens in the popup is ordinary markup of ours. `a4FieldView` is
// called with the tuner's `h`, so typing in the field sends
// `UpdatedA4Input` straight to the tuner's `update`. The Popover is not
// involved.
//
// Focus. When the menu opens by a press, the Popover moves focus to the
// first thing in the popup that Tab reaches, which is the A4 field, the
// one thing in it. (Opened by touch, it focuses the popup instead, so that
// a phone's keyboard does not come up unasked.) Escape asks to close,
// wherever in the menu focus is, and so does a press outside. On closing,
// focus goes back to the button.
//
// Tab needs no code of ours. The top layer changes where the menu is
// painted, not where it is in the document: it is still the next thing
// after its button. So Tab from the field goes on to the next control of
// the page, and the Popover sees focus leave and asks to close.
//
// What closing does to the field is decided in src/tuner.ts: `update`
// answers `RequestedCloseSettingsPopover` by putting the applied A4 back
// in the field.
//
// What the menu does not do is start the tuner, and neither does the
// picker beside it: only the On / Off button does. The reference pitch is
// a preference. It is also typed a digit at a time, and every value in
// range applies as it is typed, so there is no one moment that is "the
// choice", and a start can bring up the browser's microphone prompt, which
// would open over a half-typed number. Opening the menu, typing in it and
// closing it leave the tuner as it was, in every state
// (src/tuner.story.test.ts, "the settings menu while the tuner is ...").
const settingsMenuView = (h: TunerH, model: TunerModel, display: Display) =>
  Popover(h, {
    key: 'settings',
    props: {
      // The id of the popup element, which the button's `aria-controls`
      // points at while the menu is open.
      id: 'a4-panel',
      open: model.isSettingsOpen,
      // Below the button, with the right edges in line. The fields mean
      // the same as for the Select.
      side: 'bottom',
      align: 'end',
      sideOffset: 4,
      collisionPadding: 8,
    },
    onEmit: {
      RequestedOpen: () => TunerMessage.RequestedOpenSettingsPopover(),
      RequestedClose: () => TunerMessage.RequestedCloseSettingsPopover(),
      Settled: () => undefined,
    },
    // Receives the parts and returns the markup. The outer div is a
    // wrapper round the button and what it opens.
    view: popover =>
      h.div.class('relative').children(
        popover
          .trigger({
            // The button shows only an icon, so the `aria-label` is its
            // whole accessible name. (The tuning picker is named by a
            // word in the page: see `tuningPickerView`.)
            //
            // The last part of the class list is `settingsMenuLook`: the
            // dots' strength, the cursor and the hover colour.
            element: h.button
              .id('a4-button')
              .attr('aria-label', SETTINGS_NAME)
              .class(
                'grid h-[38px] place-items-center rounded-md bg-oxford-dark px-3 py-2 leading-none',
                settingsMenuLook(display),
              ),
            // The menu works whenever the app is running: while the tuner
            // is off, starting, listening, or stopped by a failure. A
            // returning visitor can see what A4 is set to, and change it,
            // without switching on first. In the original tuner, and here
            // until 0.10.0, it worked only while listening.
            //
            // It is disabled in one state, `Booting`, by the rule it
            // shares with the picker (`areControlsDisabled`). A disabled
            // trigger gets the native `disabled` attribute, so the menu
            // cannot be opened from it.
            //
            // NOTE: `disabled` reaches the button only. Whether the menu
            // is open is the Model's `isSettingsOpen`, so a menu that is
            // open stays open and usable whatever this says. That is
            // harmless now: the menu cannot be opened in `Booting`, and
            // no state the tuner moves to afterwards disables it.
            disabled: areControlsDisabled(display),
          })
          .children(Icon.dotsThreeVertical(h, 'h-4 w-4')),
        // The backdrop and the menu are in the page only while the menu
        // is open. `PORTAL(h)` is our element for the portal part, with
        // the role it needs (THE TOP LAYER above).
        //
        // Inside the portal the backdrop and the positioner are two
        // positioned elements like any others, and `z-10` and `z-20` say
        // which is on top: the menu, above its backdrop.
        //
        // The popup can take focus, and has the role `dialog`, so it needs
        // a name: a screen reader that lands on it says "Tuner settings,
        // dialog" and not nothing. This menu has no heading to be named
        // by, so the name is an `aria-label`.
        popover
          .portal(PORTAL(h))
          ?.children(
            popover.backdrop(h.div.class('fixed inset-0 z-10')),
            popover
              .positioner(h.div.class('z-20'))
              .children(
                popover
                  .popup(
                    h.div
                      .attr('aria-label', SETTINGS_NAME)
                      .class(
                        'w-56 rounded-md bg-oxford px-4 pt-3 pb-4 text-blue-100/90 shadow-lg shadow-oxford-950',
                      ),
                  )
                  .children(a4FieldView(h, model)),
              ),
          ),
      ),
  })

// The A4 field inside the settings menu: a label and a number field.
//
// The `<label>`'s `for` holds the field's id, which ties the two together.
// A click on the label focuses the field, and the label's text is the
// field's accessible name. The tests find the field by it.
//
// This is a controlled input, and the place to see the whole loop in small:
//
//   1. The field shows `model.a4Input`, the text as typed. `.value(...)`
//      is how: an element's value is controlled, which means the runtime
//      keeps the field showing what the Model says.
//   2. A keystroke fires the browser's `input` event. The handler given to
//      `.on('input', ...)` is called with the field's new text, and the
//      runtime sends the Message it returns: `UpdatedA4Input({ value })`.
//   3. `update` stores the text in `a4Input`. If the text is a usable A4
//      that differs from the current one, it also sets `a4` and saves it
//      (`UpdatedA4Input` in src/tuner.ts).
//   4. The view runs again and the field shows the new `a4Input`.
//
// The Model keeps two fields because they can differ: `a4Input` is what has
// been typed, which may be empty or out of range, and `a4` is the last value
// that was applied. Whether the text is invalid is not stored at all. It is
// derived below, by parsing the text again. The design covers the behaviour
// under "Controls".
const a4FieldView = (h: TunerH, model: TunerModel) => {
  // `parseA4` returns an Option: Some(number) for a number from 400 to
  // 480, None otherwise. `Option.isNone` asks only "is it empty?".
  const isInvalid = Option.isNone(parseA4(model.a4Input))
  return h.div
    .class('grid grid-cols-[auto_1fr] items-center gap-2 text-[13px]')
    .children(
      h.label
        .attr('for', A4_INPUT_ID)
        .class('whitespace-nowrap')
        .children('A4 (Hz)'),
      // `<input>` is a void element, so it has no `.children(...)`.
      //
      // Attribute values are strings, hence the template strings round
      // the numeric limits.
      //
      // `aria-invalid` says to assistive technology that the text is not
      // a usable A4, and `data-invalid` says the same to the stylesheet:
      // `data-[invalid]:border-red-400` is a Tailwind variant that applies
      // while the element has that attribute. Both are left off while the
      // text is valid.
      //
      // `.onMount(AttachA4SelectOnFocus())` attaches the mount declared
      // above, which selects the field's text whenever the field takes
      // focus, so that typing replaces the number.
      h.input
        .id(A4_INPUT_ID)
        .attrs({
          type: 'number',
          min: `${A4_MIN}`,
          max: `${A4_MAX}`,
          step: '1',
          'aria-invalid': isInvalid ? 'true' : undefined,
          'data-invalid': isInvalid ? '' : undefined,
        })
        .value(model.a4Input)
        .on('input', ({ value }) => TunerMessage.UpdatedA4Input({ value }))
        .onMount(AttachA4SelectOnFocus())
        .class(
          'h-8 w-full rounded-md border border-blue-100/20 bg-blue-300/5 px-3 py-1 text-[15px] tabular-nums data-[invalid]:border-red-400',
        ),
    )
}

// ON / OFF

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

// The On / Off button: the one control that starts the tuner.
//
// This is where a click becomes a Message of ours in plain sight.
// `.on('click', handler)` keeps the handler with the element. Nothing is
// sent while the view runs. When the button is clicked, the runtime calls
// the handler and sends the Message it returns to `update`. The name says
// what happened ("the power button was clicked"), not what should happen:
// `update` decides, from the tuner's state, whether that means start or
// stop (EFFECT-UI.md, "Messages").
//
// How it is disabled. The button is disabled while the tuner is starting,
// when the browser may be asking for the microphone, and before the app is
// running. It does not use the native `disabled` attribute, on purpose. A
// natively disabled button cannot hold focus, so a button that disabled
// itself when pressed would drop the keyboard's focus, and a screen reader
// would pass it by. So it is marked `aria-disabled="true"`, which a screen
// reader announces and which leaves it in the tab order, and the click is
// refused in the handler: it returns `undefined`, and no Message is sent.
// `data-disabled` is a hook for styling and for the tests.
//
// A disabled button must not look pressable. With the native attribute
// off, the browser does nothing about that by itself: the pointer still
// becomes a hand over the button if the classes say so, and a `hover:`
// class still applies. So the cursor and the hover colour are chosen here,
// by `powerButtonLook`, from the state.
//
// Before the app is running the button is drawn disabled and dimmed. The
// page is prerendered, so this view is also what the build writes into the
// HTML file, and a browser shows that file before the script has loaded. A
// press then could do nothing. The tuner's first state is `Booting`, and it
// moves to `Off` with the first Message the running app sends itself
// (`TunerState` in src/tuner.ts), so the button comes alive the moment a
// press can be heard. On a fast connection that is before the page is first
// painted, and nobody sees the dimmed state.
const powerButtonView = (h: TunerH, display: Display) => {
  const isDisabled = display.isStarting || display.isBooting
  // The outer div is the thin bezel, as round the screen and the controls.
  // It is a block, which would be as wide as the pedal: `max-w-fit` keeps it
  // to the button's width. `mt-8` is the space above it. The button is the
  // foot of the pedal and has it to itself: from 0.7.2 to 0.14.0 it shared a
  // row with a block that kept room for a line of words, which are now on
  // the screen (`messagesView`). `data-tuner-power` is for the test that
  // says nothing else is drawn here.
  return h.div
    .attr('data-tuner-power', '')
    .class('mt-8 max-w-fit rounded-[7px] border border-blue-200/10')
    .children(
      // `type="button"` keeps the button from submitting a form, and
      // `tabindex="0"` says outright that it is in the tab order.
      //
      // `aria-pressed` makes this a toggle button: a screen reader
      // announces it as pressed or not pressed. `aria-busy` says that the
      // button is in the middle of changing: it is true while the tuner is
      // starting. Both are always written, as "true" or "false".
      //
      // The last part of the class list is the cursor and the hover
      // colour, which a disabled button does without.
      h.button
        .attrs({
          type: 'button',
          tabindex: '0',
          'aria-disabled': isDisabled ? 'true' : undefined,
          'data-disabled': isDisabled ? '' : undefined,
          'aria-pressed': display.isListening ? 'true' : 'false',
          'aria-busy': display.isStarting ? 'true' : 'false',
        })
        .class(
          'flex items-center gap-2 rounded-md bg-slate-800 px-3 py-2 text-[15px] shadow',
          display.isListening ? 'text-blue-100/80' : 'text-blue-100/70',
          powerButtonLook(display),
        )
        .on('click', () =>
          isDisabled ? undefined : TunerMessage.ClickedPower(),
        )
        .children(
          // While starting, the icon is a spinner (`animate-spin` is
          // Tailwind's rotation animation) and the text changes. The
          // icons are hidden from assistive technology, so the text is
          // the button's name.
          display.isStarting
            ? Icon.spinner(h, 'h-[15px] w-[15px] animate-spin')
            : Icon.power(h, 'h-[15px] w-[15px]'),
          h.span
            .class('text-[14px]')
            .children(display.isStarting ? 'Starting…' : 'On / Off'),
        ),
    )
}

// WORDS THAT COME AND GO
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
const messagesView = (h: TunerH, display: Display) =>
  h.div
    .attr('data-tuner-messages', '')
    .class(
      'absolute inset-0 flex flex-col justify-center overflow-hidden text-center',
    )
    .children(
      // The place where the tuner says what it is waiting for.
      //
      // A start usually takes a fraction of a second. When the browser has
      // to ask for permission it takes as long as the person does, and all
      // the button says meanwhile is "Starting…". Someone who has not
      // noticed the prompt sees a tuner that seems stuck. So once a start
      // has lasted 1.2 seconds (`update` marks it slow:
      // WaitBeforeSlowStartHint in src/tuner.ts), a line here says that
      // the tuner is waiting for the microphone and what to do. When the
      // start ends, in any way, the line goes.
      //
      // `role="status"` makes the div a polite live region: a screen
      // reader reads out what appears in it once it has finished what it
      // was saying. That is the right weight for a hint. The failure line
      // below is an `alert`, which interrupts.
      //
      // NOTE: the div is always in the page, empty, and only the paragraph
      // inside it comes and goes. The failure line below adds and removes
      // its whole element, and this one must not copy it. A screen reader
      // announces a change inside a live region it already knows about,
      // and may say nothing when a region arrives with its text already
      // in it. An `alert` is the exception browsers make. `false` among
      // the children draws nothing, so the div really is empty, and an
      // empty div takes no room in the layer.
      //
      // `opacity-85` is the strength of the detail line, in the same
      // colour: the light text of the page, which the screen's own text
      // inherits.
      h.div
        .attr('role', 'status')
        .children(
          display.isStartingSlow &&
            h.p
              .class(MESSAGE_CLASS, 'opacity-85')
              .children(WAITING_FOR_MICROPHONE),
        ),
      // The error line, present only when the microphone failed.
      //
      // `role="alert"` makes the paragraph an assertive live region: a
      // screen reader announces its text as soon as it appears,
      // interrupting what it was saying. That suits a failure the person
      // must act on, where the note is only `polite`. It works because the
      // element is absent until there is a failure and is then inserted
      // with its text.
      //
      // `text-failure` is this project's own colour (src/styles.css): a
      // light red, for the screen's dark ground. The colour is not the
      // only thing that says something is wrong. The sentence says it in
      // words, it stands where a note would be, and the power light beside
      // it is dark.
      Option.match(display.maybeFailure, {
        onNone: () => null,
        onSome: reason =>
          h.p
            .attr('role', 'alert')
            .class(MESSAGE_CLASS, 'text-failure')
            .children(reason),
      }),
    )
