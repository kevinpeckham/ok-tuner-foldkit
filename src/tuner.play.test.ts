import { Effect, Layer, Option, Schema } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import { Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

// tuner.play.test.ts: the whole tuner, running. (Effect UI spike.)
//
// A Play mounts the component on `TestHost` and lets the runtime run: the
// real Commands over an in-memory store, the real `microphone` Subscription
// over a fake `Microphone` service, and the `TestClock` for time. Foldkit had
// no such tool: `src/app.runtime.test.ts` on `main` builds the same thing by
// hand in happy-dom, with real timers.
//
// These tests are the proof by test that the microphone is tied to the
// Model: the fake counts every open and every close.
import { assert, describe, it } from '@effect/vitest'

import { InstallOffer } from './install'
import {
  LOST,
  Microphone,
  MicrophoneError,
  MicrophoneFailure,
  REFUSED,
} from './microphone'
import { type Measurement } from './pitch'
import { STORAGE_KEY } from './preferences'
import { LoadPreferences, ReportProblem, SavePreferences } from './tuner'
import { TunerNoDeps } from './view'

const props = { installOffer: InstallOffer.Unavailable() }

const A2: Measurement = {
  level: 0.5,
  maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
}

// A microphone with no audio. `opened` and `closed` count what the runtime
// did with it; `ended` and `read` are what the test makes it do.
const fakeMicrophone = (
  options: {
    readonly open?: Effect.Effect<void, MicrophoneError>
  } = {},
) => {
  const state = {
    opened: 0,
    closed: 0,
    ended: false,
    read: (): Measurement => A2,
  }
  const layer = Layer.succeed(Microphone, {
    open: Effect.gen(function* () {
      yield* options.open ?? Effect.void
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          state.opened += 1
        }),
        () =>
          Effect.sync(() => {
            state.closed += 1
          }),
      )
      return { hasEnded: () => state.ended, read: () => state.read() }
    }),
  })
  return { state, layer }
}

// The tuner over the real Commands and a store in memory, with the given
// microphone. `ReportProblem` is faked: nothing in a test reaches Sentry.
const tunerWith = (microphone: Layer.Layer<Microphone>) =>
  TunerNoDeps.pipe(
    Component.provide(
      Layer.mergeAll(
        LoadPreferences.layer,
        SavePreferences.layer,
        ReportProblem.toLayer(() => Effect.void),
        microphone,
      ),
    ),
  )

const power = HtmlLocator.role('button', { name: /On \/ Off|Starting…/ })
const note = Locator.attr('data-tuner-note')
const announcement = Locator.attr('data-tuner-announcement')
const alert = HtmlLocator.role('alert')
const WAITING =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'

// The host goes beneath the test's Layers, so their fibers run on the host's
// scheduler and every step settles them with the tree.
const TestLayers = KeyValueStore.layerMemory.pipe(
  Layer.provideMerge(TestHost.layer()),
)

describe('the tuner, running', () => {
  it.effect(
    'On opens the microphone, readings arrive every 50 ms, and Off closes it',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)
        assert.strictEqual(state.opened, 0)

        yield* play.click(power)
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'true')
        assert.deepStrictEqual([state.opened, state.closed], [1, 0])

        // The first reading comes at once, and the note is on the screen.
        yield* play.expect(note).toHaveText('A2')
        // Nothing is spoken until the note has held for seven readings.
        yield* play.expect(announcement).toHaveText('')
        yield* TestClock.adjust('300 millis')
        yield* play.expect(announcement).toHaveText('A2, in tune')

        yield* play.click(power)
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        assert.deepStrictEqual([state.opened, state.closed], [1, 1])

        // Off means off: time passing reads nothing more.
        yield* TestClock.adjust('1 second')
        yield* play.expect(note).toHaveText(/^\s*$/)
        assert.deepStrictEqual([state.opened, state.closed], [1, 1])
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'a slow microphone shows the waiting line after 1.2 seconds, then listens',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone({
          open: Effect.sleep('3 seconds'),
        })
        const play = yield* HtmlPlay.make(tunerWith(layer), props)

        yield* play.click(power)
        yield* play.expect(power).toHaveText(/Starting…/)
        yield* TestClock.adjust('1100 millis')
        yield* play.expect(Locator.text(WAITING)).toBeAbsent()
        yield* TestClock.adjust('100 millis')
        yield* play.expect(HtmlLocator.role('status')).toHaveText(WAITING)

        yield* TestClock.adjust('1800 millis')
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'true')
        yield* play.expect(Locator.text(WAITING)).toBeAbsent()
        assert.deepStrictEqual([state.opened, state.closed], [1, 0])
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'a refused microphone shows why, holds nothing open, and On / Off tries again',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone({
          open: Effect.fail(
            new MicrophoneError({ failure: MicrophoneFailure.Refused() }),
          ),
        })
        const play = yield* HtmlPlay.make(tunerWith(layer), props)

        yield* play.click(power)
        yield* play.expect(alert).toHaveText(REFUSED)
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        assert.deepStrictEqual([state.opened, state.closed], [0, 0])

        yield* play.click(power)
        yield* play.expect(alert).toHaveText(REFUSED)
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'a microphone that goes away stops the tuner, says why, and is closed',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)

        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        state.ended = true
        yield* TestClock.adjust('50 millis')
        yield* play.expect(alert).toHaveText(LOST)
        assert.deepStrictEqual([state.opened, state.closed], [1, 1])
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'a reading that throws fails the tuner alone: its parent is told, shows the fallback, and the microphone is closed',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone()
        const Tuner = tunerWith(layer)
        // A parent, as the root component is in the app: every child is a
        // failure boundary, with a `fallback` to draw and an `onFailure` to
        // tell the parent.
        const FrameMessage = UiSchema.TaggedEnum({ FailedTuner: {} })
        const Frame = Html.component({
          name: 'Frame',
          model: Schema.Struct({ wasTold: Schema.Boolean }),
          message: FrameMessage,
        }).make({
          init: () => ({ wasTold: false }),
          update: { FailedTuner: $ => $.evolve({ wasTold: true }) },
          view: (h, model) =>
            h.div(
              Tuner(h, {
                props,
                onFailure: () => FrameMessage.FailedTuner(),
                fallback: () => h.p.attr('role', 'alert').children('stopped'),
              }),
              model.wasTold && h.p('the parent was told'),
            ),
        })
        const play = yield* HtmlPlay.make(Frame, {})

        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        state.read = () => {
          throw new Error('forced crash')
        }
        yield* TestClock.adjust('50 millis')
        yield* play.expect(alert).toHaveText('stopped')
        yield* play.expect(Locator.text('the parent was told')).toExist()
        yield* play.expect(power).toBeAbsent()
        // Nobody released it by hand: closing the failed instance did.
        assert.deepStrictEqual([state.opened, state.closed], [1, 1])
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect('unmounting the tuner while it listens closes the microphone', () =>
    Effect.gen(function* () {
      const { state, layer } = fakeMicrophone()
      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(tunerWith(layer), props)
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        assert.deepStrictEqual([state.opened, state.closed], [1, 0])
      }).pipe(Effect.scoped)
      assert.deepStrictEqual([state.opened, state.closed], [1, 1])
    }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'the saved tuning and A4 are read at the start, and a new A4 is saved',
    () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore
        yield* store.set(
          STORAGE_KEY,
          JSON.stringify({ tuningId: 'bass', a4: 442 }),
        )
        const { layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)

        yield* play
          .expect(HtmlLocator.role('combobox'))
          .toHaveText(/Bass - Standard/)
        // The real Popover opens on a press, and focus goes to the field.
        yield* play.click(
          HtmlLocator.role('button', { name: 'Tuner settings' }),
        )
        yield* play.expect(HtmlLocator.label('A4 (Hz)')).toHaveValue('442')
        yield* play.type(HtmlLocator.label('A4 (Hz)'), '438')
        assert.deepStrictEqual(
          JSON.parse((yield* store.get(STORAGE_KEY)) ?? '{}'),
          { tuningId: 'bass', a4: 438 },
        )
      }).pipe(Effect.provide(TestLayers)),
  )

  it.effect(
    'the real Select opens, and a pressed option is chosen and saved',
    () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)

        yield* play.click(HtmlLocator.role('combobox'))
        yield* play.expect(HtmlLocator.role('option')).toHaveCount(11)
        yield* play.click(
          HtmlLocator.role('option', { name: 'Ukulele - Standard' }),
        )
        yield* play
          .expect(HtmlLocator.role('combobox'))
          .toHaveText(/Ukulele - Standard/)
        assert.deepStrictEqual(
          JSON.parse((yield* store.get(STORAGE_KEY)) ?? '{}'),
          { tuningId: 'ukulele', a4: 440 },
        )
        // Choosing a tuning never starts the tuner.
        assert.strictEqual(state.opened, 0)
      }).pipe(Effect.provide(TestLayers)),
  )
})
