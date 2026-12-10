// crash.ts: what a visitor sees when part of the app has failed, and how the
// failure is reported.
//
// WHAT A FAILURE IS
//
// A component fails when something in it throws where nothing was written
// to catch it: its `init`, its `update`, its view, one of its Commands or
// Subscriptions, a mount, a Layer it was given. In Effect UI every
// component is a failure boundary, which means the failure stops at the
// component it happened in. The runtime then does four things:
//
//   1. closes the failed component: its Scope is closed, which interrupts
//      its Commands and stops its Subscriptions. For the tuner that is
//      what releases the microphone, with no help from the app;
//   2. draws the component's `fallback` where the component was. A child
//      with no fallback is replaced by nothing;
//   3. tells the parent, by sending it the Message its `onFailure` returns;
//   4. writes the failure to the `MessageLog` service (THE REPORT below).
//
// The rest of the tree goes on running. So this file has two screens, for
// the two components that can fail:
//
//   panel  the tuner has failed. The root draws this in the tuner's place,
//          as the tuner's `fallback` (src/main.ts), inside the page's frame.
//          The header, the footer and the other pages go on working.
//   view   the root itself has failed, and nothing of the app is left. This
//          is the root's fallback, an option of the mount in src/entry.ts.
//          It is the panel in a frame of its own.
//
// Both are written for the person using the app: what happened, and what to
// do about it. A stack trace or a Model is no use to a visitor, and a
// developer has both in Sentry and in the console (FINDINGS.md, "The crash
// screen is written for a visitor, and announced as an alert").
//
// WHAT A FALLBACK IS GIVEN
//
// A fallback is a view function and nothing more: it is handed `h` and
// returns markup. It has no Model, no `update` and no `head`.
//
// The root's fallback gets an `Html.H<never>`. The type parameter of a
// builder is the set of Messages an event handler may send. Here that set
// is `never`, the empty type, so `.on('click', ...)` has no Message it
// could be given. The types say what is true at run time: nothing on this
// screen can send a Message, because nothing is left to receive one.
// `panel` takes a builder of any Message type, so that both the root's
// view and the root's fallback can call it, and sends none.
//
// Because a fallback has no `head`, the title is somebody else's to set.
// When the tuner has failed the root is still running, and its `head`
// gives the title (`hasTunerFailed` in src/main.ts). When the root has
// failed, `keepTitle` below does it by hand.
//
// WHY EVERY LINK HERE HAS A TARGET
//
// With no Messages, everything on the screen has to be something the
// browser does by itself, and the way out of a failure is to load the page
// again. A plain link would not do that. The browser's Router listens for
// clicks on links across the whole document, and follows the ones its
// routes parse without a page load (src/page/link.ts): it tells the browser
// not to follow the link, and tells the root of the new address. While the
// root runs, that reloads nothing and a failed tuner stays failed. After
// the root has failed the Router is still listening and still cancels the
// click, with no app left to tell, so nothing happens at all.
//
// The Router leaves a few clicks to the browser, and one of them is a link
// with a `target` other than `_self`. `target="_top"` means "open in the
// top-level window", and this site is never shown inside a frame
// (`frame-ancestors 'none'` in vercel.json), so the top-level window is the
// tab the visitor is in. The link then behaves exactly as a plain link
// does on a page with no Router: the browser loads the address in the same
// tab, which starts the app afresh.
//
// A button with `onclick="location.reload()"` written as an attribute is
// the other usual way to reload. This site's Content Security Policy
// refuses inline event handlers, so that would do nothing here.
//
// WHAT IS REUSED, AND WHAT IS NOT
//
// The screen has to look like the site, and it must not call the code that
// may have thrown: the root's view, or the tuner's. It takes the frame's
// classes from src/layout.ts, the brand from src/header.ts and the look of
// a text link from src/page/link.ts. The root's fallback has no footer:
// none of the footer's links would reload the page without the same
// `target`, and none of them is what someone whose tuner has just stopped
// is looking for.
//
// Nothing here is drawn by the build. The prerendered files hold the app's
// pages, and these screens exist only in a browser where the app has
// already taken a page over and then failed.
//
// Read with: the tuner's placement and `FailedTuner` in src/main.ts,
// `fallback` in src/entry.ts, and FINDINGS.md, "A failed child is replaced
// by its fallback, and focus has to be handed to it". Tested in
// src/crash.scene.test.ts, src/crash.mount.test.ts and
// src/crash.report.test.ts.
import { Cause, Option, pipe } from 'effect'
import { type MessageLog } from 'effect/ui'
import { type Html } from 'effect/ui/html'

import * as Header from './header'
import { COLUMN_CLASS, MAIN_CLASS, PAGE_CLASS } from './layout'
import { LINK_CLASS, pageHeading, tokens } from './page/link'
import { ISSUES_URL, VERSION } from './site'

// CONSTANT

// The words of the screen. Plain, and for a visitor: what happened, and
// what to do about it.
//
// NOTE: nothing here says the problem "has been reported". A report is sent
// only from the live hosts (`reportsFrom` in src/sentry.ts), and a
// visitor's browser may block it, so the screen cannot know.
const HEADING = 'The tuner has stopped'

const EXPLANATION =
  'Something went wrong and the tuner had to stop. Reloading the page starts it again.'

// The title follows the other pages: the name of the screen, then the site
// (`pageTitle` in src/view.ts).
export const CRASH_TITLE = `${HEADING} | OK Tuner`

// An empty `href` is a relative address with nothing in it, which a browser
// resolves to the address of the page it is on: the same path and the same
// query string, without the `#fragment`. So the screen does not need to
// know which page failed. Following a link to the address you are already
// at loads the page again, which starts the app afresh. A fragment has to
// go for that to hold: a link that differs from the current address only by
// its fragment scrolls the page and loads nothing.
const SAME_PAGE = ''

// The reload link is drawn as a bordered button, so that it is the one
// obvious thing on the screen to press. It is still a link, and a screen
// reader calls it one, which is accurate: it loads a page. The
// `focus-visible:` classes draw the same ring as the site's other links
// when it is reached with the Tab key.
const RELOAD_CLASS =
  'inline-block rounded-md border border-slate-300 px-4 py-2 font-semibold text-slate-50 hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'

// The classes of the heading are those of the not-found page
// (src/page/notFound.ts), so the screen reads as one more page of the site.
const HEADING_CLASS = 'mt-8 font-semibold text-slate-50'

// The `target` every link here carries, which hands the click to the
// browser and makes it a full page load (see "WHY EVERY LINK HERE HAS A
// TARGET" in the header).
const TOP = '_top'

// VIEW

// What the screen says: the alert, the way out, where to tell us, the
// version. Drawn inside the page's frame when the tuner alone has failed
// (`panel`), and inside a frame of its own when the root has (`view`).
//
//   - The heading and the explanation, in a `role="alert"`. An alert is an
//     assertive live region: a screen reader reads it out as soon as it is
//     inserted, without the person having to find it.
//   - The two links, outside the alert, so that what is read out is the two
//     sentences and not a list of controls. The first is the one way to
//     start again, and its text is its accessible name. The second is the
//     one way to tell us: the repository's issues page (`ISSUES_URL` in
//     src/site.ts). It is a sentence that ends in a link, and the link's
//     own words say where it goes, for anyone who hears it out of its
//     sentence in a screen reader's list of links. `textLink`
//     (src/page/link.ts) is not used: this link needs the target.
//   - The version, as the footer shows it, for someone who does write to
//     us. `VERSION` comes from package.json (src/site.ts).
//
// `heading` says which `<h1>` the heading is written into. `'page'` is the
// page's heading (`pageHeading` in src/page/link.ts), which can take the
// focus: the root asks for it when the tuner alone has failed, because it
// then moves the focus there (`FailedTuner` in src/main.ts). `'plain'` is an
// `<h1>` and nothing more, for when the root itself has failed and nothing
// is left to move the focus. Focus then stays where the browser leaves it
// when the focused element is removed, on the body.
//
// `<M>` makes the function generic in the builder's Message type, so it can
// be called with the root's `h` and with the fallback's.
export const panel = <M>(h: Html.H<M>, heading: 'plain' | 'page' = 'plain') =>
  h.div(
    h.div
      .attr('role', 'alert')
      .children(
        (heading === 'page' ? pageHeading(h, 'crash') : h.h1())
          .class(HEADING_CLASS)
          .children(HEADING),
        h.p.class('mt-3 text-slate-200').children(EXPLANATION),
      ),
    h.p
      .class('mt-6')
      .children(
        h.a
          .attrs({ href: SAME_PAGE, target: TOP })
          .class(RELOAD_CLASS)
          .children('Reload the page'),
      ),
    h.p.class('mt-6 text-slate-200').children(
      'If it keeps happening, ',
      h.a
        .attrs({ href: ISSUES_URL, target: TOP })
        .class(...tokens(LINK_CLASS))
        .children('tell us about it on GitHub'),
      '.',
    ),
    h.p.class('mt-12 font-mono text-xs text-slate-300').children(`v${VERSION}`),
  )

// The root's fallback: the frame of every page (src/layout.ts) with the
// panel in it. The ground, the header with the brand, and a `<main>`
// holding the column. The brand is the header's own link
// (`Header.brandLink`), which returns a builder, so the `target` can be
// added to it here.
//
// NOTE: a fallback that throws leaves the page empty. Nothing stands behind
// it. So this function draws, and does nothing else.
export const view = (h: Html.H<never>) =>
  h.div
    .class(...tokens(PAGE_CLASS))
    .children(
      h.header
        .class('mb-6 pt-8 lg:pt-12')
        .children(Header.brandLink(h).attr('target', TOP)),
      h.main
        .class(MAIN_CLASS)
        .children(h.div.class(COLUMN_CLASS).children(panel(h))),
    )

// THE TITLE

/** Sets the page's title and keeps it, for the crash screen of the root.
 *
 *  A title is a component's to declare, with `head`. When the root has
 *  failed no component is left to declare one, and after the fallback is
 *  drawn the runtime puts the title back to what it found when it started.
 *  For a prerendered page that is nothing, because the title in the page was
 *  the server's and so the runtime's own, and the tab would show the
 *  address. So the title is set here and set again whenever it changes. The
 *  crash screen is the end of the app (its links load a fresh page), so the
 *  watch never needs stopping.
 *
 *  It is called from the root's fallback in src/entry.ts. A
 *  `MutationObserver` is the browser's way of telling code that part of the
 *  document has changed. */
export const keepTitle = (title: string): void => {
  const apply = () => {
    if (document.title !== title) {
      document.title = title
    }
  }
  apply()
  // Told of a title element that is added, taken out or given other text.
  new MutationObserver(apply).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  })
}

// THE REPORT
//
// A crash report is the error, the Model and the Message at the moment of
// the failure. Effect UI has no hook that is handed all three: a failed
// child's parent (`onFailure`) and a fallback are given the failure's cause
// and nothing more.
//
// But the runtime keeps a record of what it does, and will write it to
// whoever asks: the `MessageLog` service. A `MessageLog` is an object with
// two members, an `enabled` flag and a `record` function. The runtime calls
// `record` with one entry, at once, for every component that mounts or
// unmounts, every `update` that runs, every Command that ends and every
// component that fails. The entries for a mount and an `update` hold the
// Model. The entry for an `update` holds the Message. The entry for a
// failure holds the cause. So a log that remembers the first two can make
// the whole report when the third arrives. `reportingLog` is that log. It
// keeps no history: one Model for each component that is mounted now, the
// Messages a failure could still be traced to, and nothing for a component
// that has gone.
//
// Every entry carries `seq`, a number the runtime counts up, and `instance`,
// the number of the component it is about. A later entry names an earlier
// one by its `seq`, which is how a failure is traced back to a Message.
//
// The library calls this service a hook for development and tests, and
// points production at Effect's tracer, logger and metrics. None of those
// is given the Model or the Message, which is the reason it is used here.
//
// The report is made here and nowhere else. The root's `onFailure` handler
// and the fallbacks report nothing: a second report from either would send
// every failure twice. See FINDINGS.md, "The runtime's log is the crash
// hook", and `ReportingLog` in src/entry.ts for where the log is given to
// the runtime.

/** What a report holds. `reportCrash` in src/sentry.ts takes exactly this. */
export type CrashReport = Readonly<{
  error: Error
  model: unknown
  message: Option.Option<unknown>
}>

// What is remembered of one mounted component: where it is in the tree, its
// Model as it is now, and the number of the entry for its last `update`.
type Mounted = Readonly<{
  path: string
  model: unknown
  maybeLastUpdate: Option.Option<number>
}>

// A Message that a failure could still be traced to, and how many things
// could: its component, while this is the last Message it took, and each
// Command its `update` started that has not ended.
type Kept = Readonly<{
  instance: number
  message: unknown
  holders: number
  // The fact this `update` followed from: its own entry's number when its
  // Message came from outside the tree, and otherwise the number of the
  // entry the chain began with.
  fact: number
}>

// Sentry wants an Error. JavaScript lets anything be thrown. `String` here
// is the global function: this file does not import Effect's module of the
// same name.
const toError = (thrown: unknown): Error =>
  thrown instanceof Error ? thrown : new Error(String(thrown))

/** A `MessageLog` that calls `report` once for each component that fails.
 *
 *  The report's `model` is every mounted component's Model, keyed by where
 *  the component is in the tree: `/App`, `/App/Tuner[/]`, and the kit's own
 *  components under the tuner (the picker, the settings menu).
 *
 *  The `message` is the one the app was acting on: the Message a failed
 *  `update` was given, the Message that led to a view that could not be
 *  drawn, the Message that started a Command that failed. A failure that
 *  came from no Message, such as a Subscription's, has none.
 *
 *  There is one report for each component that fails, so a tuner that fails
 *  twice in a visit sends two.
 *
 *  Each call returns a log with its own memory, so nothing is kept at the
 *  level of the module. */
export const reportingLog = (
  report: (crash: CrashReport) => void,
): MessageLog.MessageLog => {
  // Keyed by the number the runtime gives each instance. A path is not
  // enough: a component can mount again at a path before the one that was
  // there has been logged as gone.
  const mounted = new Map<number, Mounted>()
  // Keyed by the number of the `Update` entry the Message came in. The
  // runtime names that number when it says what a later entry follows from.
  const kept = new Map<number, Kept>()

  // One holder of the Message kept at `seq` has let go. The Message is
  // forgotten when the last one has.
  const release = (seq: number): void => {
    const held = kept.get(seq)
    if (held === undefined) {
      return
    }
    if (held.holders <= 1) {
      kept.delete(seq)
    } else {
      kept.set(seq, { ...held, holders: held.holders - 1 })
    }
  }

  // The Message kept at `seq`, as an Option: none when there is no number,
  // or nothing is kept under it. `Option.fromNullishOr` turns `undefined`
  // into `Option.none()` and any other value into `Option.some(value)`.
  const messageAt = (seq: number | undefined): Option.Option<unknown> =>
    Option.map(
      Option.fromNullishOr(seq === undefined ? undefined : kept.get(seq)),
      held => held.message,
    )

  // The last Message the instance handled, if handling it was part of the
  // chain that began with `fact`.
  const ownMessageIn = (
    instance: number,
    fact: number | undefined,
  ): Option.Option<unknown> =>
    pipe(
      Option.fromNullishOr(mounted.get(instance)),
      Option.flatMap(({ maybeLastUpdate }) => maybeLastUpdate),
      Option.flatMap(seq => Option.fromNullishOr(kept.get(seq))),
      Option.filter(held => held.fact === fact),
      Option.map(held => held.message),
    )

  // Which Message a failure is traced to. `failed.in` says what code threw
  // or failed: `'update'`, `'view'`, `'command'`, `'subscription'` and
  // others.
  //
  // NOTE: this function and `record` below use `switch`, and `record` a
  // `for` loop, where the rest of the project matches a union with its own
  // `match` and maps with Effect's modules. The entries are the library's
  // plain TypeScript unions, not unions of ours, and have no `match` to
  // call. It is a recorded exception and not a pattern to copy
  // (EFFECT-UI.md, "Code style").
  const messageBehind = (failed: MessageLog.Failed): Option.Option<unknown> => {
    // An `update` that throws leaves no `Update` entry. Its Message is on
    // the failure itself.
    if (failed.update !== undefined) {
      return Option.some(failed.update.message)
    }
    switch (failed.in) {
      // `issued.seq` is the entry of the `update` that started the Command.
      case 'command': {
        return messageAt(failed.issued?.seq)
      }
      // A view fails because the component had to be drawn again, and
      // `causedBy` names the fact that began with: an entry from outside
      // the tree, however many steps lie between it and this draw. That
      // entry can belong to another component. A click inside a child that
      // the child reports with an event is the child's entry, and this
      // component's own `update`, which took the event, only follows from
      // it.
      //
      // So the component's own last Message is looked at first, and used
      // if it belongs to the same chain: it is the fact itself, or it
      // followed from it. Otherwise the draw came from somewhere else,
      // most often a parent's new props, and the fact's own Message is the
      // nearest there is.
      case 'view':
      case 'head': {
        return Option.orElse(
          ownMessageIn(failed.instance, failed.causedBy),
          () => messageAt(failed.causedBy),
        )
      }
      default: {
        return Option.none()
      }
    }
  }

  // What is done with each entry. `Mounted` and `Update` are remembered,
  // the entries that end something let go of what was kept, and `Failed`
  // makes the report.
  const record = (entry: MessageLog.Entry): void => {
    switch (entry._tag) {
      case 'Mounted': {
        mounted.set(entry.instance, {
          path: entry.path,
          model: entry.model,
          maybeLastUpdate: Option.none(),
        })
        return
      }
      case 'Update': {
        // The component has taken a new Message, so it lets go of its last
        // one. `commands` are the Commands this `update` started: each
        // holds the Message until it ends.
        Option.map(
          Option.flatMap(
            Option.fromNullishOr(mounted.get(entry.instance)),
            ({ maybeLastUpdate }) => maybeLastUpdate,
          ),
          release,
        )
        kept.set(entry.seq, {
          instance: entry.instance,
          message: entry.message,
          holders: 1 + entry.commands.length,
          fact: entry.causedBy ?? entry.seq,
        })
        mounted.set(entry.instance, {
          path: entry.path,
          model: entry.model,
          maybeLastUpdate: Option.some(entry.seq),
        })
        return
      }
      case 'CommandEnded':
      case 'CommandInterrupted': {
        release(entry.issued.seq)
        return
      }
      case 'Unmounted': {
        mounted.delete(entry.instance)
        // Whatever was kept for it, a Command that never said it ended
        // included.
        for (const [seq, held] of kept) {
          if (held.instance === entry.instance) {
            kept.delete(seq)
          }
        }
        return
      }
      case 'Failed': {
        // `Cause.squash` picks one thrown value out of a Cause, which is
        // Effect's full account of a failure and can hold several.
        report({
          error: toError(Cause.squash(entry.cause)),
          model: Object.fromEntries(
            [...mounted.values()].map(({ path, model }) => [path, model]),
          ),
          message: messageBehind(entry),
        })
        return
      }
      default: {
        return
      }
    }
  }

  return {
    // The runtime builds entries only for a log that says it is on.
    enabled: true,
    // The runtime calls this in the middle of its own work and expects it
    // never to throw. A reporter that fails must not take the app with it.
    record: entry => {
      try {
        record(entry)
      } catch {
        return
      }
    },
  }
}
