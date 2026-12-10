// A CRASH OF THE WHOLE APP, IN A MOUNTED TREE
//
// `src/crash.scene.test.ts` checks what the crash screen says. This file
// checks what happens round it, which only a mounted app can show: that the
// screen takes the app's place, that the failure is reported once, that
// what the app held open is let go, and which links still work afterwards.
//
// WHY THIS IS NOT A TEST OF `src/entry.ts`
//
// `entry.ts` runs when it is imported: it starts analytics, the offline
// worker and the app. So the three lines of it that matter here (its
// `fallback`) are written again below, round a small component of this
// file's own whose `update` throws on request. What is under test is the
// library's side of the bargain, with our crash view in it:
// `BrowserHost.mount`'s `fallback`, and the browser Router that goes on
// running beside a root that has failed.
//
// THE LINKS
//
// The browser Router takes a click on a plain link for itself: it cancels
// the browser's navigation and tells the app the new route. After a crash
// there is no app to tell, and the Router is still listening, so a plain
// link on the crash screen would do nothing at all. A link with a `target`
// is one the Router leaves to the browser. That is why every link of the
// crash screen has `target="_top"` (`src/crash.ts`), and the last tests
// here are the proof that it is needed and that it works.
//
// There is no fake clock here. The app is launched as it is in a browser,
// on real microtasks, in happy-dom's document, and the test waits for the
// page to say what it expects.
import { Cause, Effect, Fiber, Layer, Schema, Stream } from 'effect'
import { Subscription, UiSchema } from 'effect/ui'
import { BrowserHost, BrowserRouter, Html } from 'effect/ui/html'
import { afterEach, describe, expect, test } from 'vitest'

import * as Crash from './crash'
import { AppRoute } from './route'

const ERROR_TEXT = 'thrown on purpose by the crash mount test'
const APP_BUTTON = 'Crash the app'
const APP_LINK = 'A plain link'
const OUTSIDE_LINK = 'A link to another site'
const HEADING = 'The tuner has stopped'

// What the small app holds open, as the tuner holds the microphone: a
// Subscription whose Stream acquires something and releases it when the
// Stream's Scope closes.
const held = { opened: 0, closed: 0 }

const SmallMessage = UiSchema.TaggedEnum({ ClickedCrash: {} })

const Small = Html.component({
  name: 'SmallApp',
  model: Schema.Struct({}),
  message: SmallMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedCrash: () => {
      throw new Error(ERROR_TEXT)
    },
  },
  subscriptions: () => [
    Subscription.make(
      'held',
      Stream.callback<never>(() =>
        Effect.acquireRelease(
          Effect.sync(() => {
            held.opened += 1
          }),
          () =>
            Effect.sync(() => {
              held.closed += 1
            }),
        ),
      ),
    ),
  ],
  view: h =>
    h.div(
      h.button
        .on('click', () => SmallMessage.ClickedCrash())
        .children(APP_BUTTON),
      // One of the site's own addresses, so the Router's routes parse it.
      h.a.attr('href', '/how-to').children(APP_LINK),
      h.a.attr('href', 'https://example.com/').children(OUTSIDE_LINK),
    ),
})

type Report = Readonly<{ errorText: string; wasScreenDrawn: boolean }>

const bodyText = (): string => document.body.textContent ?? ''

let maybeRunning: Fiber.Fiber<never> | undefined

// Mounts the small app as `entry.ts` mounts the real one: into a container,
// with a `fallback` that reports, sets the title and returns the crash
// view, and with the browser Router beside it.
const boot = (
  options: Readonly<{ doesReportThrow?: boolean }> = {},
): Array<Report> => {
  held.opened = 0
  held.closed = 0
  const container = document.createElement('div')
  document.body.appendChild(container)
  const reports: Array<Report> = []

  const Main = BrowserHost.mount(Small, {}, container, {
    fallback: (failure, h) => {
      const thrown = Cause.squash(failure.cause)
      reports.push({
        errorText: thrown instanceof Error ? thrown.message : String(thrown),
        wasScreenDrawn: bodyText().includes(HEADING),
      })
      if (options.doesReportThrow === true) {
        throw new Error('the report failed')
      }
      document.title = Crash.CRASH_TITLE
      return Crash.view(h)
    },
  }).pipe(
    Layer.provide(
      BrowserRouter.layer({ routes: AppRoute, focus: false, announce: false }),
    ),
  )

  maybeRunning = Effect.runFork(Layer.launch(Main))
  return reports
}

const waitFor = async (isTrue: () => boolean, what: string): Promise<void> => {
  const startedAt = Date.now()
  while (!isTrue()) {
    if (Date.now() - startedAt > 2000) {
      throw new Error(`Timed out waiting for ${what}. Page: ${bodyText()}`)
    }
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

const crash = async (): Promise<Array<Report>> => {
  const reports = boot()
  await waitFor(() => bodyText().includes(APP_BUTTON), 'the small app')
  document.querySelector('button')?.click()
  await waitFor(() => bodyText().includes(HEADING), 'the crash screen')
  return reports
}

// Whether something cancelled a click on `link` before it reached the
// window: that is, whether the Router took it. The observer cancels the
// click itself afterwards, so happy-dom never tries to navigate.
const isClickCancelled = (link: Element): boolean => {
  const seen: Array<boolean> = []
  const observe = (event: Event): void => {
    seen.push(event.defaultPrevented)
    event.preventDefault()
  }
  window.addEventListener('click', observe)
  link.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
  )
  window.removeEventListener('click', observe)

  const [wasCancelled] = seen
  if (wasCancelled === undefined) {
    throw new Error('The click never reached the window.')
  }
  return wasCancelled
}

const linkNamed = (name: string): Element => {
  const maybeLink = [...document.querySelectorAll('a')].find(
    candidate => candidate.textContent === name,
  )
  if (maybeLink === undefined) {
    throw new Error(`No link named "${name}". Page: ${bodyText()}`)
  }
  return maybeLink
}

// The Router is one per document: a second cannot be built until the first
// one's Scope has closed. So every test ends by interrupting its app.
afterEach(async () => {
  if (maybeRunning !== undefined) {
    await Effect.runPromise(Fiber.interrupt(maybeRunning))
    maybeRunning = undefined
  }
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
})

describe('a crashed app with our crash view', () => {
  test('draws the crash screen in place of the app', async () => {
    await crash()

    expect(bodyText()).toContain(HEADING)
    expect(bodyText()).not.toContain(APP_BUTTON)
    expect(bodyText()).not.toContain(APP_LINK)
    expect(document.title).toBe(Crash.CRASH_TITLE)
  })

  // The error's text is for Sentry. On the page it would be noise to the
  // person and a small leak of how the site is built.
  test('shows nothing of the error', async () => {
    await crash()

    expect(bodyText()).not.toContain(ERROR_TEXT)
  })

  // The report is made while the fallback is being worked out, before
  // anything of it is on the page: if drawing the screen failed too, the
  // report would already have gone.
  test('reports once, before the screen is drawn', async () => {
    const reports = await crash()

    expect(reports).toEqual([{ errorText: ERROR_TEXT, wasScreenDrawn: false }])
  })

  // The app has no crash hook that closes the microphone, and needs none:
  // the failed root's Scope closes, and everything opened in it is
  // released with it. The tuner's microphone is opened in such a Scope
  // (`src/tuner.play.test.ts` shows the release for a tuner that fails).
  // The fallback is the last thing between a failure and an empty page.
  // If it throws in its turn, the runtime has nothing left to draw: the
  // app is gone and no screen takes its place. So nothing a fallback does
  // before it returns the view may throw, the report least of all, since a
  // report is the step most likely to fail (a blocked or broken Sentry).
  // `src/entry.ts` is the fallback this is true of, and it cannot be
  // imported here; this test holds the fact its author has to know.
  test('a report that throws inside the fallback leaves the page empty', async () => {
    const reports = boot({ doesReportThrow: true })
    await waitFor(() => bodyText().includes(APP_BUTTON), 'the small app')
    await waitFor(() => held.opened === 1, 'the Subscription to open')

    document.querySelector('button')?.click()
    await waitFor(() => reports.length === 1, 'the fallback to be called')
    await waitFor(() => held.closed === 1, 'the app to be closed')

    expect(bodyText()).toBe('')
    expect(document.querySelector('h1')).toBeNull()
  })

  test('lets go of what the app held open', async () => {
    boot()
    await waitFor(() => held.opened === 1, 'the Subscription to open')
    expect(held.closed).toBe(0)

    document.querySelector('button')?.click()
    await waitFor(() => bodyText().includes(HEADING), 'the crash screen')

    await waitFor(() => held.closed === 1, 'the Subscription to close')
    expect(held.opened).toBe(1)
  })

  test('before the crash, the Router takes a plain link for itself', async () => {
    boot()
    await waitFor(() => bodyText().includes(APP_BUTTON), 'the small app')

    expect(isClickCancelled(linkNamed(APP_LINK))).toBe(true)
  })

  // A link to another site is not the Router's business, running or not:
  // it has no route for the address, and the browser loads it.
  test('before the crash, the Router leaves a link to another site to the browser', async () => {
    boot()
    await waitFor(() => bodyText().includes(APP_BUTTON), 'the small app')

    expect(isClickCancelled(linkNamed(OUTSIDE_LINK))).toBe(false)
  })

  test('after the crash, a plain link is still cancelled, and so is dead', async () => {
    await crash()
    const plain = document.createElement('a')
    plain.href = '/how-to'
    plain.textContent = 'Added by the test'
    document.body.appendChild(plain)

    expect(isClickCancelled(plain)).toBe(true)
    // Nothing drew the page the link names: the crash screen is still up.
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(bodyText()).toContain(HEADING)
  })

  test.each(['OK Tuner', 'Reload the page', 'tell us about it on GitHub'])(
    'after the crash, the link "%s" is left to the browser',
    async name => {
      await crash()

      expect(isClickCancelled(linkNamed(name))).toBe(false)
    },
  )
})
