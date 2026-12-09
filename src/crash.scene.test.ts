// SCENE TESTS OF THE CRASH SCREEN
//
// The crash screen (`src/crash.ts`) is what a person sees if the app itself
// fails: `src/entry.ts` hands it to the host as the root's `fallback`. Its
// middle part, `Crash.panel`, is also what the root draws in the tuner's
// place if only the tuner fails (`src/app.scene.test.ts`, "a failed
// tuner").
//
// It is drawn when something has already gone wrong, so it is allowed to
// need nothing: it is a view function with no Model, no Messages and no
// handlers, and every link in it is a plain link the browser follows. A
// Scene draws a component, so this file wraps the view in one that has
// nothing else. `src/tuner.scene.test.ts` explains how a Scene reads.
//
// What happens round the screen in a mounted app (the report, the title,
// which links still work) is in `src/crash.mount.test.ts`.
import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import * as Crash from './crash'
import { GITHUB_URL, ISSUES_URL, VERSION } from './site'

// `Schema.Never` as the Message: there is no Message this component could
// be sent, and so no handler the view could attach.
const CrashScreen = Html.component({
  name: 'CrashScreen',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => Crash.view(h),
})

const screen = () => HtmlScene.start(CrashScreen, {})

describe('the crash screen', () => {
  test('has one first-level heading, which names the screen', () => {
    screen()
      .expect(HtmlLocator.role('heading', { level: 1 }))
      .toHaveCount(1)
      .expect(HtmlLocator.role('heading', { level: 1 }))
      .toHaveText('The tuner has stopped')
  })

  // `role="alert"` makes a screen reader say the heading and the sentence
  // the moment the screen replaces the app. Without it the app would simply
  // go quiet.
  test('announces the heading and the message as an alert', () => {
    screen()
      .expect(HtmlLocator.role('alert'))
      .toHaveText(/The tuner has stopped.*Reloading the page starts it again\./)
  })

  // An empty `href` is the address of the page one is on. A button would
  // need a handler, and nothing here may depend on the app still running.
  test('offers one link that loads the page again', () => {
    screen()
      .expect(HtmlLocator.role('link', { name: 'Reload the page' }))
      .toHaveAttributes({ href: '', target: '_top' })
  })

  test('offers a link to the issues page of the repository', () => {
    screen()
      .expect(HtmlLocator.role('link', { name: 'tell us about it on GitHub' }))
      .toHaveAttributes({ href: ISSUES_URL, target: '_top' })
  })

  test('shows the brand, as a link home that still works', () => {
    screen()
      .expect(HtmlLocator.role('link', { name: 'OK Tuner' }))
      .toHaveAttributes({ href: '/', target: '_top' })
  })

  // `target="_top"` is what makes a link work after a crash: the browser
  // Router goes on cancelling clicks on plain links, with no app left to
  // draw the page (`src/crash.mount.test.ts` shows both halves). A link
  // added to the screen without it would be dead, so every link is counted.
  test('has no link without the target', () => {
    const s = screen()
    const links = s.all(Locator.tag('a'))
    expect(links).toHaveLength(3)
    s.expect(
      Locator.tag('a').pipe(Locator.and(Locator.attr('target', '_top'))),
    ).toHaveCount(3)
  })

  // The version is the one thing worth reading out to us in a report.
  test('shows the version', () => {
    screen()
      .expect(Locator.text(`v${VERSION}`, { exact: true }))
      .toExist()
  })

  // The view is given nothing of the failure, so it cannot print it. The
  // words are checked as well, because a sentence about "the error" or
  // "the console" helps nobody who came to tune a guitar.
  test('says nothing of errors, stacks or the console', () => {
    expect(Locator.textOf(screen().root)).not.toMatch(/Error|stack|console/i)
  })

  // Whether a report was sent depends on the hostname and on the network
  // (`src/sentry.ts`). The screen cannot know, so it does not claim it.
  test('does not say the problem was reported', () => {
    expect(Locator.textOf(screen().root)).not.toMatch(/report/i)
  })
})

describe('the crash screen’s title', () => {
  test('is in the pattern of the pages', () => {
    expect(Crash.CRASH_TITLE).toBe('The tuner has stopped | OK Tuner')
  })
})

describe('ISSUES_URL', () => {
  test('is the issues page of the repository', () => {
    expect(ISSUES_URL).toBe(`${GITHUB_URL}/issues`)
    expect(ISSUES_URL).toBe(
      'https://github.com/kevinpeckham/ok-tuner-foldkit/issues',
    )
  })
})
