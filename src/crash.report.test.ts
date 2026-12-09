// crash.report.test.ts: what a crash report holds, and how many are made.
//
// A crash report is the error, the Model and the Message at the moment of
// the failure (src/sentry.ts, `reportCrash`). Effect UI hands a parent, or
// the root's fallback, the failure's cause and nothing else. The Model and
// the Message are in the runtime's own record of what it did: the
// `MessageLog`, a service the runtime writes one entry to for every mount,
// every `update` and every failure. `Crash.reportingLog` is such a log. It
// keeps the Model of each component that is mounted, and the Messages a
// report of it could need, and when an entry says a component failed it calls the reporter.
//
// These tests do not mount the app with that log in place: a test's host
// (`TestHost`) has a log of its own, which keeps every entry so a test can
// read them back (`play.root.log()`). So each test runs real components on
// the real runtime, makes one fail, and then gives the entries the runtime
// wrote to a `reportingLog`, in order, exactly as the runtime would have.
// What the log does with them is the thing under test. That the browser's
// entry module puts the log in place is checked in a real browser.
import { Effect, Layer, Option, Predicate, Schema } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import {
  Command,
  Component,
  type MessageLog,
  Router,
  UiSchema,
} from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

import { assert, describe, it } from '@effect/vitest'

import * as Crash from './crash'
import { App } from './main'
import { Microphone } from './microphone'
import { type Measurement } from './pitch'
import { AppRoute } from './route'

// What the reporter was called with, in order.
type Reported = Parameters<Parameters<typeof Crash.reportingLog>[0]>[0]

// Gives a run's entries to a fresh `reportingLog`, as the runtime would
// have, and returns what it reported.
const reportsOf = (
  entries: ReadonlyArray<MessageLog.Entry>,
): ReadonlyArray<Reported> => {
  const reports: Array<Reported> = []
  const log = Crash.reportingLog(report => {
    reports.push(report)
  })
  for (const entry of entries) {
    log.record(entry)
  }
  return reports
}

// A FIXTURE: two small components, each with a way to fail on purpose.
//
// `Bomb` fails in its `update` or in its view. `Holder` is its parent: it
// shows a line in the Bomb's place when the Bomb fails, and can fail itself.

const BombMessage = UiSchema.TaggedEnum({
  ClickedSafe: {},
  ClickedUpdateBomb: {},
  ClickedViewBomb: {},
  ClickedTextBomb: {},
})

const Bomb = Html.component({
  name: 'Bomb',
  model: Schema.Struct({ presses: Schema.Number, isBroken: Schema.Boolean }),
  message: BombMessage,
}).make({
  init: () => ({ presses: 0, isBroken: false }),
  update: {
    ClickedSafe: $ => $.evolve({ presses: presses => presses + 1 }),
    ClickedUpdateBomb: () => {
      throw new RangeError('the update blew up')
    },
    ClickedViewBomb: $ => $.evolve({ isBroken: true }),
    // JavaScript lets anything be thrown, not only an Error.
    ClickedTextBomb: () => {
      throw 'just text'
    },
  },
  view: (h, model) => {
    if (model.isBroken) {
      throw new TypeError('the view blew up')
    }
    return h.div(
      h.button.on('click', BombMessage.ClickedSafe()).children('Safe'),
      h.button
        .on('click', BombMessage.ClickedUpdateBomb())
        .children('Fail in update'),
      h.button
        .on('click', BombMessage.ClickedViewBomb())
        .children('Fail in view'),
      h.button
        .on('click', BombMessage.ClickedTextBomb())
        .children('Fail with text'),
    )
  },
})

const HolderMessage = UiSchema.TaggedEnum({
  FailedBomb: {},
  ClickedHolderBomb: {},
})

const Holder = Html.component({
  name: 'Holder',
  model: Schema.Struct({ hasBombFailed: Schema.Boolean }),
  message: HolderMessage,
}).make({
  init: () => ({ hasBombFailed: false }),
  update: {
    FailedBomb: $ => $.evolve({ hasBombFailed: true }),
    ClickedHolderBomb: () => {
      throw new Error('the holder blew up')
    },
  },
  view: h =>
    h.div(
      Bomb(h, {
        onFailure: () => HolderMessage.FailedBomb(),
        fallback: () => h.p.attr('role', 'alert').children('The bomb failed'),
      }),
      h.button
        .on('click', HolderMessage.ClickedHolderBomb())
        .children('Fail the holder'),
    ),
})

// Three more, for a failure that begins in a child: a knob that tells its
// parent it was turned, a dial whose view cannot draw a turned knob, and a
// holder that draws something in the dial's place.
const KnobMessage = UiSchema.TaggedEnum({ ClickedKnob: {} })
const KnobEvents = UiSchema.TaggedEnum({ Turned: {} })

const Knob = Html.component({
  name: 'Knob',
  model: Schema.Struct({}),
  message: KnobMessage,
  events: KnobEvents,
}).make({
  init: () => ({}),
  update: { ClickedKnob: $ => $.emit(KnobEvents.Turned()) },
  view: h => h.button.on('click', KnobMessage.ClickedKnob()).children('Turn'),
})

const DialMessage = UiSchema.TaggedEnum({ TurnedKnob: {} })

const Dial = Html.component({
  name: 'Dial',
  model: Schema.Struct({ isTurned: Schema.Boolean }),
  message: DialMessage,
}).make({
  init: () => ({ isTurned: false }),
  update: { TurnedKnob: $ => $.evolve({ isTurned: true }) },
  view: (h, model) => {
    if (model.isTurned) {
      throw new TypeError('the dial could not be drawn')
    }
    return h.div(
      Knob(h, { onEmit: { Turned: () => DialMessage.TurnedKnob() } }),
    )
  },
})

const DialHolder = Html.component({
  name: 'DialHolder',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ FailedDial: {} }),
}).make({
  init: () => ({}),
  update: { FailedDial: $ => $.model },
  view: h =>
    h.div(
      Dial(h, {
        onFailure: () => ({ _tag: 'FailedDial' as const }),
        fallback: () => h.p.attr('role', 'alert').children('The dial failed'),
      }),
    ),
})

const button = (name: string) => HtmlLocator.role('button', { name })
const alert = HtmlLocator.role('alert')

const BOMB_PATH = '/Holder/Bomb[]'
const HOLDER_PATH = '/Holder'

describe('reportingLog, on two small components', () => {
  it.effect(
    'an update that throws is reported once, with the error itself, every mounted Model as it was, and the Message being handled',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Holder, {})
        yield* play.click(button('Safe'))
        yield* play.click(button('Fail in update'))
        yield* play.expect(alert).toHaveText('The bomb failed')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        const [report] = reports
        // The error is the one that was thrown, not a copy of its text: its
        // name titles the issue in Sentry and its stack says where.
        assert.instanceOf(report?.error, RangeError)
        assert.strictEqual(report?.error.message, 'the update blew up')
        // The Models are keyed by where each component is in the tree. The
        // Bomb's is the one the failed `update` was given: one press.
        assert.deepStrictEqual(report?.model, {
          [HOLDER_PATH]: { hasBombFailed: false },
          [BOMB_PATH]: { presses: 1, isBroken: false },
        })
        assert.deepStrictEqual(
          report?.message,
          Option.some(BombMessage.ClickedUpdateBomb()),
        )
      }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect(
    'a view that throws is reported with the Model it could not draw and the Message that made it',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Holder, {})
        yield* play.click(button('Fail in view'))
        yield* play.expect(alert).toHaveText('The bomb failed')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        const [report] = reports
        assert.instanceOf(report?.error, TypeError)
        assert.deepStrictEqual(report?.model, {
          [HOLDER_PATH]: { hasBombFailed: false },
          [BOMB_PATH]: { presses: 0, isBroken: true },
        })
        assert.deepStrictEqual(
          report?.message,
          Option.some(BombMessage.ClickedViewBomb()),
        )
      }).pipe(Effect.provide(TestHost.layer())),
  )

  // A view can fail because of something that began in another component.
  // Here a child, the knob, is clicked and tells its parent with an event;
  // the parent's `update` takes the event as a Message of its own, and the
  // parent's view then throws. Two Messages were handled: the knob's
  // `ClickedKnob` and the dial's `TurnedKnob`. The report should name the
  // second, the Message of the component that failed.
  //
  // The runtime's entry for the failure does not point there. Its
  // `causedBy` is the number of the fact the whole chain began with, the
  // knob's entry, however many steps lie between (`MessageLog.ts`, "Fields
  // every entry has"). In the app this is the tuner's picker: choosing a
  // tuning is a Message inside the kit's `Select`, and a report naming that
  // would say nothing of what the tuner was doing.
  it.effect(
    'a view that fails after a child’s event is reported with the failed component’s own Message, not the child’s',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DialHolder, {})
        yield* play.click(button('Turn'))
        yield* play.expect(alert).toHaveText('The dial failed')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        assert.instanceOf(reports[0]?.error, TypeError)
        assert.deepStrictEqual(
          reports[0]?.message,
          Option.some(DialMessage.TurnedKnob()),
        )
      }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect(
    'a component that fails before any Message is reported with no Message',
    () =>
      Effect.gen(function* () {
        // A Bomb whose first Model is already the one its view cannot draw.
        const BornBroken = Html.component({
          name: 'BornBroken',
          model: Schema.Struct({ isBroken: Schema.Boolean }),
          message: UiSchema.TaggedEnum({ Never: {} }),
        }).make({
          init: () => ({ isBroken: true }),
          update: { Never: $ => $.model },
          view: () => {
            throw new Error('never drawn')
          },
        })
        const Parent = Html.component({
          name: 'Parent',
          model: Schema.Struct({}),
          message: UiSchema.TaggedEnum({ FailedChild: {} }),
        }).make({
          init: () => ({}),
          update: { FailedChild: $ => $.model },
          view: h =>
            h.div(
              BornBroken(h, {
                fallback: () => h.p.attr('role', 'alert').children('Failed'),
              }),
            ),
        })
        const play = yield* HtmlPlay.make(Parent, {})
        yield* play.expect(alert).toHaveText('Failed')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        assert.deepStrictEqual(reports[0]?.message, Option.none())
        assert.deepStrictEqual(reports[0]?.model, {
          '/Parent': {},
          '/Parent/BornBroken[]': { isBroken: true },
        })
      }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect(
    'a second failure is a second report, and a component that is gone is no longer in it',
    () =>
      Effect.gen(function* () {
        // A test's host fails the test when the root itself goes down, so the
        // Holder is given a parent of its own here, which shows nothing in
        // its place when it fails.
        const Frame = Html.component({
          name: 'Frame',
          model: Schema.Struct({}),
          message: UiSchema.TaggedEnum({ Never: {} }),
        }).make({
          init: () => ({}),
          update: { Never: $ => $.model },
          view: h => h.div(Holder(h, { fallback: () => h.p('Holder failed') })),
        })
        const play = yield* HtmlPlay.make(Frame, {})
        yield* play.click(button('Fail in update'))
        yield* play.expect(alert).toHaveText('The bomb failed')
        // The parent has heard of the failure (`onFailure`) and taken it in.
        // That is an ordinary Message to it, not a failure of its own.
        assert.strictEqual(reportsOf(play.root.log()).length, 1)

        yield* play.click(button('Fail the holder'))
        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 2)
        assert.strictEqual(reports[1]?.error.message, 'the holder blew up')
        // The failed Bomb was unmounted: its Model is not part of the app's
        // state any more.
        assert.deepStrictEqual(reports[1]?.model, {
          '/Frame': {},
          '/Frame/Holder[]': { hasBombFailed: true },
        })
        assert.deepStrictEqual(
          reports[1]?.message,
          Option.some(HolderMessage.ClickedHolderBomb()),
        )
      }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect(
    'a failure the parent does nothing about is reported all the same, once',
    () =>
      Effect.gen(function* () {
        // No `onFailure` and no `fallback`: the parent neither hears of the
        // failure nor shows anything for it. The kit's components inside the
        // tuner are placed like this. The report does not depend on either.
        const Bare = Html.component({
          name: 'Bare',
          model: Schema.Struct({}),
          message: UiSchema.TaggedEnum({ Never: {} }),
        }).make({
          init: () => ({}),
          update: { Never: $ => $.model },
          view: h => h.div(Bomb(h, {})),
        })
        const play = yield* HtmlPlay.make(Bare, {})
        // A test's host fails the step in which a child fails with nothing
        // handling it, unless the test says it meant it. This one did.
        yield* Effect.exit(play.click(button('Fail in update')))
        yield* TestHost.expectFailure('/Bare/Bomb[]')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        assert.strictEqual(reports[0]?.error.message, 'the update blew up')
        assert.deepStrictEqual(
          reports[0]?.message,
          Option.some(BombMessage.ClickedUpdateBomb()),
        )
      }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect('a run with no failure reports nothing', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Holder, {})
      yield* play.click(button('Safe'))
      yield* play.click(button('Safe'))
      assert.deepStrictEqual(reportsOf(play.root.log()), [])
    }).pipe(Effect.provide(TestHost.layer())),
  )

  it.effect(
    'a reporter that throws does not throw into the runtime that called it',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Holder, {})
        yield* play.click(button('Fail in update'))
        yield* play.expect(alert).toHaveText('The bomb failed')

        const log = Crash.reportingLog(() => {
          throw new Error('Sentry is broken')
        })
        assert.doesNotThrow(() => {
          for (const entry of play.root.log()) {
            log.record(entry)
          }
        })
      }).pipe(Effect.provide(TestHost.layer())),
  )

  // WHICH MESSAGE
  //
  // The Message in a report is the one the app was acting on when it
  // failed: the one a failed `update` was given, the one
  // that led to a view that could not be drawn, the one that started a
  // Command that failed. A failure that came from no Message (a
  // Subscription's, the first drawing of a component) has none. It is never
  // just "the last thing that happened": a report holds no more than it did.
  it.effect(
    'a Command that fails is reported with the Message that started it, not with one that came after',
    () =>
      Effect.gen(function* () {
        const FuseMessage = UiSchema.TaggedEnum({
          ClickedLight: {},
          ClickedOther: {},
          CompletedBurn: {},
        })
        // Burns for a second, then fails.
        class Burn extends Command.Service<Burn>()('test/Burn', {
          success: FuseMessage,
        }) {
          static readonly layer = this.toLayer(() =>
            Effect.sleep('1 second').pipe(
              Effect.andThen(Effect.die(new Error('the command blew up'))),
            ),
          )
        }
        const Fuse = Html.component({
          name: 'Fuse',
          model: Schema.Struct({ others: Schema.Number }),
          message: FuseMessage,
        })
          .make({
            init: () => ({ others: 0 }),
            update: {
              ClickedLight: $ => $.run(Burn.make()),
              ClickedOther: $ => $.evolve({ others: others => others + 1 }),
              CompletedBurn: $ => $.model,
            },
            view: h =>
              h.div(
                h.button
                  .on('click', FuseMessage.ClickedLight())
                  .children('Light'),
                h.button
                  .on('click', FuseMessage.ClickedOther())
                  .children('Other'),
              ),
          })
          .pipe(Component.provide(Burn.layer))
        const Frame = Html.component({
          name: 'Frame',
          model: Schema.Struct({}),
          message: UiSchema.TaggedEnum({ Never: {} }),
        }).make({
          init: () => ({}),
          update: { Never: $ => $.model },
          view: h =>
            h.div(
              Fuse(h, {
                fallback: () => h.p.attr('role', 'alert').children('Burnt'),
              }),
            ),
        })
        const play = yield* HtmlPlay.make(Frame, {})
        yield* play.click(button('Light'))
        yield* play.click(button('Other'))
        yield* TestClock.adjust('1 second')
        yield* play.expect(alert).toHaveText('Burnt')

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        assert.strictEqual(reports[0]?.error.message, 'the command blew up')
        assert.deepStrictEqual(
          reports[0]?.message,
          Option.some(FuseMessage.ClickedLight()),
        )
        assert.deepStrictEqual(reports[0]?.model, {
          '/Frame': {},
          '/Frame/Fuse[]': { others: 1 },
        })
      }).pipe(Effect.provide(TestHost.layer())),
  )

  // Sentry wants an Error, so one is made of whatever was thrown.
  it.effect('a thrown string is reported as an Error holding it', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Holder, {})
      yield* play.click(button('Fail with text'))
      yield* play.expect(alert).toHaveText('The bomb failed')

      const reports = reportsOf(play.root.log())
      assert.strictEqual(reports.length, 1)
      assert.instanceOf(reports[0]?.error, Error)
      assert.strictEqual(reports[0]?.error.message, 'just text')
    }).pipe(Effect.provide(TestHost.layer())),
  )

  // The runtime builds an entry only for a log that says it wants them.
  it('the log is switched on', () => {
    assert.isTrue(Crash.reportingLog(() => undefined).enabled)
  })
})

// A value inside a value of a type the test does not know: a Model in a
// report is `unknown`, as it is to Sentry. `undefined` if the way is not
// there.
const at = (value: unknown, ...keys: ReadonlyArray<string>): unknown =>
  keys.reduce<unknown>(
    (inner, key) =>
      Predicate.isObject(inner) ? Reflect.get(inner, key) : undefined,
    value,
  )

// THE APP ITSELF

const A2: Measurement = {
  level: 0.5,
  maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
}

// A microphone whose reading a test can change, to make one throw.
const microphone = { read: (): Measurement => A2 }

const FakeMicrophone = Layer.sync(Microphone, () => {
  microphone.read = () => A2
  return {
    open: Effect.succeed({
      hasEnded: () => false,
      read: () => microphone.read(),
    }),
  }
})

const platformAt = (url: string) =>
  Layer.mergeAll(
    Router.memory({ routes: AppRoute, url }),
    KeyValueStore.layerMemory,
    FakeMicrophone,
  ).pipe(Layer.provideMerge(TestHost.layer()))

const power = HtmlLocator.role('button', { name: /On \/ Off|Starting…/ })
const note = Locator.attr('data-tuner-note')

const APP_PATH = '/App'
const TUNER_PATH = '/App/Tuner[/]'

describe('reportingLog, on the app', () => {
  it.effect(
    'a reading that throws is one report: the error thrown, the app’s whole state, and no Message, since none led to it',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        const thrown = new Error('forced crash')
        microphone.read = () => {
          throw thrown
        }
        yield* TestClock.adjust('50 millis')
        yield* play.expect(alert).toHaveText(/The tuner has stopped/)

        const reports = reportsOf(play.root.log())
        assert.strictEqual(reports.length, 1)
        const [report] = reports
        assert.strictEqual(report?.error, thrown)

        // The app's state is in several Models: the root's, the tuner's,
        // and the kit's own for the picker and the settings menu. A report
        // holds all of them.
        const model = report?.model
        assert.strictEqual(at(model, APP_PATH, 'route', '_tag'), 'Tuner')
        assert.strictEqual(at(model, APP_PATH, 'hasTunerFailed'), false)
        assert.strictEqual(at(model, TUNER_PATH, 'tuner', '_tag'), 'Listening')
        assert.strictEqual(at(model, TUNER_PATH, 'tuningId'), 'standard')
        assert.isTrue(
          Predicate.isObject(model) &&
            Object.keys(model).some(path => path.includes('Select[tuning]')),
        )

        // The reading that threw never became a Message: the failure is the
        // Subscription's, and came from no Message. So the report has none.
        assert.deepStrictEqual(report?.message, Option.none())
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'the root is told of the failed tuner and runs no Command of its own to report it, only the focus',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        microphone.read = () => {
          throw new Error('forced crash')
        }
        yield* TestClock.adjust('50 millis')
        yield* play.expect(alert).toHaveText(/The tuner has stopped/)

        // One report is made, by the log. A Command of the root's that
        // reported too would make it two. The root does run one Command
        // then, which moves the focus to the panel's heading
        // (`HtmlCommand.Focus`), and that is the whole list.
        const entries = play.root.log()
        const failedAt = entries.findIndex(entry => entry._tag === 'Failed')
        const rootCommandsAfter = entries
          .slice(failedAt)
          .filter(
            entry =>
              entry._tag === 'CommandStarted' &&
              'path' in entry &&
              entry.path === APP_PATH,
          )
        assert.deepStrictEqual(
          rootCommandsAfter.map(entry =>
            entry._tag === 'CommandStarted' ? entry.name : undefined,
          ),
          [HtmlCommand.Focus.name],
        )
      }).pipe(Effect.provide(platformAt('/'))),
  )
})

// THE CRASH SCREEN'S TITLE
//
// A page's title is its component's to declare (`head`). When the root
// fails there is no component left to declare one, and the runtime puts the
// title back to what it found at the start, which for a prerendered page is
// nothing: the tab would show the address. `keepTitle` sets the title and
// sets it again whenever something changes it.
describe('keepTitle', () => {
  // A MutationObserver is told of a change after the code that made it has
  // finished, so each check waits a turn.
  const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0))

  it('sets the title at once', () => {
    document.title = 'Privacy | OK Tuner'
    Crash.keepTitle(Crash.CRASH_TITLE)
    assert.strictEqual(document.title, Crash.CRASH_TITLE)
  })

  it('puts the title back when it is emptied afterwards', async () => {
    Crash.keepTitle(Crash.CRASH_TITLE)
    document.title = ''
    await nextTurn()
    assert.strictEqual(document.title, Crash.CRASH_TITLE)
  })

  it('puts the title back when the title element is taken out', async () => {
    Crash.keepTitle(Crash.CRASH_TITLE)
    document.querySelector('title')?.remove()
    await nextTurn()
    assert.strictEqual(document.title, Crash.CRASH_TITLE)
  })
})
