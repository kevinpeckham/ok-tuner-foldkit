// main.ts: the root component. (Effect UI spike port.)
//
// In Foldkit this file was the whole app: one Model, one `update`. In Effect
// UI the app is a tree of components, each with its own Model. The root keeps
// what belongs to the whole site:
//
//   - the route, which arrives first as a prop (`Router.props`) and then as a
//     Message from `Router.subscription`. There is no `ClickedLink`: the
//     browser Router follows plain anchors by itself;
//   - what can be offered for "Add to Home Screen", because the browser's
//     install event can arrive while any page is showing. The event itself is
//     held by the `InstallPrompts` service, which this component provides;
//   - the head: the title, the canonical address and the description of the
//     page that is showing.
//
// The tuner is a child, drawn only on the tuner's page and keyed by the
// route's path. Leaving the page unmounts it: its Scope closes, and with it
// the microphone's Subscription. `enterRoute`, which switched the tuner off
// on leaving, has no counterpart.
import { Cause, Effect, Layer, Option, Schema, Stream } from 'effect'
import {
  Command,
  Component,
  Head,
  Router,
  Subscription,
  UiSchema,
} from 'effect/ui'
import { Html, HtmlCommand, HtmlHead } from 'effect/ui/html'

import * as Crash from './crash'
import * as Footer from './footer'
import * as Header from './header'
import {
  InstallOffer,
  InstallOutcome,
  InstallPrompts,
  detectInstallOffer,
  installPromptOffers,
  installPromptsLayer,
  installations,
  showInstallPrompt,
} from './install'
import { COLUMN_CLASS, MAIN_CLASS, PAGE_CLASS } from './layout'
import * as BuiltWith from './page/builtWith'
import * as HowTo from './page/howTo'
import { PageHeading, pageHeading, tokens } from './page/link'
import * as NotFound from './page/notFound'
import * as Privacy from './page/privacy'
import { AppRoute } from './route'
import { reportCrash } from './sentry'
import { OG_IMAGE_URL, SITE_NAME } from './site'
import { Tuner, canonicalOf, pageDescription, pageTitle } from './view'

// MESSAGE

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  CompletedDetectInstallOffer: { offer: InstallOffer },
  OfferedInstallPrompt: {},
  InstalledApp: {},
  // The tuner's event: its "Add to Home Screen" control was pressed.
  RequestedInstallPromptTuner: {},
  CompletedShowInstallPrompt: { outcome: InstallOutcome },
  // The tuner failed: its `onFailure`, with what the failure said.
  FailedTuner: { reason: Schema.String, stack: Schema.String },
})
export type AppMessage = typeof AppMessage.Type

// COMMAND

// Both Commands reach the `InstallPrompts` service, so each is a
// `Command.Service` whose Layer captures it. The root then requires only the
// two Commands, and a test fakes them with `toLayer`.

export class DetectInstallOffer extends Command.Service<DetectInstallOffer>()(
  'app/DetectInstallOffer',
  { success: AppMessage },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const prompts = yield* InstallPrompts
      return () =>
        detectInstallOffer.pipe(
          Effect.provideService(InstallPrompts, prompts),
          Effect.map(offer =>
            AppMessage.CompletedDetectInstallOffer({ offer }),
          ),
        )
    }),
  )
}

export class ShowInstallPrompt extends Command.Service<ShowInstallPrompt>()(
  'app/ShowInstallPrompt',
  { success: AppMessage },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const prompts = yield* InstallPrompts
      return () =>
        showInstallPrompt.pipe(
          Effect.provideService(InstallPrompts, prompts),
          Effect.map(outcome =>
            AppMessage.CompletedShowInstallPrompt({ outcome }),
          ),
        )
    }),
  )
}

// Reports a failed tuner to Sentry. Silent: there is nothing to do with the
// answer. Foldkit's `crash.report` hook was handed the Model and the Message
// at the moment of the crash; a child's `onFailure` is handed the failure
// only.
export class ReportCrash extends Command.Service<ReportCrash>()(
  'app/ReportCrash',
  { args: { reason: Schema.String, stack: Schema.String } },
) {
  static readonly layer = this.toLayer(({ reason, stack }) =>
    Effect.ignoreCause(
      Effect.sync(() =>
        reportCrash({
          error: Object.assign(new Error(reason), { stack }),
          model: undefined,
          message: Option.none(),
        }),
      ),
    ),
  )
}

// COMPONENT

export const AppNoDeps = Html.component({
  name: 'App',
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    installOffer: InstallOffer,
    hasTunerFailed: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  // The first Model offers nothing: the build draws the page from it and has
  // no device to ask. `init`'s Command runs in the browser only.
  init: $ =>
    $.set({
      route: $.props.route,
      installOffer: InstallOffer.Unavailable(),
      hasTunerFailed: false,
    }).run(DetectInstallOffer.make()),

  update: {
    // A new page moves focus to its heading, once the render that draws it
    // is committed. The ref resolves in this instance, which is why every
    // page's `<h1>` is drawn by this view. The Router scrolls to the top.
    ChangedRoute: ($, { route }) =>
      route._tag === $.model.route._tag
        ? $.evolve({ route })
        : $.evolve({ route, hasTunerFailed: false }).run(
            HtmlCommand.focus(PageHeading, () => Component.noop, {
              preventScroll: true,
            }),
          ),

    // A look that claims the prompt is open, or arrives while it is, is
    // ignored: only this component says the prompt is open.
    CompletedDetectInstallOffer: ($, { offer }) =>
      $.model.installOffer._tag === 'Prompting' || offer._tag === 'Prompting'
        ? $.model
        : $.evolve({ installOffer: offer }),

    OfferedInstallPrompt: $ => $.run(DetectInstallOffer.make()),

    InstalledApp: $ => $.evolve({ installOffer: InstallOffer.Unavailable() }),

    RequestedInstallPromptTuner: $ =>
      $.model.installOffer._tag === 'Promptable'
        ? $.evolve({ installOffer: InstallOffer.Prompting() }).run(
            ShowInstallPrompt.make(),
          )
        : $.model,

    CompletedShowInstallPrompt: $ =>
      $.evolve({
        installOffer: offer =>
          offer._tag === 'Prompting' ? InstallOffer.Unavailable() : offer,
      }).run(DetectInstallOffer.make()),

    // The runtime has already closed the failed tuner, which released the
    // microphone, and drawn its fallback. What is left is to say so in the
    // title and to report it.
    FailedTuner: ($, { reason, stack }) =>
      $.evolve({ hasTunerFailed: true }).run(
        ReportCrash.make({ reason, stack }),
      ),
  },

  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, route =>
      AppMessage.ChangedRoute({ route }),
    ),
    Subscription.make(
      'installPromptOffers',
      Stream.map(installPromptOffers, () => AppMessage.OfferedInstallPrompt()),
    ),
    Subscription.make(
      'installations',
      Stream.map(installations, () => AppMessage.InstalledApp()),
    ),
  ],

  // The head follows the page. The host keeps `<title>` and the tags it
  // marks in step with this list, and the server writes the same tags into
  // each prerendered file.
  head: ({ model }) => {
    const title = model.hasTunerFailed
      ? Crash.CRASH_TITLE
      : pageTitle(model.route)
    const description = pageDescription(model.route)
    return [
      Head.title(title),
      HtmlHead.lang('en'),
      HtmlHead.meta({ name: 'description', content: description }),
      HtmlHead.meta({ property: 'og:title', content: title }),
      HtmlHead.meta({ property: 'og:description', content: description }),
      HtmlHead.meta({ property: 'og:type', content: 'website' }),
      HtmlHead.meta({ property: 'og:site_name', content: SITE_NAME }),
      HtmlHead.meta({ property: 'og:image', content: OG_IMAGE_URL }),
      HtmlHead.meta({ name: 'twitter:card', content: 'summary_large_image' }),
      ...Option.match(canonicalOf(model.route), {
        onNone: () => [HtmlHead.meta({ name: 'robots', content: 'noindex' })],
        onSome: href => [
          HtmlHead.link({ rel: 'canonical', href }),
          HtmlHead.meta({ property: 'og:url', content: href }),
        ],
      }),
    ]
  },

  view: (h, model) =>
    h.div.class(...tokens(PAGE_CLASS)).children(
      Header.view(h),
      h.main.class(MAIN_CLASS).children(
        h.div.class(COLUMN_CLASS).children(
          AppRoute.match(model.route, {
            // The tuner is a component with state. Keyed by the path, so
            // that coming back mounts a fresh one, switched off.
            Tuner: route =>
              h.div(
                // The page's heading, off the screen. Once the tuner has
                // failed it is left out: the crash panel that stands in the
                // tuner's place has a first-level heading of its own, "The
                // tuner has stopped", and a page with two of them tells a
                // screen reader's user two things about where they are.
                // A change of page clears `hasTunerFailed`, so coming back
                // draws this one again.
                !model.hasTunerFailed &&
                  pageHeading(h).class('sr-only').children('Tuner'),
                Tuner(h, {
                  key: AppRoute.printPath(route),
                  props: { installOffer: model.installOffer },
                  onEmit: {
                    RequestedInstallPrompt: () =>
                      AppMessage.RequestedInstallPromptTuner(),
                  },
                  // Every child is a failure boundary. A failed tuner shows
                  // the crash panel in its place and tells this component.
                  onFailure: ({ cause }) => {
                    const error = Cause.squash(cause)
                    return AppMessage.FailedTuner({
                      reason:
                        error instanceof Error ? error.message : `${error}`,
                      stack: error instanceof Error ? (error.stack ?? '') : '',
                    })
                  },
                  fallback: () => Crash.panel(h),
                }),
              ),
            HowTo: () => HowTo.view(h),
            BuiltWith: () => BuiltWith.view(h),
            Privacy: () => Privacy.view(h),
            NotFound: () => NotFound.view(h),
          }),
        ),
      ),
      Footer.view(h),
    ),
})

// The app's own Layers: the service that holds the install event, and the
// two Commands over it. `Layer.provideMerge` keeps the service in the
// output, for the `installPromptOffers` Subscription.
export const App = AppNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      DetectInstallOffer.layer,
      ShowInstallPrompt.layer,
      ReportCrash.layer,
    ).pipe(Layer.provideMerge(installPromptsLayer)),
  ),
)
