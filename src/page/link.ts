// page/link.ts: what the pages share: the one kind of link the app has, the
// heading that names a page, and a helper for long class strings.
//
// A link between pages is an ordinary `<a href>`. Nothing on it says
// "routing": there is no click handler and no special component. The
// browser's Router listens for clicks on links across the whole document.
// When the routes parse a link's address it stops the browser from loading
// it, changes the address itself and tells the root (src/main.ts, ROUTING
// in the header). Because the element is a real link, the things people
// expect of one still work: the address shows on hover, and it can be
// opened in a new tab or copied. The Router leaves those clicks to the
// browser: a click with a modifier key, and a link with a `target` or a
// `download` attribute.
//
// A link to another site is the same element. Its address is on another
// origin, so the Router leaves it alone and the browser loads it.
//
// The address of a page comes from src/route.ts (`AppRoute.HowTo.href()`
// is `'/how-to'`), so a path is never typed out in a view.
//
// Everything here is a view function of `h`, generic in the Message type
// (`Html.H<M>`): none of it sends a Message, so any component's view can
// call it, and so can the crash screen, whose builder has no Messages at
// all.
import { Html } from 'effect/ui/html'

import { PAGE_HEADING_ID } from '../route'

// A class string written over several lines, as tokens for `.class(...)`.
// `.class` takes one token or several, joins them with one space and skips
// empty ones, so the attribute holds the classes with single spaces between
// them however the string was laid out. A long list of classes can then be
// written one to a line (FINDINGS.md, "A class string can be written one
// class to a line").
export const tokens = (classes: string): ReadonlyArray<string> =>
  classes.split(/\s+/)

// The look of a link in running text: underlined, in the colour of the text
// around it, and in the accent colour under the pointer. The focus ring
// takes the text's colour too (the last class of the list). The `focus-visible:`
// classes draw a ring when the link is reached with the keyboard, and not
// when it is clicked.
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

// The ref the root component focuses after a page change. `Html.ref(name,
// tag)` makes a typed name for one element: a view puts it on an element
// with `.ref(...)`, and a Command (`HtmlCommand.focus`) finds the element by
// it once the render is in the page.
//
// NOTE: a ref resolves within the instance that issues the Command, so the
// heading has to be drawn by the root's own view, not by a child
// component's. Every page here is a view function the root calls, which is
// why this works.
export const PageHeading = Html.ref('PageHeading', 'h1')

// Every page's `<h1>`: the heading that names the page. When the page
// changes, the root moves focus to it and a screen reader reads it out
// (`ChangedRoute` in src/main.ts). `tabindex="-1"` is what lets a heading
// take focus from code. It does not add the heading to the Tab order.
//
// The function returns a builder, not a finished element, so the caller
// chains its classes and children on. The headings of the pages under
// src/page also carry the class `outline-none`: focus arrives here from
// code, not from the Tab key, and a ring round a line of text would suggest
// it can be pressed.
//
// `page` is the heading's `key`: a name for the element among its siblings,
// and each page gives its own. It decides whether the renderer makes a new
// node. The renderer does not throw one page away and draw the next: it
// compares the two views and changes what differs, and it keeps a node for
// an element of the same tag in the same place. Several pages begin
// `<div><h1>`, so without a key one `<h1>` would serve them all, with only
// its text changing. The focus would then already be on the heading when
// the next page arrived, focusing it again would do nothing, and a screen
// reader would say nothing. A node is kept only for the same key, so a
// heading keyed by its page is a new node on every new page, and the focus
// arrives (src/app.mount.test.ts).
export const pageHeading = <M>(h: Html.H<M>, page: string) =>
  h.h1.key(page).ref(PageHeading).id(PAGE_HEADING_ID).attr('tabindex', '-1')

// A plain anchor. `.attr('href', ...)` sets the address. The label is the
// link's only child, a string, which becomes its text and so its accessible
// name: the Scene tests find the link by it.
export const textLink = <M>(h: Html.H<M>, href: string, label: string) =>
  h.a
    .attr('href', href)
    .class(...tokens(LINK_CLASS))
    .children(label)
