// layout.ts: the frame every screen is drawn in.
//
// What this file is. Three strings of Tailwind classes, and nothing from
// Effect UI: the page ground, the `<main>` and the block the content sits
// in. They were written out in the app's view until the crash screen needed
// the same frame.
//
// Why they are in a file of their own. The crash screen (src/crash.ts) is
// what the runtime draws when the root component has failed, and it must
// look like the site without calling the root's own view, which may be the
// code that just threw. It also must not fall behind when the look changes:
// nobody looks at a crash screen until it is needed. So the frame is stated
// once, here, and the root's view (src/main.ts) and the crash screen both
// read it.
//
// Tailwind finds a class by reading the source as text (src/styles.css), so
// a class name kept in a constant is found like any other, as long as it is
// written out in full.
//
// Read with: the root's view in src/main.ts, which puts the three together.

// The dark ground (`bg-oxford-dark`, a colour defined in styles.css), the
// colour and size of ordinary text, and the space kept clear at the left and
// right edges (`page-x-padding`, a utility defined in styles.css, which grows
// with the window). The element is a column as tall as the window (`flex
// min-h-screen flex-col`), so that a `<main>` with `flex-1` can push a footer
// to the bottom of a short page.
//
// There is no minimum width, on purpose. From 2026-11-30 to 0.14.0 the
// page carried `min-w-[360px]`, and a window narrower than that scrolled
// sideways. WCAG 2.1's success criterion 1.4.10 (Reflow) asks that a page
// work at a width of 320 CSS pixels without scrolling in two directions.
// That width is not only an old phone: it is what a desktop browser 1280
// pixels wide gives someone with low vision who has zoomed the page to
// 400%. Every screen was checked at 320 pixels, and src/layout.test.ts
// pins that no minimum comes back (FINDINGS.md, "The page has no minimum
// width").
//
// The classes are written one to a line in a template string, which reads
// more easily than one long line. `tokens` (src/page/link.ts) splits such a
// string on any white space, new lines included, before it is handed to
// `.class(...)`, so the two spellings give the same element.
//
// NOTE: the width is `w-full`, not `w-screen`, and there is no
// `overflow-x-scroll`. `w-screen` is the window's width including its
// scrollbar, so where scrollbars take up room (Windows, most Linux
// desktops) the page came out 15 pixels wider than the space it had and
// scrolled sideways. `overflow-x-scroll` drew a second, permanent scrollbar
// along the bottom of the page there (FINDINGS.md, "A page as wide as the
// screen is wider than the window").
/** The outer element of every screen: the ground, and a full-height column. */
export const PAGE_CLASS = `
  bg-oxford-dark
  flex
  flex-col
  min-h-screen
  page-x-padding
  text-[18px]
  sm:text-[17px]
  lg:text-[18px]
  text-slate-200
  w-full`

// `min-h-screen` makes the `<main>` at least as tall as the window, on
// every page. The header is above it, so the footer always starts below
// the first screen: someone opening the tuner sees the brand, the tuner
// and what is under it, and scrolls for the small print (Kevin,
// 2026-12-02). The price is that every page scrolls, the not-found page
// included, although it has three lines on it.
//
// `flex-1` once did a smaller version of the same job: it takes whatever
// height the header and the footer leave in a page that is a window tall
// (`min-h-screen` on the page, above). With the `<main>` a window tall by
// itself there is nothing left over for it to take. It is kept so that
// taking `min-h-screen` off here gives the old layout back.
//
// The space at the sides is the page's own (`page-x-padding` above), so
// the header, the `<main>` and the footer line up without each repeating
// it.
/** The `<main>` of every screen. */
export const MAIN_CLASS = 'flex-1 pb-12 min-h-screen'

// The block that a screen's content sits in. It fills the width the page
// leaves, and is aligned to the left edge. Until 2026-11-30 it was a centred
// column 600 pixels wide. Now each piece of content sets its own limit: the
// tuner is at most 600 pixels wide and running text is held to a readable
// line length (`max-w-prose`), while the cards of the Built With page use
// the whole width.
/** The block that a screen's content sits in. */
export const COLUMN_CLASS = 'w-full'
