// WHAT EACH PAGE IS CALLED, AND WHERE IT LIVES
//
// Three small functions in `src/view.ts` say, for a route, the page's
// title, its description, and its canonical address: the one address a
// search engine should file the page under, on the live site, whatever
// host the page was read from. They are plain functions of the route, so
// they are tested as plain functions: no component, no Model.
//
// The root's `head` puts their answers into the document. That step is
// tested where the head is: `src/main.story.test.ts` ("the head follows
// the page") for the running app, and `src/entry.server.test.ts` for the
// files the build writes.
import { Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { AppRoute } from './route'
import { canonicalOf, pageDescription, pageTitle } from './view'

// Each page: its route, its title, and its address on the live site. The
// not-found page has no address of its own.
const pages: ReadonlyArray<readonly [AppRoute, string, string | undefined]> = [
  [
    AppRoute.Tuner(),
    'OK Tuner | Chromatic Instrument Tuner',
    'https://www.oktuner.com/',
  ],
  [
    AppRoute.HowTo(),
    'How to use the tuner | OK Tuner',
    'https://www.oktuner.com/how-to',
  ],
  [
    AppRoute.BuiltWith(),
    'Built with | OK Tuner',
    'https://www.oktuner.com/built-with',
  ],
  [AppRoute.Privacy(), 'Privacy | OK Tuner', 'https://www.oktuner.com/privacy'],
  [
    AppRoute.NotFound({ params: { '*': 'nope' } }),
    'Page not found | OK Tuner',
    undefined,
  ],
]

// The title is what a browser tab, a bookmark and a search result show.
// The tuner's page leads with the name; the others lead with their own.
describe('pageTitle', () => {
  test.each(pages)('%o is titled as its page', (route, title) => {
    expect(pageTitle(route)).toBe(title)
  })
})

// The address is always on `www.oktuner.com`, never on the host the page
// happens to be served from: a preview deployment that named itself would
// compete with the real site in a search engine. The not-found page gives
// none, so that no mistyped address is ever filed as a page.
describe('canonicalOf', () => {
  test.each(pages)(
    '%o has its address on the live site, or none',
    (route, _title, canonical) => {
      expect(Option.getOrUndefined(canonicalOf(route))).toBe(canonical)
    },
  )
})

// A search engine shows the description under the title. One shared by
// every page says nothing about any of them.
describe('pageDescription', () => {
  test('every page has one of its own, and none is empty', () => {
    const descriptions = pages.map(([route]) => pageDescription(route))

    expect(new Set(descriptions).size).toBe(pages.length)
    expect(descriptions.every(description => description.length > 20)).toBe(
      true,
    )
  })
})
