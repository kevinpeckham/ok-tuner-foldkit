import { Effect, Layer, Option, Schema } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import { Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

// PLAY TESTS OF THE TUNER: the whole tuner, running
//
// A Story sends Messages to `update` and a Scene draws the view, and
// neither runs anything. A Play does: it mounts the component on a test
// host and lets the runtime work. The Commands run, the Subscriptions run,
// the kit's Select and Popover run their own `update`, and a press on a
// button goes wherever a press goes. What a Play swaps for a stand-in is
// the outside world, and it does it the way the app's entry modules do,
// with Layers:
//
//   - the saved preferences are a `KeyValueStore` in memory;
//   - the microphone is a fake `Microphone` service that counts every open
//     and every close and hands out whatever reading the test sets;
//   - time is the `TestClock`: nothing waits, and `TestClock.adjust` moves
//     the clock by exactly what the test says.
//
// So these tests are where the pieces are shown to fit: that pressing
// On / Off really opens the microphone, that a reading really reaches the
// screen every 50 ms, that switching off, losing the microphone, failing
// or leaving really closes it. The fake's counts are the proof that the
// microphone is tied to the Model and cannot be left open.
//
// HOW A PLAY READS
//
// A Play is an Effect, so a test is `it.effect(name, () => Effect.gen(...))`
// from `@effect/vitest`, and each step is `yield*`ed:
//
//   const play = yield* HtmlPlay.make(Component, props)
//   yield* play.click(locator)            an interaction, then the tree is
//                                         left to settle
//   yield* play.expect(locator).toHaveText(...)
//   yield* TestClock.adjust('50 millis')  time passes
//
// The locators are the ones the Scenes use.
//
// WHAT A PLAY CANNOT SEE
//
// The test host has no document. Work that needs real elements does not
// run on it, and that includes how the kit moves the keyboard focus into
// an opened menu and back out again. Where the focus goes is tested in a
// real (simulated) document, in `src/tuner.mount.test.ts`.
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

        // Switched off, the region that speaks is emptied with the screen: a
        // screen reader that came back to it would otherwise read a note
        // nobody is playing.
        yield* play.expect(announcement).toHaveText('')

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
        let readsAfterTheLoss = 0
        state.read = () => {
          readsAfterTheLoss += 1
          return A2
        }
        yield* TestClock.adjust('50 millis')
        yield* play.expect(alert).toHaveText(LOST)
        assert.deepStrictEqual([state.opened, state.closed], [1, 1])

        // A microphone whose tracks have ended gives silence, which would
        // read as "no note". It is not read once it is known to be gone,
        // then or later.
        yield* TestClock.adjust('1 second')
        assert.strictEqual(readsAfterTheLoss, 0)
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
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

  // THE KEYBOARD
  //
  // The Scenes play the kit's part by hand: they send this component the
  // request to open or close that the kit would send. Here the kit's
  // Select and Popover are real, so these tests are the other half: that a
  // key or a press makes the kit ask.
  it.effect(
    'the keyboard opens the list, moves through it and closes it with Escape, and the tuner stays off',
    () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)
        const picker = HtmlLocator.role('combobox')
        const listbox = HtmlLocator.role('listbox', { name: 'Tuning' })

        yield* play.focus(picker)
        yield* play.keydown(picker, 'ArrowDown')
        yield* play.expect(listbox).toExist()
        yield* play.expect(picker).toHaveAttribute('aria-expanded', 'true')
        yield* play.press('ArrowDown')
        yield* play.press('ArrowDown')
        yield* play.press('Escape')

        yield* play.expect(listbox).toBeAbsent()
        yield* play.expect(picker).toHaveAttribute('aria-expanded', 'false')
        // Moving through the list is not choosing from it.
        yield* play.expect(picker).toHaveText(/Guitar - Standard/)
        assert.strictEqual(yield* store.get(STORAGE_KEY), undefined)
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        assert.strictEqual(state.opened, 0)
      }).pipe(Effect.provide(TestLayers)),
  )

  // Escape and Tab close the menu too. The kit hears those keys on the
  // document, so they are pressed in `src/tuner.mount.test.ts`.
  it.effect(
    'pressing the settings button again closes the menu and puts the A4 text back',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), props)
        const settings = HtmlLocator.role('button', { name: 'Tuner settings' })
        const a4Field = HtmlLocator.label('A4 (Hz)')

        yield* play.click(settings)
        yield* play.expect(settings).toHaveAttribute('aria-expanded', 'true')
        yield* play.type(a4Field, '39')
        yield* play.expect(a4Field).toHaveAttribute('aria-invalid', 'true')
        yield* play.click(settings)

        yield* play.expect(a4Field).toBeAbsent()
        yield* play.expect(settings).toHaveAttribute('aria-expanded', 'false')

        // Opened again, the field shows the pitch in use, not the junk.
        yield* play.click(settings)
        yield* play.expect(a4Field).toHaveValue('440')
        assert.strictEqual(state.opened, 0)
      }).pipe(Effect.provide(TestLayers)),
  )

  // An iPhone, where the page cannot start the installation and can only
  // tell the steps.
  it.effect(
    'the control opens the note with the steps, and its Close button closes it',
    () =>
      Effect.gen(function* () {
        const { state, layer } = fakeMicrophone()
        const play = yield* HtmlPlay.make(tunerWith(layer), {
          installOffer: InstallOffer.Explainable(),
        })
        const control = HtmlLocator.role('button', {
          name: 'Add to Home Screen',
        })
        const installNote = HtmlLocator.role('dialog', {
          name: 'Add to Home Screen',
        })

        yield* play.expect(control).toHaveAttribute('aria-expanded', 'false')
        yield* play.expect(installNote).toBeAbsent()

        yield* play.click(control)
        yield* play.expect(control).toHaveAttribute('aria-expanded', 'true')
        yield* play
          .expect(installNote)
          .toHaveText(/Tap Share in your browser\./)

        yield* play.click(HtmlLocator.role('button', { name: 'Close' }))
        yield* play.expect(installNote).toBeAbsent()
        yield* play.expect(control).toHaveAttribute('aria-expanded', 'false')
        assert.strictEqual(state.opened, 0)
      }).pipe(Effect.provide(TestLayers)),
  )
})
