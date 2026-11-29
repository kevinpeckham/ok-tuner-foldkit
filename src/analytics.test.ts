import { afterEach, describe, expect, test, vi } from 'vitest'

// analytics.test.ts: the tests for src/analytics.ts, which counts visits
// and measures page speed on the live site.
//
// The module's two start functions each have one side effect: they ask one
// of Vercel's packages to add a script to the page. A test must not do that
// for real, so `vi.mock` swaps each package for a stand-in whose function
// only records that it was called. Vitest hoists `vi.mock` above the
// imports, so the module under test gets the stand-ins.
import { inject } from '@vercel/analytics'
import { injectSpeedInsights } from '@vercel/speed-insights'

import {
  NOT_FOUND_ROUTE,
  SPEED_INSIGHTS_SCRIPT,
  measuredRouteOf,
  measuresFrom,
  startAnalytics,
  startSpeedInsights,
} from './analytics'
import { pagePaths } from './entry.server'

vi.mock('@vercel/analytics', () => ({ inject: vi.fn() }))
vi.mock('@vercel/speed-insights', () => ({ injectSpeedInsights: vi.fn() }))

// The hostnames of the live site, as `PRODUCTION_HOSTNAMES` in
// src/sentry.ts lists them. Written out again here on purpose: a hostname
// dropped from that list by mistake fails a test.
const LIVE_HOSTNAMES = [
  'www.oktuner.com',
  'oktuner.com',
  'ok-tuner.vercel.app',
  'ok-tuner-lightning-jar.vercel.app',
]

// Hostnames the app can run on that are not the live site: the dev server,
// a Vercel preview, a developer's machine, and a lookalike.
const OTHER_HOSTNAMES = [
  'ok-tuner-git-feat-x-lightning-jar.vercel.app',
  'ok-tuner.bench.lj.dev',
  'localhost',
  'www.oktuner.com.example.org',
  '',
]

// What the real `injectSpeedInsights` returns when it has added its script:
// an object whose `setRoute` tells the script which page the address is.
// The stand-in records the calls.
const speedInsightsHandle = () => ({
  setRoute: vi.fn<(route: string | null) => void>(),
})

// happy-dom, which stands in for the browser in these tests
// (`vitest.config.ts`), has an address bar and no Navigation API. A real
// `window.navigation` is an event target that fires `currententrychange`
// when the address changes, and that is all the module uses of it, so a
// bare `EventTarget` put in its place is enough. `vi.stubGlobal` sets a
// global for one test and `vi.unstubAllGlobals` below takes it away again.
const stubNavigation = (): EventTarget => {
  const navigation = new EventTarget()
  vi.stubGlobal('navigation', navigation)
  return navigation
}

// Moves happy-dom's address bar, then says so the way a browser would.
const changeAddressTo = (navigation: EventTarget, path: string): void => {
  window.history.pushState({}, '', path)
  navigation.dispatchEvent(new Event('currententrychange'))
}

afterEach(() => {
  vi.mocked(inject).mockReset()
  vi.mocked(injectSpeedInsights).mockReset()
  vi.unstubAllGlobals()
  // Each test starts on the tuner's page. `replaceState` moves the address
  // without adding to the history.
  window.history.replaceState({}, '', '/')
})

// One rule says where the site is measured, for the visit counts and the
// page speed alike. Both scripts are served by Vercel at paths of the
// site's own, so they do not exist on the dev server, and a preview or a
// copy of the app somewhere else is not the site.
describe('measuresFrom', () => {
  test.each(LIVE_HOSTNAMES)('%s is measured', hostname => {
    expect(measuresFrom(hostname)).toBe(true)
  })

  test.each(OTHER_HOSTNAMES)('"%s" is not measured', hostname => {
    expect(measuresFrom(hostname)).toBe(false)
  })
})

describe('startAnalytics', () => {
  test('adds the counting script on the live site', () => {
    startAnalytics('www.oktuner.com')

    expect(inject).toHaveBeenCalledTimes(1)
  })

  test('does nothing anywhere else', () => {
    startAnalytics('localhost')
    startAnalytics('ok-tuner.bench.lj.dev')

    expect(inject).not.toHaveBeenCalled()
  })

  // Counting visits is a convenience. If the package throws, the tuner must
  // still start.
  test('a failure to start never stops the app', () => {
    vi.mocked(inject).mockImplementation(() => {
      throw new Error('blocked')
    })

    expect(() => startAnalytics('www.oktuner.com')).not.toThrow()
  })
})

// The route is the name a measurement is filed under in Vercel: the page,
// whatever the exact address was. It comes from the app's own router, so
// what counts as "the how-to page" is decided in one place (src/route.ts).
describe('measuredRouteOf', () => {
  // `pagePaths` is the list of pages the build writes
  // (src/entry.server.ts). Each page's route is its own path, so a page
  // added to the app and forgotten here fails this test.
  test.each(pagePaths)('the page at %s is filed under its own path', path => {
    expect(measuredRouteOf(`https://www.oktuner.com${path}`)).toBe(path)
  })

  // A trailing slash, a query string and a fragment do not make another
  // page, for the app or for the measurements.
  test.each([
    ['https://www.oktuner.com/how-to/', '/how-to'],
    ['https://www.oktuner.com/how-to?from=footer', '/how-to'],
    ['https://www.oktuner.com/privacy#cookies', '/privacy'],
    ['https://www.oktuner.com/?utm_source=x', '/'],
  ])('%s is filed under %s', (href, route) => {
    expect(measuredRouteOf(href)).toBe(route)
  })

  // Every address that is no page shares one route, so that mistyped
  // addresses do not each become a line of their own.
  test.each([
    'https://www.oktuner.com/nothing-here',
    'https://www.oktuner.com/how-to/extra',
    'https://www.oktuner.com/How-To',
    'https://www.oktuner.com/404',
    'not an address',
  ])('%s is filed under the not-found route', href => {
    expect(measuredRouteOf(href)).toBe(NOT_FOUND_ROUTE)
  })

  // The not-found route must not be an address a page could ever have, and
  // the brackets are how Vercel writes a route that stands for many.
  test('the not-found route is no page', () => {
    expect(NOT_FOUND_ROUTE).toBe('/[...not-found]')
    expect(pagePaths).not.toContain(NOT_FOUND_ROUTE)
  })
})

describe('startSpeedInsights', () => {
  test.each(LIVE_HOSTNAMES)('adds the measuring script on %s', hostname => {
    startSpeedInsights(hostname)

    expect(injectSpeedInsights).toHaveBeenCalledTimes(1)
  })

  test.each(OTHER_HOSTNAMES)('does nothing on "%s"', hostname => {
    const navigation = stubNavigation()
    const listen = vi.spyOn(navigation, 'addEventListener')

    startSpeedInsights(hostname)

    expect(injectSpeedInsights).not.toHaveBeenCalled()
    expect(listen).not.toHaveBeenCalled()
  })

  // The script's address is given by hand, and it is on the site itself.
  // Left to choose, the package loads a debugging script from another site
  // whenever it believes the build is a development one.
  test('names the script on the site itself, and nothing else but the route', () => {
    startSpeedInsights('www.oktuner.com')

    expect(SPEED_INSIGHTS_SCRIPT).toBe('/_vercel/speed-insights/script.js')
    expect(injectSpeedInsights).toHaveBeenCalledWith({
      scriptSrc: SPEED_INSIGHTS_SCRIPT,
      route: '/',
    })
  })

  // The page can be opened at any address, and the first measurements
  // belong to that page.
  test('starts with the route of the address the page was opened at', () => {
    window.history.replaceState({}, '', '/privacy?from=footer')

    startSpeedInsights('www.oktuner.com')

    expect(injectSpeedInsights).toHaveBeenCalledWith({
      scriptSrc: SPEED_INSIGHTS_SCRIPT,
      route: '/privacy',
    })
  })

  // A link inside the app changes the address without loading a page. The
  // script measures the new page by itself, and files it under whatever
  // route it was last told, so it has to be told every time.
  test('tells the script the new route whenever the address changes', () => {
    const navigation = stubNavigation()
    const handle = speedInsightsHandle()
    vi.mocked(injectSpeedInsights).mockReturnValue(handle)

    startSpeedInsights('www.oktuner.com')
    expect(handle.setRoute).not.toHaveBeenCalled()

    changeAddressTo(navigation, '/how-to')
    changeAddressTo(navigation, '/nothing-here')
    changeAddressTo(navigation, '/')

    expect(handle.setRoute.mock.calls).toEqual([
      ['/how-to'],
      [NOT_FOUND_ROUTE],
      ['/'],
    ])
  })

  // The package returns `null` when it added nothing, for one because its
  // script is in the page already. There is then no script to tell, and
  // nothing is listened to.
  test('listens to nothing when the package added nothing', () => {
    const navigation = stubNavigation()
    const listen = vi.spyOn(navigation, 'addEventListener')
    vi.mocked(injectSpeedInsights).mockReturnValue(null)

    startSpeedInsights('www.oktuner.com')

    expect(listen).not.toHaveBeenCalled()
    expect(() => changeAddressTo(navigation, '/how-to')).not.toThrow()
  })

  // A browser without the Navigation API measures the page load only, and
  // the route given at the start is that load's route. Nothing is listened
  // to, and nothing may break. happy-dom is such a browser.
  test('works in a browser that has no Navigation API', () => {
    expect('navigation' in window).toBe(false)

    expect(() => startSpeedInsights('www.oktuner.com')).not.toThrow()
    expect(injectSpeedInsights).toHaveBeenCalledTimes(1)
  })

  // Measuring is a convenience. If the package throws, the tuner must still
  // start.
  test('a failure to start never stops the app', () => {
    stubNavigation()
    vi.mocked(injectSpeedInsights).mockImplementation(() => {
      throw new Error('blocked')
    })

    expect(() => startSpeedInsights('www.oktuner.com')).not.toThrow()
  })

  // The two are started one after the other in src/entry.ts. Neither may
  // depend on the other having worked.
  test('starts even when counting visits could not', () => {
    vi.mocked(inject).mockImplementation(() => {
      throw new Error('blocked')
    })

    startAnalytics('www.oktuner.com')
    startSpeedInsights('www.oktuner.com')

    expect(injectSpeedInsights).toHaveBeenCalledTimes(1)
  })
})
