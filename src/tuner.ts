// tuner.ts: the tuner's state and decisions, with no view. (Effect UI spike.)
//
// This is the tuner half of the Foldkit `src/main.ts`: the Model, the
// Messages, the Commands, `update`, and the Subscription that holds the
// microphone. It is a `Component.define(...).logic(...)`: a component without
// a view, which imports no host. `src/view.ts` finishes it for the browser
// with `Html.component(TunerLogic).make({ view })`, and `src/tuner.story.test.ts`
// tests it as it is.
//
// What moved out, compared with Foldkit:
//   - The route and the install offer live in the root component
//     (`src/main.ts`). The tuner is its child on the tuner's page, so leaving
//     the page unmounts it, which closes its Scope and with it the
//     microphone. There is no "leaving the tuner switches it off" rule to
//     write.
//   - The picker's and the menus' own state. `effect/ui/kit`'s `Select` and
//     `Popover` are controlled: this Model holds `open` as a boolean and the
//     kit asks for changes with events.
import { Duration, Effect, Option, Schema, Stream } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'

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

// CONSTANTS

const NEEDLE_SNAP_CENTS = 30
const NEEDLE_SETTLE_RATIO = 0.35
const QUIET_TICKS_HELD = 12
export const READING_INTERVAL = Duration.millis(50)
export const SLOW_START_DELAY = Duration.millis(1200)

// The key of the Subscription that holds the microphone. Tests read it.
export const MICROPHONE_SUBSCRIPTION = 'microphone'

// MODEL

export const TunerState = UiSchema.TaggedEnum({
  Booting: {},
  Off: {},
  Starting: {
    attempt: Schema.Number,
    isSlow: Schema.Boolean,
  },
  Listening: {
    level: Schema.Number,
    maybeReading: Schema.Option(Pitch),
    needleCents: Schema.Number,
    quietTicks: Schema.Number,
    announcer: Announcer,
  },
  Failed: { failure: MicrophoneFailure },
})
export type TunerState = typeof TunerState.Type
type Listening = Extract<TunerState, { _tag: 'Listening' }>

export const TunerModel = Schema.Struct({
  tuner: TunerState,
  startCount: Schema.Number,
  tuningId: Schema.String,
  a4: Schema.Number,
  a4Input: Schema.String,
  isTuningOpen: Schema.Boolean,
  isSettingsOpen: Schema.Boolean,
  isInstallNoteOpen: Schema.Boolean,
})
export type TunerModel = typeof TunerModel.Type

// What the parent decides: what can be offered for "Add to Home Screen".
export const TunerProps = Schema.Struct({ installOffer: InstallOffer })

// MESSAGE

export const TunerMessage = UiSchema.TaggedEnum({
  ClickedPower: {},
  SucceededOpenMicrophone: {},
  FailedOpenMicrophone: { failure: MicrophoneFailure },
  LostMicrophone: {},
  MeasuredInput: { level: Schema.Number, maybePitch: Schema.Option(Pitch) },
  // The kit's `Select` asks; the Model answers.
  RequestedOpenTuningSelect: {},
  RequestedCloseTuningSelect: {},
  PickedTuningSelect: { tuningId: Schema.String },
  // The kit's `Popover`, for the settings menu and the install note.
  RequestedOpenSettingsPopover: {},
  RequestedCloseSettingsPopover: {},
  RequestedOpenInstallNote: {},
  RequestedCloseInstallNote: {},
  // The parent's offer changed kind: `onPropsChange`, at the foot of this
  // file, sends it.
  ChangedInstallOffer: {},
  UpdatedA4Input: { value: Schema.String },
  CompletedLoadPreferences: { preferences: Preferences },
  CompletedWaitBeforeSlowStartHint: { attempt: Schema.Number },
  ClickedAddToHomeScreen: {},
})
export type TunerMessage = typeof TunerMessage.Type

// What the tuner tells its parent.
export const TunerEvents = UiSchema.TaggedEnum({
  RequestedInstallPrompt: {},
})

// COMMAND

// Reads the saved preferences. Any failure (storage blocked, bad JSON) gives
// the defaults, as before.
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

// Saves them. With no `success` Schema the Command is silent: Foldkit's
// `SucceededSavePreferences` and `FailedSavePreferences` have no counterpart.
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

// Reports an unexpected microphone failure to Sentry. Silent.
export class ReportProblem extends Command.Service<ReportProblem>()(
  'tuner/ReportProblem',
  { args: { name: Schema.String, detail: Schema.String } },
) {
  static readonly layer = this.toLayer(problem =>
    Effect.ignoreCause(Effect.sync(() => reportMicrophoneProblem(problem))),
  )
}

// One sleep, then a Message that carries the attempt it belongs to.
export const WaitBeforeSlowStartHint = Command.make(
  'WaitBeforeSlowStartHint',
  { args: { attempt: Schema.Number } },
  ({ attempt }) =>
    Effect.sleep(SLOW_START_DELAY).pipe(
      Effect.as(TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt })),
    ),
)

// DEFINITION

// No `elements`: the logic is host-neutral. `restore: false` matters: by
// default the Router saves an instance's Model when its history entry is left
// and starts the instance from it on Back. A restored `Listening` would open
// the microphone with no press of On / Off.
const TunerDef = Component.define({
  name: 'Tuner',
  props: TunerProps,
  model: TunerModel,
  message: TunerMessage,
  events: TunerEvents,
  restore: false,
})

// UPDATE

const a4ToInput = (a4: number): string => `${a4}`

const freshListening = (): TunerState =>
  TunerState.Listening({
    level: 0,
    maybeReading: Option.none(),
    needleCents: 0,
    quietTicks: 0,
    announcer: SILENT_ANNOUNCER,
  })

const shownAnnouncement = (
  maybeReading: Option.Option<Pitch>,
  needleCents: number,
  a4: number,
): Option.Option<Announcement> =>
  Option.map(maybeReading, ({ frequency }) => ({
    midi: noteFromFrequency(frequency, a4).midi,
    intonation: intonationOf(wholeCents(needleCents)),
  }))

const moveNeedle = (needleCents: number, cents: number): number =>
  Math.abs(cents - needleCents) > NEEDLE_SNAP_CENTS
    ? cents
    : needleCents + (cents - needleCents) * NEEDLE_SETTLE_RATIO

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

// The one place the tuner starts, called only by `ClickedPower`.
const startTuner = TunerDef.update('ClickedPower', $ => {
  const attempt = $.model.startCount + 1
  return $.evolve({
    startCount: attempt,
    tuner: TunerState.Starting({ attempt, isSlow: false }),
  }).run(WaitBeforeSlowStartHint.make({ attempt }))
})

// A failure is shown, and reported only if it is one nobody chose.
const failWith = (failure: MicrophoneFailure) =>
  TunerDef.update($ => {
    const failed = $.evolve({ tuner: TunerState.Failed({ failure }) })
    return failure._tag === 'Unexpected'
      ? failed.run(
          ReportProblem.make({ name: failure.name, detail: failure.detail }),
        )
      : failed
  })

const update = TunerDef.update({
  ClickedPower: ($, message) =>
    TunerState.match($.model.tuner, {
      Booting: () => $.model,
      Off: () => startTuner($, message),
      Starting: () => $.model,
      Listening: () => $.evolve({ tuner: TunerState.Off() }),
      Failed: () => startTuner($, message),
    }),

  CompletedWaitBeforeSlowStartHint: ($, { attempt }) =>
    $.model.tuner._tag === 'Starting' && $.model.tuner.attempt === attempt
      ? $.evolve({ tuner: TunerState.Starting({ attempt, isSlow: true }) })
      : $.model,

  SucceededOpenMicrophone: $ =>
    $.model.tuner._tag === 'Starting'
      ? $.evolve({ tuner: freshListening() })
      : $.model,

  FailedOpenMicrophone: ($, message) =>
    TunerState.match($.model.tuner, {
      Booting: () => $.model,
      Off: () => $.model,
      Starting: () => failWith(message.failure)($, message),
      Listening: () => failWith(message.failure)($, message),
      Failed: () => $.model,
    }),

  LostMicrophone: ($, message) =>
    $.model.tuner._tag === 'Listening'
      ? failWith(MicrophoneFailure.Lost())($, message)
      : $.model,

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

  // The picker and the menus: preferences only. None of these reads or
  // changes `tuner`.
  RequestedOpenTuningSelect: $ => $.evolve({ isTuningOpen: true }),
  RequestedCloseTuningSelect: $ => $.evolve({ isTuningOpen: false }),
  PickedTuningSelect: ($, { tuningId }) =>
    $.evolve({ tuningId, isTuningOpen: false }).run(
      SavePreferences.make({ tuningId, a4: $.model.a4 }),
    ),

  RequestedOpenSettingsPopover: $ => $.evolve({ isSettingsOpen: true }),
  // Closing puts the field back to the pitch in use.
  RequestedCloseSettingsPopover: $ =>
    $.evolve({ isSettingsOpen: false, a4Input: a4ToInput($.model.a4) }),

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

  CompletedLoadPreferences: ($, { preferences }) =>
    $.evolve({
      tuner: tuner => (tuner._tag === 'Booting' ? TunerState.Off() : tuner),
      tuningId: preferences.tuningId,
      a4: preferences.a4,
      a4Input: a4ToInput(preferences.a4),
    }),

  RequestedOpenInstallNote: $ => $.evolve({ isInstallNoteOpen: true }),
  RequestedCloseInstallNote: $ => $.evolve({ isInstallNoteOpen: false }),
  // The note belongs to one kind of offer, "the steps". When the offer
  // becomes another kind, the control that opens and closes the note is no
  // longer drawn, so the note is closed here: nothing else could close it.
  ChangedInstallOffer: $ => $.evolve({ isInstallNoteOpen: false }),

  // The prompt belongs to the root, which holds the browser's event.
  ClickedAddToHomeScreen: $ =>
    $.props.installOffer._tag === 'Promptable'
      ? $.emit(TunerEvents.RequestedInstallPrompt())
      : $.model,
})

// SUBSCRIPTION

// The microphone and its readings, as one Stream. `Microphone.open` is
// scoped: `Stream.unwrap` runs it in the Stream's Scope, which is the
// Subscription's, so the microphone closes when this Subscription's key
// leaves the list below, when the tuner unmounts, and when it fails. The
// Stream's first element says the microphone is open; then one reading every
// 50 ms, or `LostMicrophone` once the tracks have ended. A failure to open is
// an element too, never a Stream failure: a Subscription's Stream cannot
// fail.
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

// Does the Model want the microphone? The whole managed-resource rule.
export const wantsMicrophone = (model: TunerModel): boolean =>
  model.tuner._tag === 'Starting' || model.tuner._tag === 'Listening'

// LOGIC

export const TunerLogic = TunerDef.logic({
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
  subscriptions: ({ model }) => [
    wantsMicrophone(model) &&
      Subscription.make(MICROPHONE_SUBSCRIPTION, microphoneEvents),
  ],
})
