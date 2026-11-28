# Choosing a tuning no longer switches the tuner on: design

Decided by Kevin on 2026-11-28, with the session that briefed this work. Version 0.9.0, shipped the same day, did two things: it made the tuning picker work while the tuner is off, and it made a choice of tuning switch the tuner on (`2026-11-26-picker-while-off-design.md`). This change keeps the first and undoes the second. The main decisions were made with the task (marked "given" below). Version 0.11.0.

## Intent

A visitor picks "Bass - Standard" from a list and the browser asks for their microphone. Nobody asked for that. Choosing from a list is saying what you play, not "listen now". The tuner, and with it the microphone, starts from the On / Off button and from nothing else.

## Why it is undone (given)

The reasons are Kevin's and the briefing session's, agreed together:

- **A choice from a list is a preference.** Having it open the microphone, and on a first visit bring up the browser's permission prompt, is a side effect nobody asked for. It sits badly with a site that says the tuner listens only while it is switched on.
- **It caused the On / Off confusion.** Pick a tuning, press On / Off meaning to switch on, and switch it off: the button is a toggle, and the choice had already started the tuner. The backlog carried this as a cost with two possible patches, each with a cost of its own.
- **The two controls disagreed.** Since 0.10.0 the settings menu beside the picker works while off and never starts the tuner. Changing A4 did not start it and choosing a tuning did, and the code, the tests and the how-to page each had to explain why.
- **A screen-reader user was told nothing when a choice started the tuner.** Focus went back to the picker, and the On / Off button became pressed out of earshot. The backlog carried that too.
- **The saving was small.** The tuning is remembered, so a returning visitor presses On / Off anyway. The shortcut saved one press, once, for a first-time visitor who wanted another tuning.

## Goals

- A chosen tuning is stored and saved, in every state, and changes nothing else (given). In the Model that is `tuningId` and no other field, and the one Command the app returns is the save.
- That includes `Failed`: choosing a tuning no longer retries. On / Off still does (given).
- The picker and the settings menu stay usable in every state but `Booting`, exactly as now: `areControlsDisabled` in `src/view.ts` is not touched (given).
- One place starts the tuner, and the code reads plainly: no helper left over from having two callers (given).
- The words a visitor reads are true again: the how-to page and the Privacy page (given).
- No comment, test name or document that is not a historical design still says a choice starts the tuner (given).

## Not goals

- Any change to how the picker or the menu looks, is named, or is disabled.
- Any change to the settings menu's behaviour. It already did what the picker now does.
- A hint on the tuner's face that the next step is On / Off. See approach 4.
- Skipping the save when the tuning chosen is the one already chosen. It was not skipped before 0.9.0 or since, and it is a separate question.
- The backlog's "Start listening when the pointer enters the page". It is left in the backlog with a note: see "Backlog".

## Approaches

### 1. What is left of `switchOn`

0.9.0 split "start the tuner" in two so that the button and the picker could share it: `startTuner` makes the start, and `switchOn` says which states a start may come from (`Off` and `Failed`). With the picker gone, `switchOn` has one caller, the `ClickedPower` handler, which reaches it through `TunerState.matchOrElse`.

1. **Fold `switchOn` back into the `ClickedPower` handler (chosen, given).** The handler is again one exhaustive `TunerState.match`, with a line for each of the five states: `Booting` and `Starting` change nothing, `Off` and `Failed` call `startTuner`, `Listening` switches off. Everything a press of the button can mean is then read in one place, and a sixth state of the tuner is a compile error there, which `matchOrElse` would have let through to the "everything else" arm. `startTuner` stays a function, because two arms call it, and moves back to sit just above `update`, its only user.
2. **Keep `switchOn` as a named step with one caller.** Rejected: a reader has to follow two hops to learn what a press does, and the name suggests other callers exist. The task rules it out.
3. **Inline `startTuner` as well.** Rejected: `Off` and `Failed` would each carry the same four lines, and `attempt` being worked out once is the point of the function.

### 2. The handler for a choice

`foldTuningListboxOutMessage` goes back to one step: store the tuning, return the save. `Update.combine` goes with the second step. Nothing in it reads `model.tuner`, which is what makes "in every state" true without a `match`: there is no state for it to get wrong. The same is true of `applyA4Input`, so the two preferences are now handled alike, and the comments that explained the difference go.

### 3. What `Failed` looks like after a choice

The failure line is drawn from the `Failed` state, so it stays where it is while the picker is used, as it does while the settings menu is used (0.10.0). The chips change to the new tuning under it. Nothing is asked of the browser. The sentences in `src/microphone.ts` already end "then switch the tuner on again", which is still the way to retry.

### 4. Saying it where a visitor reads it

1. **The how-to page (given).** Its first paragraph said "Press On / Off, or just pick a tuning, which switches the tuner on as well." It now says that the tuning and the reference pitch can be chosen first, and that On / Off switches the tuner on. The sentence that the browser asks for the microphone the first time is kept.
2. **The Privacy page (given).** "Pressing On / Off switches it on, and so does choosing a tuning." becomes a clause of the sentence before it: the tuner listens only while it is switched on, and only the On / Off button switches it on. That is a promise, on the page that makes promises, and it is the decision in a visitor's words.
3. **`pageDescription` in `src/view.ts`.** The how-to page's description reads "switch it on, play one string, and read the note". It never named the picker. No change.
4. **A hint on the tuner itself: not added.** With the tuner off and a tuning chosen, the pedal shows the new strings, dimmed, over an unpressed button labelled "On / Off". That is the same picture as a first visit, where nobody has needed telling which button to press. Checked on a screenshot.

### 5. Tests that compared the picker with the button

The 0.9.0 stories pinned the old rule by comparison: a choice had to give the Model and Commands that `ClickedPower` gives. They are rewritten to pin the opposite, in the shape the settings menu's stories already have: for each state, the whole Model after a choice equals the Model before with only `tuningId` different, and `Command.expectExact` names the save alone (plus the Listbox's own `FocusButton` from an open list). A start changes `tuner` and `startCount` and returns `WaitBeforeSlowStartHint`, so it cannot hide in either check. They are run against the 0.10.0 code first, where they must fail.

## Design

- **`src/main.ts`.** `switchOn` is removed. `ClickedPower` is a five-way `TunerState.match`. `startTuner` moves back above `update` and returns `UpdateReturn`. `foldTuningListboxOutMessage` handles `Selected` with one step: `tuningId` and `SavePreferences`. The table of transitions loses its "a tuning is chosen" row. No Message, Command or field of the Model is added or removed.
- **`src/view.ts`.** Comments only. `areControlsDisabled`, `tuningPickerLook` and the rest are as they were.
- **`src/page/howTo.ts`, `src/page/privacy.ts`.** The sentences above, and the comment in `howTo.ts` that tied its first paragraph to `switchOn`.
- **Commands returned by a choice,** in every state: `SavePreferences`, and the Listbox's `FocusButton` when the list was open. Never `WaitBeforeSlowStartHint`.

## Testing

- **Story.** For `Booting`, `Off`, `Failed`, `Failed` after one start, `Starting`, `Starting` and slow, and `Listening`: a choice gives the same Model with only `tuningId` different, the save is the only Command, and the microphone is required after the choice exactly when it was before. The same from an open list, with `FocusButton`. A choice of the current tuning changes nothing at all and still saves. Then the other half: after a choice, On / Off starts the tuner on the chosen tuning from `Off`, and retries from `Failed`, where the choice itself had left the failure in place. The existing story that opening, moving and closing start nothing stays.
- **Scene.** From `Off`: open the list, choose, see the tuner still off with the new strings, then press On / Off and see it start and listen with them. From `Failed`: choose, see the failure line still there and no start, then press On / Off and see the retry. The scene for a waiting line after a choice goes: there is no such start.
- **Headless Chrome on the built pages** (`picker-while-off.ts` in the session's smoke folder, updated): with the tuner off, choose by mouse and then by keyboard, and confirm the tuner stays off, the chips change, the choice survives a reload and `getUserMedia` was never called; then On / Off starts with the chosen tuning; with no microphone, On / Off fails, a choice retries nothing, On / Off retries. A screenshot of the off state after a choice.

## Backlog

- **Removed, because their cause is gone:** "A press of On / Off after choosing a tuning switches the tuner off" and "A tuner switched on by choosing a tuning says nothing of it to a screen reader".
- **"Start listening when the pointer enters the page"** gets a note: the microphone now starts only from On / Off, by decision, for reasons that apply to a pointer entering the page at least as much as to a choice from a list. The item needs Kevin's yes or no before anyone builds it.

## Calls made for Kevin

- **The Privacy page says "only the On / Off button switches it on".** It could have gone back to the sentence it had before 0.9.0, which said only that the tuner listens while switched on. The stronger sentence is the decision itself, and it makes any later second way to start the tuner a change to the Privacy page, on purpose. If it is too much of a promise, it is one clause.
- **The save is still returned for a choice of the tuning already chosen.** As before 0.9.0 and since.
- **No hint on the pedal.** See approach 4.

## Left to the builder

The wording of the two sentences, where `startTuner` sits, which tests are rewritten and which go, and how the browser scripts that expected a choice to start the tuner are brought up to date.

## Changes during the build

- **The new tests failed first, where they should.** Run against the 0.10.0 code, 14 failed: 10 stories and 4 scenes, every one in `Off` or `Failed`. The rows for `Booting`, `Starting` and `Listening` passed already, because a choice changed only the tuning there before.
- **The scene for a choice became one scene run in four states** (`Off`, `Failed`, `Starting`, `Listening`), each row giving the name and the two attributes the On / Off button must keep. The two scenes that go on to press On / Off are separate.
- **The stories ask whether the microphone is wanted,** with the managed resource's own `modelToMaybeRequirements`. A Scene has no step that says "not wanted" without also reporting a release.
- **Two browser scripts changed, and no others.** `picker-while-off.ts` was rewritten for the new behaviour. `settings-while-off.ts` quoted the Privacy page's old sentence and the version 0.10.0: it now quotes the new sentence and accepts 0.11.0 or later. `pages.ts`, `csp.ts`, `waiting.ts`, `rough-edges.ts`, `screen-readers.ts`, `tunings.ts` and `fixes.ts` press On / Off before they choose a tuning, so none had come to rely on a choice starting the tuner.
- **The updated script was run against the live site, still 0.10.0, before the merge:** 23 checks failed there and none against the new build (FINDINGS, "A changed browser check is run against the old behaviour before it is trusted").
- **One mention in FINDINGS was rewritten, not marked as superseded:** item 5 of FINDINGS, "What is still unheard", is a list of things to listen for, not a record, so it now says what to expect in 0.11.0.
