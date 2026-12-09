// main.story.test.ts: the root component's rules, as Stories. (Spike port.)
//
// The routing, "Add to Home Screen" and crash parts of the Foldkit
// `src/story.test.ts`, against the root component (`src/main.ts`).
//
// What has no counterpart, and why:
//   - "clicking a link changes the address": there is no `ClickedLink`
//     Message. The browser Router follows a plain anchor by itself, so the
//     rule is tested where it lives, in a Play with a Router
//     (`src/app.play.test.ts`).
//   - "leaving the tuner page switches the tuner off": the tuner is a child
//     that unmounts with its page. Also in the Play.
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

  test('an unknown address has no canonical address and is not indexed', () => {
    const head = Story.head(AppNoDeps, on(notFound).model, { route: notFound })
    expect(titleOf(notFound)).toEqual(Head.title('Page not found | OK Tuner'))
    expect(head.some(entry => entry._tag === 'Link')).toBe(false)
    expect(head).toContainEqual(
      HtmlHead.meta({ name: 'robots', content: 'noindex' }),
    )
  })
})

describe('add to home screen', () => {
  describe('looking at the device', () => {
    test.each(everyOffer)(
      'a look that finds %s is believed',
      (_name, offer) => {
        expect(on(AppRoute.Tuner(), offer).model.installOffer).toEqual(offer)
      },
    )

    test('a look that claims the prompt is open is not believed', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable()).send(
        AppMessage.CompletedDetectInstallOffer({
          offer: InstallOffer.Prompting(),
        }),
      )
      expect(s.model.installOffer).toEqual(InstallOffer.Promptable())
    })

    test.each(everyOffer)(
      'while the prompt is open, a look that finds %s changes nothing',
      (_name, offer) => {
        const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
          .send(AppMessage.RequestedInstallPromptTuner())
          .keepPending(ShowInstallPrompt)
          .send(AppMessage.CompletedDetectInstallOffer({ offer }))
        expect(s.model.installOffer).toEqual(InstallOffer.Prompting())
      },
    )
  })

  test('the browser offers its prompt: the app looks again', () => {
    on(AppRoute.HowTo())
      .send(AppMessage.OfferedInstallPrompt())
      .expectExact(DetectInstallOffer.make())
      .resolve(
        DetectInstallOffer,
        AppMessage.CompletedDetectInstallOffer({
          offer: InstallOffer.Promptable(),
        }),
      )
      .check(({ model }) => {
        expect(model.installOffer).toEqual(InstallOffer.Promptable())
      })
  })

  describe('pressing the control', () => {
    test('can prompt: the prompt is asked for, once', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .expectExact(ShowInstallPrompt.make())
      expect(s.model.installOffer).toEqual(InstallOffer.Prompting())
      s.keepPending(ShowInstallPrompt)
        .send(AppMessage.RequestedInstallPromptTuner())
        .expectExact(ShowInstallPrompt.make())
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

  describe('the prompt is answered', () => {
    test.each(['Accepted', 'Dismissed', 'Unavailable'] as const)(
      '%s: the control goes, and the app looks at the device again',
      outcome => {
        const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
          .send(AppMessage.RequestedInstallPromptTuner())
          .resolve(
            ShowInstallPrompt,
            AppMessage.CompletedShowInstallPrompt({ outcome }),
          )
          .expectExact(DetectInstallOffer.make())
        expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
      },
    )

    test('dismissed, and the browser offers again: the control comes back', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable())
        .send(AppMessage.RequestedInstallPromptTuner())
        .resolve(
          ShowInstallPrompt,
          AppMessage.CompletedShowInstallPrompt({ outcome: 'Dismissed' }),
        )
        .resolve(
          DetectInstallOffer,
          AppMessage.CompletedDetectInstallOffer({
            offer: InstallOffer.Promptable(),
          }),
        )
      expect(s.model.installOffer).toEqual(InstallOffer.Promptable())
    })
  })

  test.each(everyOffer)(
    'the app is installed while %s is offered: the control goes',
    (_name, offer) => {
      const s = on(AppRoute.Tuner(), offer).send(AppMessage.InstalledApp())
      expect(s.model.installOffer).toEqual(InstallOffer.Unavailable())
    },
  )
})

describe('a failed tuner', () => {
  const failed = AppMessage.FailedTuner()

  // PLATFORM: the report is not this component's to make. The runtime's own
  // record of the failure is what reports it, with the Model and the Message
  // (src/crash.report.test.ts). A Story fails on a Command that nobody
  // settled, so this test also shows that the root issues none.
  test('the title says the tuner has stopped, and the root runs no Command for it', () => {
    const s = on(AppRoute.Tuner()).send(failed)
    expect(s.model.hasTunerFailed).toBe(true)
    expect(
      Story.head(AppNoDeps, s.model, { route: AppRoute.Tuner() }),
    ).toContainEqual(Head.title(CRASH_TITLE))
  })

  test('another page clears it', () => {
    const s = on(AppRoute.Tuner())
      .send(failed)
      .send(AppMessage.ChangedRoute({ route: AppRoute.Privacy() }))
      .resolve(HtmlCommand.Focus, { found: true })
    expect(s.model.hasTunerFailed).toBe(false)
  })
})
