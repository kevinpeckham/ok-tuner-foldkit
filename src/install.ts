// install.ts: what the app knows about a phone's home screen.
//
// What this file is. A phone can put a web page on its home screen as a
// tile, which then opens in a window of its own like an app. The site is
// made installable by files outside src (public/manifest.webmanifest, the
// icons beside it, and the tags that name them in `index.html`). This
// file is the app's side of it: the "Add to Home Screen" control on the
// home page has to know whether it has anything to offer, and what.
//
// There are three answers, and which one holds depends on the browser:
//
//   - Chrome, Edge and Samsung Internet on Android let a page start the
//     installation. When the browser decides the site can be installed it
//     fires an event on the window, `beforeinstallprompt`. The page keeps
//     that event object, and calls its `prompt()` when the person presses
//     the page's own button. The browser then shows its install prompt.
//   - On an iPhone or iPad no page can start it, in Safari or in any other
//     browser. The person goes through the browser's Share menu. All a
//     page can do is say so.
//   - Everywhere else there is nothing to offer: a desktop, Firefox on
//     Android, and a page that is already running from the home screen.
//
// What is in the file, top to bottom:
//
//   - `InstallOffer`: those answers as a tagged union. It is a field of
//     the root's Model and a prop of the tuner, whose view draws the
//     control from it.
//   - `installOfferOf`: the rule itself, as a pure function from facts
//     about the device to one `InstallOffer`. No browser is touched, so
//     src/install.test.ts tries every case with plain values.
//   - THE HELD EVENT: where the browser's event is kept until it is
//     used. It is state outside the Model, on purpose, held by a service
//     the root component provides (`InstallPrompts`). Read the NOTE there.
//   - `detectInstallOffer`: an Effect that reads the facts from the
//     browser and applies the rule.
//   - `showInstallPrompt`: an Effect that calls `prompt()` on the held
//     event and waits for the person's answer.
//   - `installPromptOffers` and `installations`: the browser's two events,
//     each as a Stream for a Subscription to run.
//
// How Effect UI uses it. Nothing here is Effect UI's except the union.
// The root component in src/main.ts wraps the two Effects in Commands
// (`DetectInstallOffer` and `ShowInstallPrompt`), lists the two Streams as
// Subscriptions, holds the `InstallOffer` in its Model and hands it to the
// tuner as a prop. It also provides the service's Layer, with
// `Component.provide` (LAYER in src/main.ts). This file is to those what
// src/microphone.ts is to the tuner's `microphone` Subscription: the plain
// module that the Effect UI declarations call into.
//
// The sources for every statement about a browser are in the design,
// docs/superpowers/specs/2026-11-26-add-to-home-screen-design.md, under
// "What the sources say".

// From Effect: `Context` and `Layer` (a service and the recipe that builds
// it: Effect's dependency injection), `Effect` (described work),
// `MutableRef` (a box whose content can be replaced), `Option` (a value
// that may be absent), `Schema` (types that also exist at runtime), and
// `Queue` and `Stream` (a sequence of values over time, and the queue one
// is fed through: see `windowEvents` at the foot of the file).
import {
  Context,
  Effect,
  Layer,
  MutableRef,
  Option,
  Queue,
  Schema,
  Stream,
} from 'effect'
// From Effect UI: `UiSchema.TaggedEnum`, for the union below.
import { UiSchema } from 'effect/ui'

// WHAT CAN BE OFFERED

// What the "Add to Home Screen" control can do for this person, now.
//
// `UiSchema.TaggedEnum` is explained at `TunerState` in src/tuner.ts: one
// object, a key per variant, and back come a Schema for the union, a
// constructor for each variant and an exhaustive `match`.
//
//   Unavailable  nothing to offer, so no control. It is also what the first
//                Model says, for every visitor and for the build that
//                prerenders the page: the build has no browser to ask.
//   Promptable   the browser has offered its install prompt and the device
//                is a phone or tablet. Pressing the control shows the
//                prompt.
//   Prompting    the control was pressed and the browser's prompt is open,
//                waiting for the person's answer. A second press does
//                nothing.
//   Explainable  an iPhone or iPad, in a browser tab. Pressing the control
//                opens a note with the steps.
//
// It is a union and not booleans such as `canPrompt` and `isApple`, so that
// "can prompt, on an iPhone" cannot be written (EFFECT-UI.md, "Code style").
//
// Whether the iPhone's note is open is not here. The note is a Popover
// from Effect UI's kit, drawn by the tuner, and the tuner's Model says
// whether it is open (`isInstallNoteOpen` in src/tuner.ts).
export const InstallOffer = UiSchema.TaggedEnum({
  Unavailable: {},
  Promptable: {},
  Prompting: {},
  Explainable: {},
})
// The same name as a type, as everywhere in this project: the Schema above
// is the value, and this is the shape of one answer.
export type InstallOffer = typeof InstallOffer.Type

// How a showing of the browser's prompt ended.
//
// `Schema.Literals` is the Schema of "one of these strings", and the type
// below is the matching union of string literals. It is a Schema because it
// travels in a Message (`CompletedShowInstallPrompt` in src/main.ts), and
// every field of a Message is one. The strings are capitalised, like the
// tags of a union, which is this project's convention for literals.
//
//   Accepted     the person agreed, and the browser is installing the app
//   Dismissed    the person closed the prompt
//   Unavailable  there was no prompt to show: no event was held, or the
//                browser refused it
export const InstallOutcome = Schema.Literals([
  'Accepted',
  'Dismissed',
  'Unavailable',
])
export type InstallOutcome = typeof InstallOutcome.Type

// THE RULE

// Everything the rule needs to know, as plain values. A test builds one by
// hand, and `readInstallFacts` below builds one from the browser.
//
//   userAgent              what the browser calls itself
//   maxTouchPoints         how many fingers the screen can follow at once:
//                          0 on a device with no touch screen
//   isStandaloneDisplay    the page is in a window of its own, not a
//                          browser tab: it was opened from the home screen
//   isNavigatorStandalone  the same fact as Apple's browsers report it
//   isCoarsePointer        the main pointer is a finger, not a mouse
//   isPromptHeld           the browser has fired its install event, and
//                          this module is holding it
export type InstallFacts = Readonly<{
  userAgent: string
  maxTouchPoints: number
  isStandaloneDisplay: boolean
  isNavigatorStandalone: boolean
  isCoarsePointer: boolean
  isPromptHeld: boolean
}>

// The three Apple devices that name themselves. Every browser on them
// carries one of these words in its user agent, Chrome and Firefox
// included, because on iOS they are all built on Apple's engine.
const APPLE_TOUCH_DEVICE = /\b(?:iPhone|iPad|iPod)\b/

// What a Mac's browser says, and an iPad's when it asks for the desktop
// site, which is its default.
const MAC = 'Macintosh'

// Whether the device is an iPhone, an iPad or an iPod touch.
//
// NOTE: the second half is for the iPad that says it is a Mac. Since
// iPadOS 13 Safari asks for desktop sites, and to get them it sends a
// Mac's user agent, word for word. What it cannot hide is the touch
// screen: WebKit reports five touch points on iOS and iPadOS and none on a
// Mac, because no Mac has a touch screen (`Navigator::maxTouchPoints` in
// WebKit's source). So "a Mac with touch points" is an iPad.
// `navigator.standalone` would not do as the test: it exists on every
// Apple platform, a Mac included.
const isAppleTouchDevice = ({
  userAgent,
  maxTouchPoints,
}: InstallFacts): boolean =>
  APPLE_TOUCH_DEVICE.test(userAgent) ||
  (userAgent.includes(MAC) && maxTouchPoints > 1)

// The rule, in the order the questions are asked.
//
//   1. Already running from the home screen: nothing to offer. Either sign
//      is enough.
//   2. The browser has offered its prompt, and the main pointer is a
//      finger: the prompt can be shown. The pointer is asked because the
//      control is for phones and tablets. Chrome fires the same event on a
//      desktop, where it already shows an install icon of its own in the
//      address bar.
//   3. An iPhone or iPad: the steps can be told.
//   4. Anything else: nothing. That covers a desktop, Firefox on Android
//      (which never fires the event), and Chrome on Android before it has
//      fired it, which on a first visit takes half a minute.
//
// It never answers `Prompting`. That state is not a fact about the device:
// only a press of the control leads to it, in `update`.
//
// An `if` chain and not a `match`, because the facts are not a union: they
// are six independent values, and the order of the questions is the rule.
/** What the page may offer on a device with these facts. */
export const installOfferOf = (facts: InstallFacts): InstallOffer => {
  if (facts.isStandaloneDisplay || facts.isNavigatorStandalone) {
    return InstallOffer.Unavailable()
  } else if (facts.isPromptHeld && facts.isCoarsePointer) {
    return InstallOffer.Promptable()
  } else if (isAppleTouchDevice(facts)) {
    return InstallOffer.Explainable()
  } else {
    return InstallOffer.Unavailable()
  }
}

// THE HELD EVENT

// The browser's install event, as far as the app uses it. TypeScript's own
// list of browser types has no `BeforeInstallPromptEvent`, because the
// event is Chromium's and not a web standard, so the two members are
// declared here.
//
//   prompt()    shows the browser's install prompt. It may be called once.
//   userChoice  a Promise that resolves when the person has answered, with
//               an `outcome` of 'accepted' or 'dismissed'.
//
// `outcome` is typed as any string, and `prompt()` as resolving to
// anything, because both come from outside the app: the code below checks
// what it is given and does not trust the type.
export interface InstallPromptEvent extends Event {
  readonly prompt: () => Promise<unknown>
  readonly userChoice: Promise<Readonly<{ outcome: string }>>
}

// NOTE: this is state outside the Model, and it is deliberate.
//
// Why it cannot be in the Model. A Model is a Schema of plain data. Effect
// UI encodes it: the build writes each component's Model into the page as
// JSON, and the devtools show it. The install event is a live object made
// by the
// browser: it cannot be encoded, a copy of it is useless, and `prompt()`
// has to be called on the very object the browser handed over. So the
// object is kept outside, and the Model holds a plain fact about it: the
// `InstallOffer` says `Promptable` when there is an event to use.
//
// Where it is, then. In a service that the root component provides. A
// Layer given to a component with `Component.provide` is built when the
// component mounts and closed when it unmounts: one instance, shared by
// every Command and Subscription of the root that asks for it, and gone
// with the root. That is this event's lifetime exactly. The Subscription
// that hears the event writes to the service, and the two Commands read
// from it.
//
// It is not a variable at the top of this file, which would be the
// shortest way to write it. A module variable is shared by everything that
// imports the module, outlives any one run of the app, and is invisible in
// every signature. A service is asked for by name. The type of each Effect
// below says that it needs `InstallPrompts`, the compiler checks that
// whatever runs it was given one, and each mount of the app, and each
// test, gets its own (AGENTS.md, "Conventions").
//
// Who touches it. Three things, all of them outside `update` and the view,
// in the places where an Effect UI app is allowed side effects:
//   - the Stream `installPromptOffers` below, which the root runs as a
//     Subscription, puts each event in as it arrives (`hold`);
//   - `showInstallPrompt` below takes the event out and uses it (`take`);
//   - `detectInstallOffer` below asks whether one is there (`isHeld`).
//     That is a read of the outside world, like reading
//     `navigator.userAgent` beside it.
// `update` and the view cannot reach it: they are pure functions, not
// Effects, so they have no way to ask for a service. What they know is
// what a Message told them.
//
// Why it is not held the way the microphone's live object is, inside the
// Scope of one Subscription (src/microphone.ts). The microphone is
// something the app opens when the Model asks for it and closes when the
// Model stops, and the code that reads it is the code that opened it. This
// is the other way round. The app cannot open the event: the browser hands
// it over when it chooses, or never. It is not closed but spent, by one
// use. And the code that uses it is a Command, which runs apart from the
// Subscription that heard it. So the Subscription needs somewhere to put
// the event where a Command can find it, and that is the service.
//
// A failure needs nothing done here: an event that is never used holds
// nothing open.

// What the service can do. Three plain functions, all synchronous: the
// first is called from inside the browser's dispatch of the event, where
// there is no waiting.
//
//   hold    keeps an event, in place of any earlier one: the newest is the
//           one the browser will accept
//   take    hands over the held event, if there is one, and holds none
//           afterwards. Chrome accepts `prompt()` once per event, so an
//           event that has been asked for is spent whatever happens next
//   isHeld  whether an event is held now
export type InstallPromptStore = Readonly<{
  hold: (event: InstallPromptEvent) => void
  take: () => Option.Option<InstallPromptEvent>
  isHeld: () => boolean
}>

// The service's name, as Effect knows it. `Context.Service` makes a class
// that is used as a key: an Effect asks for the service with
// `yield* InstallPrompts`, and gets whatever store was provided under that
// key. The class has no body. It is a name and a type, not a place where
// anything is kept. The string is the key's name in error messages.
//
// The two type arguments are the class itself and the shape of the
// service. The double call, `Context.Service<...>()(...)`, is so that
// TypeScript can be told those two and still infer the rest.
/** The service that holds the browser's install event until it is used. */
export class InstallPrompts extends Context.Service<
  InstallPrompts,
  InstallPromptStore
>()('InstallPrompts') {}

// Builds one store: a box that starts empty, and the three functions that
// work on it.
//
// `MutableRef` is Effect's box for a value that is replaced from ordinary
// synchronous code. `make` creates one, `set` replaces its content, `get`
// reads it, and `getAndSet` does both at once, which is `take`: read the
// event and leave the box empty. The box holds an `Option`, so "no event"
// is a value and not `null`.
//
// The box belongs to the store this call returns, and to nothing else.
// Every call makes another.
const makeInstallPromptStore = (): InstallPromptStore => {
  const held = MutableRef.make<Option.Option<InstallPromptEvent>>(Option.none())

  return {
    hold: event => {
      MutableRef.set(held, Option.some(event))
    },
    take: () => MutableRef.getAndSet(held, Option.none()),
    isHeld: () => Option.isSome(MutableRef.get(held)),
  }
}

// The recipe for the service: a Layer. `Layer.sync(key, make)` says "to
// provide `InstallPrompts`, call `make`", and calls it once, when the
// Layer is built. The root component is given it with `Component.provide`
// (LAYER in src/main.ts), and the runtime builds it when the root mounts
// and provides the same store to the root's Commands and Subscriptions
// for as long as the root is mounted. A test provides it to the one Effect
// it runs, and so starts with an empty store every time.
/** Provides an empty `InstallPrompts` store. */
export const installPromptsLayer: Layer.Layer<InstallPrompts> = Layer.sync(
  InstallPrompts,
  makeInstallPromptStore,
)

// DETECTION

// The two media queries. `matchMedia(query).matches` is true when the
// query fits the device now.
//   pointer: coarse           the main pointer is not precise: a finger
//   display-mode: standalone  the page is in an app's window, which is how
//                             a home-screen tile opens it (the manifest
//                             asks for `standalone`)
const COARSE_POINTER = '(pointer: coarse)'
const STANDALONE_DISPLAY = '(display-mode: standalone)'

// Reads the facts from the browser, given the one fact that comes from the
// store. A plain function, called only from the Effect below: nothing may
// call it while the module is being loaded, because the build loads this
// module too, in Node, where there is no `navigator`.
//
// `'standalone' in navigator` is how the code asks about a property that
// TypeScript's types do not list, without a type assertion: after the
// check, the compiler knows the property is there.
const readInstallFacts = (isPromptHeld: boolean): InstallFacts => ({
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  isStandaloneDisplay: matchMedia(STANDALONE_DISPLAY).matches,
  isNavigatorStandalone:
    'standalone' in navigator && navigator.standalone === true,
  isCoarsePointer: matchMedia(COARSE_POINTER).matches,
  isPromptHeld,
})

// Looks at the device and says what can be offered on it, now.
//
// `Effect.gen(function* () { ... })` writes an Effect in the style of
// async/await, and `yield*` runs another Effect and gives back its result.
// `yield* InstallPrompts` asks for the store. Asking is itself an Effect,
// and it is what puts `InstallPrompts` in this Effect's type, third of the
// three: `Effect<what it gives, how it can fail, what it needs>`.
//
// `Effect.sync` wraps a synchronous function with a side effect. Here the
// "effect" is only a read, but it is a read of the outside world, and the
// answer differs from one device to the next, so it does not belong in
// `update`. Nothing is read until the runtime runs the Effect.
//
// `Effect.catchCause` recovers from anything that went wrong, a thrown
// error included. A browser old enough to lack `matchMedia` would throw
// here, and a Command's Effect must not fail (src/main.ts, COMMAND). The
// cautious answer is that there is nothing to offer.
/** What the page may offer on this device, read from the browser. */
export const detectInstallOffer: Effect.Effect<
  InstallOffer,
  never,
  InstallPrompts
> = Effect.gen(function* () {
  const prompts = yield* InstallPrompts

  return yield* Effect.sync(() =>
    installOfferOf(readInstallFacts(prompts.isHeld())),
  ).pipe(Effect.catchCause(() => Effect.succeed(InstallOffer.Unavailable())))
})

// THE PROMPT

// The browser's answer as the app's own word. Anything but 'accepted' is a
// dismissal: those are the only two answers Chrome documents, and an
// unknown third is safer read as a "no".
const outcomeOf = (outcome: string): InstallOutcome =>
  outcome === 'accepted' ? 'Accepted' : 'Dismissed'

// Shows the browser's install prompt and waits for the answer.
//
//   1. The held event is taken out of the store, which then holds none
//      (`take`). A second run of this Effect must not find a spent event.
//   2. With no event, there is nothing to show, and the answer is
//      `Unavailable`. The Model says `Promptable` only after an event was
//      held, so this is not expected. The branch keeps the Effect total.
//   3. `prompt()` is called, and then `userChoice` is awaited. `prompt()`
//      returns a Promise too, which in Chrome 76 and later resolves with
//      the same answer. `userChoice` is read because it has been there
//      since the event was introduced.
//
// `Effect.tryPromise` turns a function that returns a Promise into an
// Effect, and a rejection into a failure. `Effect.andThen` runs a second
// Effect after the first. `Effect.catchCause` then turns any failure, or
// anything thrown, into an ordinary answer: the Effect cannot fail, which
// is what a Command needs.
/** Shows the held install prompt, if there is one, and reports the answer. */
export const showInstallPrompt: Effect.Effect<
  InstallOutcome,
  never,
  InstallPrompts
> = Effect.gen(function* () {
  const prompts = yield* InstallPrompts

  return yield* Option.match(prompts.take(), {
    onNone: (): Effect.Effect<InstallOutcome> => Effect.succeed('Unavailable'),
    onSome: event =>
      Effect.tryPromise(() => event.prompt()).pipe(
        Effect.andThen(Effect.tryPromise(() => event.userChoice)),
        Effect.map(({ outcome }) => outcomeOf(outcome)),
        Effect.catchCause((): Effect.Effect<InstallOutcome> =>
          Effect.succeed('Unavailable'),
        ),
      ),
  })
})

// THE BROWSER'S TWO EVENTS, AS STREAMS

// A Subscription is a keyed Stream that the runtime runs while the
// component lists it, sending each element to `update` as a Message. Effect
// UI has a ready-made one for the window, `HtmlSubscription.onWindow`, but
// it knows a fixed set of events (focus, blur, scroll, resize) and hands a
// handler a plain payload, never the event. The install event has to be
// kept whole, so these two Streams are written by hand, as a Subscription's
// source: the root component (src/main.ts) lists them in `subscriptions`.

// The two events. Neither is in TypeScript's own list of window events.
type InstallEventName = 'beforeinstallprompt' | 'appinstalled'

// A Stream with one element for each time the window fires an event, after
// `onEvent` has been called with it.
//
// `Stream.callback` builds a Stream from an API that calls back. It hands
// the function a queue, and whatever is offered to the queue becomes an
// element of the Stream. The function returns an Effect that sets the
// source up, and it runs in the Stream's Scope.
//
// `Effect.acquireRelease` is what makes the listener safe: the first
// Effect adds it, and the second, which removes it, is registered with
// that Scope. The runtime closes a Subscription's Scope when the
// Subscription leaves the list or the component unmounts, so the listener
// never outlives the root.
//
// `onEvent` is called inside the browser's own dispatch of the event, which
// is the only moment `preventDefault()` on it has any effect. That is why
// the event is handled in the listener and not later, by whatever reads the
// Stream. `Queue.offerUnsafe` is the synchronous way to offer, for code
// that is not an Effect. The element is `undefined`: the Stream says that
// the event happened, and the event itself goes to `onEvent`.
const windowEvents = (
  type: InstallEventName,
  onEvent: (event: Event) => void,
): Stream.Stream<void> =>
  Stream.callback<void>(queue =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = (event: Event) => {
          onEvent(event)
          Queue.offerUnsafe(queue, undefined)
        }
        window.addEventListener(type, listener)
        return listener
      }),
      listener => Effect.sync(() => window.removeEventListener(type, listener)),
    ),
  )

// Whether an event is the install event, told by the two members it must
// have. `event is InstallPromptEvent` makes the function a type guard:
// after a `true`, the compiler knows the event's type, with no cast.
const isInstallPromptEvent = (event: Event): event is InstallPromptEvent =>
  'prompt' in event && 'userChoice' in event

// `Stream.unwrap` turns an Effect that gives a Stream into a Stream. The
// Effect here asks for the store first, so the listener can put the event
// in it, and that is what puts `InstallPrompts` in the Stream's type.
/**
 * One element each time the browser offers its install prompt. The event is
 * cancelled (so Chrome shows no banner of its own) and held in the service.
 */
export const installPromptOffers: Stream.Stream<void, never, InstallPrompts> =
  Stream.unwrap(
    Effect.gen(function* () {
      const prompts = yield* InstallPrompts
      return windowEvents('beforeinstallprompt', event => {
        event.preventDefault()
        if (isInstallPromptEvent(event)) {
          prompts.hold(event)
        }
      })
    }),
  )

/** One element when the browser reports that the app was installed. */
export const installations: Stream.Stream<void> = windowEvents(
  'appinstalled',
  () => {},
)
