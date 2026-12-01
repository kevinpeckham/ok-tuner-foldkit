// work.test.ts: tests for what the service worker does.
//
// A service worker cannot run in Vitest: there is no worker, no Cache API
// and no network here. So the worker's work is written as functions that
// are handed the browser's objects (src/worker/work.ts), and these tests
// hand them stand-ins: a cache that is a `Map`, a network that is a table
// of answers. What is tested is the order of things and the choices: what
// is asked for, what happens when one file is missing, which answer a
// page load gets. That the real Cache API and the real worker behave as
// the stand-ins do is checked in a browser (FINDINGS.md, "A service worker
// is tried in headless Chrome, with the network switched off").
//
// The two worker files themselves (sw.ts and retire.ts) only wire these
// functions to the worker's events. The last tests here read them as text.
import { describe, expect, test } from 'vitest'

import { type Kept, cacheNameOf } from './kept'
import retireSource from './retire.ts?raw'
import workerSource from './sw.ts?raw'
import {
  type Browser,
  type CacheShelf,
  type KeptCache,
  NETWORK_WAIT_MS,
  answer,
  dropOlder,
  keep,
  requestsFor,
  retire,
} from './work'

const SCRIPT = '/assets/app-NEWHASH.js'
const STYLESHEET = '/assets/app-NEWHASH.css'
const VERSION = 'new0new0new0new0'

const kept: Kept = {
  pages: ['/', '/how-to'],
  notFoundPage: '/404.html',
  files: [STYLESHEET, SCRIPT, '/favicon.svg', '/manifest.webmanifest'],
}

// A page as the build writes it, as far as these tests care: it names the
// build's stylesheet and script.
const pageNaming = (script: string, stylesheet: string, words: string) =>
  `<html><head><link rel="stylesheet" href="${stylesheet}"></head><body>${words}<script type="module" src="${script}"></script></body></html>`

// What the host would answer for each address of a whole, healthy build.
const healthySite = (): Map<string, string> =>
  new Map([
    ['/', pageNaming(SCRIPT, STYLESHEET, 'the tuner')],
    ['/how-to', pageNaming(SCRIPT, STYLESHEET, 'how to')],
    ['/404.html', pageNaming(SCRIPT, STYLESHEET, 'page not found')],
    [STYLESHEET, 'body{}'],
    [SCRIPT, 'run()'],
    ['/favicon.svg', '<svg/>'],
    ['/manifest.webmanifest', '{}'],
  ])

const pathOf = (url: string): string => new URL(url).pathname

// THE STAND-IN FOR THE CACHE API
//
// `caches` in a worker is a shelf of named caches. Each cache maps an
// address to a response. This stand-in keeps the bodies as text and makes
// a new `Response` for each `match`, as the real one hands out a fresh
// copy each time.
//
// Its `addAll` behaves as the specification says the real one does: it
// fetches every address, and if any answer is not a success it rejects
// and stores nothing.
const makeShelf = (site: Map<string, string>) => {
  const stored = new Map<string, Map<string, string>>()
  const asked: Array<string> = []

  const cacheOf = (name: string): KeptCache => ({
    addAll: async requests => {
      const addresses = requests.map(request => pathOf(request.url))
      asked.push(...addresses)
      const missing = addresses.filter(address => !site.has(address))

      if (missing.length > 0) {
        throw new TypeError(`Request failed: ${missing.join(', ')}`)
      }

      const entries = stored.get(name) ?? new Map<string, string>()
      addresses.forEach(address =>
        entries.set(address, site.get(address) ?? ''),
      )
      stored.set(name, entries)
    },
    match: async address => {
      const body = stored.get(name)?.get(address)

      return body === undefined
        ? undefined
        : new Response(body, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
    },
  })

  const shelf: CacheShelf = {
    open: async name => {
      if (!stored.has(name)) {
        stored.set(name, new Map())
      }

      return cacheOf(name)
    },
    keys: async () => [...stored.keys()],
    delete: async name => stored.delete(name),
  }

  return { shelf, stored, asked }
}

// A shelf that already holds a whole build, as after a good install.
const filledShelf = async () => {
  const made = makeShelf(healthySite())
  await keep(made.shelf, VERSION, kept)

  return made
}

// A promise the test settles by hand.
const deferred = <Value>() => {
  const settle: { resolve: (value: Value) => void } = { resolve: () => {} }
  const promise = new Promise<Value>(resolve => {
    settle.resolve = resolve
  })

  return { promise, resolve: (value: Value) => settle.resolve(value) }
}

// THE STAND-IN FOR THE NETWORK AND THE CLOCK
//
// `fetch` here answers from a function, and counts its calls. `wait` is
// the three-second timer: a promise the test settles by hand, so that
// "the network was slower than the timer" is a matter of which the test
// settles first, not of real time.
const makeBrowser = (
  shelf: CacheShelf,
  network: (request: Request) => Promise<Response>,
) => {
  const fetched: Array<string> = []
  const waited: Array<number> = []
  const timer = deferred<void>()
  const browser: Browser = {
    caches: shelf,
    fetch: request => {
      fetched.push(pathOf(request.url))

      return network(request)
    },
    wait: milliseconds => {
      waited.push(milliseconds)

      return timer.promise
    },
  }

  return { browser, fetched, waited, ringTimer: () => timer.resolve(undefined) }
}

const offline = (): Promise<Response> =>
  Promise.reject(new TypeError('Failed to fetch'))

const requestFor = (address: string): Request =>
  new Request(`https://www.oktuner.com${address}`)

describe('requestsFor', () => {
  // A hashed file never changes under its name, so the copy the browser
  // has just downloaded for the page is as good as a new one. Everything
  // else has a fixed name and must be checked with the server.
  test('asks for the hashed files in the ordinary way, and for the rest afresh', () => {
    expect(requestsFor(kept)).toEqual([
      { address: '/', cache: 'no-cache' },
      { address: '/how-to', cache: 'no-cache' },
      { address: '/404.html', cache: 'no-cache' },
      { address: STYLESHEET, cache: 'default' },
      { address: SCRIPT, cache: 'default' },
      { address: '/favicon.svg', cache: 'no-cache' },
      { address: '/manifest.webmanifest', cache: 'no-cache' },
    ])
  })
})

describe('keep, on install', () => {
  test('puts every kept file in the cache named for the build', async () => {
    const { shelf, stored, asked } = makeShelf(healthySite())

    await keep(shelf, VERSION, kept)

    expect([...stored.keys()]).toEqual([cacheNameOf(VERSION)])
    expect([...(stored.get(cacheNameOf(VERSION))?.keys() ?? [])]).toEqual([
      '/',
      '/how-to',
      '/404.html',
      STYLESHEET,
      SCRIPT,
      '/favicon.svg',
      '/manifest.webmanifest',
    ])
    expect(asked).toHaveLength(7)
  })

  // The promise `keep` returns is what the worker gives to
  // `event.waitUntil`. Rejected, the install fails and the browser throws
  // the new worker away, leaving the one before it in charge.
  test.each(['/how-to', SCRIPT, '/favicon.svg', '/404.html'])(
    'fails, and keeps nothing, when %s cannot be fetched',
    async missing => {
      const site = healthySite()
      site.delete(missing)
      const { shelf, stored } = makeShelf(site)

      await expect(keep(shelf, VERSION, kept)).rejects.toThrow(missing)
      expect([...stored.keys()]).toEqual([])
    },
  )

  test('leaves an older build’s cache as it was when it fails', async () => {
    const site = healthySite()
    const { shelf, stored } = makeShelf(site)
    await keep(shelf, 'old0old0old0old0', kept)
    site.delete(SCRIPT)

    await expect(keep(shelf, VERSION, kept)).rejects.toThrow()
    expect(stored.get(cacheNameOf('old0old0old0old0'))?.size).toBe(7)
  })

  // A deploy can land between two of the install's requests. The pages
  // then come from the newer build and name its script, which this worker
  // does not keep: offline, such a page would open and never start. The
  // install must fail instead, and the next visit will find the next
  // worker.
  test.each(['/', '/how-to', '/404.html'])(
    'fails when the page %s names another build’s script',
    async page => {
      const site = healthySite()
      site.set(page, pageNaming('/assets/app-NEXTHASH.js', STYLESHEET, 'newer'))
      const { shelf, stored } = makeShelf(site)

      await expect(keep(shelf, VERSION, kept)).rejects.toThrow(
        `${page} does not name ${SCRIPT}`,
      )
      // The files were fetched and stored before the check could be made.
      // A failed install takes its cache away again.
      expect([...stored.keys()]).toEqual([])
    },
  )

  test('fails when a page names another build’s stylesheet', async () => {
    const site = healthySite()
    site.set('/', pageNaming(SCRIPT, '/assets/app-NEXTHASH.css', 'newer'))
    const { shelf } = makeShelf(site)

    await expect(keep(shelf, VERSION, kept)).rejects.toThrow(
      `/ does not name ${STYLESHEET}`,
    )
  })
})

describe('dropOlder, on activate', () => {
  test('deletes the caches of other builds and no other cache', async () => {
    const { shelf, stored } = await filledShelf()
    await shelf.open(cacheNameOf('old0old0old0old0'))
    await shelf.open(cacheNameOf('older'))
    await shelf.open('someone-elses')

    await dropOlder(shelf, VERSION)

    expect([...stored.keys()].sort()).toEqual(
      [cacheNameOf(VERSION), 'someone-elses'].sort(),
    )
    expect(stored.get(cacheNameOf(VERSION))?.size).toBe(7)
  })
})

describe('answer, for a kept file', () => {
  test('gives the kept copy and does not use the network', async () => {
    const { shelf } = await filledShelf()
    const { browser, fetched } = makeBrowser(shelf, offline)

    const response = await answer(
      { _tag: 'KeptFirst', address: SCRIPT },
      requestFor(SCRIPT),
      VERSION,
      browser,
    )

    expect(await response.text()).toBe('run()')
    expect(fetched).toEqual([])
  })

  // The browser may clear what a site keeps. The worker then behaves as
  // if it were not there.
  test('goes to the network when the copy is gone', async () => {
    const { shelf } = makeShelf(healthySite())
    const fromNetwork = new Response('run()')
    const { browser, fetched } = makeBrowser(shelf, async () => fromNetwork)

    const response = await answer(
      { _tag: 'KeptFirst', address: SCRIPT },
      requestFor(SCRIPT),
      VERSION,
      browser,
    )

    expect(response).toBe(fromNetwork)
    expect(fetched).toEqual([SCRIPT])
  })

  // A worker reads only the cache of its own build, never another's: a
  // file by the same name in an older cache may be an older file.
  test('does not look in another build’s cache', async () => {
    const { shelf } = makeShelf(healthySite())
    await keep(shelf, 'old0old0old0old0', kept)
    const { browser, fetched } = makeBrowser(shelf, offline)

    await expect(
      answer(
        { _tag: 'KeptFirst', address: '/favicon.svg' },
        requestFor('/favicon.svg'),
        VERSION,
        browser,
      ),
    ).rejects.toThrow('Failed to fetch')
    expect(fetched).toEqual(['/favicon.svg'])
  })
})

describe('answer, for a page load', () => {
  const howTo = {
    _tag: 'NetworkFirst',
    address: '/how-to',
    status: 200,
  } as const
  const notFound = {
    _tag: 'NetworkFirst',
    address: '/404.html',
    status: 404,
  } as const

  // With a connection a visitor gets what the host sends, exactly as with
  // no worker: the very response, not a copy.
  test('uses the network’s answer as it is', async () => {
    const { shelf, stored } = await filledShelf()
    const fromNetwork = new Response('a newer how-to')
    const { browser, fetched, waited } = makeBrowser(
      shelf,
      async () => fromNetwork,
    )

    const response = await answer(
      howTo,
      requestFor('/how-to/'),
      VERSION,
      browser,
    )

    expect(response).toBe(fromNetwork)
    expect(fetched).toEqual(['/how-to/'])
    expect(waited).toEqual([NETWORK_WAIT_MS])
    // And it is not written into the kept set, which stays one build's
    // files. (The cache the worker is handed has no way to write one
    // response: see `KeptCache` in work.ts.)
    expect(stored.get(cacheNameOf(VERSION))?.get('/how-to')).toContain('how to')
  })

  // Whatever the host says is the host's to say: an error page from it
  // is still its answer.
  test.each([404, 500, 503])(
    'uses a %s from the network as it is',
    async status => {
      const { shelf } = await filledShelf()
      const fromNetwork = new Response('the host says no', { status })
      const { browser } = makeBrowser(shelf, async () => fromNetwork)

      expect(await answer(howTo, requestFor('/how-to'), VERSION, browser)).toBe(
        fromNetwork,
      )
    },
  )

  test('gives the kept page when the network fails', async () => {
    const { shelf } = await filledShelf()
    const { browser } = makeBrowser(shelf, offline)

    const response = await answer(
      howTo,
      requestFor('/how-to'),
      VERSION,
      browser,
    )

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('how to')
    expect(response.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    )
  })

  // One bar of signal: the request neither fails nor answers.
  test('gives the kept page when the network has not answered in three seconds', async () => {
    expect(NETWORK_WAIT_MS).toBe(3000)

    const { shelf } = await filledShelf()
    const { browser, ringTimer } = makeBrowser(
      shelf,
      () => new Promise<Response>(() => {}),
    )

    const answering = answer(howTo, requestFor('/how-to'), VERSION, browser)
    ringTimer()
    const response = await answering

    expect(await response.text()).toContain('how to')
  })

  // The other way round: the timer is still running when the network
  // answers.
  test('does not give the kept page while the network answers in time', async () => {
    const { shelf } = await filledShelf()
    const network = deferred<Response>()
    const fromNetwork = new Response('a newer how-to')
    const { browser } = makeBrowser(shelf, () => network.promise)

    const answering = answer(howTo, requestFor('/how-to'), VERSION, browser)
    network.resolve(fromNetwork)

    expect(await answering).toBe(fromNetwork)
  })

  // An address that is no page. The host would answer 404 with the
  // not-found page, and so does the worker.
  test('gives the kept not-found page, as a 404, for an address that is no page', async () => {
    const { shelf } = await filledShelf()
    const { browser } = makeBrowser(shelf, offline)

    const response = await answer(
      notFound,
      requestFor('/nope'),
      VERSION,
      browser,
    )

    expect(response.status).toBe(404)
    expect(await response.text()).toContain('page not found')
    expect(response.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    )
  })

  // The kept response is not handed over as it is. A response from the
  // cache carries the address it was fetched from, and a new one carries
  // none, so the page keeps the address that was asked for.
  test('gives the kept page as a response with no address of its own', async () => {
    const { shelf } = await filledShelf()
    const { browser } = makeBrowser(shelf, offline)

    const response = await answer(
      howTo,
      requestFor('/how-to/'),
      VERSION,
      browser,
    )

    expect(response.url).toBe('')
  })

  // With nothing kept the worker has nothing to add: the visitor gets
  // what they would get with no worker, the network's answer or its
  // failure.
  test('fails as the network fails when nothing is kept', async () => {
    const { shelf } = makeShelf(healthySite())
    const { browser } = makeBrowser(shelf, offline)

    await expect(
      answer(howTo, requestFor('/how-to'), VERSION, browser),
    ).rejects.toThrow('Failed to fetch')
  })

  test('waits for a slow network when nothing is kept', async () => {
    const { shelf } = makeShelf(healthySite())
    const network = deferred<Response>()
    const fromNetwork = new Response('late, but all there is')
    const { browser, ringTimer } = makeBrowser(shelf, () => network.promise)

    const answering = answer(howTo, requestFor('/how-to'), VERSION, browser)
    ringTimer()
    await Promise.resolve()
    network.resolve(fromNetwork)

    expect(await answering).toBe(fromNetwork)
  })
})

describe('retire', () => {
  const makeRegistration = () => {
    const calls: Array<string> = []

    return {
      calls,
      registration: {
        unregister: async () => {
          calls.push('unregister')

          return true
        },
      },
    }
  }

  test('deletes every cache of ours, leaves any other, and unregisters', async () => {
    const { shelf, stored } = await filledShelf()
    await shelf.open(cacheNameOf('old0old0old0old0'))
    await shelf.open('someone-elses')
    const { registration, calls } = makeRegistration()

    await retire(shelf, registration)

    expect([...stored.keys()]).toEqual(['someone-elses'])
    expect(calls).toEqual(['unregister'])
  })

  // A browser that never had the worker's caches is retired the same way.
  test('unregisters when there is nothing to delete', async () => {
    const { shelf } = makeShelf(new Map())
    const { registration, calls } = makeRegistration()

    await retire(shelf, registration)

    expect(calls).toEqual(['unregister'])
  })

  // The caches are the part that could do harm if left, so a failure to
  // delete one must not stop the worker from removing itself.
  test('unregisters even when a cache cannot be deleted', async () => {
    const { shelf } = await filledShelf()
    const { registration, calls } = makeRegistration()
    const stubborn: CacheShelf = {
      ...shelf,
      delete: () => Promise.reject(new Error('no')),
    }

    await expect(retire(stubborn, registration)).rejects.toThrow('no')
    expect(calls).toEqual(['unregister'])
  })
})

// THE TWO WORKER FILES, READ AS TEXT
//
// sw.ts and retire.ts cannot be imported here: they are written for a
// worker's global scope, which this test does not have. Vite can import
// any file as text (`?raw`), and what matters most about each can be read
// from its text: which events it listens to.
const listenedEvents = (source: string): ReadonlyArray<string> =>
  [...source.matchAll(/addEventListener\(\s*'([a-z]+)'/g)].map(
    match => match[1] ?? '',
  )

describe('the worker files', () => {
  test('the worker listens for install, activate and fetch', () => {
    expect(listenedEvents(workerSource)).toEqual([
      'install',
      'activate',
      'fetch',
    ])
  })

  // The whole point of the retiring worker: with no `fetch` listener,
  // every request goes to the network as if no worker were there (Chrome
  // for Developers, "Removing buggy service workers").
  test('the retiring worker handles no requests', () => {
    expect(listenedEvents(retireSource)).toEqual(['install', 'activate'])
    expect(retireSource).not.toMatch(/respondWith|onfetch/)
  })

  // Both take over at once, the retiring one above all: it must not wait
  // for every tab of the site to close.
  test('both skip the wait', () => {
    expect(workerSource).toMatch(/skipWaiting\(\)/)
    expect(retireSource).toMatch(/skipWaiting\(\)/)
  })

  // The retiring worker must not keep anything, or it would be the
  // worker it replaces.
  test('the retiring worker keeps nothing', () => {
    expect(retireSource).not.toMatch(/\bkeep\(|addAll|\.put\(|caches\.open/)
  })
})
