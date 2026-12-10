// header.ts: the brand at the top of every page.
//
// What this file is. A view function with no state, like the footer. The
// root's view in src/main.ts draws it above whichever page is showing, and
// the crash screen (src/crash.ts) draws its link too.
//
// In Effect UI a piece of view with no state is a plain function of `h`,
// the builder a view is handed. It is not a component: it has no Model, no
// instance and no place in the tree, and costs nothing but the call. It is
// generic in the Message type (`<M>(h: Html.H<M>)`) because it sends no
// Message, so a view of any component can call it (EFFECT-UI.md, "View").
//
// The brand is the site's name as a link to the home page. It is not a
// heading: each page has one `<h1>` of its own, which names that page, so a
// screen reader's list of headings starts with where you are and not with
// the same two words on every page. The element is a `<header>` placed
// beside the `<main>`, not inside it, which makes it the page's "banner"
// landmark, as the `<footer>` is its "contentinfo" (src/footer.ts).
import { type Html } from 'effect/ui/html'

import { tokens } from './page/link'
import { AppRoute } from './route'

// The brand: capitals in the monospaced face, in the accent colour
// (`text-accent`, defined in styles.css), at one size on every window: 18
// pixels. `uppercase` is only how it is drawn. The text in the page is
// still "OK Tuner", which is what a screen reader says and what the tests
// look for.
const BRAND_CLASS = `
  rounded-sm
  font-mono
  font-[500]
  text-accent
  text-[18px]
  uppercase
  hover:text-white
  focus-visible:outline-2
  focus-visible:outline-offset-4
  focus-visible:outline-white`

// VIEW

// The link. Its text is its accessible name. `AppRoute.Tuner.href()` gives
// the path of the home page, `/`. On the home page itself the link leads
// where you already are, which is how a brand link usually behaves.
//
// It is exported apart from `view` for the crash screen. An element made
// with `h` is a builder until it is given to a parent, so this function's
// result can still take another attribute, and the crash screen adds
// `target="_top"` to it (src/crash.ts, "WHY EVERY LINK HERE HAS A TARGET").
export const brandLink = <M>(h: Html.H<M>) =>
  h.a
    .attr('href', AppRoute.Tuner.href())
    .class(...tokens(BRAND_CLASS))
    .children('OK Tuner')

// The header of every page: the `<header>` and the brand in it.
export const view = <M>(h: Html.H<M>) =>
  h.header.class('mb-6 pt-8 lg:pt-12').children(brandLink(h))
