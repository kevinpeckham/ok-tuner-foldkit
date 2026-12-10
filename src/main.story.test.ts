// STORY TESTS OF THE ROOT: the pages, the home screen and a failed tuner
//
// The root component (`AppNoDeps` in `src/main.ts`) holds three things: the
// page the address names, what the device offers for "Add to Home Screen",
// and whether the tuner has failed. Its `update` is tested here one Message
// at a time. `src/tuner.story.test.ts` explains how a Story reads.
//
// The tuner is a child component with a Model of its own, which the root's
// `update` cannot reach. So a rule such as "an answer to the install prompt
// leaves the tuner alone" has no test here: there is nothing the root could
// do to break it. What passes between the two is small and is tested from
// both sides: the root hands the tuner the offer as a prop
// (`src/app.scene.test.ts`), and the tuner asks the root for the browser's
// prompt with an event (`RequestedInstallPromptTuner` below).
//
// Two things a reader might look for here are elsewhere, because they are
// not `update`'s doing:
//   - A clicked link. The Router follows a plain link by itself and tells
//     the root the new route (`ChangedRoute`). The click, the address bar
//     and Back are in `src/app.play.test.ts`.
//   - Leaving the tuner's page switches the tuner off. The tuner is drawn
//     only on its page, so leaving unmounts it, and the runtime closes what
//     it held open. Also in the Plays.
import { Head } from 'effect/ui'
import { HtmlCommand, HtmlHead } from 'effect/ui/html'
import { Story } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { CRASH_TITLE } from './crash'
import { InstallOffer } from './install'
import {
  AppMessage,
  AppNoDeps,
  DetectInstallOffer,
  ShowInstallPrompt,
} from './main'
import { AppRoute } from './route'
import { SITE_ORIGIN } from './site'

// FIXTURES

// An address no page has. The Router hands the root what it could not
// match, as the route's parameter.
const notFound = AppRoute.NotFound({ params: { '*': 'nope' } })

// A Story from `init` on a page, with `init`'s look at the device answered.
const on = (
  route: AppRoute,
  offer: InstallOffer = InstallOffer.Unavailable(),
) =>
  Story.start(AppNoDeps, { route }).resolve(
    DetectInstallOffer,
    AppMessage.CompletedDetectInstallOffer({ offer }),
  )

const everyOffer: ReadonlyArray<readonly [string, InstallOffer]> = [
  ['nothing', InstallOffer.Unavailable()],
  ['the prompt', InstallOffer.Promptable()],
  ['the steps', InstallOffer.Explainable()],
]

// `init` is given the route as a prop: the Router has already read the
// address by the time the root starts.
describe('init', () => {
  test('the app starts on the page its address names', () => {
    expect(
      Story.start(AppNoDeps, { route: AppRoute.HowTo() }).model.route,
    ).toEqual(AppRoute.HowTo())
    expect(Story.start(AppNoDeps, { route: notFound }).model.route).toEqual(
      notFound,
    )
  })

  test('it offers nothing for the home screen yet, and looks at the device', () => {
    const s = Story.start(AppNoDeps, { route: AppRoute.Tuner() })
    expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
    s.expectExact(DetectInstallOffer.make())
  })

  test('it follows the address and listens for the two install events, always', () => {
    const s = on(AppRoute.Tuner())
    expect(s.subscriptions).toHaveLength(3)
    expect(s.subscriptions).toContain('installPromptOffers')
    expect(s.subscriptions).toContain('installations')
  })
})

// The Router tells the root about a new address with `ChangedRoute`. A new
// page takes the keyboard focus to its heading, so that a screen reader
// reads the page's name and Tab starts from the top of it. That is a
// Command, `HtmlCommand.Focus`, which the runtime runs once the new page is
// drawn. `preventScroll` leaves the scrolling to the Router, which has
// already gone to the top.
describe('routing', () => {
  test.each([
    ['the tuner to the how-to page', AppRoute.Tuner(), AppRoute.HowTo()],
    ['the how-to page to the tuner', AppRoute.HowTo(), AppRoute.Tuner()],
    ['the tuner to an unknown address', AppRoute.Tuner(), notFound],
    ['privacy to built-with', AppRoute.Privacy(), AppRoute.BuiltWith()],
  ])(
    'going from %s shows the page and moves focus to its heading',
    (_name, from, to) => {
      const s = on(from)
        .send(AppMessage.ChangedRoute({ route: to }))
        .expectExact(HtmlCommand.Focus)
      expect(s.pending[0]?.command.args).toMatchObject({
        options: { preventScroll: true },
      })
      s.resolve(HtmlCommand.Focus, { found: true })
      expect(s.model.route).toEqual(to)
    },
  )

  // An address can change without the page changing: a link to the page
  // one is on, or a query string added by another site. Moving the focus
  // then would take a keyboard user away from what they were doing.
  test('an address change that stays on the page moves no focus', () => {
    const s = on(AppRoute.Tuner())
      .send(AppMessage.ChangedRoute({ route: AppRoute.Tuner() }))
      .expectNone()
    expect(s.model.route).toEqual(AppRoute.Tuner())
  })

  test('one unknown address to another is the same page', () => {
    on(notFound)
      .send(
        AppMessage.ChangedRoute({
          route: AppRoute.NotFound({ params: { '*': 'other' } }),
        }),
      )
      .expectNone()
  })
})

// The page's `<head>`: its title, its canonical address and whether a
// search engine may index it. `Story.head` runs the component's `head`
// function on a Model, as the runtime does after every `update` and as the
// build does for each prerendered file (`src/entry.server.test.ts` checks
// the files themselves).
describe('the head follows the page', () => {
  const titleOf = (route: AppRoute) =>
    Story.head(AppNoDeps, on(route).model, { route }).find(
      entry => entry._tag === 'Title',
    )

  test.each([
    [AppRoute.Tuner(), 'OK Tuner | Chromatic Instrument Tuner', '/'],
    [AppRoute.HowTo(), 'How to use the tuner | OK Tuner', '/how-to'],
    [AppRoute.BuiltWith(), 'Built with | OK Tuner', '/built-with'],
    [AppRoute.Privacy(), 'Privacy | OK Tuner', '/privacy'],
  ])('%o has its title and its canonical address', (route, title, path) => {
    const head = Story.head(AppNoDeps, on(route).model, { route })
    expect(head).toContainEqual(Head.title(title))
    expect(head).toContainEqual(
      HtmlHead.link({ rel: 'canonical', href: `${SITE_ORIGIN}${path}` }),
    )
    expect(head).not.toContainEqual(
      HtmlHead.meta({ name: 'robots', content: 'noindex' }),
    )
  })

  // A canonical address says "this is the address of this content". The
  // not-found page has none to give, and must not be indexed under whatever
  // address was mistyped.
  test('an unknown address has no canonical address and is not indexed', () => {
    const head = Story.head(AppNoDeps, on(notFound).model, { route: notFound })
    expect(titleOf(notFound)).toEqual(Head.title('Page not found | OK Tuner'))
    expect(head.some(entry => entry._tag === 'Link')).toBe(false)
    expect(head).toContainEqual(
      HtmlHead.meta({ name: 'robots', content: 'noindex' }),
    )
  })
})

// WHAT THE DEVICE OFFERS
//
// `installOffer` is what the "Add to Home Screen" control under the tuner
// can do (`src/install.ts` says how a device is read):
//
//   Unavailable   nothing: no control.
//   Promptable    the browser has handed the page its install prompt.
//   Prompting     that prompt is open, waiting for an answer.
//   Explainable   an iPhone or iPad: the steps can only be told.
//
// Three things change it. `DetectInstallOffer` looks at the device and
// reports what it found. The browser's two events arrive as Messages
// (`OfferedInstallPrompt`, `InstalledApp`). And the tuner's control asks for
// the prompt (`RequestedInstallPromptTuner`), which `ShowInstallPrompt`
// shows and reports the answer to.
describe('add to home screen', () => {
  const looked = (offer: InstallOffer) =>
    AppMessage.CompletedDetectInstallOffer({ offer })

  // The prompt is open: the control was pressed and the browser has not
  // answered. The Command that shows the prompt is set aside, pending.
  const prompting = () =>
    on(AppRoute.Tuner(), InstallOffer.Promptable())
      .send(AppMessage.RequestedInstallPromptTuner())
      .keepPending(ShowInstallPrompt)

  describe('looking at the device', () => {
    test.each(everyOffer)(
      'a look that finds %s is believed',
      (_name, offer) => {
        expect(on(AppRoute.Tuner(), offer).model.installOffer).toEqual(offer)
      },
    )

    // The device is looked at more than once in a visit, and the last look
    // wins: nothing of an earlier answer is kept.
    test.each([
      [
        'a prompt arrives',
        InstallOffer.Unavailable(),
        InstallOffer.Promptable(),
      ],
      [
        'the prompt is gone',
        InstallOffer.Promptable(),
        InstallOffer.Unavailable(),
      ],
      [
        'an iPhone is now on the home screen',
        InstallOffer.Explainable(),
        InstallOffer.Unavailable(),
      ],
    ])('%s: the new answer replaces the old', (_name, before, after) => {
      const s = on(AppRoute.Tuner(), before).send(looked(after)).expectNone()
      expect(s.model.installOffer).toEqual(after)
    })

    // "The prompt is open" is something only this component can know: it
    // is true between asking for the prompt and hearing the answer. A look
    // at the device cannot find it, and one that said so would disable the
    // control with nothing to enable it again.
    test.each(everyOffer)(
      'when %s is offered, a look that claims the prompt is open is not believed',
      (_name, offer) => {
        const s = on(AppRoute.Tuner(), offer)
          .send(looked(InstallOffer.Prompting()))
          .expectNone()
        expect(s.model.installOffer).toEqual(offer)
      },
    )

    // And while it is open, a look is set aside whatever it found. The
    // browser's event can arrive in that time and start one, and its answer
    // must not take the control out from under an open prompt.
    test.each(everyOffer)(
      'while the prompt is open, a look that finds %s changes nothing',
      (_name, offer) => {
        const s = prompting().send(looked(offer))
        expect(s.model.installOffer).toEqual(InstallOffer.Prompting())
      },
    )
  })

  // `beforeinstallprompt`. The Message carries nothing: the event itself is
  // held in a service (`InstallPrompts`), because it is not data and cannot
  // go in a Model. All `update` does is look at the device again, and the
  // look says whether a prompt is now held.
  describe('the browser offers its prompt', () => {
    const everyOfferAndPrompting: ReadonlyArray<
      readonly [string, () => ReturnType<typeof on>]
    > = [
      ...everyOffer.map(
        ([name, offer]) => [name, () => on(AppRoute.Tuner(), offer)] as const,
      ),
      ['an open prompt', prompting],
    ]

    test.each(everyOfferAndPrompting)(
      'with %s on offer: the device is looked at again, and nothing changes yet',
      (_name, start) => {
        const s = start()
        const before = s.model
        s.send(AppMessage.OfferedInstallPrompt())
        expect(s.pending.map(pending => pending.command.name)).toContain(
          'app/DetectInstallOffer',
        )
        expect(s.model).toEqual(before)
      },
    )

    // The event arrives on every page, not only the tuner's, so the offer
    // is ready when the person gets there.
    test('on another page the device is looked at all the same', () => {
      on(AppRoute.HowTo())
        .send(AppMessage.OfferedInstallPrompt())
        .expectExact(DetectInstallOffer.make())
    })

    test('on a phone the control can now prompt', () => {
      const s = on(AppRoute.Tuner())
        .send(AppMessage.OfferedInstallPrompt())
        .resolve(DetectInstallOffer, looked(InstallOffer.Promptable()))
      expect(s.model.installOffer).toEqual(InstallOffer.Promptable())
    })

    // Chrome on a desktop fires the same event. The look at the device
    // answers "nothing" there (the control is for phones and tablets), and
    // that answer is believed like any other.
    test('on a desktop there is still nothing', () => {
      const s = on(AppRoute.Tuner())
        .send(AppMessage.OfferedInstallPrompt())
        .resolve(DetectInstallOffer, looked(InstallOffer.Unavailable()))
      expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
    })
  })

  describe('pressing the control', () => {
    test('can prompt: the prompt is asked for, once', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .expectExact(ShowInstallPrompt.make())
      expect(s.model.installOffer).toEqual(InstallOffer.Prompting())
    })

    // A browser's install event can be used once. The control is disabled
    // while the prompt is open, and this is the same rule in `update`, for
    // a press that gets through anyway: still one Command, the first.
    test('prompt open: a second press does nothing', () => {
      const s = prompting()
      const before = s.model
      s.send(AppMessage.RequestedInstallPromptTuner())
      expect(s.model).toEqual(before)
      expect(s.pending).toHaveLength(1)
    })

    test.each([
      ['nothing is offered', InstallOffer.Unavailable()],
      ['only the steps can be shown', InstallOffer.Explainable()],
    ])('when %s, nothing is asked for', (_name, offer) => {
      const s = on(AppRoute.Tuner(), offer)
        .send(AppMessage.RequestedInstallPromptTuner())
        .expectNone()
      expect(s.model.installOffer).toEqual(offer)
    })
  })

  // Whatever the answer, the event is spent, so the control goes. Then the
  // device is looked at again: Chrome may hand over a new event after a
  // dismissal, and the look is what finds it.
  describe('the prompt is answered', () => {
    const answered = (outcome: 'Accepted' | 'Dismissed' | 'Unavailable') =>
      AppMessage.CompletedShowInstallPrompt({ outcome })

    test.each(['Accepted', 'Dismissed', 'Unavailable'] as const)(
      '%s: the control goes, and the app looks at the device again',
      outcome => {
        const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
          .send(AppMessage.RequestedInstallPromptTuner())
          .resolve(ShowInstallPrompt, answered(outcome))
          .expectExact(DetectInstallOffer.make())
        expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
      },
    )

    test('dismissed, and the browser has offered again: the control comes back', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .resolve(ShowInstallPrompt, answered('Dismissed'))
        .resolve(DetectInstallOffer, looked(InstallOffer.Promptable()))
      expect(s.model.installOffer).toEqual(InstallOffer.Promptable())
    })

    test('dismissed, and the browser offers again later: the control comes back then', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .resolve(ShowInstallPrompt, answered('Dismissed'))
        .resolve(DetectInstallOffer, looked(InstallOffer.Unavailable()))
      expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
      s.send(AppMessage.OfferedInstallPrompt()).resolve(
        DetectInstallOffer,
        looked(InstallOffer.Promptable()),
      )
      expect(s.model.installOffer).toEqual(InstallOffer.Promptable())
    })

    // An answer can only follow a press, but `update` must not depend on
    // that. With no prompt open an answer takes nothing away: the offer is
    // left for the look that follows to confirm.
    test.each(everyOffer)(
      'when %s is offered, an answer with no prompt open leaves the offer alone',
      (_name, offer) => {
        const s = on(AppRoute.Tuner(), offer)
        const before = s.model
        s.send(answered('Accepted')).expectExact(DetectInstallOffer.make())
        expect(s.model).toEqual(before)
        s.resolve(DetectInstallOffer, looked(offer))
        expect(s.model).toEqual(before)
      },
    )
  })

  // `appinstalled`. There is nothing left to offer.
  describe('the app is installed', () => {
    test.each(everyOffer)(
      'while %s is offered: the control goes',
      (_name, offer) => {
        const s = on(AppRoute.Tuner(), offer)
          .send(AppMessage.InstalledApp())
          .expectNone()
        expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
      },
    )

    test('while the prompt is open: the control goes', () => {
      const s = prompting().send(AppMessage.InstalledApp())
      expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
    })

    // Accepting the prompt produces two pieces of news, the answer and
    // `appinstalled`, and a browser may deliver them in either order.
    test('after an accepted prompt, in either order, nothing is offered', () => {
      const accepted = AppMessage.CompletedShowInstallPrompt({
        outcome: 'Accepted',
      })
      const nothingFound = looked(InstallOffer.Unavailable())

      const installedFirst = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .keepPending(ShowInstallPrompt)
        .send(AppMessage.InstalledApp())
        .resolve(ShowInstallPrompt, accepted)
        .resolve(DetectInstallOffer, nothingFound)
      expect(installedFirst.model.installOffer).toEqual(
        InstallOffer.Unavailable(),
      )

      const answeredFirst = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .resolve(ShowInstallPrompt, accepted)
        .resolve(DetectInstallOffer, nothingFound)
        .send(AppMessage.InstalledApp())
      expect(answeredFirst.model.installOffer).toEqual(
        InstallOffer.Unavailable(),
      )
    })
  })
})

// The tuner's `update` or view threw. The runtime has already stopped the
// tuner and drawn its fallback (`src/app.scene.test.ts`, "a failed tuner");
// the root is told with `FailedTuner`, and says so in the title, which is
// what a person with the tab in the background sees. It also moves the
// keyboard's focus to the panel's heading.
describe('a failed tuner', () => {
  const failed = AppMessage.FailedTuner()

  // The report is not this component's to make. The runtime's own record of
  // the failure is what reports it, with the Model and the Message
  // (src/crash.report.test.ts). `expectExact` fails on any other Command, so
  // this test also shows that the root issues no report of its own.
  //
  // The one Command is the focus. A failed tuner is taken off the page, and
  // the control the keyboard was on, most likely On / Off, goes with it. A
  // browser then has no focused element, and where the next Tab lands is the
  // browser's guess: Chrome went on to the footer, past "Reload the page".
  // So the focus is put on the panel's heading, as it is put on a new page's
  // heading, and Tab goes on from there to the panel's two links.
  test('the title says the tuner has stopped, and the focus goes to the panel’s heading', () => {
    const s = on(AppRoute.Tuner()).send(failed).expectExact(HtmlCommand.Focus)
    expect(s.pending[0]?.command.args).toMatchObject({
      options: { preventScroll: true },
    })
    s.resolve(HtmlCommand.Focus, { found: true })
    expect(s.model.hasTunerFailed).toBe(true)
    expect(
      Story.head(AppNoDeps, s.model, { route: AppRoute.Tuner() }),
    ).toContainEqual(Head.title(CRASH_TITLE))
  })

  // The failure belongs to that tuner. Leaving the page unmounts it, and
  // coming back draws a new one, so the title must not go on saying the
  // tuner has stopped.
  test('another page clears it', () => {
    const s = on(AppRoute.Tuner())
      .send(failed)
      .resolve(HtmlCommand.Focus, { found: true })
      .send(AppMessage.ChangedRoute({ route: AppRoute.Privacy() }))
      .resolve(HtmlCommand.Focus, { found: true })
    expect(s.model.hasTunerFailed).toBe(false)
  })
})
