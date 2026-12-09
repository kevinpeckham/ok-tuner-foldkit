// route.test.ts: the routes, parsed and printed. (Effect UI spike port.)
import { Option } from 'effect'
import { describe, expect, test } from 'vitest'

import {
  AppRoute,
  addressTheRouterKeeps,
  hrefToAppRoute,
  pathToAppRoute,
} from './route'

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

// PLATFORM: the address a visitor arrives with.
//
// Effect UI's Router rewrites an address it counts as "redirected": one with
// a trailing slash, or with a doubled slash. It rewrites it to the route's
// printed form, and a printed route holds only the query fields the route
// declares. Ours declare none, so `/how-to/?utm_source=x` became `/how-to`:
// the campaign fields were gone before Vercel's visit counter read the
// address, and gone on a reload. `addressTheRouterKeeps` gives the address
// the Router will leave alone, with the query string and the fragment as
// they came. The entry module puts it in the address bar before the Router
// starts (src/entry.ts).
describe('addressTheRouterKeeps', () => {
  // `None` means "leave the address bar alone".
  test.each([
    ['/', '', ''],
    ['/how-to', '', ''],
    ['/how-to', '?from=bookmark', ''],
    ['/', '?utm_source=x&utm_medium=y', ''],
    ['/', '', '#frag'],
    ['/no/such/page', '?x=1', ''],
  ])('%s%s%s is left as it is', (pathname, search, hash) => {
    expect(addressTheRouterKeeps({ pathname, search, hash })).toEqual(
      Option.none(),
    )
  })

  test.each([
    ['/how-to/', '', '', '/how-to'],
    ['/how-to/', '?from=bookmark', '', '/how-to?from=bookmark'],
    [
      '/how-to/',
      '?utm_source=x&utm_medium=y',
      '#mic',
      '/how-to?utm_source=x&utm_medium=y#mic',
    ],
    ['/how-to/', '', '#mic', '/how-to#mic'],
    ['//how-to', '?a=1', '', '/how-to?a=1'],
    ['/privacy//', '?a=1', '', '/privacy?a=1'],
    ['/no/such/page/', '?x=1', '', '/no/such/page?x=1'],
  ])(
    '%s%s%s becomes %s, with its query string and fragment',
    (pathname, search, hash, expected) => {
      expect(addressTheRouterKeeps({ pathname, search, hash })).toEqual(
        Option.some(expected),
      )
    },
  )

  // The point of it: what it returns, the Router does not rewrite again.
  test.each(['/how-to/', '//how-to', '/privacy//', '/no/such/page/', '/x//y/'])(
    'the Router has nothing left to change in what %s becomes',
    pathname => {
      const kept = Option.getOrThrow(
        addressTheRouterKeeps({ pathname, search: '?a=1', hash: '' }),
      )
      expect(
        Option.map(AppRoute.resolve(kept), resolved => resolved.redirected),
      ).toEqual(Option.some(false))
    },
  )
})
