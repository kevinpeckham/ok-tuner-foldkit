// THE WHOLE APP, IN A MOUNTED TREE: WHERE THE FOCUS GOES ON A NEW PAGE
//
// `src/main.story.test.ts` shows that a change of page issues the Command
// that focuses the page's heading. That is half of it. The other half is
// what the Command finds in the document, and only a mounted app can show
// that: this file mounts the real root (`App`, src/main.ts) with the browser
// Router, in the simulated browser the tests run in, and follows links.
//
// WHY THE HEADING HAS A KEY
//
// A screen reader reads a new page's name when the focus arrives on its
// heading. "Arrives" is the word that matters: focusing an element that
// already has the focus does nothing, and nothing is read.
//
// The renderer does not throw a page away and draw the next. It compares
// the two views and changes what differs. Four of the five pages begin
// `<div><h1 id="page-heading">`, so the renderer kept that one `<h1>` and
// only changed its text. After one change of page the focus was on it, and
// on the next the Command focused the element that had it already: the page
// changed and a screen reader said nothing.
//
// An element's `key` is its name among its siblings. The renderer keeps a
// node only for the same key, so a heading keyed by its page is a new node
// on every new page, and the focus arrives on it (`pageHeading` in
// src/page/link.ts).
import { Effect, Fiber, Layer } from 'effect'
import { Router } from 'effect/ui'
import { BrowserHost, BrowserRouter } from 'effect/ui/html'
import { afterEach, describe, expect, test } from 'vitest'

import { App } from './main'
import { ServerPlatform } from './platform'
import { AppRoute, PAGE_HEADING_ID } from './route'

// The fiber the app runs in, kept so that each test can stop its own.
let maybeRunning: Fiber.Fiber<never> | undefined

// The headings the focus arrived on, in order. `focusin` is the focus event
// that bubbles, so one listener on the document hears every arrival.
const arrivals: Array<string> = []
const noteArrival = (event: Event): void => {
  const { target } = event
  if (target instanceof HTMLElement && target.id === PAGE_HEADING_ID) {
    arrivals.push(target.textContent ?? '')
  }
}

// Mounts the app as src/entry.ts does, with a store in memory and no
// microphone in place of the browser's.
const boot = (): void => {
  arrivals.length = 0
  document.addEventListener('focusin', noteArrival)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const Main = BrowserHost.mount(App, Router.props(AppRoute), container).pipe(
    Layer.provide(
      BrowserRouter.layer({
        routes: AppRoute,
        focus: false,
        announce: false,
        restore: false,
      }),
    ),
    Layer.provide(ServerPlatform),
  )
  maybeRunning = Effect.runFork(Layer.launch(Main))
}

const headingText = (): string =>
  document.getElementById(PAGE_HEADING_ID)?.textContent ?? ''

const waitFor = async (isTrue: () => boolean, what: string): Promise<void> => {
  const startedAt = Date.now()
  while (!isTrue()) {
    if (Date.now() - startedAt > 2000) {
      throw new Error(
        `Timed out waiting for ${what}. Heading: "${headingText()}". Arrivals: ${JSON.stringify(arrivals)}`,
      )
    }
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

// Follows a link the way a tap does on a phone with a screen reader, and a
// click does in some browsers: the link is activated and does not take the
// focus first. (A link that had the focus would hide the fault, since the
// focus would then have somewhere to arrive from.)
const follow = async (href: string, heading: string): Promise<void> => {
  const maybeLink = document.querySelector(`a[href="${href}"]`)
  if (maybeLink === null) {
    throw new Error(`No link to ${href}.`)
  }
  const seen = arrivals.length
  maybeLink.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
  )
  await waitFor(() => headingText() === heading, `the page "${heading}"`)
  await waitFor(
    () => arrivals.length > seen,
    `the focus to arrive on "${heading}"`,
  )
}

afterEach(async () => {
  document.removeEventListener('focusin', noteArrival)
  if (maybeRunning !== undefined) {
    await Effect.runPromise(Fiber.interrupt(maybeRunning))
    maybeRunning = undefined
  }
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
})

describe('the focus on a new page', () => {
  test('arrives on the heading of every page in turn, the pages that share a shape included', async () => {
    boot()
    await waitFor(() => headingText() === 'Tuner', 'the tuner page')

    await follow('/privacy', 'Privacy')
    await follow('/built-with', 'Built with')
    await follow('/', 'Tuner')
    await follow('/privacy', 'Privacy')

    expect(arrivals).toEqual(['Privacy', 'Built with', 'Tuner', 'Privacy'])
    expect(document.activeElement?.id).toBe(PAGE_HEADING_ID)
  })

  test('each page has a heading node of its own', async () => {
    boot()
    await waitFor(() => headingText() === 'Tuner', 'the tuner page')
    const tuner = document.getElementById(PAGE_HEADING_ID)

    await follow('/privacy', 'Privacy')
    const privacy = document.getElementById(PAGE_HEADING_ID)

    expect(privacy).not.toBe(tuner)
    expect(tuner?.isConnected).toBe(false)
  })
})
