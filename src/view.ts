// view.ts: the tuner's face, and the tuner as a browser component. (Effect UI
// spike port.)
//
// `src/tuner.ts` is the tuner's logic with no view. This file finishes it for
// the browser: `Html.component(TunerLogic).make({ view })`. The view is the
// Foldkit one, element for element and class for class, written with Effect
// UI's chained builder: `h.div.class(...).attr(...).children(...)` in place of
// `h.div([h.Class(...)], [...])`.
//
// What is different in kind:
//   - The tuning picker is `effect/ui/kit`'s `Select`, and the settings menu
//     and the install note are its `Popover`. Each is called in the view with
//     its props and an `onEmit` that maps its events to this component's
//     Messages. Their own state is theirs: there is no submodel in the Model
//     and no `Got...Message` wrapper.
//   - `Button`, `Input` and `Meter` from `@foldkit/ui` only added attributes.
//     Here the same attributes are written on the elements by hand, to keep
//     the markup the stylesheet and the browser checks know.
//   - The title, the canonical address and the description are `head`
//     entries of the root component (src/main.ts), not a `Document` this
//     view returns.
import { Array, Effect, Layer, Option } from 'effect'
import { Component, Mount } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Popover, Select } from 'effect/ui/kit'

import * as Icon from './icon'
import { type InstallOffer } from './install'
import {
  IN_TUNE_EDGE_CENTS,
  type Intonation,
  announcementText,
  intonationOf,
  intonationWord,
  wholeCents,
} from './intonation'
import { failureSentence } from './microphone'
import { LINK_CLASS, textLink, tokens } from './page/link'
import {
  type Note,
  frequencyOfMidi,
  noteFromFrequency,
  noteName,
  spokenNoteLabel,
} from './pitch'
import { A4_MAX, A4_MIN, parseA4 } from './preferences'
import { AppRoute } from './route'
import { SITE_ORIGIN } from './site'
import {
  LoadPreferences,
  ReportProblem,
  SavePreferences,
  TunerLogic,
  TunerMessage,
  type TunerModel,
  TunerState,
} from './tuner'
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

// HEAD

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
      'What OK Tuner is made of: Effect UI, Effect, the Web Audio API and the rest, all of it open source.',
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
    Tuner: () => Option.some(`${SITE_ORIGIN}${AppRoute.Tuner.href()}`),
    HowTo: () => Option.some(`${SITE_ORIGIN}${AppRoute.HowTo.href()}`),
    BuiltWith: () => Option.some(`${SITE_ORIGIN}${AppRoute.BuiltWith.href()}`),
    Privacy: () => Option.some(`${SITE_ORIGIN}${AppRoute.Privacy.href()}`),
    NotFound: () => Option.none(),
  })

// MOUNT

// Selects the A4 field's text whenever the field takes focus, so that typing
// replaces the number. The listener lives as long as the element: a mount's
// body runs in a Scope that closes when the element is removed. It has
// nothing to tell `update`, so it ends in `Component.noop` (Foldkit needed a
// `CompletedAttachA4SelectOnFocus` Message).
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

// The component a test of the tuner alone uses: it still requires its three
// Commands and the `Microphone` service, so the test provides them.
export const TunerNoDeps = Html.component(TunerLogic).make({
  view: (h, model) => {
    const display = toDisplay(model)
    const tuning = tuningById(model.tuningId)
    // One element around the three pieces: a view returns one node. The
    // page's `<h1>` is drawn by the root (see `PageHeading` in
    // src/page/link.ts), so this `<div>` is one more than Foldkit drew.
    return h.div(
      h.section
        .attr('aria-label', 'Tuner')
        .class(
          'relative min-h-[380px] w-full max-w-[600px] rounded-md bg-slate-400 bg-linear-to-b from-slate-500/10 via-slate-500/60 to-slate-500/80 px-5 py-5 shadow-xl shadow-oxford-950',
        )
        .children(
          screenView(h, display),
          announcementView(h, display),
          stringsView(h, tuning, model.a4, display),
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
          h.div
            .class(
              'pointer-events-none absolute right-3 bottom-3 text-[12px] font-semibold text-oxford uppercase opacity-90 select-none',
            )
            .children('OK Tuner 001'),
        ),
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

// The `h` of the pieces below: the tuner's Messages and the HTML tags. The
// component's own `h` (which also carries `props`) is assignable to it.
type TunerH = Html.H<TunerMessage>

// The tuner the app uses: its Commands' Layers are provided here, so the
// root knows nothing of them. What is left to require is the platform: a
// `KeyValueStore` for the preferences and the `Microphone`. The entry modules
// provide those (`src/platform.ts`): the browser's, the build's stand-ins,
// or a test's fakes.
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

const INSTALL_CONTROL_CLASS = LINK_CLASS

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

const installNoteView = (h: TunerH, model: TunerModel) =>
  Popover(h, {
    key: 'install-note',
    props: {
      // The popup's id, as Foldkit's Popover gave it: the control's
      // `aria-controls` names it.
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
        popover.portal(PORTAL(h))?.children(
          popover.backdrop(h.div.class('fixed inset-0 z-10')),
          popover.positioner(h.div.class('z-20')).children(
            // Focus goes to the note itself when it opens, as it did, so
            // a screen reader starts at its name. Left alone, the kit
            // puts focus on the first thing Tab reaches, the Close
            // button.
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

const readoutView = (h: TunerH, display: Display) =>
  h.div.class('relative grid w-full place-items-center gap-1').children(
    noteView(h, display),
    h.div
      .class(
        'h-[20px] font-mono text-[12px] whitespace-nowrap tabular-nums opacity-85 min-[360px]:text-[13px]',
      )
      .children(
        Option.match(display.maybeHeard, {
          onNone: () => NON_BREAKING_SPACE,
          onSome: detailLine,
        }),
      ),
    messagesView(h, display),
  )

// The level meter. `@foldkit/ui`'s Meter wrote these attributes; the kit's
// `Meter` adds a hidden element for one screen reader, so the same
// attributes are written here by hand to keep the markup as it was.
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
      h.div
        .class('h-full rounded bg-blue-100/60')
        .style({ width: `${display.level * LEVEL_BAR_SCALE}%` }),
    )
}

const powerLightView = (h: TunerH, display: Display) =>
  h.div.class(
    'h-3 w-3 rounded-full',
    display.isListening ? 'bg-green-400' : 'bg-oxford-800',
  )

const noteView = (h: TunerH, display: Display) =>
  h.div
    .attr('data-tuner-note', '')
    .class('h-[56px] text-[56px] leading-none tabular-nums')
    .children(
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

// The one live region that speaks for the reading. In the page from the
// first render, the prerendered file included, and empty until `update` has
// something to say.
const announcementView = (h: TunerH, display: Display) =>
  h.div
    .attrs({
      'aria-live': 'polite',
      'aria-atomic': 'true',
      'data-tuner-announcement': '',
    })
    .class('sr-only')
    .children(Option.getOrNull(display.maybeSpoken))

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

const scaleView = (h: TunerH, display: Display) =>
  h.div
    .attr('aria-hidden', 'true')
    .class(
      'flex h-[15px] w-full max-w-sm justify-between font-mono text-[10px]',
      display.isListening ? 'opacity-90' : 'opacity-20',
    )
    .children(h.span('−50'), h.span('0'), h.span('+50'))

// THE STRINGS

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
  return h.div
    .class('min-h-[42px] text-[13px] text-white/60 select-none')
    .children(
      Array.isReadonlyArrayNonEmpty(tuning.notes) &&
        h.ul
          .attrs({ role: 'list', 'aria-label': 'Strings' })
          .class('mt-3 flex flex-wrap items-center justify-center gap-2')
          .children(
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

const stringChipTone = (isNearest: boolean, isInTune: boolean): string => {
  if (!isNearest) {
    return 'border-white/10 text-blue-100/60'
  } else if (isInTune) {
    return 'border-green-400 text-green-400'
  } else {
    return 'border-accent text-accent'
  }
}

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
    .attr('aria-current', isNearest ? 'true' : undefined)
    .children(
      h.span
        .attr('title', `${frequencyOfMidi(midi, a4).toFixed(2)} Hz`)
        .class(
          'block rounded border bg-oxford-900 px-2 py-1 font-mono text-[14px] tabular-nums shadow-inner min-[360px]:px-3',
          stringChipTone(isNearest, isInTune),
        )
        .children(
          h.span
            .attr('aria-hidden', 'true')
            .class(isListening ? 'opacity-100' : 'opacity-70')
            .children(noteName(midi)),
          h.span.class('sr-only').children(spokenNoteLabel(midi)),
        ),
    )

// THE CONTROLS

// The two controls share one rule for when they can be used.
const areControlsDisabled = (display: Display): boolean => display.isBooting

const tuningPickerLook = (display: Display): string =>
  areControlsDisabled(display)
    ? 'cursor-default text-blue-100/55'
    : 'cursor-pointer text-blue-100/80 hover:text-blue-100'

const settingsMenuLook = (display: Display): string =>
  areControlsDisabled(display)
    ? 'cursor-default text-blue-100/10'
    : 'cursor-pointer text-blue-100/80 hover:text-blue-100'

// The Select's backdrop and positioner are `popover` elements, shown in the
// top layer. A browser gives a popover a border, padding, a background and
// `overflow: auto`; these classes take them off again, as the kit's
// documentation asks.
const POPOVER_RESET = 'border-0 bg-transparent p-0 overflow-visible'

// The element a `Popover`'s portal is drawn as. The kit makes it a `popover`
// element, so that it shows in the browser's top layer. Chrome gives a
// `popover` element the role "group" unless it has one of its own, which put
// a group with no name round the dialog in the accessibility tree. The kit
// marks its own popover elements `presentation` (the Select's two are); this
// one is ours to mark. It holds the backdrop and the dialog and means nothing
// itself.
const PORTAL = (h: TunerH) => h.div.attr('role', 'presentation')

const TUNING_ITEMS = Array.map(TUNINGS, ({ id, label }) => ({
  value: id,
  label,
}))

// The tuning picker: the kit's `Select`. It is controlled: `open` and `value`
// are this component's, and the Select asks for changes with events.
// `alignItemWithTrigger: false` places the list under the button, as the
// Foldkit Listbox did, and `modal: false` leaves the page scrollable.
const tuningPickerView = (
  h: TunerH,
  model: TunerModel,
  tuning: Tuning,
  display: Display,
) =>
  Select(h, {
    key: 'tuning',
    props: {
      open: model.isTuningOpen,
      value: model.tuningId,
      items: TUNING_ITEMS,
      disabled: areControlsDisabled(display),
      id: 'tuning-button',
      alignItemWithTrigger: false,
      modal: false,
      side: 'bottom',
      align: 'start',
      sideOffset: 4,
      collisionPadding: 8,
    },
    onEmit: {
      RequestedOpen: () => TunerMessage.RequestedOpenTuningSelect(),
      RequestedClose: () => TunerMessage.RequestedCloseTuningSelect(),
      Picked: ({ value }) =>
        typeof value === 'string'
          ? TunerMessage.PickedTuningSelect({ tuningId: value })
          : undefined,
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
        select.backdrop(h.div.class(POPOVER_RESET, 'fixed inset-0 z-10')),
        select.positioner(h.div.class(POPOVER_RESET, 'z-20')).children(
          select
            .popup(
              h.div
                .attr('aria-labelledby', TUNING_NAME_ID)
                // `--available-height` is the room the kit measured between
                // the button and the edge of the window. Foldkit's Listbox
                // sized the list itself; with the kit the popup is given its
                // limit here, and scrolls inside it.
                .class(
                  'scroll-cue max-h-(--available-height) w-(--anchor-width) overflow-y-auto rounded bg-oxford pt-1 pb-3 text-[15px] text-blue-100/90 shadow-lg shadow-oxford-950',
                ),
            )
            .children(
              Array.map(TUNINGS, item =>
                select
                  .item({
                    element: h.div.class(
                      'flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-blue-300/10 sm:py-1 data-[highlighted]:bg-blue-300/10 data-[selected]:bg-white/10 data-[selected]:font-semibold',
                    ),
                    value: item.id,
                  })
                  .children(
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

// The settings menu: the kit's `Popover`, with the A4 field in it. Focus
// goes to the first thing Tab reaches in the popup, which is the field. The
// popup stays where it is drawn in the document (the top layer does not move
// it), so the browser's own Tab leaves it for the next control and the
// Popover asks to close: the Foldkit `leaveOnTab` handler has no counterpart.
const settingsMenuView = (h: TunerH, model: TunerModel, display: Display) =>
  Popover(h, {
    key: 'settings',
    props: {
      id: 'a4-panel',
      open: model.isSettingsOpen,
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
    view: popover =>
      h.div.class('relative').children(
        popover
          .trigger({
            element: h.button
              .id('a4-button')
              .attr('aria-label', SETTINGS_NAME)
              .class(
                'grid h-[38px] place-items-center rounded-md bg-oxford-dark px-3 py-2 leading-none',
                settingsMenuLook(display),
              ),
            disabled: areControlsDisabled(display),
          })
          .children(Icon.dotsThreeVertical(h, 'h-4 w-4')),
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

const a4FieldView = (h: TunerH, model: TunerModel) => {
  const isInvalid = Option.isNone(parseA4(model.a4Input))
  return h.div
    .class('grid grid-cols-[auto_1fr] items-center gap-2 text-[13px]')
    .children(
      h.label
        .attr('for', A4_INPUT_ID)
        .class('whitespace-nowrap')
        .children('A4 (Hz)'),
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

const powerButtonLook = (display: Display): string => {
  if (display.isBooting) {
    return 'cursor-default opacity-50'
  } else if (display.isStarting) {
    return 'cursor-default'
  } else {
    return 'cursor-pointer hover:bg-slate-900'
  }
}

// The one control that starts the tuner. Disabled the way Foldkit's Button
// did it: `aria-disabled`, so it stays in the tab order and keeps focus when
// it changes state, with the click refused in the handler.
const powerButtonView = (h: TunerH, display: Display) => {
  const isDisabled = display.isStarting || display.isBooting
  return h.div
    .attr('data-tuner-power', '')
    .class('mt-8 max-w-fit rounded-[7px] border border-blue-200/10')
    .children(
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

const MESSAGE_CLASS =
  'pointer-events-auto line-clamp-5 font-mono text-[12px] leading-4 wrap-anywhere min-[360px]:text-[13px]'

const messagesView = (h: TunerH, display: Display) =>
  h.div
    .attr('data-tuner-messages', '')
    .class(
      'absolute inset-0 flex flex-col justify-center overflow-hidden text-center',
    )
    .children(
      h.div
        .attr('role', 'status')
        .children(
          display.isStartingSlow &&
            h.p
              .class(MESSAGE_CLASS, 'opacity-85')
              .children(WAITING_FOR_MICROPHONE),
        ),
      Option.match(display.maybeFailure, {
        onNone: () => null,
        onSome: reason =>
          h.p
            .attr('role', 'alert')
            .class(MESSAGE_CLASS, 'text-failure')
            .children(reason),
      }),
    )
