// main.ts: the root component, which every page is drawn by.
//
// An Effect UI app is a tree of components, each with its own Model, held by
// the runtime. This file is the top of the tree. src/tuner.ts opens with what
// a component is and how the loop of Model, Message and `update` goes round,
// and is the better place to start. What is new here is how a component is
// finished with a view, how it holds a child, how it follows the address,
// and how it says what the document's head holds.
//
// The root keeps what belongs to the whole site:
//
//   - the route: which page is showing. It arrives first as a prop and then
//     as a Message each time the address changes (see ROUTING below);
//   - what can be offered for "Add to Home Screen", because the browser's
//     install event can arrive while any page is showing. The event itself
//     is held by the `InstallPrompts` service, which this component
//     provides (see the foot of the file);
//   - whether the tuner has failed, which changes the title and one heading;
//   - the head: the title, the description and the canonical address of the
//     page that is showing.
//
// The tuner is its child, drawn on the tuner's page only. Leaving that page
// drops the tuner from the view, and a child dropped from the view is
// unmounted: its Model goes, and the runtime closes its Scope, which stops
// the microphone's Subscription. Nothing here switches the tuner off, and
// nothing has to (FINDINGS.md, "Leaving the tuner's page switches the tuner
// off").
//
// The other pages are not components. A page with no state is a plain
// function that takes `h` and returns markup (src/page/), and so are the
// header and the footer.
//
// ROUTING. The pages are a union of routes (`AppRoute` in src/route.ts),
// and a service, the Router, knows the address. Three things connect them
// to this component:
//
//   a. The entry modules mount the root with `Router.props(AppRoute)`,
//      which reads the Router's address and gives `{ route }` as the first
//      props. `init` copies the route into the Model.
//   b. `Router.subscription`, in `subscriptions` below, sends a ChangedRoute
//      Message each time the address changes, and `update` stores the new
//      route. A click on a link, Back and Forward all arrive this way.
//   c. A link is a plain `<a href>` (`textLink` in src/page/link.ts). The
//      browser's Router listens for clicks and follows a link without a
//      page load when the routes parse its address. So there is no Message
//      for a clicked link, and no Command that changes the address.
//
// The route in the Model is therefore set in one place, by the address
// (FINDINGS.md, "The route is set in one place, by the address").
//
// The imports, by origin. `effect` is the library. `effect/ui` is the
// framework's core. `effect/ui/html` is the part that knows HTML: `Html`
// makes a component that draws elements, `HtmlCommand` has the Commands
// that act on an element (focus is the one used here), and `HtmlHead` has
// the head's tags.
import { Effect, Layer, Option, Schema, Stream } from 'effect'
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
import { OG_IMAGE_URL, SITE_NAME } from './site'
import { Tuner, canonicalOf, pageDescription, pageTitle } from './view'

// MESSAGE

// The facts that can happen to the root, as a tagged union
// (`UiSchema.TaggedEnum`, explained at `TunerState` in src/tuner.ts). The
// names follow the same convention as the tuner's (EFFECT-UI.md,
// "Messages").
export const AppMessage = UiSchema.TaggedEnum({
  // From `Router.subscription`: the address changed, and this is the route
  // it now names. The route is a Schema like any other field, so the
  // Message is plain data.
  ChangedRoute: { route: AppRoute },
  // ADD TO HOME SCREEN. The next five are about the control under the
  // tuner that puts the site on a phone's home screen (src/install.ts).
  //
  // From the DetectInstallOffer Command: what can be offered on this
  // device, now.
  CompletedDetectInstallOffer: { offer: InstallOffer },
  // From a Subscription: the browser fired `beforeinstallprompt`, its way
  // of saying the site can be installed and offering a prompt the page may
  // show. The event object is not in the Message, and could not be: a
  // Message is plain data. The Subscription's Stream has put it in the
  // `InstallPrompts` service.
  OfferedInstallPrompt: {},
  // From a Subscription: the browser fired `appinstalled`. The site is now
  // on the home screen, however it got there.
  InstalledApp: {},
  // The tuner's event: its "Add to Home Screen" control was pressed. A
  // child's event is named with the event's verb and then this component's
  // name for the child, so the tuner's `RequestedInstallPrompt` is
  // `RequestedInstallPromptTuner` here.
  RequestedInstallPromptTuner: {},
  // From the ShowInstallPrompt Command: the prompt was answered, or there
  // was none to show. `outcome` says which.
  CompletedShowInstallPrompt: { outcome: InstallOutcome },
  // The tuner failed: its `onFailure`. The failure itself is not carried
  // here: it is reported where the runtime records it, with the Model and
  // the Message (`reportingLog` in src/crash.ts).
  FailedTuner: {},
})
export type AppMessage = typeof AppMessage.Type

// COMMAND

// Both Commands reach the `InstallPrompts` service, so each is a
// `Command.Service`: a declaration here and a body in a Layer (the two
// kinds of Command are set out in src/tuner.ts, COMMAND). The Layer asks
// for the service once, when it is built, and the body hands it to the
// plain Effect from src/install.ts on every run
// (`Effect.provideService`). So both Commands and the Subscription that
// hears the browser's event use one and the same store. The root then
// requires only the two Commands, and a test puts bodies of its own in
// their place with `toLayer`.

// Looks at the device and reports what the "Add to Home Screen" control
// can offer on it. The looking is `detectInstallOffer` in src/install.ts:
// it reads the browser (what it calls itself, whether its pointer is a
// finger, whether the page is already running from the home screen, and
// whether the browser's install event is being held) and puts those facts
// through one pure rule.
//
// `update` returns this Command from three places, each a moment when the
// answer may have changed: `init`, at start-up; the OfferedInstallPrompt
// handler, when the browser has fired its event; and the
// CompletedShowInstallPrompt handler, when a prompt has been answered and
// its event is spent. The Model is therefore always what the latest look
// found. It takes no arguments: everything it needs is in the browser, and
// reading the browser is what a Command is for.
//
// The Effect cannot fail (it answers `Unavailable` if the browser cannot
// be read), so there is one result Message and its name starts with
// `Completed`. `Effect.map` turns the Effect's value into that Message.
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

// Shows the browser's install prompt and waits for the person's answer.
// `update` returns it when the control is pressed while a prompt can be
// shown. The work is `showInstallPrompt` in src/install.ts: it takes the
// held event, calls its `prompt()`, and waits for the answer, which can be
// a long time coming: the prompt stays open until the person decides.
// Meanwhile the app goes on handling Messages, and the Model says a prompt
// is open (`InstallOffer.Prompting`).
//
// This is the usual shape of something asynchronous in an Effect UI app.
// The press is a Message. `update` records the new state and returns a
// Command. The Command does the waiting. The answer comes back as a second
// Message, `CompletedShowInstallPrompt`, and `update` decides what it
// means. Nothing in `update` waits.
//
// The Command takes no arguments, and in particular not the event. An
// argument has to be a Schema, like everything in a Message or the Model,
// and the event is a live object. The body finds it where the Subscription
// left it, in the `InstallPrompts` service.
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

// COMPONENT

// The root, made in one expression. `Html.component({...})` is the
// definition, the same step as `Component.define` in src/tuner.ts, with the
// HTML vocabulary added: a component defined this way has a view whose `h`
// draws HTML elements. `.make({...})` finishes it with `init`, `update`,
// `subscriptions`, `head` and `view`.
//
// The name ends in `NoDeps` because the component still requires its two
// Commands. `App`, at the foot of the file, is the same component with
// their Layers provided. The tests import this one and provide fakes.
export const AppNoDeps = Html.component({
  name: 'App',
  // The one prop: the route the address named when the root was mounted.
  props: Schema.Struct({ route: AppRoute }),
  // MODEL
  model: Schema.Struct({
    // The page that is showing. `AppRoute` is a tagged union with a variant
    // for each page, so the view's `match` over it must draw every page.
    // Only the ChangedRoute Message changes it.
    route: AppRoute,
    // What the "Add to Home Screen" control under the tuner can do for this
    // person: nothing, show the browser's install prompt, or tell an
    // iPhone's owner the steps. `InstallOffer` is declared in
    // src/install.ts, where each state is described. Only the Messages of
    // the ADD TO HOME SCREEN group change it, and the tuner is handed it as
    // a prop.
    //
    // What is not here is the browser's install event itself, the object
    // whose `prompt()` shows the prompt. A browser event is not plain data,
    // so it cannot be a field of a Schema. A service holds it
    // (`InstallPrompts` in src/install.ts), and this field says only that
    // there is one to use (`Promptable`).
    installOffer: InstallOffer,
    // Whether the tuner has failed while this page was showing. The root is
    // told by the tuner's `onFailure`, and a change of page clears it.
    hasTunerFailed: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  // The first Model: the route from the props, nothing to offer, and no
  // failure. It offers nothing because the build draws the page from this
  // Model and has no device to ask. `init`'s Command runs in the browser
  // only, once the root is on the page, and its answer arrives as a
  // Message.
  init: $ =>
    $.set({
      route: $.props.route,
      installOffer: InstallOffer.Unavailable(),
      hasTunerFailed: false,
    }).run(DetectInstallOffer.make()),

  // UPDATE
  update: {
    // The address changed. This is the only place the route is set, so a
    // click on a link, the Back button and the Forward button all arrive
    // here and are treated alike.
    //
    // The two routes are compared by tag, which is enough to tell one page
    // from another. An address change that stays on the same page stores
    // the route and does nothing more.
    //
    // A change of page also takes the person to the new page's heading. A
    // browser does that by itself when it loads a page. A change of page
    // inside the app is not a page load: focus is left on nothing, because
    // the link that had it is gone, and a screen reader then says nothing,
    // so its user cannot tell that anything happened. Moving focus to the
    // heading makes it read the heading out (FINDINGS.md, "A page change is
    // silent unless the app moves focus").
    //
    // `HtmlCommand.focus` is a Command the framework supplies. It takes a
    // ref, which is a name for an element that a view attaches with `.ref`
    // (`PageHeading` in src/page/link.ts), and it runs once the render
    // caused by this `update` is committed, so the new page's heading is
    // there to be found. Its second argument maps the result, whether the
    // element was found, to a Message. Nothing follows from that here, so
    // it returns `Component.noop`, the value that sends none.
    // `preventScroll` stops the focus from moving the page: scrolling is
    // the Router's, which goes to the top on a new page and back to where
    // the reader was on Back (src/entry.ts).
    //
    // NOTE: a ref resolves inside the component that issues the Command.
    // That is why every page's `<h1>` is drawn by this view, or by a plain
    // function it calls, and never by a child component.
    ChangedRoute: ($, { route }) =>
      route._tag === $.model.route._tag
        ? $.evolve({ route })
        : $.evolve({ route, hasTunerFailed: false }).run(
            HtmlCommand.focus(PageHeading, () => Component.noop, {
              preventScroll: true,
            }),
          ),

    // ADD TO HOME SCREEN. The handlers from here to
    // CompletedShowInstallPrompt are the root's part of the control under
    // the tuner. The tuner draws the control and holds whether its note is
    // open (src/tuner.ts).
    //
    // The states and what moves between them (`InstallOffer` in
    // src/install.ts):
    //   any but Prompting  --CompletedDetectInstallOffer-->  what was found
    //   Promptable         --RequestedInstallPromptTuner-->  Prompting
    //   Prompting          --CompletedShowInstallPrompt-->   Unavailable
    //   any                --InstalledApp-->                 Unavailable
    // `Explainable` is entered and left only by the first line.

    // The device has been looked at, and this is what can be offered on
    // it. The answer is taken as it comes, with two exceptions, both about
    // `Prompting`.
    //
    // While the browser's prompt is open, an answer is set aside. It was
    // worked out before the prompt was answered, and the answer to the
    // prompt is followed by a fresh look (see CompletedShowInstallPrompt),
    // which will say what is true then.
    //
    // And an answer that itself says `Prompting` is set aside. The look
    // never gives one: that state is not a fact about the device, and only
    // a press leads to it. The Message's type allows it all the same,
    // since the field is the whole union, so `update` says what it would
    // do with one.
    CompletedDetectInstallOffer: ($, { offer }) =>
      $.model.installOffer._tag === 'Prompting' || offer._tag === 'Prompting'
        ? $.model
        : $.evolve({ installOffer: offer }),

    // The browser has offered its install prompt, and the event is being
    // held (see `subscriptions` below). Whether that means a control on the
    // page is not decided here. `update` asks for the device to be looked
    // at again, and the look applies the one rule to all the facts, this
    // new one among them: on a phone the answer will be `Promptable`, and
    // on a desktop, where Chrome fires the same event, it will be what it
    // was.
    //
    // `$.run` with no `evolve` before it leaves the Model as it is. The
    // Message is not wasted: it is the record of when the browser made its
    // offer, and the cause of the Command.
    OfferedInstallPrompt: $ => $.run(DetectInstallOffer.make()),

    // The app has been installed: from our prompt, or from the browser's
    // own menu while our control sat unused. Either way there is nothing
    // left to offer, in whatever state the control was.
    InstalledApp: $ => $.evolve({ installOffer: InstallOffer.Unavailable() }),

    // The tuner says its control was pressed. Only one state does anything:
    // with a prompt on offer, the Model records that it is now open and the
    // Command shows it. Note what is absent, as with the microphone:
    // nothing here calls `prompt()`.
    //
    // In any other state the Model is returned as it was. That covers a
    // second press while the prompt is open: the browser lets an event be
    // used once, so a second Command would find it spent. The view also
    // disables the control in that state.
    RequestedInstallPromptTuner: $ =>
      $.model.installOffer._tag === 'Promptable'
        ? $.evolve({ installOffer: InstallOffer.Prompting() }).run(
            ShowInstallPrompt.make(),
          )
        : $.model,

    // The prompt has been answered. Accepted, dismissed or never shown,
    // the event that was held is spent, so there is no longer a prompt to
    // offer and the control goes: `Prompting` becomes `Unavailable`. That
    // is why the handler does not look at `outcome`. It is in the Message
    // for the record, where the devtools show it.
    //
    // Then the device is looked at again. After a dismissal Chrome usually
    // fires a new event at once. If it is already being held, the look
    // finds it and the control comes back. If it arrives later, its own
    // Message (OfferedInstallPrompt) brings the control back then. The
    // two orders end the same.
    //
    // In any other state the offer is left as it is: the browser may have
    // said "installed" first, and the control is already gone. A field
    // given to `evolve` as a function is applied to the old value.
    CompletedShowInstallPrompt: $ =>
      $.evolve({
        installOffer: offer =>
          offer._tag === 'Prompting' ? InstallOffer.Unavailable() : offer,
      }).run(DetectInstallOffer.make()),

    // The runtime has already closed the failed tuner, which released the
    // microphone, drawn its fallback and recorded the failure, which is
    // what reports it. What is left is to say so in the title, and to give
    // the keyboard somewhere to be: the control it was on has left the page
    // with the tuner, so the focus goes to the panel's heading, which is
    // drawn with the page heading's ref (the `fallback` in the view below).
    FailedTuner: $ =>
      $.evolve({ hasTunerFailed: true }).run(
        HtmlCommand.focus(PageHeading, () => Component.noop, {
          preventScroll: true,
        }),
      ),
  },

  // SUBSCRIPTION
  //
  // Three Streams, wanted for as long as the root is mounted, so none of
  // them depends on the Model's state (src/tuner.ts, SUBSCRIPTION, has one
  // that does).
  //
  // `Router.subscription(routes, held, toMessage)` is the framework's own:
  // it sends a Message, built from the new route, each time the address
  // changes. `held` is the route the component already has. Handing it
  // `model.route` means nothing is sent at mount, when the props have just
  // supplied that route. A link to the page that is showing is delivered
  // all the same, which is the first branch of ChangedRoute above.
  //
  // The other two are the browser's install events (src/install.ts, THE
  // BROWSER'S TWO EVENTS), each a Stream with one element per event. A
  // Subscription sends every element as a Message, so `Stream.map` turns
  // each into one. An event from outside the app is what a Subscription is
  // for: a view attaches handlers to elements it draws, and the window is
  // not one of them. A Command does one thing and ends, and these may fire
  // any number of times, or never.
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

  // HEAD
  //
  // What the document's `<head>` should hold for the page that is showing,
  // as a pure function of the Model that returns a list of entries. A
  // component never touches `document.title` itself. In the browser the
  // host keeps the document in step with this list after every render that
  // changed something, and the build prints the same tags into each
  // prerendered file (src/entry.server.ts), so a page read by a search
  // engine and a page reached by a link inside the app say the same.
  //
  // `Head.title` is the title, from the framework's core. `HtmlHead` adds
  // what only HTML has: the `lang` attribute of `<html>`, `<meta>` and
  // `<link>` tags. The tags that are the same on every page and do not
  // depend on the Model are written in index.html.
  //
  // The title says so when the tuner has failed. The last entries depend
  // on whether the
  // page has an address worth indexing (`canonicalOf` in src/view.ts): a
  // real page names its canonical address, and the not-found page asks not
  // to be indexed.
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

  // VIEW
  //
  // The view is a pure function of `h` and the Model that returns a
  // description of the page. The runtime calls it to draw the component,
  // and again after an `update`, and brings the real page into line with
  // what it returns.
  //
  // `h` is the builder. `h.div`, `h.main` and the rest start an element,
  // and calls are chained on it: `.class(...)` adds class names, and
  // `.children(...)` gives its content and comes last. An element with
  // nothing but children can be called directly, as `h.div(a, b)`. `false`
  // among the children draws nothing, which is how `condition && element`
  // leaves an element out. src/view.ts has the rest of the vocabulary.
  //
  // The frame is the same on every page: the header, the main column and
  // the footer (src/layout.ts has the classes and why). Inside the column,
  // `AppRoute.match` draws the page the route names. It is exhaustive: a
  // new page in `AppRoute` is a compile error here until it is drawn.
  view: (h, model) =>
    h.div.class(...tokens(PAGE_CLASS)).children(
      Header.view(h),
      h.main.class(MAIN_CLASS).children(
        h.div.class(COLUMN_CLASS).children(
          AppRoute.match(model.route, {
            // The tuner's page: a heading and the tuner, which is a
            // component with state of its own.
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
                  pageHeading(h, 'tuner').class('sr-only').children('Tuner'),
                // A child is declared by calling its component with this
                // view's `h` and what the parent decides for it. The
                // runtime mounts an instance the first time the view
                // declares it, keeps that instance's Model while the view
                // goes on declaring it, and unmounts it when the view
                // stops. So coming back to this page mounts a fresh tuner,
                // switched off.
                Tuner(h, {
                  // The key is the child's name under this parent. The
                  // tuner's route has one path, so there is one tuner.
                  key: AppRoute.printPath(route),
                  // Down: the child's props, checked against its Schema.
                  props: { installOffer: model.installOffer },
                  // Up: one handler for each of the child's events, which
                  // says what Message of this component the event becomes.
                  onEmit: {
                    RequestedInstallPrompt: () =>
                      AppMessage.RequestedInstallPromptTuner(),
                  },
                  // Every child is a failure boundary. If the tuner fails
                  // (its `update` or view throws, or a Command or
                  // Subscription of its own breaks), the runtime closes it,
                  // draws `fallback` in its place and sends this component
                  // the Message `onFailure` returns. The rest of the page
                  // goes on working.
                  onFailure: () => AppMessage.FailedTuner(),
                  fallback: () => Crash.panel(h, 'page'),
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

// LAYER

// The root with its own Layers provided: the service that holds the install
// event, and the two Commands over it. `Component.provide` attaches a Layer
// to a component. The runtime builds it when the component is mounted and
// closes it when the component is unmounted, so the service lives exactly
// as long as the root does, which for this app is the visit. A test that
// mounts the root gets a store of its own.
//
// `Layer.mergeAll` puts the two Commands' Layers side by side, and both
// need `InstallPrompts`. `Layer.provideMerge` gives it to them and also
// keeps it in the result, which plain `Layer.provide` would not: the
// `installPromptOffers` Subscription asks for the service too, and has to
// be given the same store the Commands read.
//
// What is still required after this is the platform: the Router, and the
// store and the microphone the tuner needs. The entry modules provide
// those (src/entry.ts, src/entry.server.ts, src/platform.ts).
export const App = AppNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(DetectInstallOffer.layer, ShowInstallPrompt.layer).pipe(
      Layer.provideMerge(installPromptsLayer),
    ),
  ),
)
