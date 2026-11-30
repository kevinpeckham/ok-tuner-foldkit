// layout.test.ts: one guard on the frame every screen is drawn in.
//
// The classes in src/layout.ts are plain strings, and most of what they do
// can only be judged by looking at the page. This one mistake cannot be
// seen on a Mac or a phone, where scrollbars float over the page, and it
// was made once (FINDINGS.md, "A page as wide as the screen is wider than
// the window"). So it is pinned here.
import { describe, expect, test } from 'vitest'

import { PAGE_CLASS } from './layout'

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
})
