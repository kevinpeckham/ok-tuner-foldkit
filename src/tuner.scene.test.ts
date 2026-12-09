// tuner.scene.test.ts: what the tuner's view draws, as Effect UI Scenes.
// (Spike port: a sample of the Foldkit `src/scene.test.ts`.)
//
// A Scene drives the real view: a click reaches `update` only through a
// handler the view put on an element. Like a Story it runs nothing.
//
// What differs from a Foldkit Scene, as met here:
//   - A Scene is a cursor (`s.click(...).expect(...).toHaveText(...)`), not a
//     list of steps.
//   - The kit's `Select` and `Popover` are headless children. Their parts are
//     drawn (the button, the list, the options are all in the Scene), but
//     their own `update` does not run: a click on the picker's button is
//     refused with a message that says so. What this component does with
//     their events is tested with `childEmit`, and the interaction itself in
//     a Play (`src/tuner.play.test.ts`) or the browser.
//   - A message from a Subscription is delivered by the Subscription's key.
import { Option } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Popover, PopoverEvents, Select, SelectEvents } from 'effect/ui/kit'
import { Locator, Story } from 'effect/ui/testing'
import { describe, expect, test } from 'vitest'

import { InstallOffer } from './install'
import { SILENT_ANNOUNCER } from './intonation'
import { BUSY, LOST, MicrophoneFailure, NOT_FOUND, REFUSED } from './microphone'
import { DEFAULT_PREFERENCES } from './preferences'
import {
  LoadPreferences,
  MICROPHONE_SUBSCRIPTION,
  SavePreferences,
  TunerEvents,
  TunerLogic,
  TunerMessage,
  type TunerModel,
  TunerState,
  WaitBeforeSlowStartHint,
} from './tuner'
import { AttachA4SelectOnFocus, TunerNoDeps } from './view'

const nothingOffered: { readonly installOffer: InstallOffer } = {
  installOffer: InstallOffer.Unavailable(),
}

const fresh = (props = nothingOffered) => HtmlScene.start(TunerNoDeps, props)

// A Scene has no Model to read: it shows what a user sees. The Models these
// Scenes start from are made with a Story of the logic.
const offModel: TunerModel = Story.start(TunerLogic, nothingOffered).resolve(
  LoadPreferences,
  TunerMessage.CompletedLoadPreferences({ preferences: DEFAULT_PREFERENCES }),
).model

const from = (model: TunerModel, props = nothingOffered) =>
  fresh(props).given(model)

const withTuner = (tuner: TunerState): TunerModel => ({ ...offModel, tuner })

const hearing = (frequency: number, needleCents: number, level = 0.5) =>
  withTuner(
    TunerState.Listening({
      level,
      maybeReading: Option.some({ frequency, clarity: 0.95 }),
      needleCents,
      quietTicks: 0,
      announcer: SILENT_ANNOUNCER,
    }),
  )

const quietListening = withTuner(
  TunerState.Listening({
    level: 0,
    maybeReading: Option.none(),
    needleCents: 0,
    quietTicks: 0,
    announcer: SILENT_ANNOUNCER,
  }),
)

const starting = (isSlow: boolean) =>
  withTuner(TunerState.Starting({ attempt: 1, isSlow }))

const failed = (failure: MicrophoneFailure) =>
  withTuner(TunerState.Failed({ failure }))

const power = HtmlLocator.role('button', { name: /On \/ Off|Starting…/ })
const picker = HtmlLocator.role('combobox')
const settings = HtmlLocator.role('button', { name: 'Tuner settings' })
const note = Locator.attr('data-tuner-note')
const screen = Locator.attr('data-tuner-screen')
const announcement = Locator.attr('data-tuner-announcement')
const alert = HtmlLocator.role('alert')
const status = HtmlLocator.role('status')
const chips = Locator.tag('li').pipe(
  Locator.inside(HtmlLocator.role('list', { name: 'Strings' })),
)
const WAITING =
  'Waiting for the microphone. If your browser is asking for permission, allow it.'

describe('before the app is running', () => {
  test('the power button is drawn disabled, and a press does nothing', () => {
    const s = fresh().keepPending(LoadPreferences)
    s.expect(power).toHaveAttributes({
      'aria-disabled': 'true',
      'aria-pressed': 'false',
    })
    s.click(power)
      .expectIgnored()
      .expect(power)
      .toHaveAttribute('aria-disabled', 'true')
  })

  test('the tuning picker is drawn disabled, and still says what is chosen', () => {
    fresh()
      .keepPending(LoadPreferences)
      .expect(picker)
      .toBeDisabled()
      .expect(picker)
      .toHaveText('Guitar - Standard')
  })

  test('the settings menu is drawn disabled', () => {
    fresh().keepPending(LoadPreferences).expect(settings).toBeDisabled()
  })

  test('once the preferences are read, all three can be used', () => {
    fresh()
      .resolve(
        LoadPreferences,
        TunerMessage.CompletedLoadPreferences({
          preferences: DEFAULT_PREFERENCES,
        }),
      )
      .expect(power)
      .toHaveAttribute('aria-disabled', false)
      .expect(picker)
      .toBeDisabled(false)
      .expect(settings)
      .toBeDisabled(false)
  })
})

describe('power', () => {
  test('off: the button is not pressed, there is no note and no alert', () => {
    from(offModel)
      .expect(power)
      .toHaveAttribute('aria-pressed', 'false')
      .expect(alert)
      .toBeAbsent()
      .expect(note)
      .toHaveText(/^\s*$/)
  })

  test('pressing the button shows Starting…, and an open microphone turns it on', () => {
    const s = from(offModel)
      .click(power)
      .expectExact(WaitBeforeSlowStartHint.make({ attempt: 1 }))
      .keepPending(WaitBeforeSlowStartHint)
    s.expect(power)
      .toHaveText(/Starting…/)
      .expect(power)
      .toHaveAttributes({ 'aria-busy': 'true', 'aria-disabled': 'true' })
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
    s.subscription(
      MICROPHONE_SUBSCRIPTION,
      TunerMessage.SucceededOpenMicrophone(),
    )
      .expect(power)
      .toHaveAttributes({ 'aria-pressed': 'true', 'aria-busy': 'false' })
      .expect(power)
      .toHaveText(/On \/ Off/)
  })

  test('pressing the button while listening turns it off and lets the microphone go', () => {
    const s = from(quietListening).click(power)
    s.expect(power).toHaveAttribute('aria-pressed', 'false')
    expect(s.subscriptions).toEqual([])
  })

  test('pressing the button while starting does nothing', () => {
    from(starting(false))
      .click(power)
      .expectIgnored()
      .expect(power)
      .toHaveText(/Starting…/)
  })

  test.each([
    ['refused', MicrophoneFailure.Refused(), REFUSED],
    ['missing', MicrophoneFailure.NotFound(), NOT_FOUND],
    ['busy', MicrophoneFailure.Busy(), BUSY],
    ['lost', MicrophoneFailure.Lost(), LOST],
    [
      'unexpected',
      MicrophoneFailure.Unexpected({ name: 'AbortError', detail: 'It broke' }),
      'It broke',
    ],
    [
      'unexplained',
      MicrophoneFailure.Unexpected({ name: 'AbortError', detail: '  ' }),
      'The microphone could not be opened.',
    ],
  ])(
    'a %s microphone shows its sentence as an alert',
    (_name, failure, sentence) => {
      from(failed(failure))
        .expect(alert)
        .toHaveText(sentence)
        .expect(alert)
        .toHaveCount(1)
    },
  )

  test('a failure is drawn in the failure colour', () => {
    from(failed(MicrophoneFailure.Refused()))
      .expect(alert)
      .toHaveAttribute('class', /\btext-failure\b/)
  })
})

describe('waiting for the microphone', () => {
  test('a quick start shows no line, and the status region is there, empty', () => {
    from(starting(false))
      .expect(status)
      .toHaveCount(1)
      .expect(Locator.text(WAITING))
      .toBeAbsent()
  })

  test('the line appears when the wait is over, and goes when the microphone opens', () => {
    from(offModel)
      .click(power)
      .resolve(
        WaitBeforeSlowStartHint,
        TunerMessage.CompletedWaitBeforeSlowStartHint({ attempt: 1 }),
      )
      .expect(status)
      .toHaveText(WAITING)
      .subscription(
        MICROPHONE_SUBSCRIPTION,
        TunerMessage.SucceededOpenMicrophone(),
      )
      .expect(Locator.text(WAITING))
      .toBeAbsent()
  })

  test('the line is on the screen, in the layer over the note', () => {
    from(starting(true))
      .expect(
        Locator.text(WAITING).pipe(
          Locator.inside(Locator.attr('data-tuner-messages')),
          Locator.inside(screen),
        ),
      )
      .toExist()
  })
})

describe('screen', () => {
  test('an in-tune A2 on standard tuning', () => {
    from(hearing(110, 0))
      .expect(note)
      .toHaveText('A2')
      .expect(screen)
      .toHaveText(/110\.0 Hz · 0 cents · in tune/)
      .expect(Locator.attr('data-needle-marker'))
      .toHaveAttribute('class', /\bbg-green-300\b/)
  })

  test.each([
    ['flat', 108, -31.8, /108\.0 Hz · -32 cents · flat/],
    ['sharp', 112, 31.2, /112\.0 Hz · \+31 cents · sharp/],
  ])(
    'a %s A2 says so, in the other colour',
    (_name, frequency, needle, line) => {
      from(hearing(frequency, needle))
        .expect(screen)
        .toHaveText(line)
        .expect(Locator.attr('data-needle-marker'))
        .toHaveAttribute('class', /\bbg-maximum-yellow\b/)
    },
  )

  test('the needle sits where the cents say, and stops at the ends', () => {
    from(hearing(110, 25))
      .expect(Locator.attr('data-needle-marker'))
      .toHaveStyle({ left: '75%' })
    from(hearing(110, 90))
      .expect(Locator.attr('data-needle-marker'))
      .toHaveStyle({ left: '100%' })
  })

  test('no reading: there is no detail line and no needle marker', () => {
    from(quietListening)
      .expect(Locator.attr('data-needle-marker'))
      .toBeAbsent()
      .expect(screen)
      .toHaveText(/^[^H]*$/)
  })

  test('the level meter reports the level as a percentage', () => {
    from(hearing(110, 0, 0.42))
      .expect(HtmlLocator.role('meter', { name: 'Input level' }))
      .toHaveAttributes({
        'aria-valuenow': '42',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      })
  })

  test('a reading that arrives from the microphone is drawn', () => {
    from(quietListening)
      .subscription(
        MICROPHONE_SUBSCRIPTION,
        TunerMessage.MeasuredInput({
          level: 0.5,
          maybePitch: Option.some({ frequency: 110, clarity: 0.95 }),
        }),
      )
      .expect(note)
      .toHaveText('A2')
  })
})

describe('strings', () => {
  test('standard tuning shows six strings, low to high', () => {
    const s = from(offModel)
    s.expect(chips).toHaveCount(6)
    expect(s.all(chips).map(Locator.textOf)).toEqual([
      'EE2',
      'AA2',
      'DD3',
      'GG3',
      'BB3',
      'EE4',
    ])
  })

  test('ukulele shows G C E A in that order', () => {
    const s = from({ ...offModel, tuningId: 'ukulele' })
    expect(s.all(chips).map(Locator.textOf)).toEqual([
      'GG4',
      'CC4',
      'EE4',
      'AA4',
    ])
  })

  test('chromatic shows no strings', () => {
    from({ ...offModel, tuningId: 'chromatic' })
      .expect(HtmlLocator.role('list', { name: 'Strings' }))
      .toBeAbsent()
  })

  test('the lit chip is the current one, and only it', () => {
    const s = from(hearing(110, 0))
    s.expect(Locator.attr('aria-current', 'true')).toHaveCount(1)
    expect(Locator.textOf(s.get(Locator.attr('aria-current', 'true')))).toBe(
      'AA2',
    )
  })

  test('a string chip carries its target frequency, which follows A4', () => {
    from(offModel).expect(Locator.attr('title', '110.00 Hz')).toExist()
    from({ ...offModel, a4: 442 })
      .expect(Locator.attr('title', '110.50 Hz'))
      .toExist()
  })
})

describe('what a screen reader is told', () => {
  const spoken = (midi: number, intonation: 'InTune' | 'Flat' | 'Sharp') =>
    withTuner(
      TunerState.Listening({
        level: 0.5,
        maybeReading: Option.some({ frequency: 110, clarity: 0.95 }),
        needleCents: 0,
        quietTicks: 0,
        announcer: {
          maybeSpoken: Option.some({ midi, intonation }),
          maybeCandidate: Option.some({ midi, intonation }),
          heldReadings: 7,
        },
      }),
    )

  test('one polite, atomic region, in the page in every state and empty until there is something to say', () => {
    for (const model of [
      offModel,
      starting(false),
      quietListening,
      hearing(110, 0),
      failed(MicrophoneFailure.Refused()),
    ]) {
      from(model)
        .expect(announcement)
        .toHaveAttributes({ 'aria-live': 'polite', 'aria-atomic': 'true' })
        .expect(announcement)
        .toHaveText('')
        .expect(Locator.attr('aria-live'))
        .toHaveCount(1)
    }
  })

  test.each([
    ['in tune', 'InTune', 'A2, in tune'],
    ['flat', 'Flat', 'A2, flat'],
    ['sharp', 'Sharp', 'A2, sharp'],
  ] as const)('a held note is spoken as %s', (_name, intonation, text) => {
    from(spoken(45, intonation)).expect(announcement).toHaveText(text)
  })

  test('a sharp is spelt out', () => {
    from(spoken(54, 'InTune'))
      .expect(announcement)
      .toHaveText('F sharp 3, in tune')
  })

  // A difference from Foldkit: its Listbox button was a button, named by
  // its content ("Tuning: Guitar - Standard"). The kit's trigger is a
  // combobox, which content does not name: it is named "Tuning" and the
  // chosen tuning is what it holds.
  test('the picker is named "Tuning", and holds the chosen tuning', () => {
    from(offModel)
      .expect(picker)
      .toHaveAccessibleName('Tuning')
      .expect(picker)
      .toHaveText(/Guitar - Standard/)
  })

  test('the list is named "Tuning", and each option by its tuning', () => {
    // A closed list is in the page but not shown, so a Scene does not find
    // it by role.
    const s = from({ ...offModel, isTuningOpen: true })
    s.expect(HtmlLocator.role('listbox')).toHaveAttribute(
      'aria-labelledby',
      'tuning-name',
    )
    s.expect(HtmlLocator.role('option')).toHaveCount(11)
    s.expect(HtmlLocator.role('option', { name: 'Banjo - Open G' })).toExist()
  })
})

describe('controls', () => {
  test('the picker shows the chosen tuning, and the strings follow it', () => {
    const s = from({ ...offModel, tuningId: 'bass' })
    s.expect(picker).toHaveText(/Bass - Standard/)
    expect(s.all(chips).map(Locator.textOf)).toEqual([
      'EE1',
      'AA1',
      'DD2',
      'GG2',
    ])
  })

  test('the Select asks to open, and the list is then open', () => {
    const s = from(offModel).childEmit(
      Select,
      'tuning',
      SelectEvents.RequestedOpen({ reason: 'trigger-press' }),
    )
    s.expect(picker).toHaveAttribute('aria-expanded', 'true')
  })

  test('a picked tuning is chosen, saved, and the tuner stays off', () => {
    const s = from({ ...offModel, isTuningOpen: true })
      .childEmit(
        Select,
        'tuning',
        SelectEvents.Picked({ value: 'bass', reason: 'item-press' }),
      )
      .expectExact(SavePreferences.make({ tuningId: 'bass', a4: 440 }))
      .resolve(SavePreferences, Component.noop)
    s.expect(picker).toHaveText(/Bass - Standard/)
    s.expect(power).toHaveAttribute('aria-pressed', 'false')
    expect(s.subscriptions).toEqual([])
  })

  test('typing a valid A4 in the open settings menu applies and saves it', () => {
    const s = from({ ...offModel, isSettingsOpen: true })
      // The field's mount has started: a Scene wants it acknowledged
      // before the next step.
      .expectMount(AttachA4SelectOnFocus())
      .type(HtmlLocator.label('A4 (Hz)'), '442')
      .expectExact(SavePreferences.make({ tuningId: 'standard', a4: 442 }))
      .resolve(SavePreferences, Component.noop)
    s.expect(HtmlLocator.label('A4 (Hz)')).toHaveValue('442')
    // The strings are measured against the new A4.
    s.expect(Locator.attr('title', '110.50 Hz')).toExist()
  })

  test('junk in the A4 field is marked invalid and changes nothing', () => {
    const s = from({ ...offModel, isSettingsOpen: true })
      .expectMount(AttachA4SelectOnFocus())
      .type(HtmlLocator.label('A4 (Hz)'), '39')
      .expectNone()
    s.expect(HtmlLocator.label('A4 (Hz)')).toHaveAttributes({
      'aria-invalid': 'true',
      'data-invalid': '',
    })
    s.expect(Locator.attr('title', '110.00 Hz')).toExist()
  })

  test('the Popover asks to close: the menu goes and the A4 text is put back', () => {
    const s = from({ ...offModel, isSettingsOpen: true, a4Input: '39' })
      .expectMount(AttachA4SelectOnFocus())
      .childEmit(
        Popover,
        'settings',
        PopoverEvents.RequestedClose({ reason: 'escape-key' }),
      )
    s.expect(HtmlLocator.label('A4 (Hz)')).toBeAbsent()
    s.childEmit(
      Popover,
      'settings',
      PopoverEvents.RequestedOpen({ reason: 'trigger-press', triggerId: null }),
    )
      .expect(HtmlLocator.label('A4 (Hz)'))
      .toHaveValue('440')
  })

  test('listening: using the menu leaves the tuner on', () => {
    const s = from(hearing(110, 0))
      .childEmit(
        Popover,
        'settings',
        PopoverEvents.RequestedOpen({
          reason: 'trigger-press',
          triggerId: null,
        }),
      )
      .expectMount(AttachA4SelectOnFocus())
      .type(HtmlLocator.label('A4 (Hz)'), '442')
      .resolve(SavePreferences, Component.noop)
    s.expect(power).toHaveAttribute('aria-pressed', 'true')
    expect(s.subscriptions).toEqual([MICROPHONE_SUBSCRIPTION])
  })
})

describe('add to home screen', () => {
  const control = HtmlLocator.role('button', { name: 'Add to Home Screen' })
  const row = Locator.attr('data-tuner-links')

  test('with nothing to offer there is no control, and the Instructions link is there', () => {
    from(offModel)
      .expect(control)
      .toBeAbsent()
      .expect(
        HtmlLocator.role('link', { name: 'Instructions' }).pipe(
          Locator.inside(row),
        ),
      )
      .toHaveAttribute('href', '/how-to')
  })

  test('when the prompt can be shown, the control asks the parent for it', () => {
    from(offModel, { installOffer: InstallOffer.Promptable() })
      .expect(control.pipe(Locator.inside(row)))
      .toExist()
      .click(control)
      .emitted(TunerEvents.RequestedInstallPrompt())
  })

  test('while the prompt is open the control is disabled, and a press does nothing', () => {
    from(offModel, { installOffer: InstallOffer.Prompting() })
      .expect(control)
      .toHaveAttribute('aria-disabled', 'true')
      .click(control)
      .expectIgnored()
  })

  test('when only the steps can be told, the control opens a note with them', () => {
    const s = from(offModel, { installOffer: InstallOffer.Explainable() })
    s.expect(control).toHaveAttribute('aria-expanded', 'false')
    s.childEmit(
      Popover,
      'install-note',
      PopoverEvents.RequestedOpen({ reason: 'trigger-press', triggerId: null }),
    )
      .expect(HtmlLocator.role('dialog', { name: 'Add to Home Screen' }))
      .toExist()
      .expect(
        Locator.tag('li').pipe(Locator.inside(HtmlLocator.role('dialog'))),
      )
      .toHaveCount(3)
      .expect(HtmlLocator.role('button', { name: 'Close' }))
      .toExist()
  })
})

// WHAT A SCREEN READER IS GIVEN, AS CHECKED IN A BROWSER
//
// These tests hold what was found by reading Chrome's accessibility tree on
// the built site (the tree a screen reader is given). Each one names
// something that tree showed wrong first.
describe('the names and roles Chrome reads', () => {
  // A combobox has two things to say: its name, and what it holds. Chrome
  // takes what it holds from the text inside the button. While the hidden
  // word "Tuning" sat inside the button too, the picker was read as
  // "Tuning, combo box, Tuning: Guitar - Standard": its name twice. The word
  // now sits beside the button, and still names it.
  test('the picker holds the chosen tuning and nothing else', () => {
    from(offModel)
      .expect(picker)
      .toHaveText('Guitar - Standard')
      .expect(picker)
      .toHaveAccessibleName('Tuning')
      .expect(Locator.attr('id', 'tuning-name'))
      .toHaveText('Tuning')
      .expect(Locator.attr('id', 'tuning-name').pipe(Locator.inside(picker)))
      .toBeAbsent()
  })

  // An element with the `popover` attribute is a "group" to Chrome unless
  // it says otherwise. The kit marks its own (the Select's backdrop and
  // positioner) as `presentation`. The Popover's portal is an element this
  // view supplies, so this view has to mark it: without the role, a screen
  // reader entering the settings menu or the note met a group with no name
  // round the dialog.
  const unmarkedPopover = Locator.attr('popover').pipe(
    Locator.and(Locator.not(Locator.attr('role', 'presentation'))),
  )

  test('with the settings menu open, no popover element is left as a nameless group', () => {
    from({ ...offModel, isSettingsOpen: true })
      .expect(HtmlLocator.role('dialog', { name: 'Tuner settings' }))
      .toExist()
      .expect(unmarkedPopover)
      .toBeAbsent()
  })

  test('with the note open, no popover element is left as a nameless group', () => {
    from(
      { ...offModel, isInstallNoteOpen: true },
      { installOffer: InstallOffer.Explainable() },
    )
      .expect(HtmlLocator.role('dialog', { name: 'Add to Home Screen' }))
      .toExist()
      .expect(unmarkedPopover)
      .toBeAbsent()
  })
})
