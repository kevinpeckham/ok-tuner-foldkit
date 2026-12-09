import { Effect, Layer, Option } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, type Play, TestHost } from 'effect/ui/testing'
import { afterEach, vi } from 'vitest'

// PLAY TESTS OF THE WHOLE APP
//
// The root component with its real children and its real Commands, mounted
// on the test host. `src/tuner.play.test.ts` explains what a Play is and
// how one reads; this file is the same thing one level up, where the pages
// and the tuner meet.
//
// What an entry module provides (`src/entry.ts`, `src/entry.server.ts`) is
// what a test swaps here, and nothing else:
//
//   - the Router is `Router.memory`: an address and a history with no
//     browser. `router.push(route)` is what the browser Router does for a
//     clicked link, and `router.back` is the Back button.
//   - the saved preferences are a `KeyValueStore` in memory;
//   - the microphone is a fake that counts every open and every close.
//
// The rules tested here are the ones no single component owns. The chief
// one: THE TUNER LIVES ON ITS PAGE. It is drawn only at `/`, so leaving
// that page unmounts it, and the runtime closes whatever it held open. The
// microphone cannot be left listening behind the Privacy page, and nothing
// in `update` has to remember to switch it off. Coming back draws a new
// tuner, switched off, from the saved preferences.
//
// The click on a link itself (which the browser Router intercepts) needs a
// document: `src/crash.mount.test.ts` has the Router take one.
import { assert, describe, it } from '@effect/vitest'

import { CRASH_TITLE } from './crash'
import { App } from './main'
import {
  Microphone,
  MicrophoneError,
  MicrophoneFailure,
  REFUSED,
} from './microphone'
import { type Measurement } from './pitch'
import { STORAGE_KEY } from './preferences'
import { AppRoute } from './route'

const A2: Measurement = {
  level: 0.5,
  maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
}

// THE FAKE MICROPHONE
//
// `opened` and `closed` count what the runtime did with it. The other
// fields are what a test makes it do: `opensAfter` is how long the browser
// takes to hand it over (the time a permission prompt is on the screen),
// `refuses` makes every attempt fail as a refusal does, and `read` is the
// reading it gives. The Layer puts everything back when it is built, which
// is once for each test.
const microphone = {
  opened: 0,
  closed: 0,
  opensAfter: 0,
  refuses: false,
  read: (): Measurement => A2,
}

const FakeMicrophone = Layer.sync(Microphone, () => {
  microphone.opened = 0
  microphone.closed = 0
  microphone.opensAfter = 0
  microphone.refuses = false
  microphone.read = () => A2
  return {
    open: Effect.gen(function* () {
      if (microphone.opensAfter > 0) {
        yield* Effect.sleep(microphone.opensAfter)
      }
      if (microphone.refuses) {
        return yield* new MicrophoneError({
          failure: MicrophoneFailure.Refused(),
        })
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          microphone.opened += 1
        }),
        () =>
          Effect.sync(() => {
            microphone.closed += 1
          }),
      )
      return { hasEnded: () => false, read: () => microphone.read() }
    }),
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
const alert = HtmlLocator.role('alert')
const status = HtmlLocator.role('status')
const settings = HtmlLocator.role('button', { name: 'Tuner settings' })
const a4Field = HtmlLocator.label('A4 (Hz)')

const notFound = AppRoute.NotFound({ params: { '*': 'nope' } })

const WAITING =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'

describe('the app, running', () => {
  it.effect(
    'a link changes the page, the title and the address, and back and forward follow',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        assert.strictEqual(
          play.root.head().title,
          'OK Tuner | Chromatic Instrument Tuner',
        )
        yield* play.expect(heading).toHaveText('Tuner')

        yield* router.push(AppRoute.HowTo())
        yield* play.expect(heading).toHaveText('How to Use the Tuner')
        assert.strictEqual(
          play.root.head().title,
          'How to use the tuner | OK Tuner',
        )
        assert.strictEqual(router.location().url, '/how-to')
        yield* play.expect(power).toBeAbsent()

        yield* router.back
        yield* play.expect(heading).toHaveText('Tuner')
        assert.strictEqual(router.location().url, '/')
        yield* play.expect(power).toExist()

        yield* router.forward
        yield* play.expect(heading).toHaveText('How to Use the Tuner')
        assert.strictEqual(router.location().url, '/how-to')
        assert.strictEqual(
          play.root.head().title,
          'How to use the tuner | OK Tuner',
        )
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

  // The Router keeps a page's Model for Back and Forward, so that a form
  // half filled in is still filled in. For the tuner that would mean a
  // Model that says "listening" with no microphone behind it, or worse, one
  // that opens the microphone because a person pressed Back. The tuner
  // opts out (`restore: false` in `src/tuner.ts`).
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
        yield* router.back
        yield* play.expect(power).toHaveAttribute('aria-pressed', 'false')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 1])
      }).pipe(Effect.provide(platformAt('/'))),
  )

  // The address can change without the page changing: a link to the page
  // one is on. The tuner is the same tuner, so it goes on listening.
  it.effect(
    'an address change that stays on the tuner’s page keeps it listening',
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* play.click(power)
        yield* play.expect(note).toHaveText('A2')

        yield* router.push(AppRoute.Tuner())

        yield* play.expect(power).toHaveAttribute('aria-pressed', 'true')
        yield* play.expect(note).toHaveText('A2')
        yield* TestClock.adjust('100 millis')
        yield* play.expect(note).toHaveText('A2')
        assert.deepStrictEqual([microphone.opened, microphone.closed], [1, 0])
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

        // The page is looked at between the two changes of address. Two
        // in a row are settled as one, and the tuner would never have left.
        yield* router.push(AppRoute.HowTo())
        yield* play.expect(heading).toHaveText('How to Use the Tuner')
        yield* router.push(AppRoute.Tuner())
        yield* play
          .expect(HtmlLocator.role('combobox'))
          .toHaveText(/Bass - Standard/)
      }).pipe(Effect.provide(platformAt('/'))),
  )

  // A failure of the tuner is the tuner's alone. The root draws the panel
  // where the tuner was and says so in the title; the header, the footer
  // and the other pages go on working, and the microphone is closed.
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

        yield* play.expect(alert).toHaveText(/The tuner has stopped/)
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

// LEAVING THE TUNER'S PAGE, FROM EVERY STATE, FOR EVERY OTHER PAGE
//
// The rule in the header, as a table. Whatever the tuner was doing, once
// its page is left the microphone is not open and will not open, and the
// tuner that is drawn on coming back is switched off with nothing to say.
//
// The two "starting" rows are the ones a person meets on a phone: they
// press On / Off, the browser asks for permission, and they follow a link
// with the question still on the screen. The microphone must not open
// later, behind another page, when the browser's answer finally comes.
describe.each([
  ['the how-to page', AppRoute.HowTo(), 'How to Use the Tuner'],
  ['the built-with page', AppRoute.BuiltWith(), 'Built with'],
  ['the privacy page', AppRoute.Privacy(), 'Privacy'],
  ['an unknown address', notFound, 'Page not found'],
])('leaving the tuner’s page for %s', (_name, destination, itsHeading) => {
  // The few steps of a Play these recipes use.
  type TunerPlay = Pick<
    HtmlPlay.HtmlPlay<unknown, unknown, unknown>,
    'click' | 'expect'
  >

  // How to bring the tuner to each state, and how many microphones are
  // then open.
  const states: ReadonlyArray<
    readonly [
      string,
      (play: TunerPlay) => Effect.Effect<void, Play.StepError>,
      number,
    ]
  > = [
    ['off', () => Effect.void, 0],
    [
      'starting',
      play =>
        Effect.gen(function* () {
          microphone.opensAfter = 10_000
          yield* play.click(power)
          yield* play.expect(power).toHaveText(/Starting…/)
        }),
      0,
    ],
    [
      'starting slowly',
      play =>
        Effect.gen(function* () {
          microphone.opensAfter = 10_000
          yield* play.click(power)
          yield* TestClock.adjust('1200 millis')
          yield* play.expect(status).toHaveText(WAITING)
        }),
      0,
    ],
    [
      'listening',
      play =>
        Effect.gen(function* () {
          yield* play.click(power)
          yield* play.expect(note).toHaveText('A2')
        }),
      1,
    ],
    [
      'failed',
      play =>
        Effect.gen(function* () {
          microphone.refuses = true
          yield* play.click(power)
          yield* play.expect(alert).toHaveText(REFUSED)
        }),
      0,
    ],
  ]

  it.effect.each(states)(
    'while %s switches the tuner off',
    ([_state, reach, openBefore]) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        yield* reach(play)
        assert.deepStrictEqual(
          [microphone.opened, microphone.closed],
          [openBefore, 0],
        )

        yield* router.push(destination)
        yield* play.expect(heading).toHaveText(itsHeading)
        yield* play.expect(power).toBeAbsent()
        // Every microphone that was opened is closed, and the one that was
        // still being asked for never opens, however long is waited.
        yield* TestClock.adjust('20 seconds')
        assert.deepStrictEqual(
          [microphone.opened, microphone.closed],
          [openBefore, openBefore],
        )

        // Coming back: a tuner that is off, with no failure line and no
        // waiting line left over from the one that was left.
        microphone.opensAfter = 0
        microphone.refuses = false
        yield* router.push(AppRoute.Tuner())
        yield* play.expect(power).toHaveAttributes({
          'aria-pressed': 'false',
          'aria-busy': 'false',
        })
        yield* play.expect(power).toHaveText(/On \/ Off/)
        yield* play.expect(alert).toBeAbsent()
        yield* play.expect(status).toHaveText('')
        yield* TestClock.adjust('20 seconds')
        assert.deepStrictEqual(
          [microphone.opened, microphone.closed],
          [openBefore, openBefore],
        )
      }).pipe(Effect.provide(platformAt('/'))),
  )
})

// The settings menu is part of the tuner, so it goes with the tuner. What
// was typed into it and not applied is not kept: the field shows the pitch
// in use when the menu is next opened.
describe('leaving with the settings menu open', () => {
  it.effect.each([['listening'], ['off'], ['failed']] as const)(
    '%s: on coming back the menu is closed and the A4 text is put back',
    ([state]) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        const router = yield* Router.Router
        if (state === 'listening') {
          yield* play.click(power)
          yield* play.expect(note).toHaveText('A2')
        }
        if (state === 'failed') {
          microphone.refuses = true
          yield* play.click(power)
          yield* play.expect(alert).toHaveText(REFUSED)
        }
        yield* play.click(settings)
        yield* play.type(a4Field, '39')
        yield* play.expect(a4Field).toHaveAttribute('aria-invalid', 'true')

        yield* router.push(AppRoute.HowTo())
        yield* play.expect(a4Field).toBeAbsent()
        yield* router.push(AppRoute.Tuner())

        yield* play.expect(settings).toHaveAttribute('aria-expanded', 'false')
        yield* play.expect(a4Field).toBeAbsent()
        yield* play.click(settings)
        yield* play.expect(a4Field).toHaveValue('440')
        yield* play.expect(a4Field).toHaveAttribute('aria-invalid', false)
      }).pipe(Effect.provide(platformAt('/'))),
  )

  // A pitch that was applied is saved, so it is the one thing of the menu
  // that does come back.
  it.effect('a pitch that was applied is still applied on coming back', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const router = yield* Router.Router
      yield* play.click(settings)
      yield* play.type(a4Field, '442')

      yield* router.push(AppRoute.Privacy())
      yield* play.expect(heading).toHaveText('Privacy')
      yield* router.push(AppRoute.Tuner())

      yield* play.expect(settings).toHaveAttribute('aria-expanded', 'false')
      yield* play.click(settings)
      yield* play.expect(a4Field).toHaveValue('442')
      yield* play.expect(Locator.attr('title', '82.78 Hz')).toHaveText(/E2/)
    }).pipe(Effect.provide(platformAt('/'))),
  )
})

// ADD TO HOME SCREEN, ON A DEVICE
//
// The Stories and Scenes test each half of this: the root's rules for what
// is on offer, and the tuner's control for each offer. Here the halves are
// joined, with the real Commands that read the device and show the prompt
// (`src/install.ts`), so what a test supplies is the device itself:
//
//   - `navigator` and `matchMedia` are stubbed to say what kind of device
//     this is;
//   - the browser's `beforeinstallprompt` and `appinstalled` events are
//     dispatched on `window`, which is how a browser delivers them.
//
// The event of `beforeinstallprompt` is the prompt: it has a `prompt()`
// method that shows the browser's dialog, once, and a `userChoice` promise
// that settles with the answer.
describe('add to home screen, on a device', () => {
  const ANDROID_CHROME =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
  const IPHONE_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'

  const pretendToBe = (
    device: Readonly<{
      userAgent: string
      isCoarsePointer: boolean
      isOnHomeScreen?: boolean
    }>,
  ): void => {
    vi.stubGlobal('navigator', {
      userAgent: device.userAgent,
      maxTouchPoints: device.isCoarsePointer ? 5 : 0,
      standalone: device.isOnHomeScreen === true,
    })
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches:
        (query === '(pointer: coarse)' && device.isCoarsePointer) ||
        (query === '(display-mode: standalone)' &&
          device.isOnHomeScreen === true),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // A stand-in for the browser's event. `answer` settles `userChoice`, as
  // the person's tap on Install or Cancel does.
  const installEvent = () => {
    const prompt = vi.fn(() => Promise.resolve())
    const settle: { answer: (choice: { outcome: string }) => void } = {
      answer: () => undefined,
    }
    const userChoice = new Promise<{ outcome: string }>(resolve => {
      settle.answer = resolve
    })
    const event = Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }),
      { prompt, userChoice },
    )
    return {
      event,
      prompt,
      answer: (choice: { outcome: string }) => settle.answer(choice),
    }
  }

  // Lets what a browser event or a settled promise set going reach the
  // app: a real macrotask for the promise, then the test host's own queue.
  const settled = Effect.promise(
    () => new Promise<void>(resolve => setTimeout(resolve, 0)),
  ).pipe(Effect.andThen(TestClock.adjust(0)))

  const control = HtmlLocator.role('button', { name: 'Add to Home Screen' })
  const instructions = HtmlLocator.role('link', { name: 'Instructions' })
  const installNote = HtmlLocator.role('dialog', {
    name: 'Add to Home Screen',
  })

  it.effect(
    'an Android phone: the browser’s event brings the control, a press calls prompt() once, and the answer takes it away',
    () =>
      Effect.gen(function* () {
        pretendToBe({ userAgent: ANDROID_CHROME, isCoarsePointer: true })
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
        yield* play.expect(control).toBeAbsent()

        const first = installEvent()
        window.dispatchEvent(first.event)
        // Cancelled, so Chrome shows no banner of its own.
        assert.isTrue(first.event.defaultPrevented)
        yield* settled
        yield* play.expect(control).toHaveAttribute('aria-disabled', false)
        yield* play.expect(instructions).toExist()
        assert.strictEqual(first.prompt.mock.calls.length, 0)

        yield* play.click(control)
        yield* settled
        assert.strictEqual(first.prompt.mock.calls.length, 1)
        // While the browser's dialog is open the control is disabled, and
        // a second press does not reach the event, which can be used once.
        yield* play.expect(control).toHaveAttribute('aria-disabled', 'true')
        yield* play.click(control)
        // A Play wants a press that did nothing acknowledged.
        yield* play.expectIgnored()
        yield* settled
        assert.strictEqual(first.prompt.mock.calls.length, 1)

        first.answer({ outcome: 'dismissed' })
        yield* settled
        yield* play.expect(control).toBeAbsent()
        assert.strictEqual(first.prompt.mock.calls.length, 1)

        // Chrome may offer again after a dismissal, with a new event. The
        // control comes back, and a press uses the new event, not the old.
        const second = installEvent()
        window.dispatchEvent(second.event)
        yield* settled
        yield* play.expect(control).toHaveAttribute('aria-disabled', false)
        yield* play.click(control)
        yield* settled
        assert.strictEqual(second.prompt.mock.calls.length, 1)
        assert.strictEqual(first.prompt.mock.calls.length, 1)

        second.answer({ outcome: 'accepted' })
        yield* settled
        yield* play.expect(control).toBeAbsent()
      }).pipe(Effect.provide(platformAt('/'))),
  )

  it.effect('an Android phone: being installed takes the control away', () =>
    Effect.gen(function* () {
      pretendToBe({ userAgent: ANDROID_CHROME, isCoarsePointer: true })
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const offered = installEvent()
      window.dispatchEvent(offered.event)
      yield* settled
      yield* play.expect(control).toExist()

      window.dispatchEvent(new Event('appinstalled'))
      yield* settled

      yield* play.expect(control).toBeAbsent()
      assert.strictEqual(offered.prompt.mock.calls.length, 0)
    }).pipe(Effect.provide(platformAt('/'))),
  )

  // Chrome on a desktop fires the same event. The site is for a phone's
  // home screen, so there the control is not offered; the event is still
  // cancelled, to keep Chrome's own banner away.
  it.effect('a desktop: the same event brings no control', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const offered = installEvent()
      window.dispatchEvent(offered.event)
      assert.isTrue(offered.event.defaultPrevented)
      yield* settled

      yield* play.expect(control).toBeAbsent()
      yield* play.expect(instructions).toExist()
    }).pipe(Effect.provide(platformAt('/'))),
  )

  // Safari on an iPhone has no install event at all. The control is there
  // from the first look at the device, and what it opens is the note with
  // the steps. (Where the focus goes is in `src/tuner.mount.test.ts`.)
  it.effect(
    'an iPhone: the control is there without any event, and opens the note with the steps',
    () =>
      Effect.gen(function* () {
        pretendToBe({ userAgent: IPHONE_SAFARI, isCoarsePointer: true })
        const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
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
      }).pipe(Effect.provide(platformAt('/'))),
  )

  // Opened from the home screen, the site is already where the control
  // would put it.
  it.effect('an iPhone running from the home screen: no control', () =>
    Effect.gen(function* () {
      pretendToBe({
        userAgent: IPHONE_SAFARI,
        isCoarsePointer: true,
        isOnHomeScreen: true,
      })
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* settled

      yield* play.expect(control).toBeAbsent()
      yield* play.expect(instructions).toExist()
    }).pipe(Effect.provide(platformAt('/'))),
  )
})
