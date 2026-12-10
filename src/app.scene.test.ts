// SCENE TESTS OF THE ROOT: the pages round the tuner
//
// The root component (`AppNoDeps` in `src/main.ts`) draws everything that is
// the same on every page (the header, the footer) and, between them, the
// page the address names. Three of the four pages and the not-found page
// are plain text, drawn by the root itself (`src/page/`). The fourth is the
// tuner, which is a child component.
//
// A Scene draws one component. A child is a leaf in it: the root's view
// says "the tuner goes here, with these props", and the Scene records that
// and draws nothing for it. So this file can say which page is drawn, what
// the text pages say, and what the root hands the tuner. What the tuner
// itself draws is in `src/tuner.scene.test.ts`, and the two together, in
// one running app, are in `src/app.play.test.ts`.
//
// `src/tuner.scene.test.ts` explains how a Scene reads. One step is new
// here:
//
//   childFailure(Child, key, cause)
//                           Fails a child, as the runtime does when the
//                           child's `update` or view throws: the child's
//                           place shows its `fallback`, and the parent is
//                           sent the Message its `onFailure` makes.
//
// and one reading: `Scene.children(view)` lists the children a view places,
// with the props each was given.
import { Cause } from 'effect'
import { HtmlCommand } from 'effect/ui/html'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator, Scene } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { InstallOffer } from './install'
import {
  AppMessage,
  AppNoDeps,
  DetectInstallOffer,
  ShowInstallPrompt,
} from './main'
import { AppRoute, PAGE_HEADING_ID } from './route'
import {
  GITHUB_URL,
  LICENSE_URL,
  LIGHTNING_JAR_URL,
  STEM_SHOVEL_URL,
  VERSION,
} from './site'
import { TUNINGS } from './tuning'
import { Tuner } from './view'

// FIXTURES

// An address no page has. The Router hands the root what it could not
// match, as the route's parameter.
const notFound = AppRoute.NotFound({ params: { '*': 'nope' } })

// A Scene of the root on a page. `init` returns the Command that looks at
// the device for "Add to Home Screen"; it is answered here, so every scene
// begins with nothing pending and with the offer the test names.
const on = (
  route: AppRoute,
  offer: InstallOffer = InstallOffer.Unavailable(),
) =>
  HtmlScene.start(AppNoDeps, { route }).resolve(
    DetectInstallOffer,
    AppMessage.CompletedDetectInstallOffer({ offer }),
  )

type AppScene = ReturnType<typeof on>

const everyPage: ReadonlyArray<readonly [string, AppRoute, string]> = [
  ['tuner', AppRoute.Tuner(), 'Tuner'],
  ['how-to', AppRoute.HowTo(), 'How to Use the Tuner'],
  ['built-with', AppRoute.BuiltWith(), 'Built with'],
  ['privacy', AppRoute.Privacy(), 'Privacy'],
  ['not-found', notFound, 'Page not found'],
]

// LOCATORS

const heading = (name: string, level: number) =>
  HtmlLocator.role('heading', { name, level })
const link = (name: string) => HtmlLocator.role('link', { name })
const backLink = link('Back to the Tuner')
// `Locator.text(string, { exact: true })` finds the innermost element whose
// whole text is the string. Without `exact` it finds the innermost element
// whose text contains it.
const paragraph = (text: string) => Locator.text(text, { exact: true })
// The page between the header and the footer: the `<main>` element.
const page = HtmlLocator.role('main')

// The tuner, as the root's view places it: the children of the view that
// are the Tuner component. Empty on every page but the tuner's.
const tunersOn = (s: AppScene) => Scene.children(s.view, Tuner)

describe('pages', () => {
  test('the tuner page places the tuner, and none of the how-to text', () => {
    const s = on(AppRoute.Tuner())
    expect(tunersOn(s)).toHaveLength(1)
    s.expect(heading('How to Use the Tuner', 1))
      .toBeAbsent()
      .expect(Locator.text('Nothing is recorded.'))
      .toBeAbsent()
  })

  test('the how-to page explains the tuner and links back', () => {
    const s = on(AppRoute.HowTo())
    s.expect(heading('How to Use the Tuner', 1))
      .toExist()
      .expect(Locator.text('Nothing is recorded.'))
      .toExist()
      .expect(heading('Quick Tips', 2))
      .toExist()
      .expect(backLink)
      .toHaveAttribute('href', '/')
    expect(tunersOn(s)).toHaveLength(0)
  })

  // The instruments are taken from the tunings' own labels ("Guitar -
  // Standard"), so a tuning added for a new instrument fails here until the
  // how-to page mentions it.
  test.each([
    ...new Set(
      TUNINGS.filter(tuning => tuning.label.includes(' - ')).map(tuning =>
        tuning.label.slice(0, tuning.label.indexOf(' - ')),
      ),
    ),
  ])('the how-to page names the %s', instrument => {
    const s = on(AppRoute.HowTo())
    expect(Locator.textOf(s.get(page)).toLowerCase()).toContain(
      instrument.toLowerCase(),
    )
  })

  // The page does not repeat the address that was asked for. An address is
  // whatever a stranger typed or linked to, and printing it back puts their
  // words on our page.
  test('an unknown address says so and links back', () => {
    const s = on(notFound)
    s.expect(heading('Page not found', 1))
      .toExist()
      .expect(paragraph('There is no page at this address.'))
      .toExist()
      .expect(backLink)
      .toHaveAttribute('href', '/')
    expect(Locator.textOf(s.root)).not.toContain('nope')
    expect(tunersOn(s)).toHaveLength(0)
  })

  // One `<h1>` a page, and it is where the focus is put when the page
  // changes (`src/main.story.test.ts`, "routing"), so that a screen reader
  // reads the new page's name. `tabindex="-1"` lets a heading take focus
  // from a script without joining the Tab order.
  test.each(everyPage)(
    'the %s page has one first-level heading, which names it and takes focus',
    (_, route, name) => {
      on(route)
        .expect(heading(name, 1))
        .toHaveAttributes({ id: PAGE_HEADING_ID, tabindex: '-1' })
        .expect(HtmlLocator.role('heading', { level: 1 }))
        .toHaveCount(1)
        .expect(Locator.attr('id', PAGE_HEADING_ID))
        .toHaveCount(1)
    },
  )

  // The brand is a link and not a heading: the page's heading is the
  // page's own name. `banner` is the role of the page's `<header>`.
  test.each(everyPage)(
    'the %s page has the brand in its header',
    (_, route) => {
      on(route)
        .expect(
          link('OK Tuner').pipe(Locator.inside(HtmlLocator.role('banner'))),
        )
        .toHaveAttribute('href', '/')
        .expect(HtmlLocator.role('heading', { name: 'OK Tuner' }))
        .toBeAbsent()
    },
  )

  // The tuner needs no visible title. Its heading is drawn off screen
  // (`sr-only`), where a screen reader and the focus still find it.
  test('the tuner page keeps its heading off screen', () => {
    const s = on(AppRoute.Tuner())
    expect(s.get(heading('Tuner', 1)).attrs?.['class']?.split(/\s+/)).toContain(
      'sr-only',
    )
  })
})

// The Privacy page is a promise, and its wording is held here word for
// word where it says what leaves the browser and what stays on the device.
// A change to what the site collects has to change this page in the same
// commit (AGENTS.md, "Privacy").
describe('privacy page', () => {
  test('says what is and is not collected, and by whom', () => {
    const s = on(AppRoute.Privacy())
    s.expect(heading('Privacy', 1)).toExist()
    for (const name of [
      'Your Microphone',
      'Error Reports',
      'Visitor Counts',
      'Page Speed',
    ]) {
      s.expect(heading(name, 2)).toExist()
    }
    s.expect(link('Sentry'))
      .toHaveAttribute('href', 'https://sentry.io')
      .expect(link('Vercel Web Analytics'))
      .toHaveAttribute(
        'href',
        'https://vercel.com/docs/analytics/privacy-policy',
      )
      .expect(link('Vercel Speed Insights'))
      .toHaveAttribute(
        'href',
        'https://vercel.com/docs/speed-insights/privacy-policy',
      )
      .expect(Locator.text('how quickly its pages load and respond'))
      .toExist()
      .expect(
        Locator.text('nothing is shared beyond the two companies named above'),
      )
      .toExist()
      .expect(backLink)
      .toHaveAttribute('href', '/')
    expect(Locator.textOf(s.get(page))).toMatch(/no cookies/i)
    expect(tunersOn(s)).toHaveLength(0)
  })

  test('says that the site’s own files are kept on the device, and how to remove them', () => {
    on(AppRoute.Privacy())
      .expect(heading('What is Saved on Your Device', 2))
      .toExist()
      .expect(
        paragraph(
          'Your chosen tuning and reference pitch are saved in your browser, so they are there next time. They stay on your device. The site sets no cookies.',
        ),
      )
      .toExist()
      .expect(
        paragraph(
          'The site’s own pages and files are kept on your device too, so that the tuner opens without a connection. They are the same for every visitor and hold nothing about you. Clearing this site’s data in your browser removes them, and your saved tuning with them.',
        ),
      )
      .toExist()
  })

  // Since 0.18.0. Effect UI's Router remembers how far each page was
  // scrolled, so that Back returns a reader to the place they left, and it
  // keeps the numbers in the tab's session storage. That is something saved
  // in the browser, and this page's promise is to name everything that is
  // (AGENTS.md, "Privacy").
  test('says that the place on each page is remembered until the tab is closed', () => {
    on(AppRoute.Privacy())
      .expect(
        paragraph(
          'So that Back returns you to the place you left, your browser also remembers how far down each page you had scrolled. It forgets when you close the tab.',
        ),
      )
      .toExist()
  })
})

describe('built-with page', () => {
  test('says what it is, lists what the app is made of, and links back', () => {
    const s = on(AppRoute.BuiltWith())
    s.expect(heading('Built with', 1)).toExist()
    for (const name of ['The App', 'Sound', 'Running It']) {
      s.expect(heading(name, 2)).toExist()
    }
    s.expect(link('Effect UI'))
      .toHaveAttribute('href', 'https://ui.effect.website')
      .expect(link('Effect'))
      .toHaveAttribute('href', 'https://effect.website')
      .expect(backLink)
      .toHaveAttribute('href', '/')
    expect(tunersOn(s)).toHaveLength(0)
  })
})

// `contentinfo` is the role of the page's `<footer>`.
describe('footer', () => {
  const footer = HtmlLocator.role('contentinfo')
  const inFooter = (name: string) => link(name).pipe(Locator.inside(footer))

  test.each(everyPage)(
    'the %s page has the footer, with its links',
    (_, route) => {
      on(route)
        .expect(
          Locator.text(
            'ad-free, open-source and privacy-respecting. Safe for all ages.',
          ).pipe(Locator.inside(footer)),
        )
        .toExist()
        .expect(
          Locator.text('© 2026 Lightning Jar.').pipe(Locator.inside(footer)),
        )
        .toExist()
        .expect(inFooter('Privacy'))
        .toHaveAttribute('href', '/privacy')
        .expect(inFooter('Apache 2.0 license'))
        .toHaveAttribute('href', LICENSE_URL)
        .expect(inFooter('Built with Effect UI'))
        .toHaveAttribute('href', '/built-with')
        .expect(inFooter('GitHub'))
        .toHaveAttribute('href', GITHUB_URL)
        .expect(inFooter('Lightning Jar'))
        .toHaveAttribute('href', LIGHTNING_JAR_URL)
        .expect(inFooter('Stem Shovel'))
        .toHaveAttribute('href', STEM_SHOVEL_URL)
        .expect(paragraph(`v${VERSION}`).pipe(Locator.inside(footer)))
        .toExist()
    },
  )

  // The version comes from `package.json` at build time. A build that lost
  // it would print "vundefined", which the test above would also print.
  test('the version is a release number', () => {
    on(AppRoute.Tuner())
      .expect(paragraph(`v${VERSION}`).pipe(Locator.inside(footer)))
      .toHaveText(/^v\d+\.\d+\.\d+$/)
  })
})

// What the root hands the tuner, and that it hands it to nothing else. The
// "Add to Home Screen" control is drawn by the tuner from its `installOffer`
// prop (`src/tuner.scene.test.ts`, "add to home screen"), so "no control on
// the other pages" is "no tuner on the other pages".
describe('add to home screen', () => {
  const control = HtmlLocator.role('button', { name: 'Add to Home Screen' })

  describe('on the tuner page', () => {
    test.each([
      ['nothing', InstallOffer.Unavailable()],
      ['the prompt', InstallOffer.Promptable()],
      ['the steps', InstallOffer.Explainable()],
    ])('the tuner is handed %s as the offer', (_name, offer) => {
      const tuners = tunersOn(on(AppRoute.Tuner(), offer))
      expect(tuners).toHaveLength(1)
      expect(tuners[0]?.props).toEqual({ installOffer: offer })
    })

    // The tuner asks for the browser's prompt with an event, because the
    // root holds the prompt. `childEmit` is the tuner emitting it.
    test('the tuner asks for the prompt, and is then handed "prompt open"', () => {
      const s = on(AppRoute.Tuner(), InstallOffer.Promptable()).childEmit(
        Tuner,
        '/',
        { _tag: 'RequestedInstallPrompt' },
      )
      s.expectExact(ShowInstallPrompt.make())
      expect(tunersOn(s)[0]?.props).toEqual({
        installOffer: InstallOffer.Prompting(),
      })
    })
  })

  describe('on the other pages', () => {
    test.each([
      ['/how-to', InstallOffer.Promptable(), AppRoute.HowTo()],
      ['/how-to', InstallOffer.Explainable(), AppRoute.HowTo()],
      ['/built-with', InstallOffer.Promptable(), AppRoute.BuiltWith()],
      ['/privacy', InstallOffer.Explainable(), AppRoute.Privacy()],
      ['/nope', InstallOffer.Promptable(), notFound],
    ])('%s, with %o on offer: no control', (_path, offer, route) => {
      const s = on(route, offer)
      s.expect(control).toBeAbsent()
      expect(tunersOn(s)).toHaveLength(0)
    })
  })

  describe('the how-to page', () => {
    test('has a tip about the home screen', () => {
      on(AppRoute.HowTo())
        .expect(
          paragraph(
            'On a phone or tablet you can add the tuner to your home screen, where it opens like an app: use Add to Home Screen under the tuner if it is there, or look for it in your browser’s menu.',
          ),
        )
        .toExist()
    })

    test('has a tip about using the tuner without a connection', () => {
      on(AppRoute.HowTo())
        .expect(
          paragraph(
            'The tuner works without a connection once it has been opened with one, so it can be used in a rehearsal room with no signal. A browser may clear what it keeps for a site that has not been opened in a while: open the tuner once before you go, to be sure.',
          ),
        )
        .toExist()
    })
  })
})

// A FAILED TUNER
//
// If the tuner's `update` or view throws, the runtime stops the tuner and
// nothing else: the root draws the tuner's `fallback` where the tuner was,
// and is told, so it can change the page's title. The report to Sentry is
// not the root's work: the runtime records the failure in its log, and the
// log is what reports it (`src/crash.report.test.ts`).
// The header, the footer and their links are the root's and go on working,
// which is the difference from a crash of the whole app
// (`src/crash.scene.test.ts`). `src/app.play.test.ts` makes a reading throw
// in a running app and sees the same.
describe('a failed tuner', () => {
  const failing = () =>
    on(AppRoute.Tuner()).childFailure(
      Tuner,
      '/',
      Cause.die(new Error('the reading threw')),
    )

  test('the panel is drawn in the tuner’s place, and the root’s one Command is the focus', () => {
    // `expectExact` passes only if this is the one Command pending. Were
    // the root to report the failure too, with a Command of its own, Sentry
    // would be sent the same failure twice.
    failing()
      .expectExact(HtmlCommand.Focus)
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.role('alert'))
      .toHaveText(/The tuner has stopped.*Reloading the page starts it again\./)
      .expect(link('Reload the page'))
      .toHaveAttribute('href', '')
  })

  // Two first-level headings would be one too many: the panel's heading
  // names what happened, so the page's own heading, the word "Tuner", is
  // left out while the panel shows. The panel's heading takes its place in
  // full: it carries the id and the `tabindex` of a page's heading, so that
  // the focus can be put on it (`src/main.story.test.ts`, "a failed
  // tuner").
  test('the rest of the page is still there, the header and the footer, with the panel’s heading as the one heading', () => {
    failing()
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(link('OK Tuner').pipe(Locator.inside(HtmlLocator.role('banner'))))
      .toHaveAttribute('href', '/')
      .expect(HtmlLocator.role('heading', { level: 1 }))
      .toHaveCount(1)
      .expect(Locator.attr('id', PAGE_HEADING_ID))
      .toHaveText('The tuner has stopped')
      .expect(Locator.attr('id', PAGE_HEADING_ID))
      .toHaveAttribute('tabindex', '-1')
      .expect(
        link('Privacy').pipe(Locator.inside(HtmlLocator.role('contentinfo'))),
      )
      .toHaveAttribute('href', '/privacy')
  })
})
