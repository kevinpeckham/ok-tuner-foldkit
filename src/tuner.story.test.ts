// STORY TESTS OF THE TUNER: its rules, one Message at a time
//
// The tuner's logic (`TunerLogic` in `src/tuner.ts`) is a Model and an
// `update`: a function from the Model and a Message to the next Model and
// the Commands to run. Nothing in it touches a browser, a microphone or a
// clock, so every rule the tuner has can be tested by sending Messages and
// reading the Model. That is a Story.
//
// This file holds the rules: what On / Off does in each state, what a late
// timer may not do, how the needle is smoothed, when a note is spoken, that
// only On / Off ever starts the tuner. `src/tuner.scene.test.ts` shows what
// a person sees for each state, and `src/tuner.play.test.ts` runs the tuner
// with its Commands and its microphone for real, over stand-ins.
//
// HOW A STORY READS
//
//   from(offModel).send(TunerMessage.ClickedPower()).expectExact(...)
//
// A Story is a cursor: `send` hands a Message to `update` and returns the
// Story, and `s.model` is the Model as it now stands. A step that is not
// satisfied throws, which fails the Vitest test round it.
//
//   send(message)           One Message through `update`.
//   expectExact(command)    The Commands the last step returned are exactly
//                           these. `expectNone()` says there were none.
//   resolve(Command, msg)   Says how a pending Command ended: `msg` is the
//                           Message it reports, sent through `update`.
//   keepPending(Command)    Sets a pending Command aside, unanswered.
//   subscriptions           The keys of the Subscriptions the Model asks
//                           for. The microphone is one.
//   subscription(key, msg)  Delivers a Message as that Subscription would.
//   emitted(event)          The last step told the parent this.
//
// RULES A STORY ENFORCES (the ones these tests meet)
//
// 1. A Command is only data: its Effect never runs. It stays pending until
//    the test resolves it or sets it aside, and `send` throws while a
//    Command from an earlier step is still unsettled. So a test says what
//    happens to every Command, and cannot overlook one.
// 2. A silent Command (`SavePreferences`, `ReportProblem`) has no Message to
//    report with. It is still pending, and is resolved with
//    `Component.noop`.
// 3. The microphone is not a Command. It is a Subscription, listed exactly
//    while the Model wants the microphone, and the runtime opens and closes
//    the microphone as its key comes and goes. "The microphone is required"
//    is therefore a statement about `s.subscriptions`.
import { Array, Option } from 'effect'
import { Component } from 'effect/ui'
import { Story } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { InstallOffer } from './install'
import {
  ANNOUNCEMENT_HOLD_READINGS,
  SILENT_ANNOUNCER,
  announcementText,
} from './intonation'
import { MicrophoneFailure } from './microphone'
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
  wantsMicrophone,
} from './tuner'

const props = { installOffer: InstallOffer.Unavailable() }

// A Story from `init`, with `init`'s Command (the load) still pending.
const fresh = () => Story.start(TunerLogic, props)

// A Story that starts from a given Model: `given`, called first, replaces
// what `init` produced, its Command included.
const from = (model: TunerModel) => fresh().given(model)

const firstModel: TunerModel = fresh().model

const offModel: TunerModel = fresh().resolve(
  LoadPreferences,
  TunerMessage.CompletedLoadPreferences({ preferences: DEFAULT_PREFERENCES }),
).model

const withTuner = (tuner: TunerState): TunerModel => ({ ...offModel, tuner })

type ListeningFields = Partial<
  Omit<Extract<TunerState, { _tag: 'Listening' }>, '_tag'>
>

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

const startingModel: TunerModel = from(offModel)
  .send(TunerMessage.ClickedPower())
  .keepPending(WaitBeforeSlowStartHint).model

const slowStartingModel: TunerModel = {
  ...startingModel,
  tuner: TunerState.Starting({ attempt: 1, isSlow: true }),
}

const timerReported = (attempt: number) =>
  TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt })

const unexpected = (detail: string): MicrophoneFailure =>
  MicrophoneFailure.Unexpected({ name: 'AbortError', detail })

const failedModel = withTuner(
  TunerState.Failed({ failure: unexpected('earlier') }),
)

const heard = (frequency: number, level = 0.5) =>
  TunerMessage.MeasuredInput({
    level,
    maybePitch: Option.some({ frequency, clarity: 0.95 }),
  })

const silence = TunerMessage.MeasuredInput({
  level: 0,
  maybePitch: Option.none(),
})

const needleOf = (next: TunerModel): number =>
  next.tuner._tag === 'Listening' ? next.tuner.needleCents : Number.NaN

const readingOf = (next: TunerModel): Option.Option<number> =>
  next.tuner._tag === 'Listening'
    ? Option.map(next.tuner.maybeReading, ({ frequency }) => frequency)
    : Option.none()

const NOTHING_SPOKEN = ''

const spokenOf = (next: TunerModel): string =>
  next.tuner._tag === 'Listening'
    ? Option.match(next.tuner.announcer.maybeSpoken, {
        onNone: () => NOTHING_SPOKEN,
        onSome: announcementText,
      })
    : NOTHING_SPOKEN

const cleanListening = TunerState.Listening({
  level: 0,
  maybeReading: Option.none(),
  needleCents: 0,
  quietTicks: 0,
  announcer: SILENT_ANNOUNCER,
})

const everyState: ReadonlyArray<readonly [string, TunerModel]> = [
  ['booting', firstModel],
  ['off', offModel],
  ['failed', failedModel],
  ['starting', startingModel],
  ['starting slowly', slowStartingModel],
  ['listening', listening({ needleCents: 12 })],
]

describe('init', () => {
  test('it starts booting, on standard tuning, with A4 at 440', () => {
    expect(firstModel.tuner).toEqual(TunerState.Booting())
    expect(firstModel.startCount).toBe(0)
    expect(firstModel.tuningId).toBe('standard')
    expect(firstModel.a4).toBe(440)
    expect(firstModel.a4Input).toBe('440')
  })

  test('pressing power while booting does nothing', () => {
    const s = from(firstModel).send(TunerMessage.ClickedPower()).expectNone()
    expect(s.model).toEqual(firstModel)
  })

  test('it asks for the saved preferences, and nothing else', () => {
    fresh().expectExact(LoadPreferences.make())
  })

  test('nothing is open at the start', () => {
    expect(firstModel.isTuningOpen).toBe(false)
    expect(firstModel.isSettingsOpen).toBe(false)
    expect(firstModel.isInstallNoteOpen).toBe(false)
  })
})

describe('saved preferences', () => {
  const loaded = TunerMessage.CompletedLoadPreferences({
    preferences: { tuningId: 'bass', a4: 442 },
  })

  test('the saved tuning and A4 replace the defaults', () => {
    const s = fresh().resolve(LoadPreferences, loaded).expectNone()
    expect(s.model.tuningId).toBe('bass')
    expect(s.model.a4).toBe(442)
    expect(s.model.a4Input).toBe('442')
    expect(s.model.tuner).toEqual(TunerState.Off())
  })

  test('the tuner is ready once the preferences have been read', () => {
    const s = fresh().resolve(LoadPreferences, loaded)
    expect(s.model.tuner).toEqual(TunerState.Off())
    s.send(TunerMessage.ClickedPower()).keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 1, isSlow: false }),
    )
  })

  test("with nothing saved, only the tuner's state changes", () => {
    const s = fresh()
      .resolve(
        LoadPreferences,
        TunerMessage.CompletedLoadPreferences({
          preferences: DEFAULT_PREFERENCES,
        }),
      )
      .expectNone()
    expect(s.model).toEqual({ ...firstModel, tuner: TunerState.Off() })
  })
})

describe('power', () => {
  test('pressing power when off starts the tuner', () => {
    const s = from(offModel)
      .send(TunerMessage.ClickedPower())
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
      .keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 1, isSlow: false }),
    )
    expect(s.model.startCount).toBe(1)
  })

  test('pressing power after a failure starts again', () => {
    const s = from(failedModel)
      .send(TunerMessage.ClickedPower())
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
      .keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 1, isSlow: false }),
    )
  })

  test('pressing power while listening turns the tuner off', () => {
    const s = from(listening({ needleCents: 12 }))
      .send(TunerMessage.ClickedPower())
      .expectNone()
    expect(s.model.tuner).toEqual(TunerState.Off())
  })

  test.each([
    ['starting', startingModel],
    ['starting slowly', slowStartingModel],
  ])('pressing power while %s changes nothing', (_name, start) => {
    const s = from(start).send(TunerMessage.ClickedPower()).expectNone()
    expect(s.model).toEqual(start)
  })
})

describe('waiting for the microphone', () => {
  test('a start that outlasts its timer is marked slow', () => {
    const s = from(startingModel).send(timerReported(1)).expectNone()
    expect(s.model).toEqual(slowStartingModel)
  })

  test('pressing power, then waiting, ends in a slow start', () => {
    const s = from(offModel)
      .send(TunerMessage.ClickedPower())
      .resolve(WaitBeforeSlowStartHint, timerReported(1))
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 1, isSlow: true }),
    )
  })

  test.each([
    ['booting', firstModel],
    ['off', offModel],
    ['listening', listening({ needleCents: 12, level: 0.3 })],
    ['failed', failedModel],
  ])('a timer that reports while %s changes nothing', (_name, start) => {
    const s = from(start).send(timerReported(1)).expectNone()
    expect(s.model).toEqual(start)
  })

  test('a timer from an earlier start is ignored by a later one', () => {
    const s = from(offModel)
      .send(TunerMessage.ClickedPower())
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
      .keepPending(WaitBeforeSlowStartHint)
      .send(TunerMessage.SucceededOpenMicrophone())
      .send(TunerMessage.ClickedPower())
      .send(TunerMessage.ClickedPower())
      .expectHas(WaitBeforeSlowStartHint.make({ attempt: 2 }))
      .keepPending(WaitBeforeSlowStartHint)
    expect(s.model.startCount).toBe(2)
    // The first timer fires late: it names attempt 1.
    s.resolve(WaitBeforeSlowStartHint.make({ attempt: 1 }), timerReported(1))
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 2, isSlow: false }),
    )
    s.resolve(WaitBeforeSlowStartHint.make({ attempt: 2 }), timerReported(2))
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 2, isSlow: true }),
    )
  })

  test('a retry after a fast failure is a new attempt', () => {
    const s = from(offModel)
      .send(TunerMessage.ClickedPower())
      .keepPending(WaitBeforeSlowStartHint)
      .send(
        TunerMessage.FailedOpenMicrophone({
          failure: MicrophoneFailure.Refused(),
        }),
      )
      .send(TunerMessage.ClickedPower())
      .expectHas(WaitBeforeSlowStartHint.make({ attempt: 2 }))
      .keepPending(WaitBeforeSlowStartHint)
      .resolve(WaitBeforeSlowStartHint.make({ attempt: 1 }), timerReported(1))
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 2, isSlow: false }),
    )
  })

  test('a slow start that is granted begins listening', () => {
    const s = from(slowStartingModel)
      .send(TunerMessage.SucceededOpenMicrophone())
      .expectNone()
    expect(s.model.tuner).toEqual(cleanListening)
  })

  test('a slow start that is refused fails with the reason', () => {
    const s = from(slowStartingModel)
      .send(
        TunerMessage.FailedOpenMicrophone({
          failure: MicrophoneFailure.Refused(),
        }),
      )
      .expectNone()
    expect(s.model.tuner).toEqual(
      TunerState.Failed({ failure: MicrophoneFailure.Refused() }),
    )
  })
})

describe('microphone', () => {
  test('opening while starting begins listening from a clean state', () => {
    const s = from(startingModel).send(TunerMessage.SucceededOpenMicrophone())
    expect(s.model.tuner).toEqual(cleanListening)
  })

  test.each([
    ['listening', listening({ needleCents: 12, level: 0.3 })],
    ['off', offModel],
    ['failed', failedModel],
  ])('opening while %s changes nothing', (_name, start) => {
    const s = from(start).send(TunerMessage.SucceededOpenMicrophone())
    expect(s.model).toEqual(start)
  })

  test.each([
    ['starting', startingModel],
    ['listening', listening({ needleCents: 12 })],
  ])(
    'an unexpected failure while %s shows its reason and is reported',
    (_name, start) => {
      const s = from(start)
        .send(
          TunerMessage.FailedOpenMicrophone({
            failure: unexpected('No microphone'),
          }),
        )
        .expectExact(
          ReportProblem.make({ name: 'AbortError', detail: 'No microphone' }),
        )
        .resolve(ReportProblem, Component.noop)
      expect(s.model.tuner).toEqual(
        TunerState.Failed({ failure: unexpected('No microphone') }),
      )
    },
  )

  test.each([
    ['refused', MicrophoneFailure.Refused()],
    ['unsupported', MicrophoneFailure.Unsupported()],
    ['not found', MicrophoneFailure.NotFound()],
    ['busy', MicrophoneFailure.Busy()],
  ])('a %s microphone is not reported', (_name, failure) => {
    const s = from(startingModel)
      .send(TunerMessage.FailedOpenMicrophone({ failure }))
      .expectNone()
    expect(s.model.tuner).toEqual(TunerState.Failed({ failure }))
  })

  test.each([
    ['off', offModel],
    ['failed', failedModel],
  ])(
    'a failure while %s changes nothing and reports nothing',
    (_name, start) => {
      const s = from(start)
        .send(
          TunerMessage.FailedOpenMicrophone({
            failure: unexpected('No microphone'),
          }),
        )
        .expectNone()
      expect(s.model).toEqual(start)
    },
  )

  test('losing the microphone while listening stops the tuner and says why', () => {
    const s = from(listening({ needleCents: 12 }))
      .send(TunerMessage.LostMicrophone())
      .expectNone()
    expect(s.model.tuner).toEqual(
      TunerState.Failed({ failure: MicrophoneFailure.Lost() }),
    )
    expect(s.subscriptions).toEqual([])
  })

  test.each([
    ['booting', firstModel],
    ['off', offModel],
    ['starting', startingModel],
    ['starting slowly', slowStartingModel],
    ['failed', failedModel],
  ])('a lost microphone while %s changes nothing', (_name, start) => {
    const s = from(start).send(TunerMessage.LostMicrophone()).expectNone()
    expect(s.model).toEqual(start)
  })

  test('a refusal shows its reason, and pressing power again retries cleanly', () => {
    const s = from(offModel)
      .send(TunerMessage.ClickedPower())
      .keepPending(WaitBeforeSlowStartHint)
      .send(
        TunerMessage.FailedOpenMicrophone({
          failure: MicrophoneFailure.Refused(),
        }),
      )
    expect(s.model.tuner).toEqual(
      TunerState.Failed({ failure: MicrophoneFailure.Refused() }),
    )
    s.send(TunerMessage.ClickedPower()).keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 2, isSlow: false }),
    )
    s.send(TunerMessage.SucceededOpenMicrophone())
    expect(s.model.tuner).toEqual(cleanListening)
  })
})

describe('readings', () => {
  test.each([
    ['off', offModel],
    ['starting', startingModel],
    ['starting slowly', slowStartingModel],
    ['failed', failedModel],
  ])('a reading that arrives while %s is ignored', (_name, start) => {
    expect(from(start).send(heard(440)).model).toEqual(start)
  })

  test('a reading with a pitch sets the level, keeps the reading and resets the quiet count', () => {
    const s = from(listening({ quietTicks: 7 })).send(heard(440, 0.42))
    expect(s.model.tuner).toEqual(
      TunerState.Listening({
        level: 0.42,
        maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
        needleCents: 0,
        quietTicks: 0,
        announcer: {
          maybeSpoken: Option.none(),
          maybeCandidate: Option.some({ midi: 69, intonation: 'InTune' }),
          heldReadings: 1,
        },
      }),
    )
  })

  test('the first reading of a nearby pitch settles 35% of the way', () => {
    const s = from(listening({ needleCents: 0 })).send(heard(446.4))
    expect(needleOf(s.model)).toBeCloseTo(8.75, 1)
  })

  test('a jump of more than 30 cents snaps', () => {
    const s = from(listening({ needleCents: -40 })).send(heard(446.4))
    expect(needleOf(s.model)).toBeCloseTo(25, 1)
  })

  test('a reading without a pitch sets the level and counts a quiet tick', () => {
    const s = from(
      listening({
        level: 0.5,
        maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
        needleCents: 8,
      }),
    ).send(silence)
    expect(s.model.tuner).toEqual(
      TunerState.Listening({
        level: 0,
        maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
        needleCents: 8,
        quietTicks: 1,
        announcer: {
          maybeSpoken: Option.none(),
          maybeCandidate: Option.some({ midi: 69, intonation: 'Sharp' }),
          heldReadings: 1,
        },
      }),
    )
  })

  test('twelve quiet ticks hold the note; the thirteenth clears it', () => {
    const s = from(
      listening({
        maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
        needleCents: 8,
      }),
    )
    Array.makeBy(12, () => s.send(silence))
    expect(readingOf(s.model)).toEqual(Option.some(440))
    expect(needleOf(s.model)).toBe(8)
    s.send(silence)
    expect(readingOf(s.model)).toEqual(Option.none())
    expect(needleOf(s.model)).toBe(0)
  })

  test('A4 moves the grid: 442 Hz reads 0 cents when A4 is 442', () => {
    const s = from({ ...listening(), a4: 442 }).send(heard(442))
    expect(needleOf(s.model)).toBe(0)
  })
})

describe('what is spoken', () => {
  type TunerStory = ReturnType<typeof from>

  const a4Off = (cents: number): number => 440 * 2 ** (cents / 1200)

  const hearing = (s: TunerStory, count: number, frequency: number) => {
    Array.makeBy(count, () => s.send(heard(frequency)))
    return s
  }

  // Sends each frequency and returns what the region said after each one.
  const hearingAndNoting = (
    s: TunerStory,
    frequencies: ReadonlyArray<number>,
  ): Array<string> =>
    frequencies.map(frequency => spokenOf(s.send(heard(frequency)).model))

  const timesSpoken = (log: ReadonlyArray<string>): number =>
    log.filter(
      (spoken, index) =>
        spoken !== NOTHING_SPOKEN &&
        spoken !== (log[index - 1] ?? NOTHING_SPOKEN),
    ).length

  const inTune = { midi: 69, intonation: 'InTune' } as const

  test('a tuner that has just begun to listen says nothing', () => {
    const s = from(startingModel).send(TunerMessage.SucceededOpenMicrophone())
    expect(spokenOf(s.model)).toBe(NOTHING_SPOKEN)
  })

  test('a steady note in tune is spoken once it has held for seven readings', () => {
    const s = hearing(from(listening()), 6, 440)
    expect(spokenOf(s.model)).toBe(NOTHING_SPOKEN)
    s.send(heard(440))
    expect(spokenOf(s.model)).toBe('A4, in tune')
  })

  test('a note that goes on ringing is not spoken again', () => {
    const log = hearingAndNoting(
      from(listening()),
      Array.makeBy(100, () => 440),
    )
    expect(timesSpoken(log)).toBe(1)
    expect(log.at(-1)).toBe('A4, in tune')
  })

  test('a steady flat note is spoken as flat', () => {
    const s = hearing(from(listening()), ANNOUNCEMENT_HOLD_READINGS, a4Off(-20))
    expect(spokenOf(s.model)).toBe('A4, flat')
  })

  test('a steady sharp note is spoken as sharp', () => {
    const s = hearing(from(listening()), ANNOUNCEMENT_HOLD_READINGS, a4Off(20))
    expect(spokenOf(s.model)).toBe('A4, sharp')
  })

  test('a change of note is spoken after its own hold', () => {
    const s = hearing(from(listening()), ANNOUNCEMENT_HOLD_READINGS, 440)
    hearing(s, ANNOUNCEMENT_HOLD_READINGS - 1, 82.41)
    expect(spokenOf(s.model)).toBe('A4, in tune')
    s.send(heard(82.41))
    expect(spokenOf(s.model)).toBe('E2, in tune')
  })

  test('a string brought from flat to in tune is spoken twice', () => {
    const log = hearingAndNoting(from(listening()), [
      ...Array.makeBy(20, () => a4Off(-20)),
      ...Array.makeBy(20, () => 440),
    ])
    expect(timesSpoken(log)).toBe(2)
    expect(log.at(-1)).toBe('A4, in tune')
  })

  test('a flutter across the edge of in tune, faster than the hold, speaks nothing new', () => {
    const s = from(
      listening({
        maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
        needleCents: 5,
        announcer: {
          maybeSpoken: Option.some(inTune),
          maybeCandidate: Option.some(inTune),
          heldReadings: ANNOUNCEMENT_HOLD_READINGS,
        },
      }),
    )
    const log = hearingAndNoting(
      s,
      Array.makeBy(40, index => a4Off(index % 2 === 0 ? 8 : 3)),
    )
    expect(needleOf(s.model)).toBeGreaterThan(4.5)
    expect(needleOf(s.model)).toBeLessThan(5.5)
    expect(log).toHaveLength(40)
    expect(new Set(log)).toEqual(new Set(['A4, in tune']))
  })

  test('a flutter that holds for three readings at a time speaks nothing new', () => {
    const log = hearingAndNoting(
      from(
        listening({
          maybeReading: Option.some({ frequency: 440, clarity: 0.95 }),
          announcer: {
            maybeSpoken: Option.some(inTune),
            maybeCandidate: Option.some(inTune),
            heldReadings: ANNOUNCEMENT_HOLD_READINGS,
          },
        }),
      ),
      Array.makeBy(60, index => a4Off(index % 6 < 3 ? 40 : 0)),
    )
    expect(new Set(log)).toEqual(new Set(['A4, in tune']))
  })

  test('a flutter that then settles is spoken once', () => {
    const log = hearingAndNoting(from(listening({ needleCents: 5 })), [
      ...Array.makeBy(40, index => a4Off(index % 2 === 0 ? 8 : 3)),
      ...Array.makeBy(20, () => a4Off(20)),
    ])
    expect(new Set(log.slice(0, 40))).toEqual(new Set([NOTHING_SPOKEN]))
    expect(timesSpoken(log)).toBe(1)
    expect(log.at(-1)).toBe('A4, sharp')
  })

  test('silence keeps the text while the note is shown, then empties it', () => {
    const s = hearing(from(listening()), ANNOUNCEMENT_HOLD_READINGS, 440)
    Array.makeBy(12, () => s.send(silence))
    expect(spokenOf(s.model)).toBe('A4, in tune')
    s.send(silence)
    expect(spokenOf(s.model)).toBe(NOTHING_SPOKEN)
  })

  test('the same note after a silence is spoken again', () => {
    const s = from(listening())
    const before = hearingAndNoting(
      s,
      Array.makeBy(10, () => 440),
    )
    Array.makeBy(13, () => s.send(silence))
    const between = [spokenOf(s.model)]
    const after = hearingAndNoting(
      s,
      Array.makeBy(10, () => 440),
    )
    const log = [...before, ...between, ...after]
    expect(timesSpoken(log)).toBe(2)
    expect(new Set(log.slice(10, 17))).toEqual(new Set([NOTHING_SPOKEN]))
    expect(log[17]).toBe('A4, in tune')
  })

  test('a short gap in a ringing note does not speak it again', () => {
    const s = from(listening())
    const before = hearingAndNoting(
      s,
      Array.makeBy(10, () => 440),
    )
    Array.makeBy(5, () => s.send(silence))
    const after = hearingAndNoting(
      s,
      Array.makeBy(10, () => 440),
    )
    expect(timesSpoken([...before, ...after])).toBe(1)
  })

  test('the note and the state are measured against the chosen A4', () => {
    const s = hearing(
      from({ ...listening(), a4: 442 }),
      ANNOUNCEMENT_HOLD_READINGS,
      442,
    )
    expect(spokenOf(s.model)).toBe('A4, in tune')
  })

  test('switching the tuner off empties the region', () => {
    const s = hearing(from(listening()), ANNOUNCEMENT_HOLD_READINGS, 440)
    s.send(TunerMessage.ClickedPower())
    expect(spokenOf(s.model)).toBe(NOTHING_SPOKEN)
  })
})

describe('microphone requirement', () => {
  // The Subscription's key is the requirement: while it is listed the
  // runtime holds the microphone open, and it closes it when the key leaves.
  test.each([
    ['starting', startingModel],
    ['starting slowly', slowStartingModel],
    ['listening', listening()],
  ])('the microphone is required while %s', (_name, start) => {
    expect(from(start).subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    expect(wantsMicrophone(start)).toBe(true)
  })

  test.each([
    ['booting', firstModel],
    ['off', offModel],
    ['failed', failedModel],
  ])('the microphone is not required while %s', (_name, start) => {
    expect(from(start).subscriptions).toEqual([])
    expect(wantsMicrophone(start)).toBe(false)
  })

  test('the requirement follows On / Off through a whole session', () => {
    const s = from(offModel)
    expect(s.subscriptions).toEqual([])
    s.send(TunerMessage.ClickedPower()).keepPending(WaitBeforeSlowStartHint)
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    // The Subscription's own first element, delivered by its key.
    s.subscription(
      MICROPHONE_SUBSCRIPTION,
      TunerMessage.SucceededOpenMicrophone(),
    )
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    s.subscription(MICROPHONE_SUBSCRIPTION, heard(110))
    expect(readingOf(s.model)).toEqual(Option.some(110))
    s.send(TunerMessage.ClickedPower())
    expect(s.subscriptions).toEqual([])
    // With the key gone, a Story refuses a late reading from it.
    expect(() => s.subscription(MICROPHONE_SUBSCRIPTION, heard(110))).toThrow()
  })
})

describe('A4', () => {
  test('a valid A4 applies and saves', () => {
    const s = from(listening())
      .send(TunerMessage.UpdatedA4Input({ value: '442' }))
      .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.a4).toBe(442)
    expect(s.model.a4Input).toBe('442')
  })

  test.each(['', 'abc', '399', '481'])(
    'junk in the A4 field ("%s") changes nothing and saves nothing',
    value => {
      const s = from(listening())
        .send(TunerMessage.UpdatedA4Input({ value }))
        .expectNone()
      expect(s.model.a4).toBe(440)
      expect(s.model.a4Input).toBe(value)
    },
  )

  test('a valid value after junk still applies, and saves once', () => {
    const s = from(listening())
      .send(TunerMessage.UpdatedA4Input({ value: '4' }))
      .expectNone()
      .send(TunerMessage.UpdatedA4Input({ value: '44' }))
      .expectNone()
      .send(TunerMessage.UpdatedA4Input({ value: '442' }))
      .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.a4).toBe(442)
  })

  test('retyping the applied value does not save again', () => {
    const s = from(listening())
      .send(TunerMessage.UpdatedA4Input({ value: '440' }))
      .expectNone()
    expect(s.model.a4).toBe(440)
  })

  test('closing the settings menu puts the applied value back in the field', () => {
    const s = from({ ...listening(), isSettingsOpen: true, a4Input: '39' })
      .send(TunerMessage.RequestedCloseSettingsPopover())
      .expectNone()
    expect(s.model.a4Input).toBe('440')
    expect(s.model.a4).toBe(440)
    expect(s.model.isSettingsOpen).toBe(false)
  })
})

describe.each(everyState)(
  'the settings menu while the tuner is %s',
  (_name, start) => {
    test('opening it changes nothing else', () => {
      const s = from(start)
        .send(TunerMessage.RequestedOpenSettingsPopover())
        .expectNone()
      expect(s.model).toEqual({ ...start, isSettingsOpen: true })
      expect(s.subscriptions).toEqual(from(start).subscriptions)
    })

    test('a valid A4 applies and saves, and nothing else changes', () => {
      const s = from({ ...start, isSettingsOpen: true })
        .send(TunerMessage.UpdatedA4Input({ value: '442' }))
        .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
        .resolve(SavePreferences, Component.noop)
      expect(s.model).toEqual({
        ...start,
        isSettingsOpen: true,
        a4: 442,
        a4Input: '442',
      })
    })

    // The field keeps whatever is in it, so that a person can type "4",
    // "44", "442" without the field fighting back. Only a whole, valid
    // number is applied. 39 and 481 are numbers outside the range.
    test.each(['', 'abc', '39', '481'])(
      'junk in the A4 field ("%s") is kept as typed, and nothing else changes',
      value => {
        const s = from(start)
          .send(TunerMessage.UpdatedA4Input({ value }))
          .expectNone()
        expect(s.model).toEqual({ ...start, a4Input: value })
      },
    )

    test('closing it puts the A4 text back and changes nothing else', () => {
      const s = from({ ...start, isSettingsOpen: true, a4Input: '39' })
        .send(TunerMessage.RequestedCloseSettingsPopover())
        .expectNone()
      expect(s.model).toEqual(start)
    })

    // The whole visit to the menu, as a person makes it. Three keystrokes
    // reach 442 and only the last is a valid pitch, so there is one save,
    // not three. Afterwards the Model differs from the start in A4 alone:
    // the tuner's state and its count of starts are untouched, so using the
    // menu can neither start the tuner nor stop it.
    test('open, type 442, close: A4 is 442, saved once, and the tuner is as it was', () => {
      const s = from(start)
        .send(TunerMessage.RequestedOpenSettingsPopover())
        .expectNone()
        .send(TunerMessage.UpdatedA4Input({ value: '4' }))
        .expectNone()
        .send(TunerMessage.UpdatedA4Input({ value: '44' }))
        .expectNone()
        .send(TunerMessage.UpdatedA4Input({ value: '442' }))
        .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
        .resolve(SavePreferences, Component.noop)
        .send(TunerMessage.RequestedCloseSettingsPopover())
        .expectNone()
      expect(s.model).toEqual({ ...start, a4: 442, a4Input: '442' })
      expect(s.subscriptions).toEqual(from(start).subscriptions)
    })
  },
)

// The kit's Popover asks to close for several reasons (Escape, a press
// outside, the focus leaving), and can ask when this component already has
// the menu closed: two reasons can arrive for one closing. The second
// request must not disturb anything, the A4 text least of all.
describe('the settings menu, closed', () => {
  test.each(everyState)(
    '%s: a request to close it changes nothing',
    (_name, start) => {
      const s = from(start)
        .send(TunerMessage.RequestedCloseSettingsPopover())
        .expectNone()
      expect(s.model).toEqual(start)
    },
  )
})

describe('tuning', () => {
  test('a selected tuning is applied and saved', () => {
    const s = from(listening())
      .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
      .expectExact(SavePreferences.make({ tuningId: 'bass', a4: 440 }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.tuningId).toBe('bass')
  })

  test('the chosen tuning is saved with the current A4', () => {
    from({ ...listening(), a4: 442 })
      .send(TunerMessage.PickedTuningSelect({ tuningId: 'drop-d' }))
      .expectExact(SavePreferences.make({ tuningId: 'drop-d', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
  })

  test('choosing from the open list also closes it', () => {
    const s = from({ ...listening(), isTuningOpen: true })
      .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.tuningId).toBe('bass')
    expect(s.model.isTuningOpen).toBe(false)
  })
})

// In the tuner this one was ported from, choosing a tuning switched the
// tuner on. Here only On / Off does (FINDINGS.md, "A chosen tuning changes
// only the tuning"). Each test compares the whole Model, so anything a
// choice changed
// besides the tuning would show.
describe('choosing a tuning never starts the tuner', () => {
  // A failure that came from a real start, made by the real `update`: the
  // count of starts is 1, where `failedModel` above has 0. The count is
  // what numbers the next attempt, so a choice that disturbed it would
  // break the rule that a late timer is ignored.
  const failedOnceModel: TunerModel = from(startingModel).send(
    TunerMessage.FailedOpenMicrophone({
      failure: MicrophoneFailure.NotFound(),
    }),
  ).model

  const everyStateAndAfterOneStart: ReadonlyArray<
    readonly [string, TunerModel]
  > = [...everyState, ['failed after one start', failedOnceModel]]

  test.each(everyStateAndAfterOneStart)(
    '%s: a choice changes the tuning, saves it, and leaves the tuner as it was',
    (_name, start) => {
      const s = from(start)
        .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
        .expectExact(SavePreferences.make({ tuningId: 'bass', a4: 440 }))
        .resolve(SavePreferences, Component.noop)
      expect(s.model).toEqual({ ...start, tuningId: 'bass' })
      expect(s.subscriptions).toEqual(from(start).subscriptions)
    },
  )

  // The same tuning chosen again is saved again. That costs one write, and
  // spares `update` a comparison whose only use would be to skip it.
  test.each(everyStateAndAfterOneStart)(
    '%s: choosing the tuning already chosen changes nothing, and saves it again',
    (_name, start) => {
      const s = from(start)
        .send(TunerMessage.PickedTuningSelect({ tuningId: 'standard' }))
        .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 440 }))
        .resolve(SavePreferences, Component.noop)
      expect(s.model).toEqual(start)
    },
  )

  // A choice made from the open list, which is how a person makes one. It
  // closes the list. Handing the focus back to the picker's button is the
  // kit's work and no Command of this component's: the save is the only one.
  test.each([
    ['off', offModel],
    ['failed', failedOnceModel],
    ['starting', startingModel],
  ])(
    '%s, from the open list: the list closes, the choice is saved, and nothing starts',
    (_name, start) => {
      const s = from({ ...start, isTuningOpen: true })
        .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
        .expectExact(SavePreferences.make({ tuningId: 'bass', a4: 440 }))
        .resolve(SavePreferences, Component.noop)
      expect(s.model).toEqual({ ...start, tuningId: 'bass' })
      expect(s.model.isTuningOpen).toBe(false)
      expect(s.subscriptions).toEqual(from(start).subscriptions)
    },
  )

  test.each(everyState)(
    '%s: opening and closing the list changes neither the tuning nor the tuner',
    (_name, start) => {
      const s = from(start)
        .send(TunerMessage.RequestedOpenTuningSelect())
        .expectNone()
      expect(s.model).toEqual({ ...start, isTuningOpen: true })
      s.send(TunerMessage.RequestedCloseTuningSelect()).expectNone()
      expect(s.model).toEqual(start)
    },
  )

  test('off: after a choice, On / Off starts the tuner on the chosen tuning', () => {
    const s = from(offModel)
      .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.tuner).toEqual(TunerState.Off())
    s.send(TunerMessage.ClickedPower()).keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 1, isSlow: false }),
    )
    expect(s.model.tuningId).toBe('bass')
  })

  // A failure stays until On / Off is pressed, and the press after it is
  // attempt 2: the choice in between did not count as a start.
  test('failed: a choice does not try again, and On / Off then does', () => {
    const s = from(failedOnceModel)
      .send(TunerMessage.PickedTuningSelect({ tuningId: 'bass' }))
      .expectExact(SavePreferences.make({ tuningId: 'bass', a4: 440 }))
      .resolve(SavePreferences, Component.noop)
    expect(s.model.tuner).toEqual(
      TunerState.Failed({ failure: MicrophoneFailure.NotFound() }),
    )
    expect(s.model.startCount).toBe(1)
    expect(s.subscriptions).toEqual([])
    s.send(TunerMessage.ClickedPower())
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 2 }))
      .keepPending(WaitBeforeSlowStartHint)
    expect(s.model.tuner).toEqual(
      TunerState.Starting({ attempt: 2, isSlow: false }),
    )
    expect(s.model.startCount).toBe(2)
    expect(s.model.tuningId).toBe('bass')
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
  })
})

describe('add to home screen, from the tuner', () => {
  test('when the browser can prompt, a press asks the parent for the prompt', () => {
    const s = Story.start(TunerLogic, {
      installOffer: InstallOffer.Promptable(),
    })
      .given(offModel)
      .send(TunerMessage.ClickedAddToHomeScreen())
      .emitted(TunerEvents.RequestedInstallPrompt())
    expect(s.model).toEqual(offModel)
  })

  test.each([
    ['nothing is offered', InstallOffer.Unavailable()],
    ['the prompt is open', InstallOffer.Prompting()],
    ['only the steps can be shown', InstallOffer.Explainable()],
  ])('when %s, a press asks for nothing', (_name, installOffer) => {
    const s = Story.start(TunerLogic, { installOffer })
      .given(offModel)
      .send(TunerMessage.ClickedAddToHomeScreen())
    expect(s.current.emitted).toEqual([])
  })

  test.each(everyState)(
    '%s: opening and closing the note with the steps leaves the tuner alone',
    (_name, start) => {
      const s = from(start).send(TunerMessage.RequestedOpenInstallNote())
      expect(s.model).toEqual({ ...start, isInstallNoteOpen: true })
      s.send(TunerMessage.RequestedCloseInstallNote())
      expect(s.model).toEqual(start)
    },
  )

  // As for the settings menu: the kit may ask twice for one closing.
  test('with the note closed, a request to close it changes nothing', () => {
    const s = from(offModel)
      .send(TunerMessage.RequestedCloseInstallNote())
      .expectNone()
    expect(s.model).toEqual(offModel)
  })
})

describe('every order of presses, timers and microphone news', () => {
  // The tests above each walk one path. `Story.explore` walks all of them:
  // it tries every order of the listed Messages and Command results, breadth
  // first, to the given depth, and checks the rule after each move. When a
  // rule breaks it throws the shortest path that breaks it.
  const moves = {
    messages: [
      TunerMessage.ClickedPower(),
      TunerMessage.SucceededOpenMicrophone(),
      TunerMessage.FailedOpenMicrophone({
        failure: MicrophoneFailure.Refused(),
      }),
      TunerMessage.LostMicrophone(),
      heard(110),
      TunerMessage.PickedTuningSelect({ tuningId: 'bass' }),
      TunerMessage.RequestedOpenSettingsPopover(),
      TunerMessage.RequestedCloseSettingsPopover(),
      TunerMessage.UpdatedA4Input({ value: '442' }),
    ],
    commands: [
      [
        LoadPreferences,
        {
          success: () => [
            TunerMessage.CompletedLoadPreferences({
              preferences: DEFAULT_PREFERENCES,
            }),
          ],
        },
      ],
      [
        WaitBeforeSlowStartHint,
        {
          success: ({ attempt }: { readonly attempt: number }) => [
            TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt }),
          ],
        },
      ],
      [SavePreferences, { success: () => [Component.noop] }],
    ],
  } as const

  test('the microphone is wanted exactly while starting or listening', () => {
    const explored = Story.explore(TunerLogic, props, {
      ...moves,
      invariant: story =>
        story.subscriptions().includes(MICROPHONE_SUBSCRIPTION) ===
        (story.model.tuner._tag === 'Starting' ||
          story.model.tuner._tag === 'Listening'),
      depth: 5,
    })
    expect(explored.states).toBeGreaterThan(100)
  })

  test('only On / Off ever asks for the microphone', () => {
    Story.explore(TunerLogic, props, {
      ...moves,
      transition: ({ before, message, after }) => {
        if (!wantsMicrophone(before) && wantsMicrophone(after)) {
          expect(message._tag).toBe('ClickedPower')
        }
      },
      depth: 5,
    })
  })

  test('the tuner is never ready before the preferences have been read', () => {
    Story.explore(TunerLogic, props, {
      ...moves,
      transition: ({ before, message, after }) => {
        if (before.tuner._tag === 'Booting' && after.tuner._tag !== 'Booting') {
          expect(message._tag).toBe('CompletedLoadPreferences')
        }
      },
      depth: 4,
    })
  })
})
