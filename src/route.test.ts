// route.test.ts: the routes, parsed and printed. (Effect UI spike port.)
import { Option } from 'effect'
import { describe, expect, test } from 'vitest'

import { AppRoute, hrefToAppRoute, pathToAppRoute } from './route'

const routeOf = (raw: string): AppRoute =>
  Option.getOrThrowWith(
    hrefToAppRoute(raw),
    () => new Error(`Not an address: ${raw}`),
  )

describe('the routes', () => {
  test('print the path of each page', () => {
    expect(AppRoute.Tuner.href()).toBe('/')
    expect(AppRoute.HowTo.href()).toBe('/how-to')
    expect(AppRoute.BuiltWith.href()).toBe('/built-with')
    expect(AppRoute.Privacy.href()).toBe('/privacy')
  })
})

describe('hrefToAppRoute', () => {
  test.each(['http://localhost/', 'https://www.oktuner.com'])(
    '%s is the tuner',
    raw => {
      expect(routeOf(raw)).toStrictEqual(AppRoute.Tuner())
    },
  )

  test.each([
    'http://localhost/how-to',
    'http://localhost/how-to/',
    'http://localhost/how-to?x=1#y',
  ])('%s is the how-to page', raw => {
    expect(routeOf(raw)).toStrictEqual(AppRoute.HowTo())
  })

  test.each(['http://localhost/built-with', 'http://localhost/built-with/'])(
    '%s is the built-with page',
    raw => {
      expect(routeOf(raw)).toStrictEqual(AppRoute.BuiltWith())
    },
  )

  test('http://localhost/privacy is the privacy page', () => {
    expect(routeOf('http://localhost/privacy')).toStrictEqual(
      AppRoute.Privacy(),
    )
  })

  // The catch-all keeps what it matched under `*`, without the leading
  // slash. Foldkit's `NotFound` kept `path`, with it.
  test.each([
    ['http://localhost/nope', 'nope'],
    ['http://localhost/how-to/extra', 'how-to/extra'],
    ['http://localhost/How-To', 'How-To'],
  ])('%s is not found', (raw, rest) => {
    expect(routeOf(raw)).toStrictEqual(
      AppRoute.NotFound({ params: { '*': rest } }),
    )
  })

  test('something that is not an address is no route', () => {
    expect(hrefToAppRoute('not an address')).toEqual(Option.none())
  })

  // A trailing slash is the same page, and the Router then redirects to the
  // address without it: `resolve` says so.
  test('a trailing slash is the same page, to be redirected', () => {
    expect(pathToAppRoute('/how-to/')).toStrictEqual(AppRoute.HowTo())
    expect(
      Option.map(AppRoute.resolve('/how-to/'), resolved => resolved.redirected),
    ).toEqual(Option.some(true))
  })
})
