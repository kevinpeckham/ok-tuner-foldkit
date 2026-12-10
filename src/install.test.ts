// install.test.ts: the tests for src/install.ts, the part of the app that
// knows about a phone's home screen.
//
// Three things are tested here, none of which needs a component:
//
//   1. `installOfferOf`, the rule that turns facts about a device into what
//      the page may offer. It is a pure function, so each case is a set of
//      facts and the answer expected: no browser, no phone.
//   2. `detectInstallOffer`, the Effect that reads those facts from the
//      browser. The page here is happy-dom's, so the facts are put in its
//      way with stubs.
//   3. The one piece of state outside the Model: the browser's install
//      event, held by the `InstallPrompts` service between the moment the
//      browser fires it and the moment the person presses the control.
//      `showInstallPrompt` is the only thing that uses it.
//
// The two Effects need the service, and a test supplies it, as the runtime
// does in the app. See `withStore` below.
//
// What `update` makes of all this is in src/main.story.test.ts, the
// control itself is in src/tuner.scene.test.ts, and the whole of it on a
// device is in src/app.play.test.ts.
import { Effect, Option } from 'effect'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  type InstallFacts,
  InstallOffer,
  type InstallPromptEvent,
  type InstallPromptStore,
  InstallPrompts,
  detectInstallOffer,
  installOfferOf,
  installPromptsLayer,
  showInstallPrompt,
} from './install'

// USER AGENTS
//
// What real browsers call themselves. The rule reads these for one thing
// only: whether the device is Apple's phone or tablet.
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1'
const IPHONE_FIREFOX =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15'
const IPAD_MOBILE_SITE =
  'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const IPOD =
  'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1'
// An iPad asks for the desktop site by default, and then this is all it
// says: the same words as a Mac. Only the number of touch points differs.
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const ANDROID_FIREFOX =
  'Mozilla/5.0 (Android 15; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0'
const WINDOWS_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

// FACTS
//
// A desktop browser with a mouse, in a tab, with no offer from the browser:
// the case with nothing in it. Each test names only what differs.
const desktop: InstallFacts = {
  userAgent: WINDOWS_CHROME,
  maxTouchPoints: 0,
  isStandaloneDisplay: false,
  isNavigatorStandalone: false,
  isCoarsePointer: false,
  isPromptHeld: false,
}

const facts = (changes: Partial<InstallFacts>): InstallFacts => ({
  ...desktop,
  ...changes,
})

// A phone that runs Android: a finger for a pointer.
const androidPhone = facts({
  userAgent: ANDROID_CHROME,
  maxTouchPoints: 5,
  isCoarsePointer: true,
})

const iPhone = facts({
  userAgent: IPHONE_SAFARI,
  maxTouchPoints: 5,
  isCoarsePointer: true,
})

describe('what can be offered, from the facts', () => {
  // The browser's install prompt is offered on a phone or tablet only.
  // Chrome fires the same event on a desktop, where it already shows an
  // install icon of its own in the address bar.
  test('a held prompt and a finger: the prompt can be shown', () => {
    expect(installOfferOf({ ...androidPhone, isPromptHeld: true })).toEqual(
      InstallOffer.Promptable(),
    )
  })

  test('a held prompt and a mouse: nothing', () => {
    expect(installOfferOf(facts({ isPromptHeld: true }))).toEqual(
      InstallOffer.Unavailable(),
    )
  })

  // A laptop with a touch screen has touch points and still a mouse for its
  // main pointer. The pointer decides, not the touch points.
  test('a held prompt on a touch-screen laptop used with a mouse: nothing', () => {
    expect(
      installOfferOf(facts({ isPromptHeld: true, maxTouchPoints: 10 })),
    ).toEqual(InstallOffer.Unavailable())
  })

  // Chrome on Android before it has made its offer (on a first visit it
  // waits half a minute), and Firefox on Android, which never makes one.
  // The two look the same from the page, and get the same answer.
  test.each([
    ['Chrome on Android, no prompt yet', ANDROID_CHROME],
    ['Firefox on Android', ANDROID_FIREFOX],
  ])('%s: nothing', (_name, userAgent) => {
    expect(installOfferOf({ ...androidPhone, userAgent })).toEqual(
      InstallOffer.Unavailable(),
    )
  })

  // On Apple's phones and tablets no page can start the installation, in
  // any browser, so the person is told how. Every browser there names the
  // device in its user agent.
  test.each([
    ['Safari on an iPhone', IPHONE_SAFARI],
    ['Chrome on an iPhone', IPHONE_CHROME],
    ['Firefox on an iPhone', IPHONE_FIREFOX],
    ['an iPad showing the mobile site', IPAD_MOBILE_SITE],
    ['an iPod touch', IPOD],
  ])('%s: the steps can be told', (_name, userAgent) => {
    expect(installOfferOf({ ...iPhone, userAgent })).toEqual(
      InstallOffer.Explainable(),
    )
  })

  // The iPad that says it is a Mac. A Mac has no touch screen and reports
  // no touch points. An iPad reports five.
  test('an iPad that calls itself a Mac is told the steps', () => {
    expect(
      installOfferOf(
        facts({
          userAgent: MAC_SAFARI,
          maxTouchPoints: 5,
          isCoarsePointer: true,
        }),
      ),
    ).toEqual(InstallOffer.Explainable())
  })

  test('a Mac is offered nothing', () => {
    expect(installOfferOf(facts({ userAgent: MAC_SAFARI }))).toEqual(
      InstallOffer.Unavailable(),
    )
  })

  test('a desktop browser is offered nothing', () => {
    expect(installOfferOf(desktop)).toEqual(InstallOffer.Unavailable())
  })

  // The page is already running from the home screen. There are two signs
  // of that, and either is enough: the `display-mode` media query, which
  // Android and current iOS both answer, and `navigator.standalone`, which
  // is Apple's own and older.
  test.each([
    [
      'display-mode on Android',
      { ...androidPhone, isPromptHeld: true, isStandaloneDisplay: true },
    ],
    ['display-mode on an iPhone', { ...iPhone, isStandaloneDisplay: true }],
    [
      'navigator.standalone on an iPhone',
      { ...iPhone, isNavigatorStandalone: true },
    ],
    [
      'both, on an iPad that calls itself a Mac',
      facts({
        userAgent: MAC_SAFARI,
        maxTouchPoints: 5,
        isCoarsePointer: true,
        isStandaloneDisplay: true,
        isNavigatorStandalone: true,
      }),
    ],
  ])('already on the home screen (%s): nothing', (_name, installed) => {
    expect(installOfferOf(installed)).toEqual(InstallOffer.Unavailable())
  })

  // `Prompting` means the browser's prompt is open. No set of facts says
  // that: only a press of the control leads there (`update` in
  // src/main.ts). Every combination of the facts is tried.
  test('no facts answer that a prompt is open', () => {
    const either = [false, true]
    const answers = [IPHONE_SAFARI, MAC_SAFARI, ANDROID_CHROME, WINDOWS_CHROME]
      .flatMap(userAgent =>
        [0, 5].flatMap(maxTouchPoints =>
          either.flatMap(isStandaloneDisplay =>
            either.flatMap(isNavigatorStandalone =>
              either.flatMap(isCoarsePointer =>
                either.map(isPromptHeld =>
                  installOfferOf({
                    userAgent,
                    maxTouchPoints,
                    isStandaloneDisplay,
                    isNavigatorStandalone,
                    isCoarsePointer,
                    isPromptHeld,
                  }),
                ),
              ),
            ),
          ),
        ),
      )
      .map(offer => offer._tag)

    expect(answers).toHaveLength(128)
    expect(new Set(answers)).toEqual(
      new Set(['Unavailable', 'Promptable', 'Explainable']),
    )
  })
})

// THE BROWSER, STOOD IN FOR
//
// happy-dom has a `navigator` and a `matchMedia`, and they describe a
// desktop. These replace the two with a device of the test's choosing.
// `matchMedia` answers the two questions the module asks and says no to any
// other.
const pretendToBe = (device: Partial<InstallFacts>): void => {
  const described = facts(device)

  vi.stubGlobal('navigator', {
    userAgent: described.userAgent,
    maxTouchPoints: described.maxTouchPoints,
    // Only Apple's browsers have the property at all.
    ...(described.isNavigatorStandalone ? { standalone: true } : {}),
  })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      (query === '(pointer: coarse)' && described.isCoarsePointer) ||
      (query === '(display-mode: standalone)' && described.isStandaloneDisplay),
  }))
}

// The browser's install event, as far as the app uses it: a `prompt()` to
// call and a `userChoice` to wait for. A real one is made by the browser
// and cannot be constructed, so this is an ordinary event with the two
// members added. `outcome` is what the person will answer.
const installEvent = (
  outcome: 'accepted' | 'dismissed' = 'accepted',
): InstallPromptEvent & { prompt: ReturnType<typeof vi.fn> } =>
  Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve({ outcome })),
    userChoice: Promise.resolve({ outcome, platform: 'web' }),
  })

afterEach(() => {
  vi.unstubAllGlobals()
})

// Runs a piece of work against a store of its own, and gives back the
// result.
//
// The two Effects under test ask for the `InstallPrompts` service, so they
// cannot be run until something provides it: `Effect.runPromise` takes
// only an Effect that needs nothing, and the compiler says so. In the app
// the runtime provides it (`resources` in src/entry.ts). Here
// `Effect.provide(installPromptsLayer)` does, for this one run: the Layer
// is built, which makes an empty store, the work runs against it, and the
// store is gone when the run ends. So every test starts with nothing
// held, and none can leave an event for the next.
//
// `use` is handed the store, to put an event in it as the Subscription
// would, and returns the Effect to run. Both happen inside one run, so the
// Effect sees the store the test has just written to.
const withStore = <A>(
  use: (prompts: InstallPromptStore) => Effect.Effect<A, never, InstallPrompts>,
): Promise<A> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const prompts = yield* InstallPrompts

      return yield* use(prompts)
    }).pipe(Effect.provide(installPromptsLayer)),
  )

describe('the store that holds the event', () => {
  test('starts with nothing held', async () => {
    const found = await withStore(prompts =>
      Effect.succeed({ isHeld: prompts.isHeld(), taken: prompts.take() }),
    )

    expect(found.isHeld).toBe(false)
    expect(Option.isNone(found.taken)).toBe(true)
  })

  // `take` hands the event over and leaves the store empty: an event can
  // be used once, so it can be taken once.
  test('hands a held event over once', async () => {
    const event = installEvent()
    const found = await withStore(prompts => {
      prompts.hold(event)

      return Effect.succeed({
        heldBefore: prompts.isHeld(),
        first: prompts.take(),
        heldAfter: prompts.isHeld(),
        second: prompts.take(),
      })
    })

    expect(found.heldBefore).toBe(true)
    expect(Option.getOrUndefined(found.first)).toBe(event)
    expect(found.heldAfter).toBe(false)
    expect(Option.isNone(found.second)).toBe(true)
  })

  // The state is the store's and not the module's: a second store, built
  // from the same Layer, knows nothing of what the first was given. A
  // variable at the top of the module would have failed this.
  test('each store is its own', async () => {
    const first = await withStore(prompts => {
      prompts.hold(installEvent())

      return Effect.succeed(prompts.isHeld())
    })
    const second = await withStore(prompts => Effect.succeed(prompts.isHeld()))

    expect(first).toBe(true)
    expect(second).toBe(false)
  })
})

describe('looking at the device', () => {
  test('an Android phone with no offer from the browser: nothing', async () => {
    pretendToBe(androidPhone)

    expect(await withStore(() => detectInstallOffer)).toEqual(
      InstallOffer.Unavailable(),
    )
  })

  // "A prompt is held" is the one fact that comes from the store and not
  // from the browser.
  test('the same phone once the browser’s event is held: the prompt can be shown', async () => {
    pretendToBe(androidPhone)

    expect(
      await withStore(prompts => {
        prompts.hold(installEvent())

        return detectInstallOffer
      }),
    ).toEqual(InstallOffer.Promptable())
  })

  test('an iPhone: the steps can be told', async () => {
    pretendToBe(iPhone)

    expect(await withStore(() => detectInstallOffer)).toEqual(
      InstallOffer.Explainable(),
    )
  })

  test('an iPhone running from the home screen: nothing', async () => {
    pretendToBe({ ...iPhone, isNavigatorStandalone: true })

    expect(await withStore(() => detectInstallOffer)).toEqual(
      InstallOffer.Unavailable(),
    )
  })

  // A browser without `matchMedia`, or with a `navigator` that is missing
  // what is read from it, must not crash the app: a Command's Effect may
  // not fail. The answer is then the cautious one.
  test('a browser that cannot be read is offered nothing, and nothing throws', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('matchMedia', undefined)

    expect(await withStore(() => detectInstallOffer)).toEqual(
      InstallOffer.Unavailable(),
    )
  })
})

describe('showing the browser’s prompt', () => {
  test('calls prompt() on the held event, once, and reports an acceptance', async () => {
    const event = installEvent('accepted')

    expect(
      await withStore(prompts => {
        prompts.hold(event)

        return showInstallPrompt
      }),
    ).toBe('Accepted')
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  test('reports a dismissal', async () => {
    expect(
      await withStore(prompts => {
        prompts.hold(installEvent('dismissed'))

        return showInstallPrompt
      }),
    ).toBe('Dismissed')
  })

  // Chrome lets an event be used once. So showing the prompt takes the
  // event out of the store, and a second showing finds none: it does not
  // call `prompt()` on a spent event, which would throw. `Effect.all` runs
  // a list of Effects one after another and gives their results in order.
  test('the event is spent: a second showing calls nothing', async () => {
    const event = installEvent('dismissed')

    expect(
      await withStore(prompts => {
        prompts.hold(event)

        return Effect.all([showInstallPrompt, showInstallPrompt])
      }),
    ).toEqual(['Dismissed', 'Unavailable'])
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  test('and the device no longer has a prompt to offer', async () => {
    pretendToBe(androidPhone)

    expect(
      await withStore(prompts => {
        prompts.hold(installEvent('dismissed'))

        return Effect.all([
          detectInstallOffer,
          showInstallPrompt,
          detectInstallOffer,
        ])
      }),
    ).toEqual([
      InstallOffer.Promptable(),
      'Dismissed',
      InstallOffer.Unavailable(),
    ])
  })

  test('with no event held there is nothing to show', async () => {
    expect(await withStore(() => showInstallPrompt)).toBe('Unavailable')
  })

  // The newest event is the one that counts: an older one may be spent.
  test('a second event replaces the first', async () => {
    const first = installEvent()
    const second = installEvent()

    await withStore(prompts => {
      prompts.hold(first)
      prompts.hold(second)

      return showInstallPrompt
    })

    expect(first.prompt).not.toHaveBeenCalled()
    expect(second.prompt).toHaveBeenCalledTimes(1)
  })

  // `prompt()` rejects if the browser no longer accepts the event. The
  // Effect must still succeed, with an answer the app can act on.
  test('a prompt that throws is reported as unavailable', async () => {
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn(() => Promise.reject(new Error('already used'))),
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    })

    expect(
      await withStore(prompts => {
        prompts.hold(event)

        return showInstallPrompt
      }),
    ).toBe('Unavailable')
  })

  // An answer the app does not know is treated as a "no".
  test('an answer that is neither is taken for a dismissal', async () => {
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn(() => Promise.resolve()),
      userChoice: Promise.resolve({ outcome: 'later', platform: 'web' }),
    })

    expect(
      await withStore(prompts => {
        prompts.hold(event)

        return showInstallPrompt
      }),
    ).toBe('Dismissed')
  })
})
