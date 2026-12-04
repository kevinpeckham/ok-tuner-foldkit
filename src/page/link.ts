// link.ts: what every page's links and headings share. (Effect UI spike.)
//
// View functions of `h`, typed `Html.H<M>`: a page has no Messages of its
// own, so any component's view can call them.
import { Html } from 'effect/ui/html'

import { PAGE_HEADING_ID } from '../route'

// A class string written over several lines, as tokens for `.class(...)`.
// `.class` joins its tokens with one space and skips empty ones, which gives
// the same attribute Foldkit wrote.
export const tokens = (classes: string): ReadonlyArray<string> =>
  classes.split(/\s+/)

export const LINK_CLASS = `
  opacity-90
  rounded-sm
  underline
  underline-offset-4
  hover:opacity-100
  hover:text-accent
  focus-visible:outline-2
  focus-visible:outline-offset-4
  focus-visible:outline-current`

// The ref the root component focuses after a page change. A ref resolves
// within the instance that issues the Command, so the heading has to be
// drawn by the root's own view, not by a child component's.
export const PageHeading = Html.ref('PageHeading', 'h1')

// Every page's `<h1>`: the id and the tabindex that let focus be moved to it
// when the page appears. The caller chains its classes and children on.
export const pageHeading = <M>(h: Html.H<M>) =>
  h.h1.ref(PageHeading).id(PAGE_HEADING_ID).attr('tabindex', '-1')

// A plain anchor. `BrowserRouter` follows it without a page load when the
// routes parse its address, and leaves any other link to the browser.
export const textLink = <M>(h: Html.H<M>, href: string, label: string) =>
  h.a
    .attr('href', href)
    .class(...tokens(LINK_CLASS))
    .children(label)
