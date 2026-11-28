# The settings menu while the tuner is off: design

Asked for by Kevin on 2026-11-28, in answer to a question the backlog had held since the picker change of the same week: "should the settings menu work while the tuner is off?" The backlog's recommendation was to enable it whenever the app is running, like the picker, and not to have a change of A4 switch the tuner on. Kevin's answer: yes. The main decisions were made with the task (marked "given" below). Version 0.10.0.

## Intent

Someone whose band tunes to 442 Hz comes back to the page. Their A4 is saved, but they cannot see it: the three dots are drawn at a tenth of their strength and do nothing until the tuner is switched on and the microphone prompt answered. The reference pitch is a preference, like the tuning. Let them look at it and change it whenever the page works, and leave the tuner alone while they do.

## Goals

- The settings menu can be used whenever the app is running: while the tuner is off, starting, listening, or stopped by a failure (given).
- It is disabled in one state, `Booting`: the page as the build drew it, before the script has run (given).
- The picker and the menu take that rule from one expression, so the two cannot drift (given).
- Changing A4 never starts the tuner. Opening the menu, typing in it and closing it leave the tuner's state exactly as it was, in every state (given).
- A valid A4 is applied and saved as it is while listening, whatever the tuner is doing (given).
- Everything the menu already does works in the new states: focus lands in the A4 field on opening and returns to the button on closing, Tab and Shift+Tab close it, Escape closes it and puts back a half-typed value, leaving the tuner's page closes it, and the number is selected when the field takes focus (given).
- The button looks enabled while the tuner is off, and the tuner still looks off (given).
- A screen reader is no longer told the button is disabled while the tuner is off. Its name and the field's name are unchanged (given).

## Not goals

- Starting the tuner from the menu, in any way. See "Why A4 does not start the tuner".
- Changing what the menu holds, how A4 is parsed, or when it is saved. The backlog's item about decimals in the A4 field stays where it is.
- Easing the cost of the picker starting the tuner (a press of On / Off after a choice switches it off). Recorded in the backlog, not changed.
- Moving the open panel into a landmark (the backlog's `region` item).

## Approaches

### 1. Why A4 does not start the tuner (given)

The picker and the menu sit side by side and now differ: a choice of tuning switches the tuner on, a change of A4 does not. That is on purpose.

- **What each says.** Choosing a tuning says "I want to tune this instrument now". Setting the reference pitch is a preference: it is set once for a band or a piano and left.
- **There is no moment that is "the choice".** A4 is typed a digit at a time, and every valid value applies as it is typed (442 arrives as "4", "44", "442", and only the last is in range). The arrow keys step it a hertz at a time, and each step applies too. A Listbox has one event that means "chosen". The field has none short of closing the menu, and closing is also how a person backs out.
- **A permission prompt over a half-typed number would be worse than none.** On a first visit a start brings up the browser's microphone prompt, which takes the focus from the field.

The cost is two neighbouring controls that behave differently. It is accepted, and the how-to page already says of each what it does.

### 2. Where the rule "this control can be used" lives

The picker's rule was written inline, three times: `isDisabled: display.isBooting`, the same test inside `tuningPickerLook`, and again for the caret's opacity. The menu had its own, `!display.isListening`, twice.

1. **One named function of the Display, `areControlsDisabled`, read by both controls (chosen).** It returns `display.isBooting`. Both `isDisabled` inputs call it, and so do both look functions and the caret. A sixth state of the tuner, or a change of mind about `Starting`, is then decided in one place for the row of controls.
2. **A field of `Display`, `areControlsDisabled`, set in `toDisplay`.** Rejected: `quietDisplay` would carry a second flag that is always equal to `isBooting`, which is a pair of booleans that can disagree.
3. **Leave both inline as `display.isBooting`.** Rejected by the task: it is the drift the shared rule is there to prevent, and the menu's rule was already different once.

The On / Off button is not folded into the same function. Its rule is different (it is also disabled while starting), and it has a look of its own for that state.

### 3. What `update` has to change

Nothing. Read from `src/main.ts`:

- `applyA4Input` takes the Model and the text, stores the text, and applies and saves a valid value that differs from the current one. It never reads `model.tuner`.
- `foldA4Popover` and `foldA4PopoverClose` hand the Message to the Popover's own `update` and write its Model back. `foldA4PopoverOutMessage` answers `Opened` with the Model as it is and `Closed` by putting the applied A4 back in the field. None reads `model.tuner`.
- `PressedTabInSettingsMenu` and the `ChangedUrl` handler close the menu through `foldA4PopoverClose` whatever the tuner is doing. (`ChangedUrl` also switches the tuner off when the page is left, as it always has: that is the route's doing, not the menu's.)

So the menu was held back by the view alone, and the change is in `src/view.ts`. The tests are what is new for `update`: they pin, for every state, that an A4 Message and a Popover Message leave `model.tuner` and `model.startCount` as they were and return no start timer. Because no code changes there, each new story is run once against a deliberately broken `update` (one that starts the tuner on a valid A4, and one that starts it on opening) to show that it can fail.

### 4. The microphone is lost while the menu is open

The backlog recorded an edge: the menu could only be opened while listening, so if the microphone went away with it open, the panel stayed open under a button that had just become disabled and still said it was expanded. `Popover` draws the panel from its own Model, whatever `isDisabled` says.

With the button enabled in `Failed`, the edge has nothing left to be wrong about: the panel stays open, the button stays enabled and expanded, and every way of closing works. Nothing is built for it. It is checked in headless Chrome (stop the stream's tracks with the menu open) and the backlog item goes, or is reworded, according to what is seen.

Should a failure close the menu? No. The failure line appears under the On / Off button, in its kept room, and is an `alert`, so it is announced. Closing a menu the person is typing in, because of something that happened elsewhere, would drop their half-typed number.

### 5. How the button looks

1. **Full strength whenever it can be used, like the picker (chosen, given).** `text-blue-100/80`, the pointing hand, and `hover:text-blue-100`, in `Off`, `Starting`, `Listening` and `Failed`. Before the app is running: `text-blue-100/10` as before, now with `cursor-default` written out. What says "the tuner is off" is the rest of the pedal: the dark light, the empty screen, the dimmed string chips and the unpressed button. Checked on a screenshot at 1280 and 375 px.
2. **Enabled but dimmed while off.** Rejected for the reason the picker's design gave: a dimmed control that works teaches people that dimmed controls work.

The hover colour is new for this button in every state, listening included. The picker beside it has had one since 0.9.0, and two neighbouring controls that answer the pointer differently would look like a mistake. It is the same icon at full opacity, so its contrast can only rise.

The dimmed look while booting stays at a tenth. The three dots carry no information (unlike the picker's text, which says which tuning is chosen), and FINDINGS, "The chosen tuning can be read while the tuner is off", made the icons the part that says "not now".

### 6. Words a visitor reads

- **The how-to page.** Its tip reads "The menu beside the tuning sets A4 if your band tunes to 442 Hz; the tuning and the reference pitch are remembered on this device." Still true, and more useful now that the menu opens at once. Its first paragraph says what switches the tuner on: the button, or a choice of tuning. Still the whole list. No change.
- **The Privacy page.** "The tuner listens only while it is switched on. Pressing On / Off switches it on, and so does choosing a tuning." Still the whole list, because A4 does not. "Your chosen tuning and reference pitch are saved in your browser" is unchanged in fact. No change, and nothing new leaves the browser.

## Design

- **`src/view.ts`.** `areControlsDisabled(display)` is new and is the one rule for the row. `tuningPickerLook` and the caret read it. `settingsMenuLook` is new: the classes of the three-dot button that follow the rule. `settingsMenuView` passes `isDisabled: areControlsDisabled(display)` and builds its button's class list with `settingsMenuLook`. Comments that said the menu works only while listening are rewritten.
- **`src/main.ts`.** No change to what it does. Comments that this change makes false are corrected.
- **No new Message, Command, Model field or page text.**

## Testing

- **Story.** For each state of the tuner (`Booting`, `Off`, `Starting`, `Starting` and slow, `Listening`, `Failed`): a valid A4 gives the same Model with only `a4` and `a4Input` different, and the save as the only Command (`expectExact`); an invalid one gives the same Model with only `a4Input` different and no Command; opening the Popover and closing it give the same Model with only the Popover's own Model (and, on closing, the A4 text) different, and only the Popover's Commands. Tab in the menu, and leaving the page with the menu open, with the tuner off.
- **Scene.** The settings button is enabled in `Off`, `Starting`, `Listening` and `Failed` and disabled in `Booting`, and its look follows. A click-through with the tuner off: open the menu, type 442, close it, ending with A4 at 442 and the tuner still off. The existing scenes for the menu's names and focus request, Tab, Shift+Tab, Shift+Tab on the panel, other keys and Escape run with the tuner off and failed as well as listening.
- **Server entry.** The prerendered HTML has the settings button with `aria-disabled="true"`.
- **Headless Chrome on the built pages** (`settings-while-off.ts` in the session's smoke folder): without pressing On / Off, open the menu, focus in the field, type 442, Escape puts the value back, Tab keeps it, reload shows it saved, and `getUserMedia` was never called; then switch on with a 110 Hz tone and check the reading against the saved A4; lose the microphone with the menu open; screenshots of the off state and of the menu open while off at 1280 and 375 px.

## Calls made for Kevin

- **A hover colour on the settings button,** in every state. One class in `settingsMenuLook` if it is not wanted.
- **The menu stays usable while the tuner is starting.** As for the picker: disabling it for the moment a start takes would make it flicker, and A4 has nothing to do with the microphone.
- **A failure does not close an open menu.** See approach 4.
- **No change to the how-to page or the Privacy page.** Both were read against the new behaviour and are still true.

## Left to the builder

The names (`areControlsDisabled`, `settingsMenuLook`), which existing scenes are widened to the off state and how, and how the browser scripts that expected a disabled settings button are brought up to date.

## Changes during the build

- **The lost-microphone edge is gone, as expected.** With the menu open and "44" half typed, the stream's tracks were stopped: the tuner moved to its failure line, the panel stayed open with focus in the field and the text in it, the button stayed enabled and expanded, a further digit applied 443 and saved it, and Escape closed the menu with focus back on the button. The backlog item went with the question.
- **A new cost was seen and recorded, not fixed.** At 640 px and wider the open panel covers part of the line beside the On / Off button. Until now the two could meet only in the lost-microphone edge. Now the menu opens while starting and after a failure, so it can sit over the waiting line or the failure line. In the backlog under "Look".
- **Escape after a valid value does not undo it.** The task's browser check read "type 442, press Escape (value put back)". What Escape puts back is text that was not applied: "44" becomes 440 again. A value in range is applied and saved as it is typed, so 442 followed by Escape stays 442, with the tuner off as while listening. The script checks both, and that Tab keeps 442.
- **The scenes for the menu were wrapped in `describe.each`** over listening, off and failed, where the design said "run with the tuner off and failed as well". Five scenes, three states.
- **The new stories could not fail first,** since `update` did not change. They were run against four broken copies of the code (FINDINGS, "A test for code that did not change is run once against a broken copy").
- **One browser script's expectation was out of date:** `picker-while-off.ts` asserted that the settings menu was still disabled while off. It now asserts the opposite. No other script needed a change.
