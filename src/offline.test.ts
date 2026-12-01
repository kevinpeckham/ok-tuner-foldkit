// offline.test.ts: tests for the page's side of offline use.
//
// `startOffline` (src/offline.ts) registers the service worker. It is a
// convenience added on top of a site that works without it, so most of
// these tests are about when it does nothing, and about it never getting
// in the way: not on the dev server, not in a browser without service
// workers, and not when registration fails.
//
// happy-dom, the stand-in for a browser that the tests run in, has no
// `navigator.serviceWorker`. Each test that wants one puts a stand-in
// there with `vi.stubGlobal`, which `vi.unstubAllGlobals` takes away
// again.
import { afterEach, describe, expect, test, vi } from 'vitest'

import { OFFLINE_MODE, startOffline } from './offline'
import { WORKER_PATH } from './worker/kept'

type Register = (
  address: string,
  options?: RegistrationOptions,
) => Promise<unknown>

// A browser that has service workers. `register` is the stand-in for
// `navigator.serviceWorker.register`, wrapped in a spy so that a test can
// ask how it was called. The stand-in `navigator` has nothing else on it,
// which is all `startOffline` reads.
const stubServiceWorker = (register: Register) => {
  const spy = vi.fn(register)
  vi.stubGlobal('navigator', { serviceWorker: { register: spy } })

  return spy
}

// happy-dom's document is always "complete". A test of a page that is
// still loading says so by replacing the property for its own duration.
const stubReadyState = (state: DocumentReadyState): void => {
  Object.defineProperty(document, 'readyState', {
    configurable: true,
    get: () => state,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'readyState')
})

describe('startOffline', () => {
  // The address must be at the top level: a worker may control only the
  // folder its file is in. `updateViaCache: 'none'` tells the browser
  // never to take the worker's file from its HTTP cache when it looks for
  // a newer one.
  test('registers the worker for the whole site, on a built site', () => {
    const register = stubServiceWorker(async () => ({}))

    startOffline(true)

    expect(register).toHaveBeenCalledTimes(1)
    expect(register).toHaveBeenCalledWith(WORKER_PATH, {
      scope: '/',
      updateViaCache: 'none',
    })
  })

  // A worker on the dev server would answer page loads from a cache
  // made by some earlier build, and break hot reload.
  test('does nothing on the dev server', () => {
    const register = stubServiceWorker(async () => ({}))

    startOffline(false)

    expect(register).not.toHaveBeenCalled()
  })

  // An older browser, a page not served over HTTPS, or a private window
  // in some browsers: `navigator.serviceWorker` is not there at all.
  test('does nothing, and does not throw, in a browser without service workers', () => {
    vi.stubGlobal('navigator', {})

    expect(() => startOffline(true)).not.toThrow()
  })

  test('does not throw in happy-dom as it comes, which has none either', () => {
    expect('serviceWorker' in navigator).toBe(false)
    expect(() => startOffline(true)).not.toThrow()
  })

  // The way out. With the setting on 'Retiring' the build writes the
  // retiring worker, and the page must stop registering: otherwise every
  // visit would install a worker whose only job is to remove itself.
  test('does nothing when the worker is being retired', () => {
    const register = stubServiceWorker(async () => ({}))

    startOffline(true, 'Retiring')

    expect(register).not.toHaveBeenCalled()
  })

  // The value that is committed. While this says 'Keeping' the site
  // registers its worker. To retire the worker, change the setting and
  // this line together: AGENTS.md, "Offline", has the steps.
  test('the setting is on Keeping', () => {
    expect(OFFLINE_MODE).toBe('Keeping')
  })

  // The first visit has the page's own files to fetch. The worker's
  // downloads wait until those are done.
  test('waits for the page to finish loading', () => {
    const register = stubServiceWorker(async () => ({}))
    stubReadyState('interactive')

    startOffline(true)

    expect(register).not.toHaveBeenCalled()

    window.dispatchEvent(new Event('load'))

    expect(register).toHaveBeenCalledTimes(1)
  })

  test('registers once, however often the page says it has loaded', () => {
    const register = stubServiceWorker(async () => ({}))
    stubReadyState('loading')

    startOffline(true)
    window.dispatchEvent(new Event('load'))
    window.dispatchEvent(new Event('load'))

    expect(register).toHaveBeenCalledTimes(1)
  })

  // Registration can be refused: by a browser setting, by a full disk,
  // by a worker file that failed to load. The tuner must start all the
  // same, and nothing is shown or reported.
  test('a registration that is refused is swallowed', async () => {
    const register = stubServiceWorker(() =>
      Promise.reject(new Error('refused')),
    )

    expect(() => startOffline(true)).not.toThrow()
    expect(register).toHaveBeenCalledTimes(1)

    // Give the rejection time to arrive. Vitest fails a test file whose
    // code leaves a rejected promise unhandled, so getting past this line
    // without an error is the assertion.
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  test('a register that throws is swallowed', () => {
    const register = stubServiceWorker(() => {
      throw new Error('broken')
    })

    expect(() => startOffline(true)).not.toThrow()
    expect(register).toHaveBeenCalledTimes(1)
  })

  test('a register that throws once the page has loaded is swallowed too', () => {
    stubServiceWorker(() => {
      throw new Error('broken')
    })
    stubReadyState('loading')

    startOffline(true)

    expect(() => window.dispatchEvent(new Event('load'))).not.toThrow()
  })
})
