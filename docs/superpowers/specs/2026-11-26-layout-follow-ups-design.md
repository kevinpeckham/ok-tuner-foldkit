# Layout follow-ups: design

Asked for by Kevin on 2026-11-30, the day he redesigned the layout by hand (`FINDINGS.md`, "The layout is full width and left aligned, by Kevin's hand"). That change left five items in the "Look" section of the backlog. This is the design for all five. The main decisions were made with the task (marked "given" below). Version 0.14.0.

## Intent

Kevin's layout puts the tuner first, at the top of the page. Three things followed that nobody chose: the open tuning list no longer fits a laptop-height window, a window narrower than 360 px scrolls sideways, and a draft of a link that was never used is still in the code. Two older items come due at the same moment: the room kept by the On / Off button for a line of words makes a phone's pedal 68 px taller all the time, and the open settings menu can cover that line. Fix each with the smallest change, and leave the look he chose alone: the colours, the type, the spacing, the tuner first.

## Goals

- All eleven tunings show in the open list in a window 1366 by 768, without scrolling. Where a window is still too short, the list keeps its scroll cue.
- No screen scrolls sideways at 320 px, with floating scrollbars or with scrollbars that take room, and no text is cut short. `min-w-[360px]` is removed from `PAGE_CLASS` (given). The reason is recorded: WCAG 2.1 success criterion 1.4.10 (Reflow) asks that content work at 320 CSS pixels without scrolling in two directions, which is what a desktop browser zoomed to 400% gives a low-vision user (given).
- `buttonLink` and `BUTTON_CLASS` are removed (given). Kevin drafted them beside the "Instructions" link and then used a text link, and unused code in a codebase meant for teaching misleads. Git keeps them.
- The waiting line and the failure line are drawn on the tuner's dark screen, where the note and the detail line otherwise are (given). The screen's height does not change. The room by the On / Off button is removed and the pedal returns to 398.5 px on a phone (given).
- Both lines reach 4.5 to 1 against the screen at every point of its gradient, measured. The failure line does not rely on colour alone (given).
- Screen readers lose nothing: the waiting line is a polite live region that is in the page, empty, from the start, prerendered file included. The failure line is an alert. Neither is inside anything `aria-hidden` or inside the region that speaks the note (given).
- With nothing beside the button, the open settings menu covers no message (given).

## Not goals

- Any change to the crash screen or to the other pages, beyond making sure they hold together at 320 px.
- Changing what the two lines say, when they show, or what `update` does. This is a change to the view and the stylesheet only.
- Making the list fit a short phone. A row is not made shorter below Tailwind's `sm` width (given).
- The other backlog items under "Look".

## Approaches

### 1. The open tuning list

The list needs 396 px: eleven rows of 34.5 and 16 of its own padding. In a window 1366 by 768 it has 361 above the picker, which is where it opens.

1. **Let the list cover the picker's button when it must.** Preferred by the task, if the component supports it. It does not. The Listbox's `anchor` takes `placement`, `gap`, `offset`, `padding`, `portal` and `isPlacementLocked` (`repos/foldkit/packages/ui/src/anchor/anchor.ts`), and places the list with Floating UI's `offset`, `flip`, `shift` and `size`. Sliding the list over the button is `shift`'s cross axis, which the component does not pass on. Rejected: it is not there to ask for.
2. **A negative `gap`.** The one option that overlaps: `gap` is handed to `offset`, so `gap: -40` lays the list over the button. Rejected: it overlaps always and not "if it must", in every window, by a number that must be the button's height written by hand, and by the sums it gains 7 px more than is needed at 1366 by 768 and not enough on a short phone. That is a different look everywhere to fix one size of window.
3. **Shorter rows from `sm` up (chosen).** `sm:py-1` in place of `py-1.5` from 640 px: 30.5 px a row, 352 for the list, 9 px inside the 361. Below 640 px a row keeps its 34.5 px, as the task requires: it is pressed with a finger.

The scroll cue stays for every window that is still too short. `rough-edges.ts` expected the whole list at 375 by 667, which was true before the tuner moved to the top of the page and is not now: that expectation changes to "scrolls, with the cue".

### 2. 320 px

Removing the minimum width is given. What then does not fit is found by looking and measuring, at 320 px and at the 305 px that a 320 px window has where scrollbars take room. For each, the smallest change, applied below 360 px only (`min-[360px]:` restores the class that was there), so that nothing moves at the widths Kevin designed for:

- A tuning's label wraps onto a second line, where it was cut with an ellipsis. Smaller paddings were weighed: three of them together make just enough room in one font, which is fragile, and wrapping is what text on a narrow page should do.
- The string chips have less side padding (8 px for 12), so that six fit one row.
- The detail line stays on one line (`whitespace-nowrap`, at every width, where it changes nothing from 360 px up) and its type is a pixel smaller.
- The row of controls lines its two buttons up at the top, for the case where the picker's label has wrapped.

### 3. The two lines on the screen

Given: on the screen, where the note and the detail line are, centred, a few lines, in type that suits the screen. Left to decide: how they are placed without changing the screen's height, the type, how a long text is cut, and the colour.

**Placement.**

1. **A layer over the note and the detail line (chosen).** The two rows are wrapped in a block of their own (`readoutView`), a grid with the screen's own gap, so they sit exactly where they did. The lines are drawn in a layer that is `absolute inset-0` over that block (`messagesView`). It is out of the flow, so no text can make the block, the screen or the pedal taller. The status region inside it is in the page from the first drawing, as it must be, and takes no room while empty.
2. **Swap the note and the detail line for the message.** Rejected: the status region has to be in the page while the note shows, so it could not be one of two alternatives, and an empty region as a row of the grid would take a gap.
3. **A layer over the whole screen under the level bar, needle included.** More room (123 px for 80). Rejected: the task places the lines where the note and the detail line are, and the dimmed needle bar is part of how the screen looks while off.

**Type.** The detail line's: monospaced, 13 px, on 16 px lines. A monospaced letter is 0.6 of the type size wide in nearly every font, so the number of lines can be worked out for other systems, which it cannot for the system's own font. Both were looked at in headless Chrome at 320 px. The system font gave four lines and the monospaced five, and the monospaced one was kept: it is the screen's other text face, and its result does not depend on which font a phone has. Five lines of 16 px are exactly the 80 px of the block.

**A long text.** `line-clamp-5`, with `wrap-anywhere` for a word with no break in it, and `overflow-hidden` on the layer as a backstop. The cut is visual: the text in the page is whole. The alternative, a smaller type for long texts, needs the view to count characters and still has a limit.

**Colour.** The waiting line: the screen's own light text at the detail line's strength (`opacity-85`). The failure line: `--color-failure`, redefined as a light red at the same hue (`oklch(0.76 0.14 26)`), not amber, because the tuner already uses two yellows to mean "not yet in tune". The name is kept and the near-black value goes, since nothing else used it. Words carry the meaning: no icon or leading word is added, because the design has none.

**The foot of the pedal.** The row and its block are removed and the button's frame takes back `mt-8`, as before 0.7.2. On a desktop that puts the button 11.5 px lower than in 0.7.2 to 0.13.0, when it was raised only to make room for the line beside it.

## Design

- `src/layout.ts`: `PAGE_CLASS` without `min-w-[360px]`. `src/layout.test.ts` pins that no `min-w-` class is there, with the reason.
- `src/page/link.ts`: `BUTTON_CLASS` and `buttonLink` removed.
- `src/view.ts`:
  - `screenView` marks the screen `data-tuner-screen` and holds `readoutView` in place of the note and the detail line.
  - `readoutView`: `relative grid w-full place-items-center gap-1`, holding `noteView`, the detail line and `messagesView`.
  - `messagesView`: `data-tuner-messages`, `absolute inset-0 flex flex-col justify-center overflow-hidden text-center`, holding `startHintView` (the `status` region, always there) and `failureView` (the `alert`, there only after a failure).
  - `MESSAGE_CLASS`, shared by the two paragraphs.
  - `powerRowView` and the old `messagesView` removed. `powerButtonView` is a child of the pedal again, marked `data-tuner-power`.
  - `tuningPickerView`: `sm:py-1` on a row. The label's `truncate` becomes `min-[360px]:truncate`, in the list and on the button.
  - `stringView`, `controlsView` and the detail line: the classes for 320 px.
- `src/styles.css`: `--color-failure` is a light red.
- Tests: Scene tests for where the lines are, that the region exists and is empty with nothing to say, that the failure is an alert, that neither is hidden or inside the announcer, and that nothing is left by the button. A server-entry test that the prerendered page holds the empty region inside the screen. The tests that pinned the old block are replaced.

## Calls made for Kevin

- **Shorter rows, not a list that covers its button.** If wrong: one class comes off, and the list scrolls at laptop height as it does on `main`.
- **The On / Off button moves 11.5 px down on a desktop,** back to where it was before 0.7.2. If wrong: `mt-5` and `pb-3` on its frame put it back, at a pedal 1 px taller.
- **Monospaced type for the two lines, five lines at 320 px.** If wrong: the system font fits in four lines there, at the cost of a result that varies with the phone's font.
- **A long browser message is cut at five lines with an ellipsis.** If wrong: a visitor with an unusual failure cannot read the end of it on a phone. In the backlog.
- **A light red, not amber, for the failure line.**
- **Four small changes below 360 px** (label wraps, chips' padding, detail line's type, the controls' alignment). If wrong: each is one class.

## Left to the builder

The exact numbers, by measurement in headless Chrome: the contrast of both lines, the lines each sentence takes at 320, 375 and 1280 px, the pedal's height in three states at three widths, and the window sizes at which the list shows whole.

## Changes during the build

- **The chips' padding, not the gap between them.** A smaller gap was the first fix and fits a 320 px window, but not the 305 px left beside a scrollbar.
- **12 px type below 360 px for the two lines as well as the detail line.** At 13 px the longest sentence needs six lines beside a scrollbar, one more than fit.
- **The controls stretch again from 360 px up** (`min-[360px]:items-stretch`). Lining them up at the top at every width made the settings button's frame half a pixel shorter than it had been.

## Checking it

`bun run test`, `typecheck` and `lint`. In headless Chrome against a build served with the site's headers: screenshots of every state at 320, 375, 1366 by 768 and 1440 px, before and after; the geometry of the pedal while listening, before and after, to show that nothing moved from 360 px up; a browser check for the three items that prints PASS or FAIL, run first against the old build to see it fail; axe-core over the tuner's states; and the existing browser checks, with the expectations this change makes out of date corrected.
