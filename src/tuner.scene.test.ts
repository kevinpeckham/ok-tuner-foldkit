// SCENE TESTS OF THE TUNER: its page, as a person uses it
//
// A Scene runs a component's `update` and its view together. It starts from
// a Model, draws the view, and then does what a person would do: press a
// button, type in a field. Whatever Message the view sends goes through
// `update`, the view is drawn again from the new Model, and the test checks
// what is now on it. Where `src/tuner.story.test.ts` shows that `update`
// gets the state right, this file shows that a person can reach that state
// through the page and is shown the right thing when they do.
//
// This file is about the tuner alone: `TunerNoDeps` in `src/view.ts`, which
// is the logic of `src/tuner.ts` with its view. The pages round it (the
// header, the page's heading, the footer) belong to the root component and
// are in `src/app.scene.test.ts`.
//
// WHAT "THE PAGE" IS HERE
//
// There is no browser. The view returns a tree of plain objects that
// describe elements, their attributes and their event handlers. A Scene
// keeps that tree and works on it directly: a locator searches it, `click`
// calls the handler stored on a node, and an assertion reads a node's text
// or attributes. So a Scene sees what the view asked for, not what a browser
// made of it. Nothing here knows about CSS, layout, keyboard focus or which
// element is drawn on top.
//
// HOW A SCENE READS
//
//   from(offModel).click(power).expect(power).toHaveText(/Starting…/)
//
// A Scene is a cursor: every step returns the Scene, so steps are chained in
// the order they happen. A step that is not satisfied throws, which fails
// the Vitest test round it.
//
//   given(model)            Sets the Model to draw from.
//   click, type, keydown    Interactions. Find an element and call its
//                           handler; the Message goes through `update`.
//   expect(locator).to...   An assertion about what the locator finds.
//   expectExact, resolve    The same steps as in a Story, for the Commands
//                           `update` returns. A Command's Effect never runs.
//   subscription(key, msg)  Delivers a Message as the Subscription with that
//                           key would. The microphone is one.
//   childEmit(Child, key, event)
//                           Plays a child component's part: see CHILDREN.
//   expectMount(mount)      Acknowledges work an element starts when it
//                           appears: see MOUNTS.
//
// TWO DIFFERENT `expect`S
//
// `s.expect(locator)` is the Scene's and asserts on the page. The bare
// `expect(...)` is Vitest's, used where a test reads something out of the
// Scene (a list of texts, the Subscriptions' keys) and compares it.
//
// RULES A SCENE ENFORCES (the ones these tests meet)
//
// 1. A Command is only data. Every Command `update` returns stays pending
//    until the test says how it ended (`resolve`) or sets it aside
//    (`keepPending`), and a step that sends a Message throws while one is
//    still pending and unacknowledged.
// 2. Mounts are held to the same rule.
// 3. An interaction refuses what a browser would refuse. `click` throws if
//    the element is not there or is disabled, and an interaction that no
//    handler turns into a Message must be acknowledged with `expectIgnored`.
//
// CHILDREN
//
// The tuning picker is `effect/ui/kit`'s `Select`, and the settings menu
// and the "Add to Home Screen" note are its `Popover`. Each is a child
// component with a Model and an `update` of its own. A Scene draws their
// parts, because this component's view places them (the button, the list
// and its options are all in the tree), but it never runs a child's
// `update`. So a Scene cannot open the picker by clicking it. What it can do
// is play the child's part: `childEmit(Select, 'tuning', event)` sends the
// Message this component's `onEmit` maps that event to. Whether a press, a
// key or a lost focus makes the child emit the event is the kit's business,
// tested by the kit; the real thing, clicked, is in `src/tuner.play.test.ts`,
// and where the focus goes is in `src/tuner.mount.test.ts`.
//
// WHAT A SCENE CANNOT SEE
//
// - The Model. A Scene asserts through the page. Checks on the Model belong
//   in the Story tests.
// - Anything a real browser adds: where an open list lands, where the
//   keyboard focus goes, what is drawn on top of what. Those are checked in
//   headless Chrome (FINDINGS.md, "Checking the real page in headless
//   Chrome, with and without a microphone").
// - A real microphone. Opening and closing it is tested in
//   `src/microphone.test.ts`, and `src/tuner.play.test.ts` runs the tuner
//   over a stand-in.
import { Option } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Popover, PopoverEvents, Select, SelectEvents } from 'effect/ui/kit'
import { Locator, Story } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { InstallOffer } from './install'
import { type Announcement, SILENT_ANNOUNCER } from './intonation'
import { BUSY, LOST, MicrophoneFailure, NOT_FOUND, REFUSED } from './microphone'
import { DEFAULT_PREFERENCES } from './preferences'
import {
  LoadPreferences,
  MICROPHONE_SUBSCRIPTION,
  ReportProblem,
  SavePreferences,
  TunerEvents,
  TunerLogic,
  TunerMessage,
  type TunerModel,
  TunerState,
  WaitBeforeSlowStartHint,
} from './tuner'
import { TUNINGS } from './tuning'
import { AttachA4SelectOnFocus, TunerNoDeps } from './view'

// FIXTURES

// The tuner's one prop is what the root can offer for "Add to Home Screen".
// Most scenes are not about it and start with nothing on offer.
type TunerProps = { readonly installOffer: InstallOffer }
const nothingOffered: TunerProps = { installOffer: InstallOffer.Unavailable() }

// A Scene from `init`, with nothing answered yet. `init` returns the Command
// that reads the saved preferences, so this Scene has it pending.
const fresh = (props: TunerProps = nothingOffered) =>
  HtmlScene.start(TunerNoDeps, props)

type TunerScene = ReturnType<typeof fresh>

// The very first Model: the page is drawn, and the app is not running yet.
// This is what the build draws into each file and what a browser first
// shows, before the script has run.
const firstModel: TunerModel = Story.start(TunerLogic, nothingOffered).model

// The Model once the saved preferences have been read, which is when the
// tuner counts as running and the On / Off button works. Every other fixture
// starts from here. It is made with a Story of the logic, by the real
// `update`, so it cannot drift from what the app does.
const offModel: TunerModel = Story.start(TunerLogic, nothingOffered).resolve(
  LoadPreferences,
  TunerMessage.CompletedLoadPreferences({ preferences: DEFAULT_PREFERENCES }),
).model

// A Scene that starts from a Model. `given` replaces the Model and sets
// `init`'s Command aside, so a scene that begins here has nothing pending.
const from = (model: TunerModel, props: TunerProps = nothingOffered) =>
  fresh(props).given(model)

const withTuner = (tuner: TunerState, model: TunerModel = offModel) => ({
  ...model,
  tuner,
})

type ListeningFields = Partial<
  Omit<Extract<TunerState, { _tag: 'Listening' }>, '_tag'>
>

// Listening, having heard nothing yet, unless fields say otherwise.
const listening = (fields: ListeningFields = {}): TunerModel =>
  withTuner(
    TunerState.Listening({
      level: 0,
      maybeReading: Option.none(),
      needleCents: 0,
      quietTicks: 0,
      announcer: SILENT_ANNOUNCER,
      ...fields,
    }),
  )

// Listening with a note on the screen. The needle is given separately from
// the frequency on purpose. The page draws the needle the Model holds (the
// smoothed one `update` maintains) and does not work it out again from the
// frequency, so a test can put the needle wherever it wants:
// `hearing(440, 12)` is a perfect A4 shown 12 cents sharp.
const hearing = (frequency: number, needleCents: number): TunerModel =>
  listening({
    level: 0.5,
    maybeReading: Option.some({ frequency, clarity: 0.95 }),
    needleCents,
  })

// On / Off has been pressed and the microphone has not opened yet. `isSlow`
// says whether the 1.2 seconds of the start timer are up.
const starting = (isSlow = false): TunerModel =>
  withTuner(TunerState.Starting({ attempt: 1, isSlow }))

// The last start failed: no microphone was found. It is the failure headless
// Chrome produces on demand, so the scenes that begin here match what was
// also done in a real browser.
const failedModel: TunerModel = withTuner(
  TunerState.Failed({ failure: MicrophoneFailure.NotFound() }),
)

const withTuning = (model: TunerModel, tuningId: string): TunerModel => ({
  ...model,
  tuningId,
})

// The five states a control can be drawn in, by name. Many rules below are
// the same sentence about each of them, which is what `test.each` is for.
const runningStates: ReadonlyArray<readonly [string, TunerModel]> = [
  ['off', offModel],
  ['starting', starting()],
  ['listening', listening()],
  ['failed', failedModel],
]

// THE START TIMER
//
// A press of On / Off that starts the tuner returns a Command,
// `WaitBeforeSlowStartHint`: a timer of 1.2 seconds. If the tuner is still
// starting when it reports, the page says what it is waiting for. No timer
// runs in a test. The Command is pending until the scene says how it ended.
//
// `timerReports`: the 1.2 seconds are up, and this is the first start of the
// visit, attempt 1.
const timerReports = (s: TunerScene) =>
  s.resolve(
    WaitBeforeSlowStartHint,
    TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt: 1 }),
  )

// `timerSetAside`: the scene is about a start the microphone answers
// quickly, before the timer. The timer's Message carries the number of the
// attempt it belongs to, and `update` ignores a number that is not the
// current attempt's, so resolving the Command with a number no attempt has
// takes it off the pending list and changes nothing.
const timerSetAside = (s: TunerScene) =>
  s.resolve(
    WaitBeforeSlowStartHint,
    TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt: -1 }),
  )

// THE MICROPHONE
//
// Nothing opens a microphone in a test. In the app the microphone is a
// Subscription: a Stream that is listed exactly while the Model wants the
// microphone, and whose elements are Messages. `subscription(key, message)`
// delivers one of them as that Stream would, and throws if no Subscription
// with that key is listed. So each of these steps also shows that the Model
// was asking for the microphone at that moment.
const microphoneOpens = (s: TunerScene) =>
  s.subscription(
    MICROPHONE_SUBSCRIPTION,
    TunerMessage.SucceededOpenMicrophone(),
  )

const microphoneFails = (s: TunerScene, failure: MicrophoneFailure) =>
  s.subscription(
    MICROPHONE_SUBSCRIPTION,
    TunerMessage.FailedOpenMicrophone({ failure }),
  )

// THE KIT'S PARTS, PLAYED BY THE TEST
//
// See CHILDREN in the header. Each helper is the event the kit would emit,
// handed to this component's `onEmit`.

// The picker asks to open, as it does for a press, Enter, Space or an arrow
// key on its button.
const openTuningList = (s: TunerScene) =>
  s.childEmit(
    Select,
    'tuning',
    SelectEvents.RequestedOpen({ reason: 'trigger-press' }),
  )

// A pressed option. The kit emits two events for it, in this order: what
// was picked, and a request to close. The first returns the Command that
// saves the choice, which has to be answered before the second can be sent
// (rule 1). `SavePreferences` is silent: it has no Message to report with,
// so it is resolved with `Component.noop`.
const pickTuning = (s: TunerScene, tuningId: string, a4 = 440) =>
  s
    .childEmit(
      Select,
      'tuning',
      SelectEvents.Picked({ value: tuningId, reason: 'item-press' }),
    )
    .expectExact(SavePreferences.make({ tuningId, a4 }))
    .resolve(SavePreferences, Component.noop)
    .childEmit(
      Select,
      'tuning',
      SelectEvents.RequestedClose({ reason: 'item-press' }),
    )

// MOUNTS
//
// A Mount is work tied to an element of the page: the view attaches one
// with `.onMount(...)`, and in the browser the runtime starts it when the
// element appears and stops it when the element goes. The A4 field has one,
// `AttachA4SelectOnFocus`, which selects the field's text whenever the field
// takes focus, so that typing replaces the number.
//
// A Scene has no real elements, so it runs no Mount. It holds a new one as
// work in flight, and `expectMount` says "yes, that one is running" so the
// scene may go on. That is why every scene that opens the settings menu
// names the Mount straight after.
const openSettings = (s: TunerScene) =>
  s
    .childEmit(
      Popover,
      'settings',
      PopoverEvents.RequestedOpen({ reason: 'trigger-press', triggerId: null }),
    )
    .expectMount(AttachA4SelectOnFocus())

// Why a Popover asks to close. The kit gives the reason with the request;
// this component closes the menu whatever it is.
type CloseReason = Parameters<typeof PopoverEvents.RequestedClose>[0]['reason']

const closeSettings = (s: TunerScene, reason: CloseReason = 'trigger-press') =>
  s.childEmit(Popover, 'settings', PopoverEvents.RequestedClose({ reason }))

const openNote = (s: TunerScene) =>
  s.childEmit(
    Popover,
    'install-note',
    PopoverEvents.RequestedOpen({ reason: 'trigger-press', triggerId: null }),
  )

const closeNote = (s: TunerScene, reason: CloseReason = 'close-press') =>
  s.childEmit(Popover, 'install-note', PopoverEvents.RequestedClose({ reason }))

// LOCATORS
//
// A locator says how to find an element. It is not the element. Each step
// that uses one searches the page as drawn at that step, so these are made
// once, here, and used in every test and after every redraw. The locators
// favour what a person or a screen reader goes by (role, name, label,
// visible text) over anything else, so a test that finds its button has
// also shown that the button is labelled.

// `HtmlLocator.role(role, { name })` finds an element by its ARIA role and
// its accessible name. The role can be written on the element
// (`role="alert"`) or implied by the tag (a `<button>` is a button). The
// name is what a screen reader would call the element. A string must match
// the whole name; a regular expression may match part of it.
const power = HtmlLocator.role('button', { name: 'On / Off' })
const startingButton = HtmlLocator.role('button', { name: 'Starting…' })
// The tuning picker. The kit's Select draws its button with the role
// `combobox`, and there is one on the page.
const picker = HtmlLocator.role('combobox')
const settings = HtmlLocator.role('button', { name: 'Tuner settings' })
// The open settings menu. The kit's Popover draws its panel as a `dialog`.
const panel = HtmlLocator.role('dialog', { name: 'Tuner settings' })
// `HtmlLocator.label(text)` finds a field by the text of its `<label>`.
const a4Field = HtmlLocator.label('A4 (Hz)')
const alert = HtmlLocator.role('alert')
// The place on the tuner's screen where the page says what it is waiting
// for. `role="status"` is a polite live region: a screen reader reads out
// what appears in it, once it has finished what it was saying.
const status = HtmlLocator.role('status')
const listbox = HtmlLocator.role('listbox')
const options = HtmlLocator.role('option')
const option = (name: string) => HtmlLocator.role('option', { name })

// `Locator.text(string, { exact: true })` finds the innermost element whose
// whole text is the string. (Without `exact` it finds the innermost element
// whose text contains the string.)
const shows = (text: string) => Locator.text(text, { exact: true })

// `Locator.attr(name, value?)` finds elements by an attribute. It is the
// fallback for an element with no role, label or text to go by: the view
// gives such elements a `data-` attribute for a test to find.
const note = Locator.attr('data-tuner-note')
const screen = Locator.attr('data-tuner-screen')
const messages = Locator.attr('data-tuner-messages')
const announcement = Locator.attr('data-tuner-announcement')
const needleMarker = Locator.attr('data-needle-marker')
const zone = Locator.attr('data-in-tune-zone')
const powerBox = Locator.attr('data-tuner-power')
const controls = Locator.attr('data-tuner-controls')
const linksRow = Locator.attr('data-tuner-links')
// The string chip the view marks as nearest to the note being played.
const litString = Locator.attr('aria-current', 'true')

// `Locator.inside(container)` narrows a locator to what is inside another.
// The chips are scoped to the list named "Strings" on purpose: a bare `li`
// would also count the steps of the "Add to Home Screen" note (FINDINGS.md,
// "Scope a locator to the part of the page it is about").
const stringsList = HtmlLocator.role('list', { name: 'Strings' })
const chips = Locator.tag('li').pipe(Locator.inside(stringsList))
// What each chip shows: the note's letter. A chip holds two pieces of text.
// The letter is drawn and hidden from assistive technology (`aria-hidden`),
// and the note with its octave ("E2") is off screen and read out. So the
// letters are found by the attribute that hides them.
const letters = Locator.attr('aria-hidden', 'true').pipe(Locator.inside(chips))
// The part of a chip that carries its colours and its target frequency.
const chipFaces = Locator.attr('title').pipe(Locator.inside(chips))

const WAITING_LINE =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'

// READING THE PAGE

// What a screen reader reads of an element: its text, leaving out whatever
// is marked `aria-hidden`. For a string chip that is the note with its
// octave, without the letter that is drawn.
const spokenText = (node: Locator.Node): string =>
  node.attrs?.['aria-hidden'] === 'true'
    ? ''
    : `${node.text ?? ''}${(node.children ?? []).map(spokenText).join('')}`

const spokenChips = (s: TunerScene): ReadonlyArray<string> =>
  s.all(chips).map(spokenText)

const shownLetters = (s: TunerScene): ReadonlyArray<string> =>
  s.all(letters).map(Locator.textOf)

// The classes of the one element a locator finds, as a list. A class is how
// this app says "dimmed", "the pointing hand" or "the failure colour", so a
// rule about how a control looks is a rule about its classes. Vitest's
// `expect(...).toContain(...)` then says which class is missing and prints
// the ones that are there.
const classesOf = (s: TunerScene, locator: Locator.Locator) =>
  (s.get(locator).attrs?.['class'] ?? '').split(/\s+/)

// The page as the build draws it and as a browser first shows it, before
// the script has run. The On / Off button is there and says what it is, but
// it is disabled: a press could not do anything yet. It is disabled with
// `aria-disabled`, which keeps it in the Tab order and lets it keep the
// focus when it changes state, so the press is refused in its handler.
//
// The tuning picker and the settings menu are disabled then for the same
// reason, and only then: once the tuner is running they can be used
// whatever it is doing.
describe('before the app is running', () => {
  test('the tuning picker works once the app is running', () => {
    from(offModel).expect(picker).toBeDisabled(false)
  })

  // `expectIgnored` acknowledges an interaction that no handler turned into
  // a Message. Without it the Scene throws: a press that does nothing is
  // usually a mistake in the test.
  test('the power button is drawn disabled, and a press does nothing', () => {
    from(firstModel)
      .expect(power)
      .toHaveAttributes({ 'aria-disabled': 'true', 'aria-pressed': 'false' })
      .click(power)
      .expectIgnored()
      .expect(power)
      .toHaveAttribute('aria-disabled', 'true')
  })

  test('the tuning picker is drawn disabled, and still says what is chosen', () => {
    fresh()
      .keepPending(LoadPreferences)
      .expect(picker)
      .toBeDisabled()
      .expect(picker)
      .toHaveText('Guitar - Standard')
  })

  // `toHaveAttribute(name, false)` passes when the attribute is absent.
  test('the power button works once the app is running', () => {
    from(offModel).expect(power).toHaveAttribute('aria-disabled', false)
  })

  test('the settings menu is drawn disabled', () => {
    from(firstModel).expect(settings).toBeDisabled()
  })

  // The same, by the road the app takes: `init`'s Command reports, and the
  // three controls come to life together.
  test('once the preferences are read, all three can be used', () => {
    const s = fresh().keepPending(LoadPreferences)
    s.expect(power).toHaveAttribute('aria-disabled', 'true')
    s.resolve(
      LoadPreferences,
      TunerMessage.CompletedLoadPreferences({
        preferences: DEFAULT_PREFERENCES,
      }),
    )
      .expect(power)
      .toHaveAttribute('aria-disabled', false)
      .expect(picker)
      .toBeDisabled(false)
      .expect(settings)
      .toBeDisabled(false)
  })
})

// Turning the tuner on and off with the On / Off button, and what the page
// says when the microphone cannot be opened.
describe('power', () => {
  test('off: the button is not pressed, there is no note and no alert', () => {
    from(offModel)
      // `aria-pressed="false"` is how a toggle button tells a screen reader
      // that it is off.
      .expect(power)
      .toHaveAttributes({ 'aria-pressed': 'false', 'aria-disabled': false })
      .expect(needleMarker)
      .toBeAbsent()
      .expect(alert)
      .toBeAbsent()
      .expect(note)
      .toHaveText(/^\s*$/)
  })

  // Turning on, as a person sees it: press, wait while the browser asks for
  // the microphone, then on.
  test('pressing the button shows Starting…, and an open microphone turns it on', () => {
    const s = from(offModel)
      .click(power)
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
    // The button's label has changed, so `power`, which looks for the name
    // "On / Off", would find nothing now. A locator with the new name finds
    // the same button. It is disabled and marked busy, so a second press
    // cannot land while the microphone is being opened.
    s.expect(startingButton).toHaveAttributes({
      'aria-busy': 'true',
      'aria-disabled': 'true',
    })
    // The press made the Model ask for the microphone.
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    // In this scene the microphone opens before the 1.2 seconds are up, as
    // it does when permission was given on an earlier visit.
    microphoneOpens(timerSetAside(s)).expect(power).toHaveAttributes({
      'aria-pressed': 'true',
      'aria-busy': 'false',
      'aria-disabled': false,
    })
  })

  // Turning off. The Model stops wanting the microphone, so its Subscription
  // leaves the list, which in the app is what closes it. The closing itself
  // (stopping the tracks) is tested in `src/microphone.test.ts`, and
  // `src/tuner.play.test.ts` counts it on a stand-in.
  test('pressing the button while listening turns it off and lets the microphone go', () => {
    const s = from(hearing(110, 3)).click(power)
    s.expect(power)
      .toHaveAttribute('aria-pressed', 'false')
      .expect(needleMarker)
      .toBeAbsent()
    expect(s.subscriptions).toEqual([])
  })

  test('pressing the button while starting does nothing', () => {
    from(starting())
      .click(startingButton)
      .expectIgnored()
      .expect(startingButton)
      .toExist()
  })

  // A refusal is the person's own choice: it is shown, and not reported to
  // Sentry. `expectNone` says no Command came back. The alert is found by
  // its role, which is also what makes a screen reader announce it.
  test('a refused microphone shows the reason as an alert', () => {
    const s = timerSetAside(from(offModel).click(power))
    microphoneFails(s, MicrophoneFailure.Refused())
      .expectNone()
      .expect(alert)
      .toHaveText(REFUSED)
      // The button is back to "On / Off" and enabled, ready for another try.
      .expect(power)
      .toHaveAttributes({ 'aria-pressed': 'false', 'aria-disabled': false })
  })

  // A fault, unlike a refusal, is both shown and reported. The report is a
  // Command, `ReportProblem`, and it is silent like the save.
  test('an unexpected microphone error shows the browser’s message', () => {
    const s = timerSetAside(from(offModel).click(power))
    microphoneFails(
      s,
      MicrophoneFailure.Unexpected({
        name: 'AbortError',
        detail: 'The device is busy',
      }),
    )
      .expectExact(
        ReportProblem.make({
          name: 'AbortError',
          detail: 'The device is busy',
        }),
      )
      .resolve(ReportProblem, Component.noop)
      .expect(alert)
      .toHaveText('The device is busy')
  })

  // A thrown value with no name and nothing to say still has to put a
  // sentence on the page.
  test('an unexplained microphone error shows the fallback sentence', () => {
    const s = timerSetAside(from(offModel).click(power))
    microphoneFails(
      s,
      MicrophoneFailure.Unexpected({ name: 'Unknown', detail: '' }),
    )
      .expectExact(ReportProblem.make({ name: 'Unknown', detail: '' }))
      .resolve(ReportProblem, Component.noop)
      .expect(alert)
      .toHaveText('The microphone could not be opened.')
  })

  // Every kind of failure has a sentence, and exactly one alert carries it.
  // The wording of each constant is pinned in `src/microphone.test.ts`.
  test.each([
    ['refused', MicrophoneFailure.Refused(), REFUSED],
    ['missing', MicrophoneFailure.NotFound(), NOT_FOUND],
    ['busy', MicrophoneFailure.Busy(), BUSY],
    ['lost', MicrophoneFailure.Lost(), LOST],
    [
      'unexpected',
      MicrophoneFailure.Unexpected({ name: 'AbortError', detail: 'It broke' }),
      'It broke',
    ],
    [
      'unexplained',
      MicrophoneFailure.Unexpected({ name: 'AbortError', detail: '  ' }),
      'The microphone could not be opened.',
    ],
  ])(
    'a %s microphone shows its sentence as an alert',
    (_name, failure, sentence) => {
      from(withTuner(TunerState.Failed({ failure })))
        .expect(alert)
        .toHaveText(sentence)
        .expect(alert)
        .toHaveCount(1)
    },
  )
})

// The line that says what a slow start is waiting for. It lives in a
// `role="status"` region that is in the page in every state, empty, so that
// a screen reader is already watching it when the words arrive: a live
// region that is added together with its text is often not read.
describe('waiting for the microphone', () => {
  test.each([
    ['before the app is running', firstModel],
    ['off', offModel],
    ['listening', listening()],
  ])('%s: the status region is there, and empty', (_name, start) => {
    from(start).expect(status).toHaveText('')
  })

  test('the line appears when the wait is over, and goes when the microphone opens', () => {
    const s = from(offModel).click(power)
    s.expect(startingButton).toExist().expect(status).toHaveText('')
    timerReports(s)
      .expect(status)
      .toHaveText(WAITING_LINE)
      .expect(startingButton)
      .toHaveAttribute('aria-disabled', 'true')
    microphoneOpens(s)
      .expect(power)
      .toHaveAttribute('aria-pressed', 'true')
      .expect(status)
      .toHaveText('')
  })

  test('the line goes when the microphone is refused', () => {
    const s = timerReports(from(offModel).click(power))
    s.expect(status).toHaveText(WAITING_LINE)
    microphoneFails(s, MicrophoneFailure.Refused())
      .expect(status)
      .toHaveText('')
      .expect(alert)
      .toHaveText(REFUSED)
  })

  test('a start that is granted quickly never shows the line', () => {
    const s = from(offModel).click(power)
    s.expect(status).toHaveText('')
    timerSetAside(s).expect(status).toHaveText('')
    microphoneOpens(s).expect(status).toHaveText('')
  })
})

// Both lines are drawn on the tuner's screen, in a layer over the note, and
// not under the tuner. Words that come and go under the tuner pushed the
// rest of the page down and up again (FINDINGS.md, "The waiting line and
// the failure line are drawn on the tuner's screen").
describe('the waiting line and the failure line are on the screen', () => {
  const busyModel = withTuner(
    TunerState.Failed({ failure: MicrophoneFailure.Busy() }),
  )

  test.each([
    ['before the app is running', firstModel],
    ['off', offModel],
    ['starting', starting()],
    ['listening', listening()],
    ['failed', busyModel],
  ])(
    '%s: the screen holds the one layer, and the one status region',
    (_name, start) => {
      from(start)
        .expect(messages.pipe(Locator.inside(screen)))
        .toExist()
        .expect(messages)
        .toHaveCount(1)
        .expect(status.pipe(Locator.inside(messages)))
        .toExist()
        .expect(status)
        .toHaveCount(1)
    },
  )

  test.each([
    ['before the app is running', firstModel],
    ['off', offModel],
    ['starting, not yet slow', starting()],
    ['listening', listening()],
  ])('%s: the layer says nothing', (_name, start) => {
    from(start)
      .expect(messages)
      .toHaveText('')
      .expect(status)
      .toHaveText('')
      .expect(alert)
      .toBeAbsent()
  })

  // "Once": the line is one paragraph, and the only paragraph inside the
  // tuner. A second copy under the tuner would be read twice.
  test('the waiting line is drawn on the screen, once', () => {
    const tunerParagraphs = Locator.tag('p').pipe(
      Locator.inside(Locator.attr('aria-label', 'Tuner')),
    )
    const s = timerReports(from(offModel).click(power))
    s.expect(status.pipe(Locator.inside(screen)))
      .toHaveText(WAITING_LINE)
      .expect(tunerParagraphs)
      .toHaveCount(1)
    expect(
      classesOf(s, Locator.tag('p').pipe(Locator.inside(status))),
    ).toContain('opacity-85')
    microphoneOpens(s).expect(messages).toHaveText('')
  })

  test('the failure line is an alert on the screen, once', () => {
    from(busyModel)
      .expect(alert.pipe(Locator.inside(screen)))
      .toHaveText(BUSY)
      .expect(alert.pipe(Locator.inside(messages)))
      .toHaveText(BUSY)
      .expect(alert)
      .toHaveCount(1)
      .expect(
        Locator.tag('p').pipe(
          Locator.inside(Locator.attr('aria-label', 'Tuner')),
        ),
      )
      .toHaveCount(1)
      .expect(status.pipe(Locator.inside(messages)))
      .toHaveText('')
  })

  // The screen is mostly decoration, and decoration is hidden from a screen
  // reader with `aria-hidden`. A live region inside a hidden element says
  // nothing, so neither line may be inside one. Nor may they be inside the
  // region that speaks the note, which would read them as part of the note.
  test('neither line is hidden, or inside the region that speaks the note', () => {
    const hidden = Locator.attr('aria-hidden', 'true')
    from(busyModel)
      .expect(alert.pipe(Locator.inside(hidden)))
      .toBeAbsent()
      .expect(status.pipe(Locator.inside(hidden)))
      .toBeAbsent()
      .expect(alert.pipe(Locator.inside(announcement)))
      .toBeAbsent()
      .expect(status.pipe(Locator.inside(announcement)))
      .toBeAbsent()
      .expect(announcement.pipe(Locator.inside(screen)))
      .toBeAbsent()
      .expect(screen)
      .toHaveAttributes({
        'aria-hidden': false,
        'aria-live': false,
        role: false,
      })
  })

  // The layer is laid over the note and takes no room of its own, so the
  // screen keeps its height whatever is said. A line too long for it is cut
  // after five lines and not allowed to spill.
  test('the layer takes no room, and a long line is cut to fit', () => {
    const s = from(busyModel)
    expect(classesOf(s, messages)).toEqual(
      expect.arrayContaining(['absolute', 'inset-0', 'overflow-hidden']),
    )
    expect(classesOf(s, alert)).toEqual(
      expect.arrayContaining([
        'line-clamp-5',
        'text-[12px]',
        'min-[360px]:text-[13px]',
      ]),
    )
  })

  // The lines used to stand beside the On / Off button. Nothing is left
  // there but the button.
  test.each([
    ['failed', busyModel, 'On / Off'],
    ['starting, and slow', starting(true), 'Starting…'],
  ])('%s: nothing is left beside the button', (_name, start, words) => {
    from(start)
      .expect(powerBox)
      .toHaveText(words)
      .expect(status.pipe(Locator.inside(powerBox)))
      .toBeAbsent()
      .expect(alert.pipe(Locator.inside(powerBox)))
      .toBeAbsent()
  })
})

// What the cursor and the hover colour promise. A button that cannot be
// pressed must not look as if it can (FINDINGS.md, "A disabled button must
// not show the pointing hand").
describe('the power button under a pointer', () => {
  test.each([
    ['off', offModel],
    ['listening', listening()],
  ])('%s: the pointing hand, and a hover colour', (_name, start) => {
    const classes = classesOf(from(start), power)
    expect(classes).toContain('cursor-pointer')
    expect(classes).toContain('hover:bg-slate-900')
    expect(classes).not.toContain('cursor-default')
    expect(classes).not.toContain('opacity-50')
  })

  // While starting the button is busy, not broken: it keeps its full
  // strength, and only stops inviting a press.
  test('starting: the ordinary cursor, no hover colour, not dimmed', () => {
    const s = from(starting())
    s.expect(startingButton).toHaveAttribute('aria-disabled', 'true')
    const classes = classesOf(s, startingButton)
    expect(classes).toContain('cursor-default')
    expect(classes).not.toContain('cursor-pointer')
    expect(classes).not.toContain('hover:bg-slate-900')
    expect(classes).not.toContain('opacity-50')
  })

  test('before the app is running: the ordinary cursor, no hover colour, dimmed', () => {
    const s = from(firstModel)
    s.expect(power).toHaveAttribute('aria-disabled', 'true')
    const classes = classesOf(s, power)
    expect(classes).toContain('cursor-default')
    expect(classes).toContain('opacity-50')
    expect(classes).not.toContain('cursor-pointer')
    expect(classes).not.toContain('hover:bg-slate-900')
  })
})

// The tuner's screen: the note, the line under it, the needle and the level.
describe('screen', () => {
  test('an in-tune A2 on standard tuning', () => {
    const s = from(hearing(110, 3))
    s.expect(note)
      .toHaveText('A2')
      .expect(shows('110.0 Hz · +3 cents · in tune'))
      .toExist()
      .expect(litString)
      .toHaveCount(1)
    expect(spokenText(s.get(litString))).toBe('A2')
  })

  // The word at the end of the line follows the number beside it.
  test.each([
    [12, '440.0 Hz · +12 cents · sharp'],
    [-12, '440.0 Hz · -12 cents · flat'],
    [5, '440.0 Hz · +5 cents · in tune'],
    [-5, '440.0 Hz · -5 cents · in tune'],
    [0, '440.0 Hz · 0 cents · in tune'],
  ])('needle %d reads "%s"', (needleCents, detail) => {
    from(hearing(440, needleCents)).expect(shows(detail)).toExist()
  })

  // IN TUNE, AT THE EDGE
  //
  // Four things on the page say "in tune": the word, the needle marker's
  // colour, the lit chip's colour, and the green zone of the bar. They once
  // disagreed at the edge: a needle of 5.4 cents printed "+5 cents" with the
  // colours of "sharp", because the word went by the rounded number and the
  // colours by the needle. Now all of them go by the whole number the line
  // prints (`src/intonation.ts`). These rows stand either side of each edge.
  const litChipFace = Locator.attr('title').pipe(Locator.inside(litString))

  test.each([
    [4.4, '+4 cents · in tune', true],
    [4.5, '+5 cents · in tune', true],
    [5.4, '+5 cents · in tune', true],
    [5.5, '+6 cents · sharp', false],
    [5.6, '+6 cents · sharp', false],
    [-0.4, '0 cents · in tune', true],
    [0.4, '0 cents · in tune', true],
    [-4.5, '-5 cents · in tune', true],
    [-5.4, '-5 cents · in tune', true],
    [-5.5, '-6 cents · flat', false],
    [-5.6, '-6 cents · flat', false],
  ])(
    'needle %d reads "%s", and the colours agree',
    (needleCents, ending, isInTune) => {
      const s = from(hearing(440, needleCents))
      s.expect(shows(`440.0 Hz · ${ending}`)).toExist()
      const marker = classesOf(s, needleMarker)
      const chip = classesOf(s, litChipFace)
      if (isInTune) {
        expect(marker).toContain('bg-green-300')
        expect(marker).not.toContain('bg-maximum-yellow')
        expect(chip).toEqual(
          expect.arrayContaining(['border-green-400', 'text-green-400']),
        )
      } else {
        expect(marker).toContain('bg-maximum-yellow')
        expect(marker).not.toContain('bg-green-300')
        expect(chip).toEqual(
          expect.arrayContaining(['border-accent', 'text-accent']),
        )
      }
    },
  )

  // The bar is 100 cents wide, so a cent is one per cent of it. The zone
  // runs from -5.5 to +5.5 cents: every needle that rounds to 5 or less.
  // `toHaveStyle` reads the element's inline style.
  test('the green zone of the bar covers every needle that reads in tune', () => {
    from(listening()).expect(zone).toHaveStyle({ left: '44.5%', width: '11%' })
  })

  // The marker's place is the needle's, shifted so that 0 cents is the
  // middle, and held at the ends of the bar.
  test.each([
    [0, '50%'],
    [-80, '0%'],
    [80, '100%'],
    [-12.5, '37.5%'],
  ])('needle %d sits at %s', (needleCents, left) => {
    from(hearing(440, needleCents)).expect(needleMarker).toHaveStyle({ left })
  })

  test('no reading: there is no detail line and no needle marker', () => {
    const s = from(listening({ level: 0.2 }))
    // The detail line is the only place the screen says "Hz".
    expect(Locator.textOf(s.get(screen))).not.toContain('Hz')
    s.expect(power)
      .toHaveAttribute('aria-pressed', 'true')
      .expect(HtmlLocator.role('meter', { name: 'Input level' }))
      .toHaveAttribute('aria-valuenow', '20')
      .expect(chips)
      .toHaveCount(6)
      .expect(needleMarker)
      .toBeAbsent()
      .expect(litString)
      .toBeAbsent()
  })

  test('the level meter reports the level as a percentage', () => {
    from(listening({ level: 0.42 }))
      .expect(HtmlLocator.role('meter', { name: 'Input level' }))
      .toHaveAttributes({
        'aria-valuenow': '42',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      })
  })

  // The same, arriving as it does in the app: a reading from the
  // microphone's Subscription.
  test('a reading that arrives from the microphone is drawn', () => {
    from(listening())
      .subscription(
        MICROPHONE_SUBSCRIPTION,
        TunerMessage.MeasuredInput({
          level: 0.5,
          maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
        }),
      )
      .expect(note)
      .toHaveText('A2')
  })
})

// The paragraph under the tuner that says what the site is. It is the only
// plain sentence on the tuner's page, and it is what a search engine prints
// under the site's name.
describe('the sentences about the site', () => {
  const sentences = Locator.text(
    'OK Tuner is a free chromatic instrument tuner that works in the browser.',
  )

  test('the page says what it is', () => {
    from(offModel)
      .expect(sentences)
      .toHaveText(
        /OK Tuner is a free chromatic instrument tuner that works in the browser\. Designed for guitar, bass, ukulele and other stringed instruments\./,
      )
  })

  // On a phone there is no room for them beside the tuner, so they are
  // drawn off screen (`sr-only`) and brought back from the `sm` width up.
  // Off screen and not `hidden`: a hidden paragraph is not read out, and
  // the sentences are for a screen reader's user as much as anyone.
  test('they are in the page at every width, and shown from the sm width up', () => {
    const classes = classesOf(from(offModel), sentences)
    expect(classes).toContain('sr-only')
    expect(classes).toContain('sm:not-sr-only')
    expect(classes).not.toContain('hidden')
  })
})

// The row of chips under the screen: the strings of the chosen tuning, in
// the order they sit on the instrument.
describe('strings', () => {
  test('standard tuning shows six strings, low to high', () => {
    const s = from(listening())
    s.expect(stringsList).toExist().expect(chips).toHaveCount(6)
    expect(shownLetters(s)).toEqual(['E', 'A', 'D', 'G', 'B', 'E'])
  })

  test('ukulele shows G C E A in that order', () => {
    expect(shownLetters(from(withTuning(listening(), 'ukulele')))).toEqual([
      'G',
      'C',
      'E',
      'A',
    ])
  })

  // A mandolin has eight strings in four pairs, each pair tuned to one
  // note. One chip stands for a pair.
  test('mandolin shows four chips, G D A E, one for each pair', () => {
    expect(shownLetters(from(withTuning(listening(), 'mandolin')))).toEqual([
      'G',
      'D',
      'A',
      'E',
    ])
  })

  // A banjo's fifth string is the short one, tuned high, and it sits where
  // the lowest string would be. The chips follow the instrument, not the
  // pitch.
  test('banjo shows G D G B D, the short high string first', () => {
    expect(shownLetters(from(withTuning(listening(), 'banjo')))).toEqual([
      'G',
      'D',
      'G',
      'B',
      'D',
    ])
  })

  // The banjo has two G strings, an octave apart. The note heard here is
  // the high one, G4, and only its chip may light.
  test("the banjo's high G lights the first chip and no other", () => {
    const s = from(withTuning(hearing(392, 0), 'banjo'))
    s.expect(litString).toHaveCount(1)
    expect(s.all(chips)[0]?.attrs?.['aria-current']).toBe('true')
    expect(spokenText(s.get(Locator.attr('title', '392.00 Hz')))).toBe('G4')
  })

  // A list's items are told apart by their keys when the list is redrawn.
  // Two chips can show the same note (a banjo's two G strings, a twelve
  // string's pairs), so a key made from the note would collide. The key is
  // the tuning and the chip's place in it (`stringKey`).
  test('each chip is keyed by its tuning and its place in it', () => {
    const s = from(withTuning(listening(), 'banjo'))
    const keys = s
      .all(chips)
      .map(chip => ('elementKey' in chip ? chip.elementKey : undefined))
    expect(keys).toEqual([
      'banjo-0',
      'banjo-1',
      'banjo-2',
      'banjo-3',
      'banjo-4',
    ])
    expect(spokenChips(s)).toEqual(['G4', 'D3', 'G3', 'B3', 'D4'])
  })

  // Chromatic has no strings: the tuner names whatever note it hears.
  test('chromatic shows no strings', () => {
    from(withTuning(hearing(110, 0), 'chromatic'))
      .expect(picker)
      .toHaveText(/Chromatic: Any Instrument/)
      .expect(note)
      .toHaveText('A2')
      .expect(shows('110.0 Hz · 0 cents · in tune'))
      .toExist()
      .expect(stringsList)
      .toBeAbsent()
      .expect(litString)
      .toBeAbsent()
  })

  // The target frequency is a `title`: a pointer that rests on a chip is
  // shown it.
  test('a string chip carries its target frequency', () => {
    const s = from(listening())
    expect(spokenText(s.get(Locator.attr('title', '82.41 Hz')))).toBe('E2')
  })

  test('the target frequency follows A4', () => {
    const s = from({ ...listening(), a4: 442 })
    expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
  })
})

// What a person who cannot see the screen is told, and by which element.
// These rules were worked out with the accessibility tree of a real browser
// open (FINDINGS.md, "What a screen reader is told"); the tests hold the
// markup that gave that tree.
describe('what a screen reader is told', () => {
  // A Model that is speaking: the announcer holds a note that has rung for
  // long enough.
  const speaking = (model: TunerModel, spoken: Announcement): TunerModel =>
    model.tuner._tag === 'Listening'
      ? withTuner(
          TunerState.Listening({
            ...model.tuner,
            announcer: {
              maybeSpoken: Option.some(spoken),
              maybeCandidate: Option.some(spoken),
              heldReadings: 7,
            },
          }),
          model,
        )
      : model

  // One region speaks for the reading. It is in the page from the first
  // draw, the prerendered file included, so that a screen reader is watching
  // it before anything is said. `polite` waits for the reader to finish;
  // `atomic` has it read the whole text ("E2, flat") and not only the part
  // that changed. It is off screen (`sr-only`), not hidden: hidden regions
  // are not read.
  test.each([
    ['before the app is running', firstModel],
    ['off', offModel],
    ['starting', starting()],
    ['listening and hearing nothing', listening()],
  ])('%s: the region is in the page, polite, whole, and empty', (_, model) => {
    const s = from(model)
    s.expect(announcement)
      .toHaveAttributes({ 'aria-live': 'polite', 'aria-atomic': 'true' })
      .expect(announcement)
      .toHaveText('')
    expect(classesOf(s, announcement)).toContain('sr-only')
  })

  test.each([
    [{ midi: 40, intonation: 'Flat' }, 'E2, flat'],
    [{ midi: 40, intonation: 'InTune' }, 'E2, in tune'],
    [{ midi: 64, intonation: 'Sharp' }, 'E4, sharp'],
    // A sharp is spelt out: "F♯" is read as "F" by some screen readers.
    [{ midi: 54, intonation: 'InTune' }, 'F sharp 3, in tune'],
  ] as const)('the region says what the Model holds: %o', (spoken, words) => {
    from(speaking(hearing(82.41, 0), spoken))
      .expect(announcement)
      .toHaveText(words)
  })

  // The region lags the screen on purpose. The screen changes twenty times
  // a second; a screen reader that was told every change would never stop
  // talking. `update` decides when a note has held long enough to be spoken
  // (`src/intonation.ts`), and the view only prints what it decided.
  test('the region says nothing until the Model says so, whatever the screen shows', () => {
    from(hearing(440, 12))
      .expect(shows('440.0 Hz · +12 cents · sharp'))
      .toExist()
      .expect(announcement)
      .toHaveText('')
  })

  // The big note and the line under it were once live regions themselves,
  // and were read on every change. Exactly one element has `aria-live` now.
  test('the note and the detail line are not live regions', () => {
    from(speaking(hearing(110, 3), { midi: 45, intonation: 'InTune' }))
      .expect(Locator.attr('aria-live'))
      .toHaveCount(1)
      .expect(note)
      .toHaveText('A2')
      .expect(note)
      .toHaveAttributes({ 'aria-live': false, 'aria-atomic': false })
      .expect(status)
      .toHaveCount(1)
      .expect(status)
      .toHaveText('')
      .expect(alert)
      .toBeAbsent()
  })

  // A chip shows a letter and is read with its octave: two E strings are
  // "E2" and "E4" to someone who cannot see which chip is lit.
  test.each([
    ['standard', 'E A D G B E', ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']],
    ['banjo', 'G D G B D', ['G4', 'D3', 'G3', 'B3', 'D4']],
    ['mandolin', 'G D A E', ['G3', 'D4', 'A4', 'E5']],
    [
      'half-down',
      'D♯ G♯ C♯ F♯ A♯ D♯',
      [
        'D sharp 2',
        'G sharp 2',
        'C sharp 3',
        'F sharp 3',
        'A sharp 3',
        'D sharp 4',
      ],
    ],
  ])('%s: the chips show %s and are named by octave', (id, shown, names) => {
    const s = from(withTuning(listening(), id))
    expect(spokenChips(s)).toEqual(names)
    expect(shownLetters(s)).toEqual(shown.split(' '))
  })

  // `role="list"` is written out because Safari drops the list role from a
  // `<ul>` whose bullets are styled away.
  test('the chips are a list named "Strings"', () => {
    from(listening()).expect(stringsList).toHaveAttribute('role', 'list')
  })

  // `aria-current` is how the lit chip is lit for a screen reader.
  test('the lit chip is the current one, by name', () => {
    const s = from(hearing(329.63, 0))
    s.expect(litString).toHaveCount(1)
    expect(spokenText(s.get(litString))).toBe('E4')
    s.expect(
      Locator.attr('aria-current').pipe(Locator.inside(stringsList)),
    ).toHaveCount(1)
  })

  // Dimmed, never hidden: the tuning and its strings can be read while the
  // tuner is off, at a contrast that was measured (FINDINGS.md, "Contrast,
  // measured").
  test('off: the picker is at full strength, and the chips are dimmed, not hidden', () => {
    const s = from(offModel)
    expect(classesOf(s, picker)).toContain('text-blue-100/80')
    expect(classesOf(s, picker)).not.toContain('text-blue-100/55')
    const opacities = s.all(letters).map(letter => letter.attrs?.['class'])
    expect(opacities).toEqual(Array.from({ length: 6 }, () => 'opacity-70'))
  })

  test('before the app is running: the picker is dimmed, not hidden', () => {
    const s = from(firstModel)
    expect(classesOf(s, picker)).toContain('text-blue-100/55')
    expect(classesOf(s, picker)).not.toContain('text-blue-100/80')
    expect(s.all(letters)[0]?.attrs?.['class']).toBe('opacity-70')
  })

  test('listening: the tuning is at full strength', () => {
    const s = from(listening())
    expect(classesOf(s, picker)).toContain('text-blue-100/80')
    expect(s.all(letters)[0]?.attrs?.['class']).toBe('opacity-100')
  })

  test('the failure line is drawn in the failure colour', () => {
    const s = from(
      withTuner(TunerState.Failed({ failure: MicrophoneFailure.Refused() })),
    )
    s.expect(alert).toHaveText(REFUSED)
    expect(classesOf(s, alert)).toContain('text-failure')
  })

  // THE PICKER'S NAME
  //
  // The kit's Select gives the picker's button the role `combobox`. A
  // combobox is not named by its content: its content is its value. So the
  // word "Tuning" is its name, by `aria-labelledby`, and sits beside the
  // button, off screen, not inside it. Inside, it would be read twice:
  // "Tuning, combo box, Tuning: Guitar - Standard". The button holds the
  // chosen tuning and nothing else.
  test.each([
    ['standard', 'Guitar - Standard'],
    ['banjo', 'Banjo - Open G'],
    ['chromatic', 'Chromatic: Any Instrument'],
  ])('the picker on %s is named "Tuning" and reads "%s"', (id, label) => {
    from(withTuning(listening(), id))
      .expect(picker)
      .toHaveAccessibleName('Tuning')
      .expect(picker)
      .toHaveText(label)
      // No `aria-label`: it would replace the text for a screen reader and
      // for voice control, which goes by what is on the button.
      .expect(picker)
      .toHaveAttribute('aria-label', false)
  })

  test('off: the picker keeps its name and is enabled', () => {
    from(offModel)
      .expect(picker)
      .toHaveAccessibleName('Tuning')
      .expect(picker)
      .toBeDisabled(false)
      .expect(picker)
      .toHaveAttribute('aria-disabled', false)
  })

  // The closed list is in the page but not shown, so a role locator does
  // not find it: it finds what a person can reach. Open, the list is named
  // by the same off-screen word as the button.
  test('the open list is named "Tuning", and each option by its tuning', () => {
    const s = from(listening())
    s.expect(listbox).toBeAbsent()
    openTuningList(s)
      .expect(HtmlLocator.role('listbox', { name: 'Tuning' }))
      .toExist()
      .expect(options)
      .toHaveCount(TUNINGS.length)
    for (const tuning of TUNINGS) {
      s.expect(option(tuning.label)).toExist()
    }
    s.expect(option('Guitar - Standard'))
      .toHaveAttribute('aria-selected', 'true')
      .expect(Locator.attr('aria-selected', 'true'))
      .toHaveCount(1)
      .expect(HtmlLocator.role('combobox', { expanded: true }))
      .toExist()
  })

  // THE SETTINGS MENU
  //
  // The same rules in three states of the tuner, because the menu can be
  // used in all of them. `describe.each` runs the block once for each.
  describe.each([
    ['listening', listening()],
    ['off', offModel],
    ['failed', failedModel],
  ])('the settings menu, with the tuner %s', (_name, start) => {
    // The first thing in the panel that Tab would reach. The kit's Popover
    // puts the focus there when the panel opens, unless a part asks for it.
    const reachable = Locator.make('reachable by Tab', root =>
      Locator.elements(root).filter(
        node =>
          ['input', 'button', 'a', 'select', 'textarea'].includes(
            node.tag ?? '',
          ) ||
          (node.attrs?.['tabindex'] !== undefined &&
            node.attrs['tabindex'] !== '-1'),
      ),
    ).pipe(Locator.inside(panel))

    test('it names its parts, and the A4 field is the first thing in it', () => {
      const s = from(start)
      s.expect(settings)
        .toBeDisabled(false)
        .expect(settings)
        .toHaveAttribute('aria-expanded', 'false')
      openSettings(s)
        .expect(settings)
        .toHaveAttributes({
          'aria-expanded': 'true',
          'aria-controls': 'a4-panel',
        })
        // The panel has the button's name, so a screen reader that lands in
        // it says where it is.
        .expect(panel)
        .toHaveAttribute('id', 'a4-panel')
        .expect(a4Field)
        .toHaveAttributes({ id: 'a4-input', type: 'number' })
        // The label points at the field: pressing the words puts the
        // cursor in it, and the field is named by them.
        .expect(Locator.tag('label'))
        .toHaveAttribute('for', 'a4-input')
        .expect(HtmlLocator.role('spinbutton', { name: 'A4 (Hz)' }))
        .toExist()
      // Nothing in the panel asks for the focus itself, and the field is
      // the first thing Tab reaches, so that is where the kit puts it.
      s.expect(
        Locator.attr('autofocus').pipe(Locator.inside(panel)),
      ).toBeAbsent()
      expect(s.all(reachable)[0]?.attrs?.['id']).toBe('a4-input')
      closeSettings(s)
        .expect(settings)
        .toHaveAttribute('aria-expanded', 'false')
        .expect(panel)
        .toBeAbsent()
    })

    // The kit decides when the menu should close and says why. Whatever
    // the reason, this component closes it. "focus-out" is the one a
    // keyboard user meets: Tab or Shift+Tab out of the panel.
    test.each(['focus-out', 'escape-key', 'outside-press'] as const)(
      'the Popover asks to close (%s): the menu goes',
      reason => {
        const s = openSettings(from(start))
        closeSettings(s, reason)
          .expect(settings)
          .toHaveAttribute('aria-expanded', 'false')
          .expect(a4Field)
          .toBeAbsent()
      },
    )

    // The field has no key handler of this app's. Digits and the arrow keys
    // are the browser's, which is what makes the field a number field, and
    // Escape and Tab are the kit's. A Scene refuses a key that nothing in
    // the drawn page handles, and that refusal is the assertion here: a
    // handler added to the field or the panel would make these keys land.
    test('keys in the A4 field are left to the browser and the kit', () => {
      const s = openSettings(from(start))
      for (const key of ['4', 'ArrowUp', 'Tab', 'Escape']) {
        expect(() => s.keydown(a4Field, key)).toThrow(
          'nothing handles "keydown"',
        )
      }
      s.expect(settings)
        .toHaveAttribute('aria-expanded', 'true')
        .expect(a4Field)
        .toHaveValue('440')
    })
  })
})

// The picker and the settings menu: when they can be used, how they look,
// and that using them changes the preferences and nothing else.
describe('controls', () => {
  test.each(runningStates)('%s: the picker is enabled', (_name, start) => {
    from(start).expect(picker).toBeDisabled(false)
  })

  test('before the app is running: the picker is disabled', () => {
    from(firstModel).expect(picker).toBeDisabled()
  })

  test.each(runningStates)(
    '%s: the settings menu is enabled',
    (_name, start) => {
      from(start).expect(settings).toBeDisabled(false)
    },
  )

  test('before the app is running: the settings menu is disabled', () => {
    from(firstModel).expect(settings).toBeDisabled()
  })

  test.each(runningStates)(
    '%s: the picker has the pointing hand and a hover colour',
    (_name, start) => {
      const s = from(start)
      const classes = classesOf(s, picker)
      expect(classes).toContain('cursor-pointer')
      expect(classes).toContain('hover:text-blue-100')
      expect(classes).not.toContain('cursor-default')
      expect(
        classesOf(s, Locator.tag('svg').pipe(Locator.inside(picker))),
      ).toContain('opacity-70')
    },
  )

  test('before the app is running: the picker has the ordinary cursor and no hover colour', () => {
    const s = from(firstModel)
    const classes = classesOf(s, picker)
    expect(classes).toContain('cursor-default')
    expect(classes).not.toContain('cursor-pointer')
    expect(classes).not.toContain('hover:text-blue-100')
    expect(
      classesOf(s, Locator.tag('svg').pipe(Locator.inside(picker))),
    ).toContain('opacity-30')
  })

  test.each(runningStates)(
    '%s: the settings button is at full strength, with the pointing hand and a hover colour',
    (_name, start) => {
      const classes = classesOf(from(start), settings)
      expect(classes).toEqual(
        expect.arrayContaining([
          'text-blue-100/80',
          'cursor-pointer',
          'hover:text-blue-100',
        ]),
      )
      expect(classes).not.toContain('text-blue-100/10')
      expect(classes).not.toContain('cursor-default')
    },
  )

  test('before the app is running: the settings button is dimmed, with the ordinary cursor and no hover colour', () => {
    const classes = classesOf(from(firstModel), settings)
    expect(classes).toEqual(
      expect.arrayContaining(['text-blue-100/10', 'cursor-default']),
    )
    expect(classes).not.toContain('text-blue-100/80')
    expect(classes).not.toContain('cursor-pointer')
    expect(classes).not.toContain('hover:text-blue-100')
  })

  test('the picker shows the chosen tuning', () => {
    from(withTuning(listening(), 'drop-d'))
      .expect(picker)
      .toHaveText(/Guitar - Drop D/)
  })

  test('the strings follow the chosen tuning', () => {
    expect(shownLetters(from(withTuning(listening(), 'bass')))).toEqual([
      'E',
      'A',
      'D',
      'G',
    ])
  })

  // `type(locator, text)` sets the field's value and sends the `input`
  // event the browser would. `toHaveValue` reads the field's value, which
  // is a property and not an attribute.
  test('typing a valid A4 in the settings menu applies and saves it', () => {
    const s = openSettings(from(listening()))
    s.expect(a4Field).toHaveValue('440')
    s.type(a4Field, '442')
      .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
      .expect(a4Field)
      .toHaveValue('442')
    // The strings are measured against the new A4.
    expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
  })

  // 39 is outside the range the field accepts. The text stays as typed, is
  // marked invalid for a screen reader and for the red border, and the
  // pitch in use does not change.
  test('junk in the A4 field is marked invalid and changes nothing', () => {
    const s = openSettings(from(listening()))
    s.type(a4Field, '39')
      .expectNone()
      .expect(a4Field)
      .toHaveAttributes({ 'aria-invalid': 'true', 'data-invalid': '' })
    expect(spokenText(s.get(Locator.attr('title', '82.41 Hz')))).toBe('E2')
  })

  test('the picker asks to open and the list opens, and a pressed tuning is chosen', () => {
    const s = from(listening())
    s.expect(listbox).toBeAbsent()
    openTuningList(s)
      .expect(picker)
      .toHaveAttribute('aria-expanded', 'true')
      .expect(options)
      .toHaveCount(TUNINGS.length)
      .expect(option('Guitar - Standard'))
      .toHaveAttribute('aria-selected', 'true')
    pickTuning(s, 'bass')
      .expect(listbox)
      .toBeAbsent()
      .expect(picker)
      .toHaveText(/Bass - Standard/)
    expect(shownLetters(s)).toEqual(['E', 'A', 'D', 'G'])
  })

  // CHOOSING A TUNING NEVER STARTS THE TUNER
  //
  // In the tuner this one was ported from, choosing a tuning switched the
  // tuner on. Here only On / Off does (FINDINGS.md, "Only On / Off starts
  // the tuner"). Each row begins in a state and ends in the same state.
  test.each([
    ['off', offModel, { button: power, pressed: 'false', busy: 'false' }],
    ['failed', failedModel, { button: power, pressed: 'false', busy: 'false' }],
    [
      'starting',
      starting(),
      { button: startingButton, pressed: 'false', busy: 'true' },
    ],
    [
      'listening',
      listening(),
      { button: power, pressed: 'true', busy: 'false' },
    ],
  ])(
    '%s: choosing a tuning changes the strings and leaves the tuner as it was',
    (_name, start, { button, pressed, busy }) => {
      const tunerAsItWas = (s: TunerScene) =>
        s.expect(button).toHaveAttributes({
          'aria-pressed': pressed,
          'aria-busy': busy,
        })
      const s = from(start)
      const wanted = s.subscriptions
      tunerAsItWas(s).expect(chips).toHaveCount(6)
      tunerAsItWas(openTuningList(s))
      tunerAsItWas(pickTuning(s, 'bass'))
        .expect(picker)
        .toHaveText(/Bass - Standard/)
        .expect(picker)
        .toBeDisabled(false)
      expect(shownLetters(s)).toEqual(['E', 'A', 'D', 'G'])
      // Nor did it open or close the microphone.
      expect(s.subscriptions).toEqual(wanted)
    },
  )

  test('off: after choosing a tuning the tuner is still off, and On / Off starts it on that tuning', () => {
    const s = pickTuning(openTuningList(from(offModel)), 'bass')
    s.expect(power)
      .toHaveAttributes({
        'aria-pressed': 'false',
        'aria-busy': 'false',
        'aria-disabled': false,
      })
      .expect(status)
      .toHaveText('')
    expect(shownLetters(s)).toEqual(['E', 'A', 'D', 'G'])
    expect(s.all(letters)[0]?.attrs?.['class']).toBe('opacity-70')
    expect(s.subscriptions).toEqual([])

    s.click(power).expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
    s.expect(startingButton).toHaveAttribute('aria-busy', 'true')
    microphoneOpens(timerSetAside(s))
      .expect(power)
      .toHaveAttribute('aria-pressed', 'true')
      .expect(picker)
      .toHaveText(/Bass - Standard/)
    expect(shownLetters(s)).toEqual(['E', 'A', 'D', 'G'])
    expect(s.all(letters)[0]?.attrs?.['class']).toBe('opacity-100')
  })

  // A failure stays on the screen until the person presses On / Off again.
  // Choosing a tuning is not a retry.
  test('failed: choosing a tuning leaves the failure line in place, and On / Off tries again', () => {
    const s = from(failedModel)
    s.expect(alert).toHaveText(NOT_FOUND)
    openTuningList(s).expect(alert).toHaveText(NOT_FOUND)
    pickTuning(s, 'bass')
      .expect(alert)
      .toHaveText(NOT_FOUND)
      .expect(power)
      .toHaveAttributes({ 'aria-pressed': 'false', 'aria-busy': 'false' })
    expect(s.subscriptions).toEqual([])

    s.click(power).expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
    timerSetAside(s).expect(alert).toBeAbsent().expect(startingButton).toExist()
    microphoneFails(s, MicrophoneFailure.NotFound())
      .expect(alert)
      .toHaveText(NOT_FOUND)
      .expect(power)
      .toHaveAttribute('aria-pressed', 'false')
      .expect(picker)
      .toHaveText(/Bass - Standard/)
  })

  // Opening the list and closing it again without choosing. The keys that
  // do it (Enter, the arrows, Escape) are the kit's to handle: what reaches
  // this component is a request to open and a request to close, and
  // neither may start the tuner or change the tuning. The keys themselves
  // are pressed in `src/tuner.play.test.ts`.
  test('off: opening the list and closing it with Escape leave the tuner off', () => {
    const stillOff = (s: TunerScene) =>
      s.expect(power).toHaveAttributes({
        'aria-pressed': 'false',
        'aria-busy': 'false',
        'aria-disabled': false,
      })
    const s = from(offModel)
    stillOff(openTuningList(s))
      .expect(HtmlLocator.role('listbox', { name: 'Tuning' }))
      .toExist()
    stillOff(
      s.childEmit(
        Select,
        'tuning',
        SelectEvents.RequestedClose({ reason: 'escape-key' }),
      ),
    )
      .expect(listbox)
      .toBeAbsent()
      .expect(picker)
      .toHaveText(/Guitar - Standard/)
    expect(s.subscriptions).toEqual([])
  })

  // HOW TALL THE OPEN LIST IS
  //
  // Eleven tunings do not fit under the picker on a short screen. The kit
  // measures the room between the button and the edge of the window and
  // hands it to the list as `--available-height`; the list is limited to
  // that and scrolls inside it. `scroll-cue` draws the fade that says there
  // is more below (FINDINGS.md, "The open list says when it scrolls"). A
  // fixed height (`max-h-64`) would be wrong on every screen but one.
  test('the open list is limited to the room the kit measures, and says when it scrolls', () => {
    const classes = classesOf(openTuningList(from(listening())), listbox)
    expect(classes).toEqual(
      expect.arrayContaining([
        'scroll-cue',
        'max-h-(--available-height)',
        'overflow-y-auto',
      ]),
    )
    expect(classes).not.toContain('max-h-64')
  })

  // A finger needs a taller row than a pointer does.
  test('a row of the open list is shorter from 640 pixels up, and no shorter on a phone', () => {
    const s = openTuningList(from(offModel))
    const rows = s.all(options)
    expect(rows).toHaveLength(TUNINGS.length)
    for (const row of [rows[0], rows[TUNINGS.length - 1]]) {
      expect((row?.attrs?.['class'] ?? '').split(/\s+/)).toEqual(
        expect.arrayContaining(['py-1.5', 'sm:py-1']),
      )
    }
  })

  // A NARROW PHONE
  //
  // At 320 pixels the tuner ran out of room. Below 360 a long tuning label
  // wraps where it used to be cut short with an ellipsis, and the chips and
  // the small type shrink. From 360 up everything is as it was, which is
  // why every one of these is a class with the `min-[360px]:` prefix beside
  // the narrow default (FINDINGS.md, "320 pixels").
  test('below 360 pixels a label wraps and the chips and the small type are smaller, and from there up nothing changes', () => {
    const s = from(hearing(110, 0))
    expect(classesOf(s, shows('110.0 Hz · 0 cents · in tune'))).toEqual(
      expect.arrayContaining([
        'whitespace-nowrap',
        'text-[12px]',
        'min-[360px]:text-[13px]',
      ]),
    )
    expect(classesOf(s, controls)).toEqual(
      expect.arrayContaining(['items-start', 'min-[360px]:items-stretch']),
    )
    expect((s.all(chipFaces)[0]?.attrs?.['class'] ?? '').split(/\s+/)).toEqual(
      expect.arrayContaining(['px-2', 'min-[360px]:px-3']),
    )
    const pickerLabel = classesOf(
      s,
      shows('Guitar - Standard').pipe(Locator.inside(picker)),
    )
    expect(pickerLabel).toContain('min-[360px]:truncate')
    expect(pickerLabel).not.toContain('truncate')

    const optionLabel = classesOf(
      openTuningList(s),
      shows('Chromatic: Any Instrument').pipe(Locator.inside(listbox)),
    )
    expect(optionLabel).toContain('min-[360px]:truncate')
    expect(optionLabel).not.toContain('truncate')
  })

  test('the settings button asks to open and the menu opens, where A4 can be changed', () => {
    const s = from(listening())
    s.expect(a4Field).toBeAbsent()
    openSettings(s)
      .expectNone()
      .expect(settings)
      .toHaveAttribute('aria-expanded', 'true')
      .expect(a4Field)
      .toHaveValue('440')
      .type(a4Field, '442')
      .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
    expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
    closeSettings(s)
      .expect(settings)
      .toHaveAttribute('aria-expanded', 'false')
      .expect(a4Field)
      .toBeAbsent()
    // The new pitch outlives the menu.
    expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
  })

  // The menu is the other way the original tuner could be switched on by
  // accident. Here it never is.
  test.each([
    ['off', offModel],
    ['failed', failedModel],
  ])(
    '%s: the menu opens, A4 is changed and saved, and the tuner is not started',
    (_name, start) => {
      const notStarted = (s: TunerScene) => {
        s.expect(power).toHaveAttributes({
          'aria-pressed': 'false',
          'aria-busy': 'false',
          'aria-disabled': false,
        })
        expect(s.all(letters)[0]?.attrs?.['class']).toBe('opacity-70')
        expect(s.subscriptions).toEqual([])
        return s
      }
      const s = from(start)
      notStarted(s).expect(a4Field).toBeAbsent()
      notStarted(openSettings(s).expectNone())
        .expect(settings)
        .toHaveAttribute('aria-expanded', 'true')
        .expect(a4Field)
        .toHaveValue('440')
      notStarted(
        s
          .type(a4Field, '442')
          .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
          .resolve(SavePreferences, Component.noop),
      )
        .expect(a4Field)
        .toHaveValue('442')
      expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
      notStarted(closeSettings(s))
        .expect(settings)
        .toHaveAttribute('aria-expanded', 'false')
        .expect(a4Field)
        .toBeAbsent()
      expect(spokenText(s.get(Locator.attr('title', '82.78 Hz')))).toBe('E2')
    },
  )

  test('listening: using the menu leaves the tuner on', () => {
    const s = openSettings(from(hearing(110, 0)))
      .type(a4Field, '442')
      .resolve(SavePreferences, Component.noop)
    s.expect(power).toHaveAttribute('aria-pressed', 'true')
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
  })

  test('failed: using the menu leaves the failure line in place', () => {
    const s = from(failedModel)
    s.expect(alert).toHaveText(NOT_FOUND)
    openSettings(s)
      .type(a4Field, '442')
      .resolve(SavePreferences, Component.noop)
      .expect(alert)
      .toHaveText(NOT_FOUND)
    closeSettings(s).expect(alert).toHaveText(NOT_FOUND)
  })

  // The field shows what was typed, even junk, while the menu is open.
  // Closing the menu throws the junk away: opened again, the field shows
  // the pitch in use.
  test('off: junk in the A4 field is marked invalid, and closing the menu puts the value back', () => {
    const s = openSettings(from(offModel))
    s.type(a4Field, '39')
      .expectNone()
      .expect(a4Field)
      .toHaveAttribute('aria-invalid', 'true')
    expect(spokenText(s.get(Locator.attr('title', '82.41 Hz')))).toBe('E2')
    closeSettings(s, 'escape-key')
      .expect(power)
      .toHaveAttribute('aria-pressed', 'false')
    openSettings(s)
      .expect(a4Field)
      .toHaveValue('440')
      .expect(a4Field)
      .toHaveAttribute('aria-invalid', false)
  })
})

// The control under the tuner that puts the site on a phone's home screen.
// What it is depends on what the device can do, which the root component
// finds out and hands down as the `installOffer` prop:
//
//   Unavailable   nothing to offer: no control.
//   Promptable    the browser has handed the page its install prompt (Chrome
//                 on Android): a button that shows it.
//   Prompting     that prompt is open: the same button, disabled.
//   Explainable   an iPhone or iPad, where no page can start it: a button
//                 that opens a note with the steps to do by hand.
//
// The root's side (looking at the device, showing the prompt) is in
// `src/main.story.test.ts`.
describe('add to home screen', () => {
  const offering = (installOffer: InstallOffer): TunerProps => ({
    installOffer,
  })
  const control = HtmlLocator.role('button', { name: 'Add to Home Screen' })
  const instructions = HtmlLocator.role('link', { name: 'Instructions' })
  const installNote = HtmlLocator.role('dialog', { name: 'Add to Home Screen' })
  const closeButton = HtmlLocator.role('button', { name: 'Close' })
  const steps = Locator.tag('li').pipe(Locator.inside(installNote))

  describe('when there is nothing to offer', () => {
    test('the first Model draws no control', () => {
      from(firstModel)
        .expect(instructions.pipe(Locator.inside(linksRow)))
        .toHaveAttribute('href', '/how-to')
        .expect(control)
        .toBeAbsent()
        .expect(installNote)
        .toBeAbsent()
    })

    test.each([
      ['off', offModel],
      ['listening', listening()],
      ['failed', failedModel],
    ])('%s: no control', (_name, start) => {
      from(start, offering(InstallOffer.Unavailable()))
        .expect(instructions)
        .toExist()
        .expect(control)
        .toBeAbsent()
    })
  })

  describe('when the browser’s prompt can be shown', () => {
    const promptable = offering(InstallOffer.Promptable())

    // It is a `<button>`, because it does something, drawn like the link
    // beside it. `type="button"` keeps it from submitting anything.
    test('the control is a button named by its words, on the row of the Instructions link', () => {
      const s = from(offModel, promptable)
      s.expect(control)
        .toHaveAttributes({
          type: 'button',
          'aria-disabled': false,
          // It opens nothing of the page's own, so it does not say it does.
          'aria-expanded': false,
        })
        .expect(instructions.pipe(Locator.inside(linksRow)))
        .toExist()
        .expect(control.pipe(Locator.inside(linksRow)))
        .toExist()
        .expect(installNote)
        .toBeAbsent()
      expect(classesOf(s, control)).toContain('underline')
    })

    // The browser's prompt is held by the root, so the tuner does not show
    // it: it tells its parent, with an event. `emitted` asserts the event.
    test('pressing it asks the parent for the prompt', () => {
      from(offModel, promptable)
        .click(control)
        .emitted(TunerEvents.RequestedInstallPrompt())
    })

    // What the root answers with: the offer changes to "prompt open", and
    // once the prompt is answered to whatever the device now offers.
    // `props` changes the props as a parent's redraw would.
    test('the control is disabled while the prompt is open, and goes once it is answered', () => {
      from(offModel, promptable)
        .click(control)
        .emitted(TunerEvents.RequestedInstallPrompt())
        .props(offering(InstallOffer.Prompting()))
        .expect(control)
        .toHaveAttribute('aria-disabled', 'true')
        .props(offering(InstallOffer.Unavailable()))
        .expect(control)
        .toBeAbsent()
        .expect(instructions)
        .toExist()
    })

    test('dismissed, with a new offer from the browser: it comes back enabled', () => {
      from(offModel, offering(InstallOffer.Prompting()))
        .props(promptable)
        .expect(control)
        .toHaveAttribute('aria-disabled', false)
    })

    test('while the prompt is open the control is disabled, with the ordinary cursor, and a press does nothing', () => {
      const s = from(offModel, offering(InstallOffer.Prompting()))
      s.expect(control).toHaveAttribute('aria-disabled', 'true')
      expect(classesOf(s, control)).toContain('cursor-default')
      expect(classesOf(s, control)).not.toContain('cursor-pointer')
      s.click(control).expectIgnored()
    })

    test('listening: pressing it leaves the tuner on', () => {
      const s = from(hearing(110, 0), promptable)
      s.expect(note).toHaveText('A2')
      s.click(control)
        .emitted(TunerEvents.RequestedInstallPrompt())
        .props(offering(InstallOffer.Prompting()))
        .props(offering(InstallOffer.Unavailable()))
        .expect(power)
        .toHaveAttribute('aria-pressed', 'true')
        .expect(note)
        .toHaveText('A2')
      expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    })
  })

  describe('when the steps can only be told', () => {
    const explainable = offering(InstallOffer.Explainable())

    test('the control is a button named by its words, closed, on the row of the Instructions link', () => {
      const s = from(offModel, explainable)
      s.expect(control)
        .toHaveAttributes({
          type: 'button',
          id: 'install-note-button',
          'aria-expanded': 'false',
        })
        .expect(control)
        .toBeDisabled(false)
        .expect(instructions.pipe(Locator.inside(linksRow)))
        .toExist()
        .expect(control.pipe(Locator.inside(linksRow)))
        .toExist()
        .expect(installNote)
        .toBeAbsent()
      expect(classesOf(s, control)).toContain('underline')
    })

    // The note is a `dialog` named by its own heading. `autofocus` on the
    // note itself is how the kit is told to put the focus there when it
    // opens, so that a screen reader starts at its name and reads the
    // steps in order. Left alone, the focus would go to the Close button,
    // past everything the note says.
    test('the control asks to open and a note opens, with the steps and a Close button', () => {
      const s = openNote(from(offModel, explainable)).expectNone()
      s.expect(control)
        .toHaveAttributes({
          'aria-expanded': 'true',
          'aria-controls': 'install-note-panel',
        })
        .expect(installNote)
        .toHaveAttributes({ id: 'install-note-panel', autofocus: '' })
        .expect(steps)
        .toHaveCount(3)
        .expect(closeButton.pipe(Locator.inside(installNote)))
        .toBeDisabled(false)
      expect(s.all(steps).map(Locator.textOf)).toEqual([
        'Tap Share in your browser. If you see no Share button, look in the menu beside the address.',
        'Scroll down the list and tap Add to Home Screen.',
        'Tap Add.',
      ])
      s.expect(
        shows(
          'If Add to Home Screen is not in the list, look under Edit Actions at its end, or open this page in Safari.',
        ).pipe(Locator.inside(installNote)),
      ).toExist()
    })

    // Three ways to close it. The kit hears each and asks; this component
    // closes the note whatever the reason. Handing the focus back to the
    // control is the kit's work, seen in the browser checks.
    test.each([
      ['its Close button', 'close-press'],
      ['Escape', 'escape-key'],
      ['pressing the control again', 'trigger-press'],
    ] as const)('%s closes the note', (_name, reason) => {
      const s = openNote(from(offModel, explainable))
      closeNote(s, reason)
        .expect(installNote)
        .toBeAbsent()
        .expect(control)
        .toHaveAttributes({
          'aria-expanded': 'false',
          id: 'install-note-button',
        })
    })

    // The note is drawn next to its button in the document, not at the end
    // of the page, so that Tab reaches it straight after the button and
    // leaves it for what follows.
    test('the open note stays in the page, after its button', () => {
      const s = openNote(from(offModel, explainable))
      s.expect(installNote.pipe(Locator.inside(linksRow))).toExist()
      const row = Locator.elements(s.get(linksRow))
      expect(row.indexOf(s.get(installNote))).toBeGreaterThan(
        row.indexOf(s.get(control)),
      )
    })

    test('listening: opening and closing the note leaves the tuner on', () => {
      const s = openNote(from(hearing(110, 0), explainable)).expectNone()
      s.expect(power).toHaveAttribute('aria-pressed', 'true')
      closeNote(s)
        .expect(power)
        .toHaveAttribute('aria-pressed', 'true')
        .expect(note)
        .toHaveText('A2')
      expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    })
  })

  // THE OFFER CHANGES WHILE THE NOTE IS OPEN
  //
  // Whether the note is open is the tuner's own state; what is on offer is
  // the root's, and arrives as a prop. When the offer stops being "the
  // steps", the control that owns the note is no longer drawn, and the note
  // goes with it.
  describe('the note, when the offer changes', () => {
    const openOn = () =>
      openNote(from(offModel, offering(InstallOffer.Explainable())))

    test.each([
      ['a look that finds nothing', InstallOffer.Unavailable()],
      ['a look that finds a prompt', InstallOffer.Promptable()],
    ])('%s takes an open note off the page', (_name, offer) => {
      openOn().props(offering(offer)).expect(installNote).toBeAbsent()
    })

    test('a look that still finds the steps leaves an open note open', () => {
      openOn()
        .props(offering(InstallOffer.Explainable()))
        .expect(installNote)
        .toExist()
    })

    // PORT GAP: on `main` a change of offer closed the note in the Model
    // (`update` closed the Popover's submodel on `CompletedDetectInstallOffer`
    // and on `InstalledApp`), so a note that had been open stayed closed if
    // the steps were offered again. In the port the offer is a prop and
    // `isInstallNoteOpen` is the tuner's own flag, which no change of the
    // prop clears: the note is not drawn while there is no control for it,
    // and is drawn open again if the offer returns to "the steps". No
    // device is known to take that road (an iPhone's offer does not change
    // during a visit), which is why this is recorded and not patched here.
    test.fails('a note that lost its control is closed if the steps are offered again', () => {
      openOn()
        .props(offering(InstallOffer.Unavailable()))
        .props(offering(InstallOffer.Explainable()))
        .expect(installNote)
        .toBeAbsent()
    })
  })
})

// WHAT A SCREEN READER IS GIVEN, AS CHECKED IN A BROWSER
//
// These tests hold what was found by reading Chrome's accessibility tree on
// the built site (the tree a screen reader is given). Each one names
// something that tree showed wrong first.
describe('the names and roles Chrome reads', () => {
  // A combobox has two things to say: its name, and what it holds. Chrome
  // takes what it holds from the text inside the button. While the hidden
  // word "Tuning" sat inside the button too, the picker was read as
  // "Tuning, combo box, Tuning: Guitar - Standard": its name twice. The word
  // now sits beside the button, and still names it.
  test('the picker holds the chosen tuning and nothing else', () => {
    from(offModel)
      .expect(picker)
      .toHaveText('Guitar - Standard')
      .expect(picker)
      .toHaveAccessibleName('Tuning')
      .expect(Locator.attr('id', 'tuning-name'))
      .toHaveText('Tuning')
      .expect(Locator.attr('id', 'tuning-name').pipe(Locator.inside(picker)))
      .toBeAbsent()
  })

  // An element with the `popover` attribute is a "group" to Chrome unless
  // it says otherwise. The kit marks its own (the Select's backdrop and
  // positioner) as `presentation`. The Popover's portal is an element this
  // view supplies, so this view has to mark it: without the role, a screen
  // reader entering the settings menu or the note met a group with no name
  // round the dialog.
  const unmarkedPopover = Locator.attr('popover').pipe(
    Locator.and(Locator.not(Locator.attr('role', 'presentation'))),
  )

  test('with the settings menu open, no popover element is left as a nameless group', () => {
    from({ ...offModel, isSettingsOpen: true })
      .expect(HtmlLocator.role('dialog', { name: 'Tuner settings' }))
      .toExist()
      .expect(unmarkedPopover)
      .toBeAbsent()
  })

  test('with the note open, no popover element is left as a nameless group', () => {
    from(
      { ...offModel, isInstallNoteOpen: true },
      { installOffer: InstallOffer.Explainable() },
    )
      .expect(HtmlLocator.role('dialog', { name: 'Add to Home Screen' }))
      .toExist()
      .expect(unmarkedPopover)
      .toBeAbsent()
  })
})
