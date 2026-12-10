# Effect UI Conventions

OK Tuner is an Effect UI app. Effect UI is a frontend framework built on Effect and shaped like the Elm architecture: a component is Schemas for its props, Model, Messages and events, with pure `init`, `update` and `view` functions, and every side effect is a Command, a Subscription or a mount that the runtime runs. It is the successor to Foldkit, which this app was written in until version 0.17.0.

This file belongs to the project. Nothing generates it and no upgrade replaces it, so keep it true when a convention changes. What is particular to OK Tuner (its pages, its tuner, its deploy) is in [`AGENTS.md`](./AGENTS.md).

## Where the truth is

Effect UI ships inside the `effect` package: `effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing`, `effect/ui/html/testing`. Its devtools are a separate package, `@effect/ui-devtools`.

Look things up before writing them. The framework is weeks old, it changes in patch releases, and what an agent remembers about it is likely to be thin or wrong. The installed package is the reference, in this order:

- `node_modules/effect/ai-docs/src/90_ui/`: the guides, written for agents. `index.md` lists the topics, each folder has an `index.md` (and the same text as `LLMS.md`) and runnable examples. Read `01_basics/` first, then the folder for the task (`02_composition`, `07_browser`, `08_routing`, `09_server`, `10_testing`, `11_kit`).
- `node_modules/effect/src/ui/`: the source. Each module opens with a long comment that is its documentation. Ground truth for a signature.
- The release notes on GitHub (`Effect-TS/effect`): what changed in a version. The package itself ships no changelog.
- `node_modules/@effect/ui-devtools/README.md`: the devtools.

A web page about Effect UI may describe another version. The package describes the one installed.

## It is experimental

Every module of Effect UI is marked `@stability experimental` (the guides' `index.md` says so, and so does each module's source). The package does not say what the word promises. What it has meant in practice is that a patch release changes behaviour: 4.2.1 did. OK Tuner runs on it on purpose, to learn it. Three things follow.

- `effect` and the `@effect/*` packages are pinned to exact versions in `package.json` and raised together.
- An upgrade of `effect`, even a patch, is a change to review, not a chore. Read the release notes' `effect/ui` entries, then run the type check, the tests, the lint and a build, and try the built site in a browser: the tuner with a microphone, the picker and the menus with the keyboard, a page opened directly and by a link, Back, and the site offline. The full list is in `AGENTS.md`, "Upgrading `effect`". `FINDINGS.md`, "Upgrading Effect UI", lists what each past upgrade changed.
- The second lint pass switches off the two rules that warn about unstable and experimental APIs (`.oxlintrc.effect.json`). They would flag nearly every line.

## Project conventions

- Stay inside Effect. Do not suggest a solution from outside it.
- A Model is a Schema. So are props, Messages and events. Plain TypeScript types are fine elsewhere.
- Declare every variant of a union together with `UiSchema.TaggedEnum({...})`, for Messages, events and domain unions alike (`TunerState`, `MicrophoneFailure`, `InstallOffer`), and put the type alias of the same name on the next line. Routes use `Route.union({...})`. Build a value through its union (`TunerMessage.ClickedPower()`, `TunerState.Off()`), never as an object literal with a cast.
- Name a component's Schemas `<Component>Props`, `<Component>Model`, `<Component>Message`, `<Component>Events`.
- Use full names: `Message`, not `Msg`.
- Push back on anything that breaks the architecture: data flows one way, a Message is a fact and not an instruction, the Model is the one source of truth, and side effects live in Commands, Subscriptions and mounts. If a request would mutate state, attach an imperative event handler or bind two ways, say so and propose the idiomatic form.

## Patterns

### Messages

A Message says what happened, verb first and in the past tense: `ClickedPower`, `UpdatedA4Input`. `Set*`, `Update*` and bare imperatives are out. The package's own guide is `01_basics/20_naming.ts`; the rules this app uses most:

- A Command's result is `Succeeded` / `Failed` plus the Command's name when it can fail, `Completed` plus its name when it cannot.
- A child's event, seen from the parent, is the event's verb then the parent's name for the child: the kit `Select`'s `Picked` and `RequestedOpen` are `PickedTuningSelect` and `RequestedOpenTuningSelect` in the tuner.
- There is no no-op Message. A Command, a mount or a callback with nothing to say returns `Component.noop`.
- An event that asks the parent for something is `Requested` plus the change (`RequestedInstallPrompt`).

### Update

`update` is a record with one handler per Message: `{ ClickedPower: ($, message) => ... }`. `$` carries `$.model` and `$.props`. A handler returns the Model unchanged (`$.model`), a changed one (`$.evolve({ field: value })`, where a value may also be a function of the old one), and may add Commands (`.run(SomeCommand.make(args))`) and events (`.emit(Events.Something())`). A handler shared by several Messages or states is cut with the definition's own `update` (`TunerDef.update('ClickedPower', $ => ...)` for one Message, `TunerDef.update($ => ...)` for any), as `startTuner` and `failWith` are in `src/tuner.ts`.

Where a state union decides the answer, match on it exhaustively with the union's own `match` (`TunerState.match($.model.tuner, {...})`), so that a new state is a compile error until it is handled. A single tag test is fine where only one state matters.

`update` is pure. It never reads a clock, a random number, storage or the DOM: a Command does, and reports back in a Message.

### Commands

Two kinds, and which one is decided by what the body needs.

- `Command.make(name, { args }, body)` for a body that needs nothing but the framework and cannot fail: the one timer, `WaitBeforeSlowStartHint`.
- `class X extends Command.Service<X>()(key, { args, success })` for a body that needs a service (storage, Sentry, the install prompt). Its `layer` is built with `toLayer` and provided at an entry module or by `Component.provide`. A test replaces the Layer and never the Command.

A Command is named for what its body does, in the imperative, not for what `update` does with the result. Its args hold values already in the Model or the Message. A Command with no `success` Schema is silent: it reports nothing, and `update` has no Message for it. A Command's body catches its own failures and turns them into a Message or into nothing, so that a side effect cannot crash the component.

### Subscriptions, and things that must be closed

`subscriptions: ({ model, props }) => [condition && Subscription.make(key, stream)]`. The runtime compares the list by key after every update. A key that leaves the list has its Stream stopped and its Scope closed.

That is how a live resource is held. The microphone is opened by a scoped Effect inside the Stream of the `microphone` Subscription, and that Subscription is in the list exactly while the Model is `Starting` or `Listening` (`wantsMicrophone` in `src/tuner.ts`). The runtime closes it when the tuner is switched off, when the tuner's page is left, and when the tuner fails. Do not open or close such a thing from a Command.

A Subscription's Stream cannot fail. A failure to open is an element of the Stream, a Message like any other.

### Components and children

The app is a tree. The root (`App`, `src/main.ts`) holds what belongs to the whole site: the route, the head, the install offer. The tuner is its child, drawn only on the tuner's page. Each has its own Model, held by the runtime. A parent never sees a child's Messages or Model: it passes props down and receives events (`onEmit`).

- The tuner's logic (`src/tuner.ts`) is `Component.define({...}).logic({...})`: Model, Messages, `update` and Subscriptions with no view and no host. `src/view.ts` gives it a view for the browser with `Html.component(TunerLogic).make({ view })`. Story tests run the logic as it is.
- The kit's components (`Select`, `Popover`) are controlled. The tuner's Model holds `isTuningOpen` and the kit asks for changes with events (`RequestedOpen`, `RequestedClose`, `Picked`).
- Every child is a failure boundary. A child that fails is replaced by its `fallback`, its Scope is closed, and the parent is told through `onFailure`.
- The tuner is defined with `restore: false`. Without it the Router would restore its Model on Back, and a restored `Listening` would open the microphone with no press.
- A service a component needs is provided with `Component.provide(layer)` on the component that owns its lifetime, or at the entry modules (`src/platform.ts`) when the browser and the build each supply their own.

### View

A view is a function of `h` and the Model: `view: (h, model) => h.div.class('...').children(...)`. Use the `h` that is passed in and hand it on to helper functions as their first parameter. Attributes are chained (`.attr('aria-label', ...)`, `.class(...)`, `.on('click', Message)`), children come last. `false`, `null` and `undefined` draw nothing, so a conditional child is `condition && h.p(...)`. A view returns one node.

Give a `.key(...)` to the items of a mapped list, from a stable identifier and never from the position, and to a child component that must start afresh (the tuner is keyed by its page's path).

The page's `<title>`, description, canonical link and social tags are the root's `head` function. The host keeps the document's head in step with it, and the build writes the same tags into each prerendered page.

To move focus, issue `HtmlCommand.focus(ref, ...)` from `update`: it waits until the render that draws the element is committed. A ref resolves only inside the component that issues the Command.

### Routing

`src/route.ts` declares the pages with `Route.union`. The root gets its first route as a prop (`Router.props(AppRoute)`) and later ones from `Router.subscription`. Links are plain `<a href>` elements whose address comes from a route (`AppRoute.HowTo.href()`): the browser Router follows the ones its routes parse and leaves the rest to the browser. There is no Message for a clicked link.

### Entry modules

`src/entry.ts` is the browser's: it hydrates the prerendered page (`HtmlHydrate.hydrate`), or mounts into an empty page (`BrowserHost.mount`), and provides the browser's Layers. `src/entry.server.ts` is the build's: it draws each page as HTML (`HtmlServerHttp.layerHttp`). Definitions never mount themselves, so tests and both entries import them freely.

### File organisation

Uppercase section headers (`// MODEL`, `// MESSAGE`, `// COMMAND`, `// UPDATE`, `// SUBSCRIPTION`, `// VIEW`) for wayfinding. Split a unit into its own file when it has both a distinct reason to change and a name you would give it unprompted. Commands sit with the `update` that issues them.

### Testing

Five kinds, each named in its file name and kept beside the code it drives.

- **Story** (`*.story.test.ts`, `effect/ui/testing`): drives `update` with no DOM. Send Messages, assert on the Model, on the Commands issued and on which Subscriptions are listed, and resolve each Command with a result. A Story fails if a Command is left unsettled.
- **`Story.explore`**: checks a rule over every order of a set of Messages and Command results to a given depth, and reports the shortest path that breaks it. Use it for a rule that must always hold ("the microphone is wanted only in `Starting` and `Listening`").
- **Scene** (`*.scene.test.ts`, `effect/ui/html/testing`): drives one component through its view with accessible locators (`HtmlLocator.role('button', { name })`). This is where names, roles, states and classes are protected.
- **Play** (`*.play.test.ts`): mounts the real component, children included, on a test host with a test clock, a memory Router and fake Layers. Use it for what crosses components or time: the microphone closing on leaving the page, the slow-start hint, navigation.
- **Hydration** (`ssr(...)` from `effect/ui/html/testing`, in `src/entry.server.test.ts`): renders a page as the build does and hydrates it as the browser does, and fails if the two drawings differ.
- **Mount** (`*.mount.test.ts`): mounts the app with the real browser host (`BrowserHost.mount`) in happy-dom. Use it only for what the test host cannot show: the kit's portals and focus inside a popup, the browser Router taking a click, the crash screen replacing the app, the focus arriving on a new page's heading. happy-dom is not a browser: where focus lands after Tab, and anything about layout, is checked in headless Chrome.

Read `node_modules/effect/ai-docs/src/90_ui/10_testing/` before writing one.

## Code style

- Encode state in a tagged union, not in booleans or nullable fields. Make impossible states unrepresentable.
- Use `Option` for absence in a Model and in domain values, not `null` or `undefined`. Prefix an Option-typed name with `maybe`. Handle it with `Option.match`.
- Use Effect's modules in `pipe` chains (`Array.map`, `String.startsWith`). A native method is fine when called directly on a named variable.
- `Array.isArrayEmpty` / `Array.isArrayNonEmpty`, not `.length === 0`. `Array<T>` or `ReadonlyArray<T>`, never `T[]`.
- No `for` loops and no `let` for iteration: `Array.map`, `Array.filterMap`, `Array.reduce`. `src/pitch.ts` is exempt for speed (`AGENTS.md`, "Conventions").
- No `switch`. A union's own `match`, or Effect's `Match`. Two places do not follow this yet: the crash-report log in `src/crash.ts` (two `switch` statements and a `for`, over the runtime's own log entries, which are not a union of ours) and `installControlView` in `src/view.ts`. Whether to bring them in line is an item in `docs/backlog.md`. Do not take them as a pattern.
- Always braces for control flow.
- Comments: this project is commented for teaching, which is the opposite of the usual rule. See `AGENTS.md`, "Conventions".

Nothing checks these by machine. Foldkit had a lint plugin for its conventions and Effect UI has none yet, so review is the check.

## Debugging

`vite dev` runs Effect UI's devtools (`vite.config.ts`). In the page, a button in the corner opens an inspector: every Message with the Model before and after it, the Commands it issued and how they ended, the tree of component instances, and a slider that repaints the page as it was at an earlier Message.

For an agent, the same log is served over MCP at `http://127.0.0.1:4774/mcp` while the dev server runs (`.mcp.json`, server `effect-ui-devtools`), with the app open in a browser on the same machine. Reach for it before adding a `console.log` whenever the question is about state or the order of Messages. It can also send a Message to the running app.

Treat those tools as privileged access: they return Models, Message payloads and Command arguments. Keep credentials and private data out of browser state.
