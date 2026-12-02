// layout.test.ts: two guards on the frame every screen is drawn in.
//
// The classes in src/layout.ts are plain strings, and most of what they do
// can only be judged by looking at the page. Two mistakes cannot be seen
// that way, and each was made once, so each is pinned here. One shows only
// where scrollbars take up room, not on a Mac or a phone (FINDINGS.md, "A
// page as wide as the screen is wider than the window"). The other shows
// only in a window narrower than anyone tries by hand (FINDINGS.md, "The
// page has no minimum width").
import { describe, expect, test } from 'vitest'

import { MAIN_CLASS, PAGE_CLASS } from './layout'

describe('PAGE_CLASS', () => {
  // `w-screen` is the window's width with its scrollbar included. Where a
  // scrollbar takes up room, a page that wide is wider than the space it
  // has, and scrolls sideways. `overflow-x-scroll` draws a scrollbar along
  // the bottom whether or not there is anything to scroll.
  test('is as wide as the space it has, and forces no scrollbar', () => {
    const classes = PAGE_CLASS.split(/\s+/)

    expect(classes).toContain('w-full')
    expect(classes).not.toContain('w-screen')
    expect(classes).not.toContain('overflow-x-scroll')
  })

  // A minimum width makes a narrower window scroll sideways. From
  // 2026-11-30 to 0.14.0 the page had one, of 360 pixels. WCAG 2.1's
  // success criterion 1.4.10 (Reflow) asks that a page work at a width of
  // 320 CSS pixels without scrolling in two directions. That is not only
  // an old phone: it is what a desktop browser 1280 pixels wide gives
  // someone with low vision who has zoomed the page to 400%. So the page
  // sets no minimum width, in any spelling (`min-w-[360px]`, `min-w-80`,
  // `sm:min-w-...`).
  test('sets no minimum width, so a 320 pixel window does not scroll sideways', () => {
    const classes = PAGE_CLASS.split(/\s+/)

    expect(classes.filter(name => name.includes('min-w-'))).toEqual([])
  })
})

// The `<main>` is at least as tall as the window, on every page, so the
// footer starts below the first screen and is reached by scrolling
// (Kevin, 2026-12-02).
describe('MAIN_CLASS', () => {
  test('is at least a window tall, so the footer starts below the first screen', () => {
    expect(MAIN_CLASS.split(/\s+/)).toContain('min-h-screen')
  })
})
