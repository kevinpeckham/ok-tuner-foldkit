import { Effect, Layer, Option } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'

// app.play.test.ts: the whole app, running. (Effect UI spike.)
//
// The root component with its real children and its real Commands, over the
// three platform Layers a test swaps: a Router in memory, a store in memory
// and a fake microphone. This takes the place of the hand-built happy-dom
// runtime in the Foldkit `src/app.runtime.test.ts`.
import { assert, describe, it } from '@effect/vitest'

import { CRASH_TITLE } from './crash'
import { App } from './main'
import { Microphone } from './microphone'
import { type Measurement } from './pitch'
import { STORAGE_KEY } from './preferences'
import { AppRoute } from './route'

const A2: Measurement = {
  level: 0.5,
  maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
}

const microphone = {
  opened: 0,
  closed: 0,
  read: (): Measurement => A2,
}

const FakeMicrophone = Layer.sync(Microphone, () => {
  microphone.opened = 0
  microphone.closed = 0
  microphone.read = () => A2
  return {
    open: Effect.acquireRelease(
      Effect.sync(() => {
        microphone.opened += 1
      }),
      () =>
        Effect.sync(() => {
          microphone.closed += 1
        }),
    ).pipe(Effect.as({ hasEnded: () => false, read: () => microphone.read() })),
  }
})

// What an entry module provides, and nothing else.
const platformAt = (url: string) =>
  Layer.mergeAll(
    Router.memory({ routes: AppRoute, url }),
    KeyValueStore.layerMemory,
    FakeMicrophone,
  ).pipe(Layer.provideMerge(TestHost.layer()))

const power = HtmlLocator.role('button', { name: /On \/ Off|Starting…/ })
const note = Locator.attr('data-tuner-note')
const heading = HtmlLocator.role('heading', { level: 1 })

describe('the app, running', () => {
  it.effect(
    'a link changes the page, the title and the address, and back follows',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        assert.strictEqual(
          play.root.head().title,
          'OK Tuner | Chromatic Instrument Tuner',
        )
        yield* play.expect(heading).toHaveText('Tuner')

        // The Router's `push`, as the browser Router does it for a clicked
        // link. (`BrowserRouter`'s interception of the click itself needs a
        // browser: see the spike's browser checks.)
        yield* router.push(AppRoute.HowTo())
        yield* play.expect(heading).toHaveText('How to Use the Tuner')
        assert.strictEqual(
          play.root.head().title,
          'How to use the tuner | OK Tuner',
        )
        yield* play.expect(power).toBeAbsent()

        yield* router.back
        yield* play.expect(heading).toHaveText('Tuner')
        yield* play.expect(power).toExist()
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'leaving the tuner’s page while it listens closes the microphone, and coming back shows it switched off',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 0])

        yield* router.push(AppRoute.Privacy())
        yield* play.expect(heading).toHaveText('Privacy')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 1])

        yield* router.push(AppRoute.Tuner())
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        // Nothing reopened it: only On / Off does.
        yield* TestClock.adjust('1 second')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 1])
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'Back to a page that was listening does not open the microphone',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        yield* router.push(AppRoute.HowTo())
        yield* play.expect(heading).toHaveText('How to Use the Tuner')
        // The Router restores an instance's Model on Back unless the component
        // says `restore: false`, which the tuner does.
        yield* router.back
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 1])
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'a chosen tuning is still chosen after leaving the page and coming back',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        const store = yield* KeyValueStore.KeyValueStore
        yield* play.click(HtmlLocator.role('combobox'))
        yield* play.click(
          HtmlLocator.role('option', { name: 'Bass - Standard' }),
        )
        assert.include(yield* store.get(STORAGE_KEY), '"bass"')

        yield* router.push(AppRoute.HowTo())
        yield* router.push(AppRoute.Tuner())
        yield* play
          .expect(HtmlLocator.role('combobox'))
          .toHaveText(/Bass - Standard/)
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'a reading that throws stops the tuner only: the panel, the title, a closed microphone, and a site that still works',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        microphone.read = () => {
          throw new Error('forced crash')
        }
        yield* TestClock.adjust('50 millis')

        yield* play
          .expect(HtmlLocator.role('alert'))
          .toHaveText(/The tuner has stopped/)
        assert.strictEqual(play.root.head().title, CRASH_TITLE)
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 1])
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Reload the page' }))
          .toHaveAttribute('target', '_top')

        yield* router.push(AppRoute.Privacy())
        yield* play.expect(heading).toHaveText('Privacy')
        assert.strictEqual(play.root.head().title, 'Privacy | OK Tuner')
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect(
    'an unknown address shows the not-found page, and its link leads home',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.expect(heading).toHaveText('Page not found')
        assert.strictEqual(play.root.head().title, 'Page not found | OK Tuner')
        yield* play
          .expect(HtmlLocator.role('link', { name: 'Back to the Tuner' }))
          .toHaveAttribute('href', '/')
      }).pipe(Effect.provide(platformAt('/nope'))),
  )
})

// WHAT A SCREEN READER IS GIVEN, AS CHECKED IN A BROWSER
//
// Found by reading Chrome's accessibility tree on the built site with the
// tuner made to fail.
describe('the headings a screen reader is given', () => {
  // A page has one first-level heading, and a screen reader's user jumps to
  // it to learn where they are. The tuner page's is the word "Tuner", off
  // the screen. The crash panel brings its own, "The tuner has stopped".
  // While both were drawn, the page said two things about what it was.
  it.effect(
    'when the tuner has failed, the one first-level heading is the panel’s',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.expect(heading).toHaveCount(1)
        yield* play.expect(heading).toHaveText('Tuner')
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        microphone.read = () => {
          throw new Error('forced crash')
        }
        yield* TestClock.adjust('50 millis')

        yield* play.expect(heading).toHaveCount(1)
        yield* play.expect(heading).toHaveText('The tuner has stopped')
      }).pipe(Effect.provide(platformAt('/'))),
  )

  // Leaving the failed tuner and coming back mounts a fresh one, and the
  // page's own heading with it.
  it.effect(
    'coming back to the tuner after a failure, the heading is "Tuner" again',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')
        microphone.read = () => {
          throw new Error('forced crash')
        }
        yield* TestClock.adjust('50 millis')
        yield* play.expect(heading).toHaveText('The tuner has stopped')

        yield* router.push(AppRoute.Privacy())
        yield* play.expect(heading).toHaveText('Privacy')
        microphone.read = () => A2
        yield* router.push(AppRoute.Tuner())
        yield* play.expect(heading).toHaveCount(1)
        yield* play.expect(heading).toHaveText('Tuner')
      }).pipe(Effect.provide(platformAt('/'))),
  )
})
