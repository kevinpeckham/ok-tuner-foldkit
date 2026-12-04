// crash.scene.test.ts: the crash screen, as a Scene. (Effect UI spike port.)
//
// The screen is a view function, not a component, so the Scene draws it
// through a component that has nothing else: no Model and no Messages, which
// is also what the screen is allowed to need.
import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import * as Crash from './crash'
import { ISSUES_URL, VERSION } from './site'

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

  test('announces the heading and the message as an alert', () => {
    screen()
      .expect(HtmlLocator.role('alert'))
      .toHaveText(/The tuner has stopped.*Reloading the page starts it again\./)
  })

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

  test('shows the brand, as a link home', () => {
    screen()
      .expect(HtmlLocator.role('link', { name: 'OK Tuner' }))
      .toHaveAttributes({ href: '/', target: '_top' })
  })

  test('has no link without the target', () => {
    const s = screen()
    const links = s.all(Locator.tag('a'))
    expect(links).toHaveLength(3)
    s.expect(
      Locator.tag('a').pipe(Locator.and(Locator.attr('target', '_top'))),
    ).toHaveCount(3)
  })

  test('shows the version, and nothing of the error', () => {
    const text = Locator.textOf(screen().root)
    expect(text).toContain(`v${VERSION}`)
    expect(text).not.toMatch(/Error|stack|reported/i)
  })

  test('is titled in the pattern of the pages', () => {
    expect(Crash.CRASH_TITLE).toBe('The tuner has stopped | OK Tuner')
  })
})
