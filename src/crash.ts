// crash.ts: what a visitor sees when the app has failed. (Effect UI spike.)
//
// In Effect UI every component is a failure boundary: a failed child shows
// its `fallback` and the rest of the page goes on. This screen is the root's
// own fallback, a `MountOptions` field in `src/entry.ts`: it is drawn when
// the root itself fails, or a child with no fallback of its own takes the
// root down with it.
//
// The tuner is a child component, so a failure in it (a reading that throws,
// a bug in its `update` or view) stops the tuner only: the root draws `panel`
// in its place, inside the page's frame, and the header and footer go on
// working. Foldkit had one runtime, so any failure took the whole page.
//
// What differs from Foldkit's `crash.view`:
//   - The builder has no Messages (`Html.H<never>`), as before.
//   - A failed instance is closed by the runtime: its Scope, its Commands and
//     its Subscriptions, so the microphone is released without the app's
//     help. `reportThenClose` and `closeOpenMicrophones` are gone.
//   - There is no `crash.report` hook. The report is made by `reportingLog`,
//     at the end of this file, which `src/entry.ts` puts in place.
//   - A fallback has no `head`, so the title is set by the caller.
import { Cause, Option } from 'effect'
import { type MessageLog } from 'effect/ui'
import { type Html } from 'effect/ui/html'

import * as Header from './header'
import { COLUMN_CLASS, MAIN_CLASS, PAGE_CLASS } from './layout'
import { LINK_CLASS, pageHeading, tokens } from './page/link'
import { ISSUES_URL, VERSION } from './site'

const HEADING = 'The tuner has stopped'

const EXPLANATION =
  'Something went wrong and the tuner had to stop. Reloading the page starts it again.'

export const CRASH_TITLE = `${HEADING} | OK Tuner`

// An empty address is the page itself: following it reloads.
const SAME_PAGE = ''

const RELOAD_CLASS =
  'inline-block rounded-md border border-slate-300 px-4 py-2 font-semibold text-slate-50 hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white'

const HEADING_CLASS = 'mt-8 font-semibold text-slate-50'

// Every link here carries `target="_top"`: the browser Router leaves a link
// with a `target` to the browser, so each is a full page load.
const TOP = '_top'

// What the screen says: the alert, the way out, where to tell us, the
// version. Drawn inside the page's frame when the tuner alone has failed
// (`panel`), and inside a frame of its own when the root has (`view`).
//
// `heading` says which `<h1>` the heading is written into. `'page'` is the
// page's heading (`pageHeading` in src/page/link.ts), which can take the
// focus: the root asks for it when the tuner alone has failed, because it
// then moves the focus there (`FailedTuner` in src/main.ts). `'plain'` is an
// `<h1>` and nothing more, for when the root itself has failed and nothing
// is left to move the focus.
export const panel = <M>(h: Html.H<M>, heading: 'plain' | 'page' = 'plain') =>
  h.div(
    h.div
      .attr('role', 'alert')
      .children(
        (heading === 'page' ? pageHeading(h) : h.h1())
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

/** Sets the page's title and keeps it, for the crash screen of the root.
 *
 *  A title is a component's to declare, with `head`. When the root has
 *  failed no component is left to declare one, and after the fallback is
 *  drawn the runtime puts the title back to what it found when it started.
 *  For a prerendered page that is nothing, because the title in the page was
 *  the server's and so the runtime's own, and the tab would show the
 *  address. So the title is set here and set again whenever it changes. The
 *  crash screen is the end of the app (its links load a fresh page), so the
 *  watch never needs stopping. */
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
// the failure. Foldkit handed all three to its `crash.report` hook. Effect
// UI has no such hook: a failed child's parent (`onFailure`) and the root's
// fallback are given the failure's cause and nothing more.
//
// But the runtime keeps a record of what it does, and will write it to
// whoever asks: the `MessageLog` service. It is called once, at once, for
// every component that mounts, every `update` that runs, every Command that
// ends and every component that fails. The entries for a mount and an
// `update` hold the Model; the entry for an `update` holds the Message; the
// entry for a failure holds the cause. So a log that remembers the first two
// can make the whole report when the third arrives. `reportingLog` is that
// log. It keeps no history: one Model for each component that is mounted
// now, the Messages a failure could still be traced to, and nothing for a
// component that has gone.
//
// The library calls this service a hook for development and tests, and
// points production at Effect's logger and tracer. Neither of those is given
// the Model or the Message, which is the reason it is used here.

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
type Kept = Readonly<{ instance: number; message: unknown; holders: number }>

// Sentry wants an Error. JavaScript lets anything be thrown.
const toError = (thrown: unknown): Error =>
  thrown instanceof Error ? thrown : new Error(String(thrown))

/** A `MessageLog` that calls `report` once for each component that fails.
 *
 *  The report's `model` is every mounted component's Model, keyed by where
 *  the component is in the tree: `/App`, `/App/Tuner[/]`, and the kit's own
 *  components under the tuner (the picker, the settings menu). Together they
 *  are what the Foldkit app kept in its one Model.
 *
 *  The `message` is the one the app was acting on, as it was under Foldkit:
 *  the Message a failed `update` was given, the Message that led to a view
 *  that could not be drawn, the Message that started a Command that failed.
 *  A failure that came from no Message, such as a Subscription's, has none.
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

  const messageAt = (seq: number | undefined): Option.Option<unknown> =>
    Option.map(
      Option.fromNullishOr(seq === undefined ? undefined : kept.get(seq)),
      held => held.message,
    )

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
      // `causedBy` is the entry that made the component need drawing again:
      // its own last `update`, or its parent's when it was the props that
      // changed.
      case 'view':
      case 'head': {
        return messageAt(failed.causedBy)
      }
      default: {
        return Option.none()
      }
    }
  }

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
