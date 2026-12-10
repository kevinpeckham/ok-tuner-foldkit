// tuner.ts: the tuner's state and decisions, with no view.
//
// Effect UI is a front-end framework built on Effect and shaped like the Elm
// architecture. An app is a tree of components, and a component is a
// handful of declarations that the Effect UI runtime drives. This file holds
// the tuner's, all of them except the view:
//
//   Model          one immutable value holding all of the tuner's state
//   Message        every fact that can happen to the tuner, as a tagged union
//   props, events  what the parent passes down, and what the tuner tells it
//   init           the first Model, and the one Command that runs at
//                  start-up, which reads the saved preferences
//   update         one pure handler per Message: the current Model in, the
//                  next Model out, with any Commands to run. The only place
//                  state changes
//   Commands       one-shot side effects, described here and run by the
//                  runtime (read and save the preferences, report a problem,
//                  wait 1.2 seconds)
//   subscriptions  Streams the runtime keeps running while the Model asks
//                  for them. There is one: the microphone and its readings
//
// The loop, as the tuner goes round it:
//
//   1. The tuner's page is shown, and the runtime calls `init`, which gives
//      the first Model and one Command, LoadPreferences.
//   2. The runtime draws the Model with the view (src/view.ts).
//   3. Something happens, and is recorded as a Message. A click on the power
//      button is ClickedPower; the microphone opening is
//      SucceededOpenMicrophone; a reading is MeasuredInput; the saved
//      preferences arriving is CompletedLoadPreferences.
//   4. The runtime calls the handler `update` has for that Message. The
//      handler returns the next Model and, sometimes, Commands to run.
//   5. The runtime takes it from there. It asks `subscriptions` what the new
//      Model wants and starts or stops Streams to match, which is what opens
//      and closes the microphone. It starts the Commands, and it draws the
//      new Model.
//   6. Whatever those produce comes back as more Messages. Go to 3.
//
// So nothing in this file calls anything. `update` never opens a microphone,
// never writes to storage and never starts a timer. It returns a Model that
// says the tuner is on, or a Command that describes the write or the wait,
// and the runtime does the rest. That is what lets src/tuner.story.test.ts
// test the tuner's behaviour with no microphone, no browser storage, no
// clock and no page.
//
// WHY THERE IS NO VIEW HERE. A component is made in two steps.
// `Component.define` takes its name and its Schemas. The definition then
// offers two ways to finish: `make`, which takes `init`, `update` and a
// view, and `logic`, which takes everything but the view. This file uses
// `logic`, and imports nothing that draws. src/view.ts finishes the tuner
// for the browser with `Html.component(TunerLogic).make({ view })`. The
// split keeps the decisions apart from the markup, and a Story test runs
// the logic exactly as it is.
//
// WHERE THE TUNER SITS. It is a child of the root component (src/main.ts),
// which draws it on the tuner's page only. The root owns what belongs to the
// whole site: which page is showing, and what "Add to Home Screen" can
// offer. The tuner is told the second as a prop and asks for the browser's
// prompt with an event. A child that the parent's view stops drawing is
// unmounted: the runtime closes its Scope, which stops its Subscriptions
// and interrupts its Commands. So leaving the tuner's page closes the
// microphone, and no line of this file says so.
//
// The tuning list and the two menus are components too: `Select` and
// `Popover` from Effect UI's kit, which src/view.ts draws as children of
// the tuner. They are controlled, which means the state that matters is
// here: this Model says whether each is open, and the kit asks for a change
// with an event that arrives as one of the `Requested...` Messages below.
//
// Reading order: EFFECT-UI.md for the conventions, then src/entry.ts to see
// how the app is started, src/main.ts for the root, this file, and
// src/view.ts. src/microphone.ts, src/pitch.ts, src/preferences.ts and
// src/intonation.ts are the plain modules this file calls into. The design
// behind the tuner is docs/superpowers/specs/2026-11-24-tuner-design.md,
// and FINDINGS.md records the reasons and the gotchas.
//
// The imports, by origin. `effect` is the library Effect UI is part of.
// `effect/ui` is the framework's core: one namespace per concept (Command,
// Component, Subscription) and `UiSchema`, its tagged unions. Nothing here
// comes from `effect/ui/html`, the part that knows about HTML.
//
// The capitalised comments (CONSTANT, MODEL, MESSAGE, ...) are for finding
// your way round a file (EFFECT-UI.md, "File organisation"). A comment that
// starts "NOTE:" marks behaviour that would mislead a careful reader.
import { Duration, Effect, Option, Schema, Stream } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'

// What the "Add to Home Screen" control can offer: the union the tuner's one
// prop is made of (src/install.ts).
import { InstallOffer } from './install'
import {
  type Announcement,
  Announcer,
  SILENT_ANNOUNCER,
  intonationOf,
  stepAnnouncer,
  wholeCents,
} from './intonation'
import { Microphone, MicrophoneFailure } from './microphone'
import { Pitch, noteFromFrequency } from './pitch'
import {
  DEFAULT_PREFERENCES,
  Preferences,
  STORAGE_KEY,
  parseA4,
  preferencesFromJson,
  preferencesToJson,
} from './preferences'
import { reportMicrophoneProblem } from './sentry'

// CONSTANT

// The numbers that set how the tuner behaves. They are the values of the
// Stem Shovel tuner this app is a port of (the tuner design, "Update: the
// tuner's behaviour").

// One number is not here: how many cents from the note still counts as in
// tune. It is `IN_TUNE_CENTS` in src/intonation.ts, beside the one rule that
// reads it, which the view and `update` both call.

// A reading more than this many cents from where the needle is counts as a
// new note, and the needle jumps straight to it. See `moveNeedle`.
const NEEDLE_SNAP_CENTS = 30

// Otherwise the needle moves this fraction of the way towards each reading,
// which smooths out the small differences between one reading and the next.
const NEEDLE_SETTLE_RATIO = 0.35

// How many readings in a row may find no pitch before the display is
// cleared. At one reading every 50 ms that is about 0.6 seconds. Until then
// the display holds the last note. See `hearNothing`.
const QUIET_TICKS_HELD = 12

// How often the Subscription reads the microphone: twenty times a second.
// `Duration` is Effect's type for a span of time. It is used in place of a
// bare number so that the unit cannot be mistaken. Exported for the tests,
// which move a test clock on by exactly this much.
export const READING_INTERVAL = Duration.millis(50)

// How long a start may take before the page says what it is waiting for
// (the WaitBeforeSlowStartHint Command). The usual reason for a long start
// is the browser's permission prompt, which stays open until the person
// answers it. A start that needs no prompt takes a fraction of this (about
// a tenth of a second in headless Chrome), so it never shows the line, and
// someone looking at a prompt they have not noticed is not left wondering
// for long.
export const SLOW_START_DELAY = Duration.millis(1200)

// The key of the Subscription that holds the microphone. A Subscription is
// known to the runtime by its key (see SUBSCRIPTION below), and the tests
// ask by this name whether it is running.
export const MICROPHONE_SUBSCRIPTION = 'microphone'

// MODEL

// The Model is all of the tuner's state in one immutable value. In Effect UI
// it is declared as an Effect Schema, not as a TypeScript type. A Schema is
// a description of a shape that exists at runtime, and the TypeScript type
// is derived from it (the `typeof X.Type` lines below), so the compiler and
// the running app share one definition. The framework needs the runtime
// half: the build encodes each component's Model into the page it writes,
// the browser decodes it to take that page over (src/entry.ts), and the
// devtools show it. EFFECT-UI.md ("Project conventions") asks for a Schema
// for every Model, props, Message and event.

// The tuner's power state, and the tuner's state machine.
//
// `UiSchema.TaggedEnum` declares a tagged union in one object. Each key is
// the tag of a variant, and its value lists that variant's fields as
// Schemas. What comes back is three things in one:
//   - a Schema for the whole union, which can be a field of the Model;
//   - a constructor for each variant. `TunerState.Off()` gives
//     `{ _tag: 'Off' }`, and `TunerState.Failed({ failure })` gives
//     `{ _tag: 'Failed', failure }`;
//   - `TunerState.match(value, { Booting, Off, Starting, Listening, Failed })`,
//     which calls the handler for the variant the value is. Every variant
//     must have a handler, so adding a sixth state is a compile error at
//     every `match` until it is handled.
//
// The five states:
//   Booting    the page has been drawn but the tuner is not running yet. The
//              page is prerendered: the build draws it from the first
//              Model, and a browser shows that drawing before the script
//              has loaded. In that time the tuner is a picture of a tuner,
//              and a press on its button would be lost, so the view draws
//              the button disabled. Every visit starts here and leaves at
//              once (FINDINGS.md, "A prerendered page looks ready before it
//              is")
//   Off        the tuner is off and the microphone is closed
//   Starting   the On / Off button was pressed, and the permission prompt
//              or the start of the audio is pending. Carries which start
//              this is, and whether it has been going long enough to say so
//   Listening  the microphone is open and readings are arriving
//   Failed     the microphone could not be opened, or was lost; carries the
//              reason
//
// The transitions. `update` below makes every one of them, and nothing else
// can:
//   Booting      --CompletedLoadPreferences-->    Off
//   Off, Failed  --ClickedPower-->                Starting
//   Starting     --CompletedWaitBeforeSlowStartHint-->
//                                                 Starting (now slow)
//   Starting     --SucceededOpenMicrophone-->     Listening
//   Starting     --FailedOpenMicrophone-->        Failed
//   Listening    --MeasuredInput-->               Listening (new values)
//   Listening    --ClickedPower-->                Off
//   Listening    --LostMicrophone-->              Failed
//
// It is one union and not a set of booleans such as `isOn` and `isStarting`,
// so that a state which makes no sense (starting and failed at once) cannot
// be written at all (EFFECT-UI.md, "Code style").
export const TunerState = UiSchema.TaggedEnum({
  Booting: {},
  Off: {},
  Starting: {
    // Which start this is: 1 for the first start of the visit, 2 for the
    // next, taken from `startCount` in the Model. It is here so that a
    // timer can be matched to the start it was set for: see
    // WaitBeforeSlowStartHint.
    attempt: Schema.Number,
    // Whether this start has lasted longer than SLOW_START_DELAY. It begins
    // false, and the timer's report makes it true. The view then says that
    // the tuner is waiting for the microphone. The fact lives inside this
    // variant and not in a field of the Model, so that "slow" cannot be
    // true of a tuner that is not starting, and leaving `Starting` clears
    // it with no code to do so.
    isSlow: Schema.Boolean,
  },
  Listening: {
    // How loud the input is, from 0 to 1. The view draws it as the level bar.
    level: Schema.Number,
    // The latest pitch heard, if there is one. `Schema.Option(Pitch)` is the
    // Schema of an Effect `Option`: a value that is either
    // `Option.some(pitch)` or `Option.none()`, used in place of null. By
    // this project's convention the name of such a value starts with
    // `maybe`.
    maybeReading: Schema.Option(Pitch),
    // Where the needle is drawn, in cents from the nearest note. It is a
    // smoothed value, not the latest reading: see `moveNeedle`.
    needleCents: Schema.Number,
    // How many readings in a row have found no pitch. See `hearNothing`.
    quietTicks: Schema.Number,
    // What a screen reader is told, and what it is about to be told: the
    // note and whether it is flat, in tune or sharp. It is real state, not
    // something the view could work out, because it depends on the readings
    // before this one: a note is spoken only once it has held steady for a
    // third of a second. `update` steps it with every reading
    // (`shownAnnouncement` below), and the Schema and the rule are in
    // src/intonation.ts. It lives inside this variant so that a tuner which
    // is not listening has nothing to say, with no code to clear it.
    announcer: Announcer,
  },
  // `MicrophoneFailure` is itself a tagged union, declared in
  // src/microphone.ts: Refused, Unsupported, NotFound, Busy, Lost or
  // Unexpected.
  Failed: { failure: MicrophoneFailure },
})
// The same name is declared twice on purpose: above as a value (the Schema,
// with its constructors and `match`) and here as a type (the shape of one
// state). TypeScript keeps values and types apart, and the code pairs them
// like this everywhere.
export type TunerState = typeof TunerState.Type

// The type of the Listening variant alone, for the helpers that take one.
// `Extract` picks out of a union the members that fit a shape.
type Listening = Extract<TunerState, { _tag: 'Listening' }>

// The Model: these eight fields are all the state the tuner has.
//
// What is not here matters as much. The note's name, its octave, the cents
// label, "in tune" and the nearest string are not stored. The view works them
// out from these fields on every render (the tuner design, "Model"), so they
// can never disagree with them. The one exception is the `announcer` inside
// `Listening`, which holds a note and a state because it has to remember
// what the screen showed over the last few readings.
//
// Which page is showing and what can be offered for "Add to Home Screen"
// are not here either. They belong to the whole site, so the root component
// holds them (src/main.ts).
export const TunerModel = Schema.Struct({
  // The power state above.
  tuner: TunerState,
  // How many times the tuner has been started since it was mounted. Each
  // start takes the next number as its `attempt`. It cannot live in
  // `tuner`, because it has to outlast `Starting`: the point of it is to
  // tell one start from the one before.
  startCount: Schema.Number,
  // The id of the chosen tuning, such as 'standard' (src/tuning.ts).
  tuningId: Schema.String,
  // The frequency of the note A4 in Hz, which every other note is measured
  // from. 440 unless the person changes it.
  a4: Schema.Number,
  // The text in the A4 field, exactly as typed. It is kept apart from `a4`
  // because a half-typed or out-of-range value ("44", "500") has to stay on
  // screen without being applied. Effect UI has no two-way binding: the
  // view sets the field's value from this on every render, and typing sends
  // an UpdatedA4Input Message that changes it.
  a4Input: Schema.String,
  // Whether the tuning list, the settings menu and the note with the steps
  // for an iPhone are open. Each is drawn by a component of the kit, and
  // the kit's components are controlled: they are open when the Model says
  // so and for no other reason. What is selected in the list is `tuningId`
  // above. (The component keeps the rest to itself, such as which option
  // the arrow keys have reached.)
  isTuningOpen: Schema.Boolean,
  isSettingsOpen: Schema.Boolean,
  isInstallNoteOpen: Schema.Boolean,
})
export type TunerModel = typeof TunerModel.Type

// PROPS

// Props are what the parent decides and passes down, declared as a Schema
// like the Model. The tuner has one: what the "Add to Home Screen" control
// under it can do for this person (`InstallOffer` in src/install.ts, where
// each state is described). The root works that out, because the browser's
// install event can arrive while any page is showing.
//
// A handler in `update` reads the props as `$.props`, and the view as
// `h.props`. The tuner cannot change them. When the parent passes a
// different value, the runtime draws the tuner again, and `onPropsChange`
// at the foot of this file says whether `update` should hear of it.
export const TunerProps = Schema.Struct({ installOffer: InstallOffer })

// MESSAGE

// A Message is a fact: something that has happened, never an instruction.
// ClickedPower says the button was clicked. It is `update` that decides
// whether that turns the tuner on or off. Every change to the Model starts as
// one of these.
//
// The union is a `UiSchema.TaggedEnum` like `TunerState`: one object, one
// key per variant, the fields as Schemas, and a constructor for each
// (`TunerMessage.ClickedPower()`, `TunerMessage.UpdatedA4Input({ value })`).
// A constructor is always called through `TunerMessage.` and never pulled
// out on its own, so the call shows which union the name belongs to.
//
// The names follow Effect UI's convention (EFFECT-UI.md, "Messages"): a
// verb in the past tense comes first, and it says where the fact came from.
//   Clicked*, Updated*    the person did something in the view
//   Succeeded*, Failed*   the two outcomes of work that can go wrong
//   Completed*            the result of a Command that cannot fail
//   Requested*, Picked*   an event from a child component: the event's own
//                         verb, then this component's name for the child
//   Changed*              a prop changed
// The result of a Command is named after the Command: LoadPreferences ends
// in CompletedLoadPreferences.
//
// There is no "NoOp" Message. A Command with nothing to report sends none
// (see `SavePreferences` below), and an event the tuner does not care about
// is answered with `undefined` where it is mapped (src/view.ts), so every
// Message here is one that `update` does something with.
export const TunerMessage = UiSchema.TaggedEnum({
  // From the view: the power button was clicked.
  ClickedPower: {},
  // The next four come from the `microphone` Subscription (see
  // SUBSCRIPTION).
  // The microphone opened.
  SucceededOpenMicrophone: {},
  // The microphone could not be opened. `failure` says why.
  FailedOpenMicrophone: { failure: MicrophoneFailure },
  // The microphone was open and has gone away. It was unplugged, or the
  // permission was taken back.
  LostMicrophone: {},
  // Twenty times a second while listening: how loud the input is, and its
  // pitch if one was found.
  MeasuredInput: { level: Schema.Number, maybePitch: Schema.Option(Pitch) },
  // From the tuning list, the kit's `Select`. It does not open, close or
  // choose by itself. It emits an event that asks, the view maps the event
  // to one of these three (`onEmit` in `tuningPickerView`, src/view.ts),
  // and `update` answers by changing the Model.
  RequestedOpenTuningSelect: {},
  RequestedCloseTuningSelect: {},
  PickedTuningSelect: { tuningId: Schema.String },
  // The same from the kit's `Popover`, which is used twice: for the
  // settings menu, and for the note that tells an iPhone's owner how to put
  // the site on the home screen.
  RequestedOpenSettingsPopover: {},
  RequestedCloseSettingsPopover: {},
  RequestedOpenInstallNote: {},
  RequestedCloseInstallNote: {},
  // The parent's offer changed kind: `onPropsChange`, at the foot of this
  // file, sends it.
  ChangedInstallOffer: {},
  // From the view: the text in the A4 field changed.
  UpdatedA4Input: { value: Schema.String },
  // From the LoadPreferences Command, once, when the tuner is mounted: the
  // saved tuning and A4, or the defaults if nothing usable is saved.
  CompletedLoadPreferences: { preferences: Preferences },
  // From the WaitBeforeSlowStartHint Command: its 1.2 seconds are up.
  // `attempt` is the start the timer was set for, which may no longer be
  // the one in progress.
  CompletedWaitBeforeSlowStartHint: { attempt: Schema.Number },
  // From the view: the "Add to Home Screen" control was pressed, in the
  // state where pressing it shows the browser's prompt.
  ClickedAddToHomeScreen: {},
})
export type TunerMessage = typeof TunerMessage.Type

// EVENT

// An event is how a child speaks to its parent. A child cannot reach the
// parent's Model and does not know the parent's Messages. It emits one of
// its own events (`$.emit(...)` in `update`), and the parent, where it
// draws the child, says which of its Messages each event becomes (`onEmit`
// in src/main.ts). Events are declared as a tagged union, like Messages.
//
// The tuner has one: its control was pressed, and the browser's install
// prompt should be shown. The tuner asks and does not act, because the
// browser's event that carries the prompt is held where the root can reach
// it and the tuner cannot. `Requested` is the convention's verb for an
// event that asks the parent for something.
export const TunerEvents = UiSchema.TaggedEnum({
  RequestedInstallPrompt: {},
})

// COMMAND

// A Command is a side effect described as data. `update` is pure, so it
// cannot write to storage or call Sentry. It returns a Command instead, and
// the runtime runs it and sends the result back into `update` as a Message.
// In an Effect UI app, side effects live only in what the runtime runs: the
// Commands, the Subscriptions and the mounts. That rule is what keeps
// `update` testable: a test checks which Commands came back, and does not
// have to run them.
//
// There are two ways to define one, and which is used depends on what the
// body needs (EFFECT-UI.md, "Commands").
//
// `class X extends Command.Service<X>()(key, { args, success })` is for a
// body that reaches a service: storage, or Sentry. The class is itself an
// Effect service, one whose job is to run this Command. That splits a
// Command in two:
//   - the declaration, here: a key, which the devtools, the tests and the
//     crash reports show; `args`, the inputs that differ from one use to
//     the next, as Schemas; and `success`, the Schema of what the Command
//     reports, which for these is the tuner's Message union;
//   - the implementation: a Layer, made with `toLayer`. A Layer is Effect's
//     recipe for building a service. `toLayer` is given the body, a
//     function from the args to an Effect, or an Effect that builds that
//     function and may first ask for other services, which the body then
//     holds on to.
// `X.make(args)` builds the value that `update` returns. Making it runs
// nothing. The component then requires only the Command's service, never
// what the body uses, so a test swaps the whole body for another
// (`LoadPreferences.toLayer(...)`) and the tuner cannot tell.
//
// `Command.make(name, { args }, body)` is for a body that needs nothing but
// what the framework itself provides, such as the clock. It has no Layer.
// See `WaitBeforeSlowStartHint`.
//
// A Command must not take the tuner down. A Command that failed would fail
// the component: the runtime would close the tuner and put the crash panel
// in its place (src/crash.ts). So each body below ends by catching
// everything and turning it into a Message, or into nothing.

// Reads the saved tuning and A4. `init` returns it, so it runs once, when
// the tuner is mounted in the browser. It takes no arguments, so there is
// no `args`. It has one result Message, which carries the preferences, and
// the name starts with `Completed` because the Command cannot fail in any
// way the tuner would act on: with nothing saved, with something damaged
// saved, or with a store that fails, it answers with the defaults.
//
// An `Effect` is a description of a computation, which produces a value
// when it is run. Nothing below runs when this module is loaded, or when
// `LoadPreferences.make()` is called: the runtime runs the Effect.
//
// `Effect.gen(function* () { ... })` writes an Effect in the style of
// async/await. `yield*` runs another Effect and gives back its result.
//   - `yield* KeyValueStore.KeyValueStore` asks for a service. This is
//     Effect's dependency injection: the code says "whichever key-value
//     store has been provided" and does not name localStorage. It runs
//     once, when the Layer is built, and the function returned on the next
//     line is the body, which keeps the store.
//   - `store.get(key)` is an Effect that gives the stored string, or
//     undefined. `Option.fromNullishOr` turns that into an `Option`.
//   - `preferencesFromJson` (src/preferences.ts) checks what it is given and
//     falls back to the default for anything missing or damaged.
//
// `x.pipe(a, b)` passes `x` through `a`, then the result through `b`.
// `Effect.map` turns the Effect's value into the Message. `Effect.catchCause`
// recovers from anything that went wrong in the steps before it. A "cause"
// covers typed failures (the store's own error) and also defects (something
// threw), which `Effect.catch` would not see.
//
// Which store it is, is decided where the app is started. src/platform.ts
// holds the two choices: the browser's `localStorage`, which src/entry.ts
// provides, and a store in memory for the build and the tests. That file
// also says what happens when a browser blocks storage.
export class LoadPreferences extends Command.Service<LoadPreferences>()(
  'tuner/LoadPreferences',
  { success: TunerMessage },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore
      return () =>
        store.get(STORAGE_KEY).pipe(
          Effect.map(json =>
            TunerMessage.CompletedLoadPreferences({
              preferences: preferencesFromJson(Option.fromNullishOr(json)),
            }),
          ),
          Effect.catchCause(() =>
            Effect.succeed(
              TunerMessage.CompletedLoadPreferences({
                preferences: DEFAULT_PREFERENCES,
              }),
            ),
          ),
        )
    }),
  )
}

// Writes the chosen tuning and A4 to the store, so that the next visit
// starts with them. The args are the two values to save, which `update`
// takes from the Model.
//
// There is no `success` Schema, and that makes the Command silent: whatever
// its body returns, the runtime sends no Message when it ends, and `update`
// has no handler for it. The tuner would do nothing different either way. A
// write that fails (storage blocked or full) is dropped by
// `Effect.ignoreCause`, which discards the result and every kind of
// failure: the choice still holds for this visit. A failed save is not
// reported to Sentry, on purpose: blocked storage is the person's own
// choice, and the app cannot tell it from any other storage fault (the
// Sentry design, "Caught failures: the microphone").
export class SavePreferences extends Command.Service<SavePreferences>()(
  'tuner/SavePreferences',
  { args: { tuningId: Schema.String, a4: Schema.Number } },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore
      return preferences =>
        Effect.ignoreCause(
          store.set(STORAGE_KEY, preferencesToJson(preferences)),
        )
    }),
  )
}

// Sends a microphone fault to Sentry. It is a Command, and not a call made
// where the error is caught, so that the decision to report is `update`'s,
// shows in the devtools' record of Messages and is tested like any other
// Command (FINDINGS.md, "A caught failure is reported by a Command, not
// where it is caught").
//
// It is silent, like SavePreferences: the tuner would do nothing different
// if the report failed. `Effect.sync` wraps a synchronous function that has
// a side effect. Here `toLayer` is given the body itself, with no Effect
// round it, because the body asks for no service: it calls a plain
// function of src/sentry.ts. It is still a `Command.Service`, so that a
// test can put a body of its own in its place and see what would have been
// reported.
export class ReportProblem extends Command.Service<ReportProblem>()(
  'tuner/ReportProblem',
  { args: { name: Schema.String, detail: Schema.String } },
) {
  static readonly layer = this.toLayer(problem =>
    Effect.ignoreCause(Effect.sync(() => reportMicrophoneProblem(problem))),
  )
}

// Waits 1.2 seconds and says so. `update` returns it each time the tuner
// starts, and its report is how `update` learns that a start is taking a
// while: if the tuner is still starting when the report arrives, the view
// says it is waiting for the microphone.
//
// This is how time gets into an Effect UI app. `update` is pure, so it
// cannot look at a clock or set a timer. It describes the wait as a Command,
// the runtime does the waiting, and the passing of the time comes back as a
// Message like any other fact. `Effect.sleep` is Effect's delay: it holds up
// only this Command, and the tuner goes on handling Messages meanwhile. It
// reads Effect's clock and not the browser's timers, which is what lets a
// test move the time on by hand. It cannot fail, so there is nothing to
// catch.
//
// This is the other kind of Command: `Command.make`, a name, the args and
// the body, with no class and no Layer. The body needs only the clock,
// which the framework provides.
//
// The name follows a rule of EFFECT-UI.md ("Commands"): a Command is named
// for what its body does, which is to wait, and not for what `update` may do
// afterwards. Whether a hint follows is `update`'s decision. The result
// Message is named after the Command, with `Completed` in front.
//
// The timer is not cancelled when the tuner leaves `Starting`. Nothing
// needs it to be: `update` ignores a report that arrives when the tuner is
// no longer starting. (The runtime does interrupt it if the tuner is
// unmounted first, as it does every Command of a component that goes.)
// `attempt` is for the one case where ignoring is not enough. Switch the
// tuner on, off and on again within 1.2 seconds, and the first timer
// reports while the tuner is starting for the second time. The Command is
// given the number of the start it belongs to and hands it back in its
// Message, and `update` acts only on the report of the start in progress.
//
// The browser's Permissions API can say that the person has yet to be asked,
// but not in every browser in use: Firefox has answered a query about the
// microphone only since version 132. The clock works everywhere, and it
// also covers a start that is slow with no prompt open (FINDINGS.md, "The
// tuner says what it is waiting for, by the clock").
export const WaitBeforeSlowStartHint = Command.make(
  'WaitBeforeSlowStartHint',
  { args: { attempt: Schema.Number } },
  ({ attempt }) =>
    Effect.sleep(SLOW_START_DELAY).pipe(
      Effect.as(TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt })),
    ),
)

// DEFINITION

// The first of the two steps that make a component: its name and its four
// Schemas. Everything below that is typed against the tuner (`update`, the
// helpers cut from it, `init`, `subscriptions`) is written through this
// value, which is how a handler knows the type of `$.model` and which
// Commands it may run.
//
// There is no `elements` option, the one that would say which kind of
// drawing the component does. Left out, the definition is host-neutral:
// src/view.ts adds the HTML.
//
// NOTE: `restore: false` matters. By default the browser's Router saves a
// component's Model when the page it is on is left, and starts the
// component from that copy when Back, Forward or a reload returns to the
// page. A tuner restored as `Listening` would open the microphone with no
// press of On / Off. `false` saves nothing, so the tuner always starts
// from `init`. src/entry.ts switches the Router's saving off for the whole
// app as well, and this line holds for the tuner whatever is decided there.
const TunerDef = Component.define({
  name: 'Tuner',
  props: TunerProps,
  model: TunerModel,
  message: TunerMessage,
  events: TunerEvents,
  restore: false,
})

// UPDATE

// Everything from here down to `update` is a helper for it. All of them are
// pure: they take values and return new ones.

// The text shown in the A4 field for an applied value.
const a4ToInput = (a4: number): string => `${a4}`

// The Listening state as the tuner enters it: silent, nothing heard, the
// needle in the centre, and nothing said to a screen reader.
const freshListening = (): TunerState =>
  TunerState.Listening({
    level: 0,
    maybeReading: Option.none(),
    needleCents: 0,
    quietTicks: 0,
    announcer: SILENT_ANNOUNCER,
  })

// What the screen shows for a reading and a needle, as the announcer needs
// it: which note, and whether it is flat, in tune or sharp. None when there
// is no reading, because the screen is then blank.
//
// This derives exactly what the view derives (`toDisplay` in src/view.ts):
// the note from the reading's frequency and A4, and the state from the
// needle rounded to a whole cent, through the one rule in
// src/intonation.ts. So what is spoken is always something the screen
// showed. `Option.map` applies the function to the reading if there is one
// and passes None through.
const shownAnnouncement = (
  maybeReading: Option.Option<Pitch>,
  needleCents: number,
  a4: number,
): Option.Option<Announcement> =>
  Option.map(maybeReading, ({ frequency }) => ({
    midi: noteFromFrequency(frequency, a4).midi,
    intonation: intonationOf(wholeCents(needleCents)),
  }))

// Needle smoothing. `needleCents` is where the needle is now, and `cents` is
// where the newest reading puts it.
//   - More than NEEDLE_SNAP_CENTS apart: a new note has been played, so the
//     needle jumps straight to it.
//   - Otherwise it is the same note settling, and the needle moves
//     NEEDLE_SETTLE_RATIO (35%) of the remaining distance. Repeated twenty
//     times a second, that closes in on a held note quickly and damps the
//     small differences between readings.
const moveNeedle = (needleCents: number, cents: number): number =>
  Math.abs(cents - needleCents) > NEEDLE_SNAP_CENTS
    ? cents
    : needleCents + (cents - needleCents) * NEEDLE_SETTLE_RATIO

// A reading that found a pitch, while Listening. It returns the next
// Listening state: the new level and pitch, the needle moved towards the new
// reading, the count of quiet readings back at zero, and the announcer
// stepped with what the screen will now show.
//
// `noteFromFrequency(frequency, a4).cents` (src/pitch.ts) is how far the
// pitch is from the nearest note, from -50 to 50 cents, with A4 at the
// frequency the person chose. Only the needle is stored. The view works the
// note's name out again from `maybeReading`.
const hearPitch = (
  listening: Listening,
  a4: number,
  level: number,
  pitch: Pitch,
): TunerState => {
  const maybeReading = Option.some(pitch)
  const needleCents = moveNeedle(
    listening.needleCents,
    noteFromFrequency(pitch.frequency, a4).cents,
  )
  return TunerState.Listening({
    level,
    maybeReading,
    needleCents,
    quietTicks: 0,
    announcer: stepAnnouncer(
      listening.announcer,
      shownAnnouncement(maybeReading, needleCents, a4),
    ),
  })
}

// A reading that found no pitch, while Listening: silence, or sound with no
// clear note in it. The display does not go blank the moment a note fades.
// The last note and the needle are held until more than QUIET_TICKS_HELD
// readings in a row (about 0.6 seconds) have been quiet. Then the reading is
// cleared and the needle goes back to the centre. The level is updated
// either way, so the level bar keeps moving.
//
// The announcer follows the screen. While the note is held it is still what
// is shown, so the announcer is stepped with it and nothing new is said.
// When the screen clears, the announcer is stepped with nothing, which
// empties the live region: the next note is then spoken even if it is the
// one that was sounding before (`stepAnnouncer` in src/intonation.ts).
const hearNothing = (
  listening: Listening,
  a4: number,
  level: number,
): TunerState => {
  const quietTicks = listening.quietTicks + 1
  const isCleared = quietTicks > QUIET_TICKS_HELD
  const maybeReading = isCleared ? Option.none() : listening.maybeReading
  const needleCents = isCleared ? 0 : listening.needleCents
  return TunerState.Listening({
    level,
    maybeReading,
    needleCents,
    quietTicks,
    announcer: stepAnnouncer(
      listening.announcer,
      shownAnnouncement(maybeReading, needleCents, a4),
    ),
  })
}

// Starts the tuner. This is the one piece of code that does, and it has
// one user: the ClickedPower handler in `update` below, from Off, and from
// Failed to try again. Nothing else switches the tuner on. In particular a
// chosen tuning and a new A4 do not: the microphone opens when the person
// presses the On / Off button, and for no other reason.
//
// `TunerDef.update('ClickedPower', handler)` cuts one handler out of
// `update` and gives it a name. The definition types it: `$` is the same
// value a handler written inside the record gets, and the tag says which
// Message it answers, so the record below can call it as
// `startTuner($, message)`.
//
// `$` is what a handler works with. `$.model` is the Model as it is and
// `$.props` the props. `$.evolve({ ...fields })` describes the next Model:
// the fields named are replaced and the rest carried over. The Model is
// never mutated. `.run(command)` adds a Command for the runtime to run
// once the new Model is in place.
//
// The Model counts one more start, and the tuner moves to Starting with
// that count as its `attempt`. Nothing here opens the microphone. Starting
// is a state in which `subscriptions` below lists the microphone, so the
// runtime opens it, and that is the moment the browser may ask the person
// for permission.
//
// The one Command is the timer for this attempt (WaitBeforeSlowStartHint).
// `attempt` is worked out once and used three times, so the Model, the
// state and the Command cannot disagree about which start this is.
const startTuner = TunerDef.update('ClickedPower', $ => {
  const attempt = $.model.startCount + 1
  return $.evolve({
    startCount: attempt,
    tuner: TunerState.Starting({ attempt, isSlow: false }),
  }).run(WaitBeforeSlowStartHint.make({ attempt }))
})

// Moves the tuner to Failed, and decides whether the failure is reported.
//
// `TunerDef.update(handler)` with no tag makes a handler that fits any
// Message, which this one must: two Messages lead here, a microphone that
// could not be opened and one that was lost. It is a function of the
// failure that returns such a handler, hence the two calls where it is
// used: `failWith(failure)($, message)`.
//
// NOTE: a refusal, an unsupported browser, a missing or busy microphone and
// one that was unplugged are the person's own situation, with a sentence
// that says what to do, and nothing for us to fix. They are not reported.
// Only the `Unexpected` kind means something is broken, and only it runs
// the Command.
const failWith = (failure: MicrophoneFailure) =>
  TunerDef.update($ => {
    const failed = $.evolve({ tuner: TunerState.Failed({ failure }) })
    return failure._tag === 'Unexpected'
      ? failed.run(
          ReportProblem.make({ name: failure.name, detail: failure.detail }),
        )
      : failed
  })

// `update` is the heart of the tuner: the one place that decides what each
// Message means. It is a record with one handler for each tag of the
// Message union. The runtime calls the handler named after the Message it
// has, one Message at a time, and takes back the next Model and any
// Commands. A handler is pure: the same inputs give the same result, and
// nothing else is touched.
//
// A handler receives `$` (see `startTuner` above) and the Message, so it
// can destructure the payload (`($, { level, maybePitch }) => ...`). It
// returns one of three things: `$.model`, which says the fact is noted and
// nothing changes; `$.evolve(...)`, a changed Model; or either of those
// with `.run(...)` or `.emit(...)` chained on.
//
// Every tag must have a handler, and a key that is not a tag is refused.
// Add a Message to the union and this stops compiling until it is handled
// here. EFFECT-UI.md asks for this form, and for a union's own `match`
// inside a handler wherever the answer depends on a state, never `switch`.
const update = TunerDef.update({
  // The power button. What a click means depends on the state the tuner is
  // in, so this is a `match` with a line for each of the five states. This
  // handler is the only way the tuner is switched on: no other Message
  // leads to `startTuner`.
  //
  // Note what is absent: nothing here opens or closes a microphone. Moving
  // to Starting is enough, because `subscriptions` lists the microphone in
  // that state and the runtime opens it. Moving to Off is what closes it.
  ClickedPower: ($, message) =>
    TunerState.match($.model.tuner, {
      // Not running yet. The view disables the button in this state, so no
      // click should arrive, and one that did changes nothing.
      Booting: () => $.model,
      Off: () => startTuner($, message),
      // Already starting, so a second click changes nothing, and no second
      // timer is set. The view also disables the button in this state.
      Starting: () => $.model,
      Listening: () => $.evolve({ tuner: TunerState.Off() }),
      // Try again after a failure.
      Failed: () => startTuner($, message),
    }),

  // The timer of one start has run out (WaitBeforeSlowStartHint). If that
  // start is still going, it is now a slow one, and the view says what the
  // tuner is waiting for.
  //
  // Most of the time it is not still going. The microphone opened, or
  // failed, long before the 1.2 seconds were up, and the report finds the
  // tuner in another state and changes nothing. That is what keeps the
  // line off the screen for a quick start. Only one state matters here, so
  // a test of the tag does in place of a `match`.
  //
  // NOTE: the comparison of `attempt` is for a second start soon after a
  // first. The first start's timer then reports during the second start,
  // and without the comparison it would mark the second one slow when it
  // had only just begun.
  CompletedWaitBeforeSlowStartHint: ($, { attempt }) =>
    $.model.tuner._tag === 'Starting' && $.model.tuner.attempt === attempt
      ? $.evolve({ tuner: TunerState.Starting({ attempt, isSlow: true }) })
      : $.model,

  // The Subscription says the microphone is open. A tuner that is
  // Starting, slow or not, moves on to a fresh Listening state. In every
  // other state the Message changes nothing.
  SucceededOpenMicrophone: $ =>
    $.model.tuner._tag === 'Starting'
      ? $.evolve({ tuner: freshListening() })
      : $.model,

  // The Subscription says the microphone could not be opened. While
  // Starting this is the expected way to fail: move to Failed, and report
  // it if it is a fault (`failWith`). The Subscription sends this Message
  // only as its first, before any reading, so Listening should not see it.
  // It is treated like Starting all the same: a tuner that believes it is
  // listening with no microphone would be worse. While Off or already
  // Failed the Message is ignored.
  FailedOpenMicrophone: ($, message) =>
    TunerState.match($.model.tuner, {
      Booting: () => $.model,
      Off: () => $.model,
      Starting: () => failWith(message.failure)($, message),
      Listening: () => failWith(message.failure)($, message),
      Failed: () => $.model,
    }),

  // The microphone went away while the tuner was listening. Without this
  // the tuner would stay switched on and hear nothing. It moves to Failed
  // with the reason, and Failed is a state in which `subscriptions` does
  // not list the microphone, so the runtime closes what is left of it. In
  // any other state there is nothing to lose, and the Message changes
  // nothing.
  LostMicrophone: ($, message) =>
    $.model.tuner._tag === 'Listening'
      ? failWith(MicrophoneFailure.Lost())($, message)
      : $.model,

  // A reading from the Subscription. It matters only while Listening,
  // where `Option.match` sends it one of two ways: no pitch was found, or
  // one was. In every other state the Model is returned as it was.
  // `$.model.a4` is passed in because the same frequency is a different
  // number of cents from the note when A4 is moved, and may be a different
  // note, which is what the announcer is told.
  //
  // The local `tuner` is there for TypeScript. Once the tag has been
  // tested on a constant, the compiler knows inside the branch that it is
  // the Listening variant, and the helpers take exactly that.
  MeasuredInput: ($, { level, maybePitch }) => {
    const tuner = $.model.tuner
    return tuner._tag === 'Listening'
      ? $.evolve({
          tuner: Option.match(maybePitch, {
            onNone: () => hearNothing(tuner, $.model.a4, level),
            onSome: pitch => hearPitch(tuner, $.model.a4, level, pitch),
          }),
        })
      : $.model
  },

  // The picker and the menus: preferences only. None of the handlers from
  // here to `UpdatedA4Input` reads or changes `tuner`, so there is no state
  // of the tuner they could treat differently. They work the same while it
  // is off, starting, listening or stopped by a failure, and none of them
  // starts it.
  //
  // The tuning list asks to open and to close. The Model is where "open"
  // is kept, so the answer is to set the flag, and the next render passes
  // it back to the `Select` as its `open` prop (src/view.ts).
  RequestedOpenTuningSelect: $ => $.evolve({ isTuningOpen: true }),
  RequestedCloseTuningSelect: $ => $.evolve({ isTuningOpen: false }),
  // The person picked a tuning. The Select does not remember what is
  // selected. This component does, in `tuningId`, and saves it. A choice
  // also closes the list: nothing else would, since the Select only asks.
  //
  // That is all a choice does. A choice does not switch the tuner on
  // (Kevin, 2026-11-28, version 0.11.0). In 0.9.0 and 0.10.0 it did, from
  // Off and from Failed. That was undone. Choosing from a list is a
  // preference, like the reference pitch, and it should not open a
  // microphone or bring up the browser's permission prompt. It also set a
  // trap: someone who chose a tuning and then pressed On / Off, meaning to
  // switch on, switched off (FINDINGS.md, "A chosen tuning changes only
  // the tuning").
  //
  // `$.model.a4` is the Model as it was when the Message arrived, which is
  // the A4 to save beside the new tuning: `evolve` describes the next
  // Model and does not change `$.model`.
  PickedTuningSelect: ($, { tuningId }) =>
    $.evolve({ tuningId, isTuningOpen: false }).run(
      SavePreferences.make({ tuningId, a4: $.model.a4 }),
    ),

  // The settings menu asks to open and to close, in the same way.
  RequestedOpenSettingsPopover: $ => $.evolve({ isSettingsOpen: true }),
  // Closing puts the applied A4 back in the field, which discards anything
  // typed that was not valid (the tuner design, "Controls").
  RequestedCloseSettingsPopover: $ =>
    $.evolve({ isSettingsOpen: false, a4Input: a4ToInput($.model.a4) }),

  // The text in the A4 field changed.
  //   1. The text is stored as typed (`typed`), valid or not, so that the
  //      field shows what the person wrote.
  //   2. `parseA4` (src/preferences.ts) gives `Option.some(number)` for a
  //      number from 400 to 480, and `Option.none()` for anything else.
  //      `Option.filter` then drops a value equal to the A4 already applied,
  //      so nothing is saved when nothing changed.
  //   3. `Option.match` handles the two cases: nothing to apply, or a new A4
  //      to store and to save. `typed` is a step that has not been returned
  //      yet, so more can be chained on it: a second `evolve` for `a4`,
  //      then the Command.
  // A valid A4 is applied and saved the same way in every state of the
  // tuner, and it never starts the tuner. The reference pitch is a
  // preference, like the tuning. For A4 there is a second reason: it is
  // typed a digit at a time and every value in range applies as it is
  // typed, so no one Message is "the choice", and a start can bring up the
  // browser's microphone prompt, which would open over a half-typed number.
  // The stories under "the settings menu while the tuner is ..." hold this
  // in every state.
  UpdatedA4Input: ($, { value }) => {
    const typed = $.evolve({ a4Input: value })
    return Option.match(
      Option.filter(parseA4(value), a4 => a4 !== $.model.a4),
      {
        onNone: () => typed,
        onSome: a4 =>
          typed
            .evolve({ a4 })
            .run(SavePreferences.make({ tuningId: $.model.tuningId, a4 })),
      },
    )
  },

  // The saved preferences have been read (see `init`). They replace the
  // defaults the Model started with. `a4Input`, the text in the A4 field,
  // is set from the same number so that the field and the value agree.
  // With nothing saved the Command answers with the defaults, and this
  // writes the same values again.
  //
  // This Message is also how the tuner learns that it is running. A
  // Command runs in the browser only, never in the build that draws the
  // page, so its result cannot arrive before the page works. The tuner
  // leaves `Booting` for `Off` here, and the On / Off button comes alive.
  // Any other state is left as it is.
  //
  // A field given to `evolve` may be a function of the old value in place
  // of a new value, which is how `tuner` is written.
  CompletedLoadPreferences: ($, { preferences }) =>
    $.evolve({
      tuner: tuner => (tuner._tag === 'Booting' ? TunerState.Off() : tuner),
      tuningId: preferences.tuningId,
      a4: preferences.a4,
      a4Input: a4ToInput(preferences.a4),
    }),

  // ADD TO HOME SCREEN. The handlers below are the tuner's part of the
  // control under it. The root has the rest (src/main.ts).

  // The note with the steps for an iPhone asks to open and to close.
  RequestedOpenInstallNote: $ => $.evolve({ isInstallNoteOpen: true }),
  RequestedCloseInstallNote: $ => $.evolve({ isInstallNoteOpen: false }),
  // The note belongs to one kind of offer, "the steps". When the offer
  // becomes another kind, the control that opens and closes the note is no
  // longer drawn, so the note is closed here: nothing else could close it.
  // On a real iPhone this never happens: the browser fires neither install
  // event there, and the device is looked at once. It is here so that the
  // Model is right by construction and not by what browsers happen to do.
  ChangedInstallOffer: $ => $.evolve({ isInstallNoteOpen: false }),

  // The control was pressed while the browser has a prompt to show. The
  // tuner cannot show it: the browser's event is held where only the root
  // can reach it. So the handler emits the tuner's one event, and the root
  // decides what follows. `$.emit` changes nothing in this Model.
  //
  // The view sends this Message only while the offer is `Promptable`, and
  // the check is made again here, on the props as they are now.
  ClickedAddToHomeScreen: $ =>
    $.props.installOffer._tag === 'Promptable'
      ? $.emit(TunerEvents.RequestedInstallPrompt())
      : $.model,
})

// SUBSCRIPTION

// A Subscription is ongoing work that produces Messages, and that runs only
// while the Model says it should. A Command does one thing and ends with at
// most one Message. A Subscription is a `Stream`, Effect's type for a
// sequence of values over time, and every element the Stream emits is sent
// to `update` as a Message.
//
// It is declared and never started by hand. `subscriptions`, in the logic
// below, is a function of the Model that returns the list of Subscriptions
// wanted, each with a key. The runtime calls it when the tuner is mounted
// and after every `update`, and compares the list with the one before by
// key. A key that has appeared has its Stream started. A key that has gone
// has its Stream stopped and the Scope it ran in closed. A key in both
// lists is left alone, which matters here: twenty Models a second go by
// while listening, and the Stream must not be restarted by its own
// readings.
//
// That is also how the microphone is held. A Scope is Effect's record of
// what has to be cleaned up: work that opens something registers how to
// close it, and closing the Scope runs every such step. `Microphone.open`
// (src/microphone.ts) is that kind of work. So the open microphone belongs
// to the Stream's Scope, and it is closed when the key leaves the list
// (the tuner is switched off, or fails), and when the tuner is unmounted
// or fails as a component, because the runtime then closes everything the
// component had. The tuner design lists "a microphone that stays open
// while the tuner reads as off" as something that must not happen. This is
// what rules it out: the only thing that opens the microphone is the Model
// saying Starting or Listening, and the Model saying anything else closes
// it (EFFECT-UI.md, "Subscriptions, and things that must be closed").

// The microphone and its readings, as one Stream.
//
// The Stream needs the open microphone before it can read, so it is built
// in two steps. The Effect asks for the `Microphone` service, opens it, and
// returns the Stream that reads from it. `Stream.unwrap` turns "an Effect
// that gives a Stream" into a Stream, and runs that Effect in the Stream's
// own Scope, which is what ties the microphone's lifetime to the
// Subscription's. Nothing runs here: the microphone is opened when the
// runtime starts the Subscription, and that is the moment the browser asks
// the person for permission.
//
// What the Stream emits:
//   - first, `SucceededOpenMicrophone`. `Stream.succeed` is a Stream of one
//     value;
//   - then a reading on every tick. `Stream.tick` emits once straight away
//     and then once per interval, so the first reading is immediate.
//     `Stream.map` turns each tick into a Message: before reading, it asks
//     whether the microphone is still there (`hasEnded` in
//     src/microphone.ts), and if it is not, the Message says so and no
//     reading is taken. Otherwise `open.read()` gives `{ level,
//     maybePitch }`, exactly the payload of MeasuredInput. Pitch detection,
//     the expensive part, therefore runs here in the Stream and not in
//     `update`.
// `Stream.concat` puts the second after the first.
//
// A failure to open is an element too. A Subscription's Stream is not
// allowed to fail: its type has no failure in it, and a Stream that broke
// anyway would fail the whole tuner. `Effect.catchTag` handles the one
// typed failure `open` has, picked out by its `_tag`, and answers with a
// Stream of one Message, `FailedOpenMicrophone`. `update` then moves the
// tuner to Failed, the key leaves the list, and the runtime closes the
// Stream.
//
// The type arguments on `Stream.succeed<TunerMessage>` and the return type
// on the mapping function are there so that every branch is typed as the
// whole union and not as its one variant.
const microphoneEvents = Stream.unwrap(
  Effect.gen(function* () {
    const microphone = yield* Microphone
    const open = yield* microphone.open
    return Stream.concat(
      Stream.succeed<TunerMessage>(TunerMessage.SucceededOpenMicrophone()),
      Stream.tick(READING_INTERVAL).pipe(
        Stream.map((): TunerMessage =>
          open.hasEnded()
            ? TunerMessage.LostMicrophone()
            : TunerMessage.MeasuredInput(open.read()),
        ),
      ),
    )
  }).pipe(
    Effect.catchTag('MicrophoneError', ({ failure }) =>
      Effect.succeed(
        Stream.succeed<TunerMessage>(
          TunerMessage.FailedOpenMicrophone({ failure }),
        ),
      ),
    ),
  ),
)

// Does the Model want the microphone? In Starting, which is what opens it,
// and in Listening, which keeps it open, and not in Booting, Off or Failed.
// This one line is the whole rule for the microphone's lifetime. Exported
// for the tests, which check it over every order of Messages they can
// build (`Story.explore` in src/tuner.story.test.ts).
export const wantsMicrophone = (model: TunerModel): boolean =>
  model.tuner._tag === 'Starting' || model.tuner._tag === 'Listening'

// LOGIC

// The second step: the definition is finished as a logic, a component with
// everything but a view. src/view.ts gives it one.
export const TunerLogic = TunerDef.logic({
  // `init` builds the first Model. `$.set(model)` is the step that says
  // "this is the Model", and `.run` adds the one Command to start with.
  //
  // The first Model is the same for everyone: the tuner not yet running,
  // no start counted, the default tuning and A4, everything closed. It has
  // to be. The page is drawn twice: once in the build, which writes it into
  // an HTML file (src/entry.server.ts), and once in the browser, which
  // takes that HTML over. The build has no visitor and no localStorage, so
  // nothing a visitor saved can be in the first Model. For the same reason
  // the tuner starts as `Booting` and not `Off`: in the build's drawing
  // nothing works yet.
  //
  // What a returning visitor saved is read straight afterwards, by the
  // Command. No Command runs in the build. In the browser the runtime runs
  // `init`'s Commands once the tuner is on the page, and LoadPreferences
  // answers with a Message that `update` applies (FINDINGS.md, "A
  // prerendered page cannot start from what the browser has saved").
  init: $ =>
    $.set({
      tuner: TunerState.Booting(),
      startCount: 0,
      tuningId: DEFAULT_PREFERENCES.tuningId,
      a4: DEFAULT_PREFERENCES.a4,
      a4Input: a4ToInput(DEFAULT_PREFERENCES.a4),
      isTuningOpen: false,
      isSettingsOpen: false,
      isInstallNoteOpen: false,
    }).run(LoadPreferences.make()),
  // Props are the parent's, and `update` only hears Messages. This is the
  // bridge: the runtime calls it with the new props and the ones before,
  // and what it returns is sent to `update` before the next render.
  // `undefined` sends nothing. Only a change of kind matters to the tuner,
  // so the tags are compared and nothing else.
  onPropsChange: (props, previous) =>
    props.installOffer._tag === previous.installOffer._tag
      ? undefined
      : TunerMessage.ChangedInstallOffer(),
  update,
  // The list of Subscriptions the Model wants (see SUBSCRIPTION above).
  // `false` in the list is skipped, so `condition && subscription` is how
  // an entry is made to depend on the Model. `Subscription.make(key,
  // stream)` pairs the Stream with the key the runtime knows it by.
  subscriptions: ({ model }) => [
    wantsMicrophone(model) &&
      Subscription.make(MICROPHONE_SUBSCRIPTION, microphoneEvents),
  ],
})
