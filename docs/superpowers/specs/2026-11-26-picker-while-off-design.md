# The tuning picker while the tuner is off: design

Asked for by Kevin on 2026-11-28, in answer to a question the backlog had held since 2026-11-27: "should the tuning picker work while the tuner is off?" His words: "It is reasonable that the tuning picker works while the tuner is off; however it is also reasonable that changing the tuning picker would turn on the tuner if it is not already on." Both halves are built here. The main decisions were made with the task (marked "given" below). Version 0.9.0.

## Intent

Someone opens the page, sees "Guitar - Standard" and wants the bass. Until now the picker was disabled until the tuner was switched on, so they had to find the On / Off button and answer the microphone prompt before they could say what they were tuning. The tuning is the first thing a visitor wants to set. Let them set it, and take the choice as what it is: a sign that they want to tune.

## Goals

- The picker can be used whenever the app is running: while the tuner is off, starting, listening, or stopped by a failure (given).
- Choosing a tuning while the tuner is off, or after a failure, starts the tuner exactly as the On / Off button does: the same state, the same count of starts, the same Commands (given). After a failure that makes a choice a way to try again.
- Choosing while the tuner is starting or listening changes the tuning and nothing else, as before (given).
- Choosing the tuning that is already chosen counts as a choice (given).
- Opening the list, moving through it and closing it without choosing start nothing (given).
- The choice is saved whether or not the tuner was on (given).
- The how-to page says so, because a choice now brings up the browser's permission prompt on a first visit (given).
- The picker looks enabled while the tuner is off, and the tuner still looks off.
- A screen reader is no longer told the picker is disabled while the tuner is off. Its name is unchanged.

## Not goals

- **The settings menu** (given). It stays as it is: usable only while the tuner is listening. Whether it should follow the picker is a new question in the backlog.
- Starting the tuner from anything else: opening the list, hovering, focusing, the pointer entering the page (a separate backlog item).
- Telling a screen reader's user that the tuner has been switched on by their choice. Nothing says so when the On / Off button is pressed either, beyond the button's own state. Recorded in the backlog.
- A way to change the tuning without starting the tuner. Kevin's answer rules it in as reasonable that a change starts it, and a second control for "change quietly" was not asked for.

## Approaches

### 1. Where "start the tuner" lives

The requirement (given) is one piece of code that starts the tuner, used by the button and by the picker, so that the two cannot drift.

1. **One step, `switchOn`, over the one function that starts (chosen).** `startTuner` already made the start: count it, move to `Starting`, return the timer. What was written twice, in the `ClickedPower` handler, was the other half: which states a start may come from (`Off` and `Failed`). That half moves into `switchOn`, a function from a Model to the usual `{ model, commands }`: start from `Off` or `Failed`, do nothing in `Starting`, `Listening` and `Booting`. The button's handler becomes "listening: switch off; anything else: `switchOn`", and the picker's becomes "store and save the tuning, then `switchOn`". Both the start and the rule for when to start are then written once.
2. **Have the picker's handler send itself `ClickedPower`,** by calling `update` again or by returning a Command that produces the Message. Rejected. A Message is a fact, and no button was clicked: the DevTools history would say one was. It would also toggle: a choice made while the tuner is listening would switch it off unless the handler looked at the state first, which is the rule written a second time.
3. **Keep the button's five-way `match` and add a second one for the picker,** both calling `startTuner`. Rejected: the start is shared, and the list of states that start is not. A sixth state, or a change of mind about `Failed`, would have to be made in two places.

### 2. Noticing a choice of the tuning already chosen

Read from `repos/foldkit/packages/ui/src/listbox/`. A click on an option sends the Listbox's `SelectedItem` Message whatever the option (`shared.ts`: every clickable item carries `OnClick(Message.SelectedItem(...))`). The single-select `update` answers every `SelectedItem` with the `Selected` OutMessage (`single.ts`: `context.closeWithFocus(model, OutMessage.Selected({ value: item }))`). It cannot do otherwise: the selection is passed to the Listbox's view, and its `update` never sees it. Enter on the highlighted option sends `RequestedItemClick`, whose Command clicks the option's element, so the keyboard arrives at the same Message.

So a choice of the current tuning produces `Selected` like any other, and nothing has to be added to notice it. The app's handler does not compare the new id with the old one, on purpose. The save is returned as well and writes what is already saved, as it did before this change (two existing scenes re-select the current tuning and expect the save).

### 3. What does not count as a choice

From the same source, the Listbox emits an OutMessage in one place only, `SelectedItem`. `Opened`, `ClickedButton`, `PressedPointerOnButton`, `ActivatedItem` (the arrow keys, Home, End), `MovedPointerOverItem`, `Searched` (typing to find), `Closed` (Escape, the backdrop) and `BlurredItems` change the Listbox's own Model and return its own Commands. The app acts on the OutMessage alone, so none of them can start the tuner. Nothing is built for this goal: it is tested, so that it stays true.

### 4. `Booting`

The picker stays disabled in `Booting` (given): the prerendered page is a drawing, and a choice made in it would be lost, like a press on the button (FINDINGS, "A prerendered page looks ready before it is"). That is the view's guarantee. A disabled Listbox is drawn without its handlers and sends no Message. `switchOn` does nothing in `Booting` all the same, so a Message that arrived against the odds would change the tuning and start nothing.

### 5. How the picker looks while the tuner is off

Until now the picker's text was dimmed whenever the tuner was not listening, and the dimming meant "cannot be used".

1. **Full strength whenever it can be used (chosen, given).** `text-blue-100/80`, the pointing hand, and the caret at its usual strength, in `Off`, `Starting`, `Listening` and `Failed`. Dimmed (`text-blue-100/55`, the ordinary cursor, the caret faded) only in `Booting`. What says "the tuner is off" is everything else on the pedal: the dark light, the empty screen, the dimmed string chips and the unpressed button. Checked on a screenshot.
2. **Keep it dimmed while off, but enabled.** Rejected: a dimmed control that works teaches people that dimmed controls work, and the settings button beside it is dimmed and does not.

A hover colour is added (`hover:text-blue-100`): the picker had none, and the task asks that it look enabled under the pointer. The text brightens from 80% to 100%, so its contrast can only rise and needs no new measurement. Like the On / Off button, the picker leaves the native `disabled` attribute off, so the cursor and the hover class are chosen from the state and left off while it is disabled.

### 6. Saying it where a visitor reads it

1. **The how-to page (chosen, given).** Its first paragraph said "Turn the tuner on (the browser asks for the microphone once)". It now says that the button or a choice of tuning switches the tuner on, and that the browser asks for the microphone the first time.
2. **The Privacy page (chosen).** "The tuner listens only while it is switched on" stays true. It could be read as "only after I press On / Off", so one sentence is added: pressing On / Off switches it on, and so does choosing a tuning. Nothing about what leaves the browser changes.
3. **A hint on the tuner itself: not added.** The pedal already says what is happening at the moment it happens, whichever control started it: the button turns to "Starting…", and if the browser's prompt is open for more than 1.2 seconds the line "Waiting for the microphone. If your browser is asking for permission, allow it." appears. The browser's own prompt names the site and the microphone. A line of standing text on the pedal ("choosing a tuning switches the tuner on") would cost room that the pedal keeps tight (FINDINGS, "A line that comes and goes must have its room kept"), to explain something a visitor learns the first time they do it, at no cost: the prompt can be refused.

## Design

- **`src/main.ts`.** `startTuner` is unchanged in what it does and moves above the child folds. `switchOn: Update.Step<Model, Message>` is new. `foldTuningListboxOutMessage` handles `Selected` with `Update.combine`: first the tuning and the save, then `switchOn`. `ClickedPower` uses `TunerState.matchOrElse`: `Listening` switches off, every other state goes to `switchOn`. No new Message, no new Command, no new field of the Model.
- **`src/view.ts`.** The picker's `isDisabled` is `display.isBooting`. Its classes come from a new `tuningPickerLook`. The caret fades only while booting. The settings menu is untouched.
- **`src/page/howTo.ts`, `src/page/privacy.ts`.** The two sentences above.
- **Commands returned by a choice made from an open list while the tuner is off:** the Listbox's `FocusButton`, then `SavePreferences`, then `WaitBeforeSlowStartHint`. Focus goes back to the picker's button, as it always has. The waiting line follows from the timer as for any start.

## Testing

- **Story.** From `Off`, from `Failed`, and from `Failed` after one start, a choice gives the Model that `ClickedPower` gives on the same Model with only `tuningId` different, and the Commands that `ClickedPower` gives plus the save (`expectExact`). The same from an open list, with the Listbox's `FocusButton` added. A choice of the current tuning starts the tuner. A start made by a choice is marked slow by its timer. From `Starting`, slow or not, and from `Listening`, the whole Model is unchanged but for `tuningId`, and the save is the only Command. Opening, pointing, arrowing, Enter (which only asks for a click) and Escape leave the tuner off with no start counted. In `Booting`, `update` starts nothing.
- **Scene.** The picker is enabled in `Off`, `Starting`, `Listening` and `Failed`, disabled in `Booting`, and its look follows. A click-through from `Off`: open the list, choose, see "Starting…", let the microphone open, see the tuner on with the new strings. The same with a slow start, which shows the waiting line. From `Failed`, a choice clears the alert and tries again. The keyboard as far as a scene can follow it.
- **Server entry.** The prerendered HTML has the picker's button with `aria-disabled="true"`.
- **Headless Chrome on the built pages** (`picker-while-off.ts` in the session's smoke folder): the mouse, the keyboard alone, Escape and a click outside, the same tuning again, no microphone and a second try, the microphone's answer held back, the script held back, and screenshots of the off state and of the list open while off.

## Calls made for Kevin

- **A hover colour on the picker.** Small, and it changes the picker in every state, not only while off. If it is not wanted, it is one class in `tuningPickerLook`.
- **One more sentence on the Privacy page.** Not required by the rule (nothing new leaves the browser). It is there so the page cannot be read as promising that only the button opens the microphone.
- **Nothing added to the tuner's face.** If visitors turn out to be surprised by the prompt, the place for a hint is the status line's room under the button, which is already kept.
- **The picker stays enabled while the tuner is starting.** A choice then only changes the tuning. The alternative, disabling it for the second or so a start takes, would make it flicker.
- **The save is still returned for a choice of the current tuning.** Skipping it would be a second, unrelated change to the same handler.

## Left to the builder

The wording of the two sentences, the names (`switchOn`, `tuningPickerLook`), and how the existing tests and browser scripts that expected a disabled picker are brought up to date.

## Changes during the build

- **Tests that used "On / Off" to mean "this page has a tuner".** Three server-entry tests asserted that the how-to, built-with and Privacy pages do not contain the words on the power button. The how-to and Privacy pages now say them in their text. The tests look for the attribute on the tuner's note (`data-tuner-note`) instead, and the tuner page's test asserts that it is there, so the absence means something.
- **A scene cannot finish a choice made with Enter.** Enter on an option returns the Listbox's `ClickItem` Command, which clicks the real element, and a scene runs no Command. The scene shows the Command and that the tuner is still off. The whole keyboard path is in the browser script.
- **No change was needed to notice a choice of the current tuning** (approach 2). The fallback the task allowed, leaving it a no-op, was not needed.
