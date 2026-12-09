// THE TUNER IN A DOCUMENT: where the keyboard focus goes
//
// The settings menu and the "Add to Home Screen" note are the kit's
// Popover. Opening one moves the keyboard focus into it, and closing it
// hands the focus back to the button that opened it. Without that a
// keyboard or screen reader user who opens the menu is left on the button
// with the menu somewhere else in the page, and one who closes it is left
// nowhere.
//
// The kit does this work with real elements (`element.focus()`, a key
// listener on the document), so neither a Scene nor a Play can see it:
// neither has a document. This file mounts the tuner with
// `BrowserHost.mount`, as `src/entry.ts` mounts the app, into happy-dom's
// document, and then presses and types with real events and reads
// `document.activeElement`.
//
// happy-dom is still not a browser. It lays nothing out, so this file says
// nothing about where a menu lands, and the real page is checked in
// headless Chrome besides (FINDINGS.md, "Checking the real page in headless
// Chrome, with and without a microphone"). What it does have is the
// focus, the events and the document the kit's code asks for.
//
// There is no fake clock here: the app runs on real microtasks, and a test
// waits for the page to reach the state it expects.
import { Effect, Fiber, Layer } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { Component } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import { afterEach, describe, expect, test } from 'vitest'

import { InstallOffer } from './install'
import { Microphone, MicrophoneError, MicrophoneFailure } from './microphone'
import { LoadPreferences, ReportProblem, SavePreferences } from './tuner'
import { TunerNoDeps } from './view'

// The tuner over its real Commands, a store in memory, and a microphone
// that cannot be opened. Nothing here switches the tuner on.
const Tuner = TunerNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      LoadPreferences.layer,
      SavePreferences.layer,
      ReportProblem.toLayer(() => Effect.void),
      Layer.succeed(Microphone, {
        open: Effect.fail(
          new MicrophoneError({ failure: MicrophoneFailure.Unsupported() }),
        ),
      }),
    ),
  ),
)

let maybeRunning: Fiber.Fiber<never> | undefined

const mount = (installOffer: InstallOffer = InstallOffer.Unavailable()) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  maybeRunning = Effect.runFork(
    Layer.launch(
      BrowserHost.mount(Tuner, { installOffer }, container).pipe(
        Layer.provide(KeyValueStore.layerMemory),
      ),
    ),
  )
}

afterEach(async () => {
  if (maybeRunning !== undefined) {
    await Effect.runPromise(Fiber.interrupt(maybeRunning))
    maybeRunning = undefined
  }
  document.body.replaceChildren()
})

const waitFor = async (isTrue: () => boolean, what: string): Promise<void> => {
  const startedAt = Date.now()
  while (!isTrue()) {
    if (Date.now() - startedAt > 2000) {
      throw new Error(
        `Timed out waiting for ${what}. Focus is on ${describeFocus()}.`,
      )
    }
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

const describeFocus = (): string => {
  const focused = document.activeElement
  return focused === null
    ? 'nothing'
    : `<${focused.localName} id="${focused.id}">`
}

const byId = (id: string): HTMLElement => {
  const maybeElement = document.getElementById(id)
  if (maybeElement === null) {
    throw new Error(`No element with the id "${id}".`)
  }
  return maybeElement
}

const buttonNamed = (name: string): HTMLElement => {
  const maybeButton = [...document.querySelectorAll('button')].find(
    candidate =>
      candidate.getAttribute('aria-label') === name ||
      candidate.textContent === name,
  )
  if (maybeButton === undefined) {
    throw new Error(`No button named "${name}".`)
  }
  return maybeButton
}

const isEnabled = (button: HTMLElement): boolean =>
  !button.hasAttribute('disabled') &&
  button.getAttribute('aria-disabled') !== 'true'

// A press, as a pointer makes one: the kit's trigger listens for the
// pointer going down as well as for the click.
const press = (element: HTMLElement): void => {
  element.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse',
    }),
  )
  element.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
  )
  element.focus()
  element.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerType: 'mouse',
    }),
  )
  element.dispatchEvent(
    new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }),
  )
  element.click()
}

// A key, sent to whatever has the focus, as a keyboard sends it.
const pressKey = (key: string): void => {
  ;(document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
}

const isFocused = (element: Element | null): boolean =>
  element !== null && document.activeElement === element

describe('the settings menu', () => {
  const settings = () => buttonNamed('Tuner settings')

  const open = async () => {
    mount()
    await waitFor(() => isEnabled(settings()), 'the tuner to be running')
    press(settings())
    await waitFor(
      () => document.getElementById('a4-input') !== null,
      'the menu to open',
    )
  }

  // Straight to the field: the menu has one thing in it, and a person who
  // opened it wants to type.
  test('opening it puts the focus in the A4 field', async () => {
    await open()

    await waitFor(() => isFocused(byId('a4-input')), 'the focus to reach A4')
    expect(settings().getAttribute('aria-expanded')).toBe('true')
  })

  test('Escape closes it and hands the focus back to its button', async () => {
    await open()
    await waitFor(() => isFocused(byId('a4-input')), 'the focus to reach A4')

    pressKey('Escape')

    await waitFor(
      () => settings().getAttribute('aria-expanded') === 'false',
      'the menu to close',
    )
    await waitFor(() => isFocused(settings()), 'the focus to come back')
  })

  // Tab from the last thing in the menu leaves it for the page, and a menu
  // left behind open would cover the tuner with nothing in it focused.
  test('the focus leaving it for the page closes it', async () => {
    await open()
    await waitFor(() => isFocused(byId('a4-input')), 'the focus to reach A4')

    buttonNamed('On / Off').focus()

    await waitFor(
      () => settings().getAttribute('aria-expanded') === 'false',
      'the menu to close',
    )
    expect(isFocused(buttonNamed('On / Off'))).toBe(true)
  })

  // PORT GAP: on `main` the menu took Tab and Shift+Tab for itself. A
  // keydown handler on the A4 field (and one for Shift+Tab on the panel)
  // closed the menu, cancelled the key and put the focus on the settings
  // button, so the keyboard carried on from where the menu was opened. In
  // the port nothing handles Tab: the key is left to the browser, the focus
  // goes wherever the browser takes it, and the menu closes only because
  // the focus has left it (the test above). Where that leaves a keyboard
  // user depends on where the kit puts the panel in the document, which
  // only a real browser can show.
  test.fails.each([
    ['Tab', false],
    ['Shift+Tab', true],
  ])(
    '%s in the A4 field closes the menu and hands the focus back to its button',
    async (_name, shiftKey) => {
      await open()
      await waitFor(() => isFocused(byId('a4-input')), 'the focus to reach A4')

      const key = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      })
      byId('a4-input').dispatchEvent(key)
      // Long enough for the runtime to have drawn again, had it anything
      // to draw.
      await new Promise(resolve => setTimeout(resolve, 50))

      expect(key.defaultPrevented).toBe(true)
      expect(settings().getAttribute('aria-expanded')).toBe('false')
      expect(isFocused(settings())).toBe(true)
    },
  )
})

// An iPhone, where the page cannot start the installation and can only
// tell the steps.
describe('the note with the steps', () => {
  const control = () => byId('install-note-button')
  const note = () => document.getElementById('install-note-panel')

  const open = async () => {
    mount(InstallOffer.Explainable())
    await waitFor(
      () => document.getElementById('install-note-button') !== null,
      'the control',
    )
    press(control())
    await waitFor(() => note() !== null, 'the note to open')
  }

  // The note takes the focus itself, so that a screen reader starts at its
  // name and reads the steps in order. Left alone, the kit would put the
  // focus on the first thing Tab reaches, the Close button, past
  // everything the note says.
  test('opening it puts the focus on the note itself', async () => {
    await open()

    await waitFor(() => isFocused(note()), 'the focus to reach the note')
    expect(note()?.getAttribute('role')).toBe('dialog')
    expect(note()?.textContent).toContain('Tap Share in your browser.')
    expect(control().getAttribute('aria-expanded')).toBe('true')
  })

  test('Close closes it and hands the focus back to the control', async () => {
    await open()
    await waitFor(() => isFocused(note()), 'the focus to reach the note')

    press(buttonNamed('Close'))

    await waitFor(
      () => control().getAttribute('aria-expanded') === 'false',
      'the note to close',
    )
    await waitFor(() => isFocused(control()), 'the focus to come back')
  })

  test('Escape closes it and hands the focus back to the control', async () => {
    await open()
    await waitFor(() => isFocused(note()), 'the focus to reach the note')

    pressKey('Escape')

    await waitFor(
      () => control().getAttribute('aria-expanded') === 'false',
      'the note to close',
    )
    await waitFor(() => isFocused(control()), 'the focus to come back')
  })
})
