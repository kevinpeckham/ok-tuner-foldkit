# Moving a SvelteKit feature to Foldkit: a playbook

Written 2026-12-02, after OK Tuner. For whoever does the next one, person or agent.

**Read this first (updated 2026-12-09): Foldkit has a successor, and OK Tuner now runs on it.** Foldkit 0.x gets critical fixes only, and new work is meant for Effect UI, which ships inside the `effect` package. OK Tuner was ported to it as a spike on 2026-12-04. The decision that day was to wait. On 2026-12-09 Kevin reversed it, and the port was finished for production as version 0.18.0. The ideas in this playbook carry over. The API does not: where a section below names a Foldkit API, it describes the app as it was up to 0.17.0. "Foldkit became Effect UI", near the end, says what was tried, what finishing took, and what to choose today.

The file keeps its name, though it is now about two ports: SvelteKit to Foldkit, and Foldkit to Effect UI.

## What this rests on

One port, done once. The Stem Shovel tuner (a Svelte 5 component in a SvelteKit 3 app) became OK Tuner, a standalone Foldkit app, between 2026-11-24 and 2026-12-02: 33 pull requests, version 0.17.0, live at <https://www.oktuner.com/>.

So this is a record of what worked and what cost time, not a method proven on many projects. Where a statement was not tried, it says so. The detail behind every line is in [`FINDINGS.md`](../FINDINGS.md), under the heading given in quotation marks.

The numbers, so the cost is not a surprise:

|            | Stem Shovel's tuner                                                              | OK Tuner                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Source     | 617 lines: one component of 412, pitch detection, tunings, preferences, the page | about 10,300 lines under `src` without tests, commented for teaching                                                       |
| Tests      | the pitch tests, and the app's browser tests                                     | 1,072 tests in about 13,300 lines                                                                                          |
| What it is | one page of a larger app                                                         | a whole site: four pages, a 404 page, a crash screen, error reports, analytics, a privacy page, installable, works offline |
| Script     | part of the app's bundle                                                         | 512 kB, 166 kB as gzip, measured 2026-11-26: Effect 31%, Foldkit 30%, Sentry 18%, Foldkit UI 9%, the app 8%                |

Most of the growth is not the tuner. It is everything a page gets for free inside a larger app and a standalone site has to bring itself, plus the comments, plus states the original did not name (see "The translation"). How much each accounts for was not measured.

## First, decide which of three things you are doing

|                                                   | Do this when                                                                                                                                                                                                   | Cost                                                                                                                                                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Leave it in SvelteKit**                         | The feature is mostly forms, lists and data from the server. SvelteKit's remote functions, load functions and server rendering are doing the work, and Foldkit would replace them with nothing better.         | None.                                                                                                                                                                                                                              |
| **Embed a Foldkit element in the SvelteKit page** | The feature is a self-contained machine that runs in the browser: it has states, timing, and something live to hold open (a microphone, an audio graph, a socket). The page around it should stay SvelteKit's. | A second way of writing code in one repository. See "Embedding, not moving", below. Tried as a spike in two rounds (2026-12-02): it works, at a price, and the better form is the second round's, "Svelte draws, Foldkit decides". |
| **Move it to a standalone Foldkit app**           | The feature can stand as a product of its own, or the point is to learn Foldkit on something real.                                                                                                             | Everything in this playbook.                                                                                                                                                                                                       |

OK Tuner was the third kind, chosen on purpose for learning. For Stem Shovel's other tools the second is the likelier answer.

## Phase 0: read the source feature before designing anything

Open the Svelte component and sort every piece of it into one of these. This is the step that decides the Model, and it is cheap.

1. **State a person can see** (`$state`). Each one becomes a field of the Model, or more often a case of a tagged union. The tuner had `running`, `starting`, `error`, `manuallyTurnedOff`: four flags that could contradict each other. They became one field with the cases `Booting`, `Off`, `Starting`, `Listening`, `Failed`.
2. **Values worked out from state** (`$derived`). These become pure functions that the view calls. They are not stored.
3. **Live browser objects** (a `MediaStream`, an `AudioContext`, a timer id, a socket). These never go in the Model, which is a Schema. Each is a managed resource, a subscription, or a service in `resources`.
4. **Things that happen over time** (`setInterval`, an event listener, `onMount`). Each is a Subscription, or a Command if it happens once.
5. **Things saved on the device** (`localStorage`). Read by a Command after start-up, written by a Command.
6. **Props and callbacks** (`$props`, `onrunning`). These are the feature's edges. In a standalone app they disappear. In an embedded element they become Flags and Ports.
7. **The surroundings**: navigation, footer, copy from a CMS, sign-in. List them and decide for each: rebuild, replace with something smaller, or drop.

Then list every way the feature can fail and what the person sees for each. The original usually has one `error` string. The port will want to tell them apart: refused, missing, busy, lost while running, unexpected ("A missing, busy or lost microphone is not a fault").

## Phase 1: a short design, approved, before code

Every change in OK Tuner started with a design in `docs/superpowers/specs/`, and the first one ([`2026-11-24-tuner-design.md`](./superpowers/specs/2026-11-24-tuner-design.md)) is the template: intent, goals, non-goals, anti-goals, constraints, the approaches considered and which was picked.

What earned its place in that document:

- **Non-goals with the words "deliberately later, not forgotten".** Sentry, Varlock, prerendering and the original's hover-to-start were all named there. None was lost and none crept in early. They moved to [`docs/backlog.md`](./backlog.md).
- **Anti-goals.** "Tuner logic that lives outside Foldkit" ruled out the fastest port, wrapping the old engine in a custom element, before anyone was tempted.
- **Two or three real approaches for the one hard part.** For the tuner it was how the microphone and the readings are wired. The pick (a managed resource plus a subscription) was the one that made the behaviour pure.

## The translation

| In Svelte                                                | In Foldkit                                                                | In OK Tuner                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------- |
| `$state` flags that go together                          | one field holding a tagged union                                          | `TunerState` in `src/main.ts`            |
| `$derived`                                               | a pure function called by the view and by `update`                        | `intonationOf` in `src/intonation.ts`    |
| an event handler that changes state                      | a Message, handled in `update`                                            | `ClickedPower`                           |
| `await` inside a handler                                 | a Command returned from `update`, whose result comes back as a Message    | `LoadPreferences`                        |
| a resource opened in a handler and closed in `onDestroy` | a managed resource that exists while the Model says so                    | the microphone, `src/microphone.ts`      |
| `setInterval`, `addEventListener`                        | a Subscription                                                            | the 50 ms reading                        |
| `onMount` reading the browser                            | a Command returned by `init`                                              | the saved preferences                    |
| `localStorage` helpers                                   | Commands, with the storage layer provided to them                         | `src/preferences.ts`                     |
| a child component with its own state                     | a Submodel, or a `@foldkit/ui` component                                  | the tuning Listbox, the settings Popover |
| `try`/`catch` with a string                              | a typed failure in the Effect's error channel, turned into a Message      | `MicrophoneFailure`                      |
| a `+page.svelte` per route                               | a route in `src/route.ts` and a view under `src/page/`                    | four pages                               |
| `+error.svelte`                                          | a crash view, and a not-found route                                       | `src/crash.ts`, `src/page/notFound.ts`   |
| `<svelte:head>`                                          | the `Document` the view returns, and `renderDocument`                     | `src/view.ts`, `src/entry.server.ts`     |
| server rendering by default                              | build-time prerendering, experimental in Foldkit                          | `src/entry.server.ts`                    |
| `hooks.client.ts` for Sentry                             | Sentry started before any other module, plus the runtime's `crash.report` | `src/entry.ts`, `src/sentry.ts`          |

Three habits from Svelte that do not carry over:

- **Reading the browser while drawing.** `init` and `view` must be pure, and with prerendering they run in Node. Anything from `window`, `document` or `localStorage` arrives by a Command ("What prerendering asks of the code").
- **Keeping a live object in a module variable.** Foldkit's lint refuses a module-level `let`. A shared live object goes in `resources` ("A shared live object goes in `resources`, and its type goes everywhere").
- **Fixing a state bug by adding a flag.** Add a case to the union, or a Message, and let the compiler list every place that must now answer.

## The order that worked

Each step shipped by itself, with its tests, before the next began.

1. **Scaffold** with `create-foldkit-app`, keep its tooling, read `FOLDKIT.md`. Vendor the Foldkit source under `repos/foldkit` for reference: its examples answered more questions than its documentation.
2. **Port the pure logic first, with its tests.** `pitch.ts` came across nearly unchanged, tests included. This is the part with no framework in it, and it proves the two apps compute the same thing. Then add a test that runs every real input through it: one such test found a string the detector could not hear ("The tuner could not hear a five-string bass's low B").
3. **Model, Messages, `update`,** tested with Story tests: no browser, no microphone.
4. **The managed resource and the subscription.** Start from the Foldkit example nearest in shape. For the tuner it was `websocket-chat`.
5. **The view,** copying the original's markup and classes, tested with Scene tests.
6. **Preferences.** Decide here what happens to a saved value that no longer fits ("A saved Model that no longer fits the Schema is dropped").
7. **Deploy** to a preview, then production, before adding anything else. Small problems with the host are easier to see on a small app.
8. **Error reporting,** then **secrets** (Varlock), each as its own change.
9. **Routing and the other pages,** then **prerendering,** which changes the signature of `init` and what `view` may do. Do routing first: it is the smaller change.
10. **Going public:** the Content Security Policy, robots and the sitemap, the link-preview picture, analytics, the privacy page.
11. **The crash screen.** Late, because it needs the look to have settled, but before calling the app finished.
12. **Screen readers and the keyboard,** as a pass of its own with its own checks.
13. **Polish that only use shows:** what the controls do while the tuner is off, layout at 320 pixels, install, offline.

If the feature will be embedded and not standalone, steps 7 to 10 and most of 11 and 13 belong to the host app and are skipped.

## What cost time

One line each. The heading in quotation marks is the entry in `FINDINGS.md`.

**Foldkit and Effect**

- A crash releases nothing: a managed resource stays open, so the app must close it in `crash.report`. "A crash releases nothing, so the app closes the microphone itself".
- After a crash a plain link does nothing. Every link on the crash view needs `target="_top"`. "A plain link does nothing after a crash".
- Foldkit catches crashes itself, so Sentry's global handlers never fire. "Foldkit catches crashes itself, so Sentry's own handlers never see them".
- Sentry must start before any other module is evaluated. "Sentry must start before any other module is evaluated".
- Blocked site storage throws while the layer is built, outside the typed error channel. "Blocked site storage throws while the storage layer is built".
- `update`'s return type must name a managed resource's service even when no Command uses it.
- `@foldkit/ui`: an open Listbox or Popover is moved to a portal at the start of `<body>`, which affects stacking, Tab order and landmarks. Read every entry in "Foldkit and Effect" that names a Listbox or a Popover before using one.
- Prerendering is experimental. After every Foldkit upgrade, build and click through before anything else.
- Foldkit's own Reload button on its default crash view is refused by a strict Content Security Policy.

**Tests**

- `Command.resolveAll` passes when a listed Command was never returned. Assert on the Commands too.
- A test can pass because the thing it guards never runs in a test. "A test can pass because the thing it guards never runs in a test".
- A Scene cannot follow a link or finish a choice made with Enter. Those are checked in a real browser.
- A new test for code that did not change is run once against a broken copy, to see it fail. "A test for code that did not change is run once against a broken copy".

**The build and the host**

- Three things rename the script on every deploy, so every deploy is a full download for a returning visitor, and a new service worker. "Three things rename the script on a deploy that did not change it".
- `w-screen` is wider than the window where scrollbars take room. "A page as wide as the screen is wider than the window".
- Tailwind reads comments and documents as markup unless its scan is limited to `src`.
- Sentry answers 200 to a report it then drops, and a new domain reports nothing until it is listed in two places.
- Vercel: previews are behind sign-in, an address ending in `.map` is refused, the 404 page must be named `404.html`, and each analytics product is two switches.
- Varlock resolves the environment the moment its plugin is imported, so a build with no token fails, on purpose.

## How it was checked

Five layers. Each catches what the one before cannot.

1. **Unit tests** for pure modules: pitch, tunings, intonation, routes, the service worker's rules.
2. **Story tests** for `update`: a Model, a Message, the next Model and its Commands.
3. **Scene tests** for the view: roles, names and classes, with clicks and keys.
4. **The real app in happy-dom,** and the server entry rendered with a build id of its own.
5. **Headless Chrome against a build served with the host's headers,** by scripts kept outside the repository. This is where the Content Security Policy, focus, contrast, layout at 320 pixels, the cache, the service worker and a real (fake) microphone are seen. After a merge the same scripts run against the live site.

And one thing no layer covers: **a person with the real device.** Screen readers, a phone's home screen and aeroplane mode were each built unseen, listed in `FINDINGS.md` under "What is still unheard" and "What is still untried on a real phone", and reported as untried until someone tried them. Do the same. Never report a browser check as a device check.

## What to set up, in order

- **Hosting:** a Vercel project deployed from GitHub, `main` to production, previews for pull requests. Decide the one address that is indexed and mark every other host `noindex`.
- **A dev address** that is a secure origin, if the feature needs the microphone, the camera or a service worker.
- **Error reporting:** a Sentry project, errors only. A list of hosts that may report, in the code and in Sentry's Allowed Domains. A rule for what is not a fault.
- **Secrets:** Varlock with one 1Password environment. Only the two bootstrap values in `.env.local` and on the host.
- **Headers:** a Content Security Policy from the first public day, tried against a local build served with those headers. A year's caching for hashed files only.
- **A privacy page** that says what leaves the browser and what is saved in it, changed in the same commit as anything that alters either.
- **The four documents:** `AGENTS.md` for rules, `FINDINGS.md` for what was learned and why, `docs/backlog.md` for what is deliberately later, and a design per change.

## Habits that paid for themselves

- **One change, one design, one pull request, one version number.** A visitor-visible change raises the version, and the footer shows it. A phone test can then say which build it saw.
- **Write the finding in the change that met it.** The log is 1,500 lines and was read before nearly every later change.
- **Measure, do not judge.** Contrast, heights, what moves when a line appears: each was a number from headless Chrome, before and after.
- **Build the way out before the thing.** The retiring service worker was built and tried before the real one shipped.
- **Review by hand before merging,** even after a clean run. A page that scrolled sideways and a service worker that could silently stop installing were both found that way, with every test passing.
- **Say what is untried.** Every report separated "seen in headless Chrome" from "seen on a device".

## Embedding, not moving

Foldkit can run inside a page it does not own: the installed package (`foldkit` 0.170.0) has an API for it, and Foldkit's own example is `repos/foldkit/examples/embedding`. On 2026-12-02 it was tried once: OK Tuner's pedal was cut down to an element and embedded in a scratch branch of Stem Shovel, beside the Svelte tuner. "What the spike found" has the results. It was a spike, in headless Chrome only, and none of it is shipped.

### How it works

- `Runtime.makeElement` makes an app scoped to one container. It never touches the document's `<head>` and has no routing: the address bar stays the host's.
- `Runtime.embed` starts it and returns a handle. The host talks to the app only through that handle:
  - **Flags** go in once at the start.
  - **Ports** carry values afterwards: `handle.ports.<name>.send(value)` in, `handle.ports.<name>.subscribe(listener)` out. Each Port has a Schema, and a value that does not fit is refused and logged.
  - `handle.dispose()` stops the runtime, releases every subscription and managed resource, and leaves the container empty.

The Foldkit side, after the example:

```ts
export const ports = {
  inbound: { sourceChanged: Port.inbound(Schema.String) },
  outbound: { runningChanged: Port.outbound(Schema.Boolean) },
}

export const makeTunerElement = (container: HTMLElement, flags: Flags) =>
  Runtime.makeElement({
    Model,
    Flags,
    flags: Effect.succeed(flags),
    init,
    update,
    view,
    subscriptions,
    managedResources,
    ports,
    container,
    crash: { report: reportCrash },
  })
```

`crash.report` is where the element hands a crash to the host's Sentry, with the Model and the Message that broke it. An element's crash view returns `Html` for its own container, not a whole document.

The Svelte side is a thin component. The shape that worked in the spike:

```svelte
<script lang="ts">
	import { onMount } from 'svelte'

	let { onrunning, oncrash } = $props()
	let container: HTMLElement

	onMount(() => {
		let destroyed = false
		let teardown = () => {}

		// Imported here, not at the top: see "the server" below.
		void import('./element').then(({ embedTuner }) => {
			if (destroyed) return
			const handle = embedTuner(container, {}, oncrash)
			const stop = handle.ports.runningChanged.subscribe(onrunning)
			teardown = () => {
				stop()
				handle.dispose()
			}
		})

		return () => {
			destroyed = true
			teardown()
		}
	})
</script>

<!-- The wrapper is Svelte's and holds the element's room. -->
<div style="min-height: 399px">
	<div bind:this={container} id="foldkit-tuner"></div>
</div>
```

Three things in it were learned the hard way:

- **The container sits inside a wrapper that Svelte owns.** Foldkit replaces the container element with the view's own root, and puts it back, empty, on `dispose`.
- **The container has an `id`.** Under a dev server Foldkit draws nothing into a container without one, and says so only in the console.
- **The element is imported inside `onMount`.** A plain import at the top works, but puts Effect into the route's server code: 219 kB against 5 kB, for a component the server only ever draws as an empty box.

The original's props map onto it, with one exception: `onrunning` is an outbound Port and `autostart` a Flag, but `source` is a live audio node, which cannot cross a Port. That one needs a design.

### What it would give

- **States that cannot contradict each other,** for features whose bugs are of that kind: an audio tool that reads as off while the microphone is open.
- **Behaviour tested with no browser.** Every Message and every Command is a value a test can assert on.
- **Resources tied to the Model.** A managed resource exists exactly while the Model says so, and `dispose` releases it when the page leaves.
- **Crash reports with the Model and the Message that broke it,** and Foldkit's devtools: the history of Messages, replayed.
- **A typed edge.** The host cannot reach into the element. What crosses is a Flag or a Port, each with a Schema.

Stem Shovel would not gain new telemetry by it: it already has Sentry. It would gain better evidence in a report, and fewer states to report about. The spike saw each of these hold.

### What it would cost

- **Two ways of writing code in one repository,** with two sets of rules, two test styles and two lint configurations. This is the real cost, and it is paid by every later change and every agent.
- **Bytes on the routes that use it.** Measured in the spike: about 398 kB more script on the route, 112 kB as Brotli. None of it was already paid: before the spike, Effect was in one client chunk of 262, the song page's.
- **No server rendering for the element.** `Runtime.hydrate` takes a whole application, not an element, so an embedded element is drawn in the browser after the page loads. The container must hold its room, to the pixel, or the page jumps.
- **One version of Effect for both.** Foldkit 0.170.0 asks for `effect` `~4.1.0`. Stem Shovel was on 4.0.6. In the spike the move to 4.1.0 changed nothing: the same 6,412 tests passed and the type check was the same, before and after.

### What the spike found

Done on 2026-12-02 in a worktree of Stem Shovel, on a local branch that was never pushed. A check script of 54 checks passed against the dev server and against a production build, with and without Foldkit's Vite plugin. On a second run of it against the dev server one check missed: Foldkit warned in the console that opening the settings menu had taken 9.1 ms to draw against its budget of 8. That check only asks for a quiet console, and the machine was busy, but it is the one number here that is about speed. Headless Chrome only: no phone, no Safari.

**It works.** The pedal ran inside Stem Shovel's layout, read a 110 Hz tone as A2 exactly as the Svelte tuner beside it did, and talked to the page through Ports in both directions. About three quarters of `main.ts` and `view.ts` came across untouched, and six modules (pitch, intonation, tunings, preferences, microphone, the icon) were copied byte for byte.

| Question                                    | Answer                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Does it build under SvelteKit and Vite+?    | Yes, with no Foldkit plugin at all, in development and in a production build.                                                                                                                                                                                                                                                                          |
| Should Foldkit's Vite plugin be added?      | Not as it is. It runs, but it turns every hot update in the whole app into a full page reload, and it rewrites the host's own modules (470 of them grew, and all client chunks together by 206 kB). Without it the element loses its devtools and loses its Model on a hot update.                                                                     |
| Does UnoCSS make the classes?               | Not by default: it does not read `.ts` files, and 36 of 132 classes were missing. One line, `// @unocss-include` at the top of the view file, fixes it, class strings written one to a line included. Three theme colours and one custom utility had to be added. Computed styles then matched OK Tuner's, element by element, at 1280 and 390 pixels. |
| Do open lists and menus sit right?          | In a page, yes: above the content and anchored to their buttons. Two limits, below.                                                                                                                                                                                                                                                                    |
| What does it weigh?                         | 398 kB more script on a first visit, 127 kB as gzip, 112 kB as Brotli: Effect 184 kB, Foldkit 141 kB, Foldkit UI 37 kB, the tuner itself 20 kB. For scale, Sentry is about 400 kB of the same page.                                                                                                                                                    |
| Does leaving the page close the microphone? | Yes, every way tried: a link, the Back button, the host removing the component, and a hot update. A fresh embed worked on each return.                                                                                                                                                                                                                 |
| Does a crash stay inside the element?       | Yes. The element showed its own crash view in its own box, and the rest of the page kept working: the Svelte tuner, the menus and the links. The host's Sentry would have been sent one event carrying the Model and a tag for the feature (captured, not sent).                                                                                       |

**What it turned up that nobody had asked:**

- **Inside a native popover, an open list is painted behind the popover.** Foldkit allows for a `<dialog>` ancestor and not for `popover`. Stem Shovel's floating panels, which hold the tuner on the recorder and looper pages, would likely cover it the same way (read from the CSS, not run). `anchor: { portal: false }` is the probable way out, and was not tried.
- **Two of the same element on one page collide.** The ids of the list and the menu are fixed strings, so the second pedal's list opened under the first one's button. An element that may appear twice needs an id prefix, passed as a Flag.
- **`dispose` and a crash do not tell the host.** No last value goes out on a Port, so the host's own "is it running" stayed true. The host resets its state itself.
- **A crash still does not close the microphone by itself.** The element's `crash.report` did it, as OK Tuner's does.
- **The element's height is the element's to know.** The wrapper reserved the pedal's minimum height, 380 pixels, the pedal was 399, and the page moved by 19.
- **The Foldkit code is in another style.** Stem Shovel's format check, its dead-code audit and its test setup each flagged it on the first run. No lint rule of substance did, and it type-checked unchanged.

**Not answered:** what the devtools show for an embedded element; whether a plugin limited to the Foldkit folder would keep the gains without the harm; what the server function weighs on Vercel and how a cold start changes; and anything on a real device.

**Where it is.** The branch `spike/foldkit-tuner-embed` in Stem Shovel's repository on the VM, local only. The scripts and screenshots were session scratch.

### The second round: Svelte draws, Foldkit decides

The first round embedded an element that Foldkit drew. The second, the same day, asked a different question: could the page's HTML stay SvelteKit's, with Foldkit holding only the state and the decisions? It can, and it is the form to prefer.

**The shape.** One Foldkit program, here called the machine: a Model, Messages, `update`, a managed resource for the audio input, a Subscription for the readings. It has no view. It runs as an element whose `view` is empty, in a `<div>` that is never put in the document. Two things cross its edge:

- **Out:** a snapshot of the Model, on one outbound Port. A Subscription whose dependency is the snapshot sends it whenever it changes, so there is no Command and no extra Message per change.
- **In:** what the person did, as one tagged union on one inbound Port (`PressedPower`, `ChoseTuning` and so on).

The Svelte component is the original's template, nearly untouched, reading the snapshot where it used to read its own `$state`. SvelteKit renders it on the server in its off state, from a small pure function that a test holds to the machine's `init`.

**Foldkit cannot adopt HTML that Svelte rendered.** That was the literal question, and the answer from Foldkit's source is no: `Runtime.hydrate` takes only a whole application, drawn by Foldkit's own server renderer and stamped with its build id, and it answers a mismatch by freezing the page. So the two do not share the DOM. Svelte owns all of it, and Foldkit owns none.

**What was seen,** against the original tuner on Stem Shovel's own dev server:

- **The same page.** Zero differences in elements, classes, ARIA attributes and 37 computed styles, off, listening and with the list open, at 1280 and 390 pixels. The same behaviour on all 32 items compared: hover start, the saved tuning and its storage key, the reading for the same tone, the error sentences.
- **The same props.** `autostart`, `onrunning`, `startOnHover`, `source`, and the exported `start()` and `stop()`: it was swapped in at all five places the tuner is used by changing one import.
- **Neither of the first round's limits.** The list and the menu are Stem Shovel's own controls, so nothing is moved to a portal and no id is fixed: two tuners on a page, a tuner in a floating panel and a tuner in a native popover all worked.
- **No Foldkit plugin needed,** in development or in a build, because there is no Foldkit view.
- **Lighter than the drawn element:** 317 kB more script on the page (93 kB as Brotli), against 392 kB (111 kB). Foldkit UI and its positioning library are gone. Foldkit's own renderer is still in the bundle, unused: a machine with no view cannot shed it in 0.170.0.
- **A little slower to wake.** The button is in the server's HTML, but a press takes effect only once the machine's script has arrived: about 100 ms later than the original, measured on a local build. A press before that is kept and replayed.
- **Twenty readings a second** through the snapshot cost about 14% more script time than the original while listening.

**A live object goes in through a closure.** The tuner's `source` is an audio node. It cannot cross a Port, and a managed resource may not ask for a service, so the `resources` Layer would not do either. The machine's managed resources are built by a function that is handed the host's getter when the machine starts.

**The glue is written once.** The spike split it from the tuner:

- `defineMachine` (the Foldkit half) takes a machine's Schemas, its `init` and `update`, and two functions, `toSnapshot` and `fromHostEvent`, and returns a function that starts it.
- `createMachine` (the Svelte half, a `.svelte.ts` module) loads that in the browser only, holds the snapshot as reactive state, and gives the component `snapshot`, `status` and a typed `send`. It also does what every such component would otherwise copy: the import in `onMount`, the case of being destroyed while still loading, the queue of early events, `dispose`, the reset after a crash, and the report to the host's Sentry.

A second, tiny machine (a counter) on the same bridge needed three lines in its component that were not about counting, and added 1 kB to a page that already had the tuner. That is the argument for the pattern in one number: the framework is paid for once.

**Where the code sat,** under Stem Shovel's own rules, with nothing loosened: the bridge and the machines in `src/lib/machines/`, the component in `src/lib/components/`. Stem Shovel's formatter reformatted the Foldkit files and nothing broke. Its lint passed. Its dead-code audit wanted the machines' unused exports dealt with. Fifteen tests ran under its own runner with no setup: Story tests of the machine in Node, tests of the bridge with a stub machine, and component tests of the tuner with a stub machine. Foldkit's own lint rules can be run over that one folder, and found two real mistakes when they were.

**Foldkit's Vite plugin, settled.** Not needed for a machine with no view. For development only, a 22-line wrapper that limits it to the machines' folder keeps Svelte's hot reload, rewrites no module of the host, and brings Foldkit's devtools (the list of Messages and the Model, seen) and a Model that survives an edit. Never the plugin as shipped.

**Three traps for whoever does it for real:**

- **The container needs an `id`, in a build too.** Without one Foldkit logs a line and runs nothing, and reports it by neither a throw nor the crash hook, so the bridge cannot tell.
- **A press that arrives early must be kept.** The server draws a button the machine is not yet behind.
- **After parity there is little left to share with OK Tuner.** The machine is Stem Shovel's behaviour on Stem Shovel's own modules. What is reusable across the two is the bridge, not the tuner.

**Still unknown:** a real device, Safari and iOS; the keyboard; what the server function weighs on Vercel; and the devtools with several machines on one page (they showed one).

### The pilot, built for real

Kevin approved a pilot the same day, and its first phase was built in Stem Shovel on a branch: the tuner alone, behind a gate. It is the spike's second round written as real code under that project's own rules, and it changed some of the spike's numbers and found more.

- **It was written from the host's tuner, not ported from OK Tuner.** Parity meant Stem Shovel's behaviour on Stem Shovel's own modules. What came across from OK Tuner was the shape: a managed resource for the input, a Subscription for the readings, a tagged union for the state.
- **The bridge grew three things the spike lacked:** full types with no cast, an error thrown for a container with no id, and a choice of when the machine's script loads: when the browser is idle, or only on the first event. On a page where the tool is one thing among several, the second means a visitor who never touches it downloads nothing.
- **Measured on production builds:** 103 kB more gzip on the tuner's own page. 0.4 kB more on the home page until the tuner is first pressed, then the same 103 kB. A press as early as the button exists took effect 20 ms later than the original's on the tuner's page and 129 ms later on the home page. Layout shift unchanged.
- **Writing the tests found two defects in the original.** A `stop()` during the microphone prompt was ignored, and the microphone then opened. An emptied reference-pitch field made every string read 0.00 Hz and saved `null`. Each became a Story test and a fix. That is the pattern doing what it is for.
- **Two costs nobody had predicted.** A page that already used Effect now shares a chunk with the machine and pays about 8 kB gzip for it. And the machine is built into the server's output too, though the server never runs it, because a dynamic import is still a module of the build.
- **In development, Foldkit waits half a second for its Vite plugin** before every start and warns when none answers. A few lines in the host's Vite configuration answer for it.

The whole of it, with the rules a host needs, is in Stem Shovel's own `docs/machines.md` and its design of 2026-12-02. It has not been on a real device.

### What a spike leaves undone

The spike's own list, kept for the next project. For the pilot above, most of it is done.

The second round answered most of the first list. What is left before anything ships:

- A design, approved, as for any change: which feature, which form, and what the bytes buy.
- The bridge finished as real code: its loose types inside `defineMachine` tightened, and the silent "no id" failure caught.
- The machine's full tests, and Foldkit's lint wired into the host's own lint command for that folder.
- The parity items that were read and not run, the keyboard, and a real phone.
- For an element that Foldkit draws, where one is still wanted: an id prefix per instance, a plan for lists inside a popover, and the scoped plugin.

### Which features would be worth it

The ones that are machines, not forms: the tuner, the metronome, the drum machine, the looper, the practice amp, the idea recorder, the multitrack recorder, the piano and the chord player. Each has states, a clock and an audio graph, runs in the browser, and can be told what it needs through a handful of Flags and Ports.

Not worth it: anything built on remote functions, forms and the database (projects, songs, sessions, settings, sign-in, admin). SvelteKit is the right tool there, and an embedded element would only be asking the host for everything it needs.

A fair rule: embed when the feature's hard bugs are about **state and time in the browser**. Leave it when they are about **data and the server**.

And one about weight. The 112 kB is paid once per visit for the framework and Effect, and each further element adds only its own code: the tuner's was 20 kB. One embedded tool is expensive. Several, on pages a person moves between, share the cost. On a page that must load fast for a first-time visitor, it may be the reason to say no.

## Foldkit became Effect UI

Two days after this playbook was written, its framework changed under it.

**What happened.** Foldkit's author joined the Effect team (announced 2026-11-19). Since 2026-11-30 Foldkit's own site says not to start new projects on Foldkit 0.x, which gets critical fixes until an upgrade guide exists. Its successor, Effect UI, shipped inside the `effect` package in version 4.2.0 on 2026-12-02: `effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing`. Every module was marked unstable, and since 4.2.1 is marked experimental. There is no upgrade guide and no codemod. Foldkit asks for `effect ~4.1.0`, so the two cannot be installed together: an app on Foldkit holds its Effect at 4.1.

Its documentation is in the package, written for agents: `node_modules/effect/ai-docs/src/90_ui/`. Read that, not a web page: the site still said "not on npm" two days after it was.

### OK Tuner was ported to it, as a spike

On 2026-12-04, on a local branch, `spike/effect-ui`, which five days later became the start of the real port (next section but one). What follows in this section is the spike as it stood that day. Where the finished port differs, "From spike to production" says so. The whole site: the tuner, four pages, prerendering with hydration, the crash handling, the service worker's build step unchanged. 768 tests, type check and lint passing. In headless Chrome it read the test tone and closed the microphone on Off and on leaving the page. Nothing was deployed.

|                                     | Foldkit (`main`)    | Effect UI (spike)                               |
| ----------------------------------- | ------------------- | ----------------------------------------------- |
| Source, without comments            | 3,734 lines         | 3,503 lines                                     |
| Script                              | 529 kB, 169 kB gzip | 533 kB, 184 kB gzip                             |
| The framework's share of the script | 216 kB              | 258 kB, of which the component kit 80 kB        |
| First visit to the home page        | 184 kB              | 200 kB                                          |
| Until On / Off responds             | 164 and 209 ms      | 142 and 175 ms                                  |
| Tests                               | 1,072               | 768 ported, about 300 not                       |
| Pages at 1280 and 390 px            |                     | 11 of 12 screenshot pairs identical to the byte |

**The ideas are the same and the shapes are not.** A Model as a Schema, Messages, a pure `update`, Commands, Subscriptions, routes, Story and Scene tests: all there. But a view is written `h.div.class(...).children(...)`, not `h.div([...], [...])`. `update` is one handler per Message. A Command that needs a service is a class with a Layer. A child component has its own Model and tells its parent through events, where Foldkit had submodels and messages to fold. Of the lines in the 19 files that touch the framework, 58% changed. The authors call the migration "an upgrade, not a rewrite". For this app it was a translation: nothing had to be redesigned, and every file that imports the framework was rewritten in shape, tests included. The pure modules and their tests did not change at all.

**What got better:**

- **A live resource needs no special construct.** The microphone is a scoped Effect inside a Subscription that is listed exactly while the Model wants it. The runtime closes it when the Subscription leaves, when the component unmounts and when it fails. About 150 lines of code and tests about closing the microphone went.
- **A crash stays where it happened.** Each child is a failure boundary: a failed tuner is replaced by its own panel and the page round it keeps working. And a crash releases what the component held, which Foldkit's did not.
- **The tests are stronger.** `Story.explore` checks a rule across every order of Messages (three rules, 264 states, 50 ms, and a false rule came back with the shortest path to break it). A Play mounts the real thing on a test clock. Every Command must be settled, so a test can no longer pass because a Command was never issued.
- **Several entries of this project's `FINDINGS.md` stopped being true,** in the good direction: the root element survives, Tab order in a popup is the browser's own, `update`'s type no longer has to name a service.

**What got worse, or is missing:**

- **No Listbox.** The kit's `Select` is a combobox to a screen reader, with focus on the option and not the list. For a control that was tuned by reading the accessibility tree, that is a change to test with a real screen reader before shipping.
- **No lint plugin.** Nothing checks the conventions by machine.
- **No hook for an unhandled failure.** A report can be sent from a child's `onFailure`, with the error and not the Model and Message that Foldkit handed over.
- **The router rewrites the address:** a trailing slash and the query string are dropped, campaign parameters with them.
- **The router restores a component's Model on Back.** For the tuner that reopened the microphone with no press, until the component said `restore: false`. A test holds it.
- **A Layer that fails to build fails its component.** Blocked site storage showed the crash panel until the store was given a fallback in memory.
- **About 9% more script, compressed,** nearly all of it the kit's `Select` and `Popover`.

**The decision, 2026-12-04: wait.** Nothing in OK Tuner needs what only Effect UI has, Foldkit 0.x still gets critical fixes, and the framework was two days old. The branch is the head start. Port when one of these is true: an upgrade guide exists; the kit has a Listbox, or a person with a screen reader accepts the combobox; there is a public hook for unhandled failures.

**Reversed, 2026-12-09.** Kevin: "This app is meant to test new technologies anyway, and FoldKit is permanently retired, so Effect UI is where we're heading. So let's bring it to production and learn from it." None of the three conditions had been met. The recommendation to wait had treated OK Tuner as a product to be left undisturbed. Its owner treats it as the place where a new thing is tried first, and for such an app waiting learns nothing. Both readings are sound. Which one applies is the owner's to say, and it is worth asking before recommending.

### From spike to production

The spike took an agent about an hour and eight commits. Finishing it took a day, 2026-12-09: twenty-three more commits and three merges, from workstreams run side by side (tests; accessibility and the keyboard; what is sent, stored and served; then the comments and the documents). The port is version 0.18.0.

**A spike proves that the app can be written on the framework. Production asks what everyone else sees:** a visitor with a keyboard, a screen reader, a crawler, Sentry, the browser's storage, a phone that is offline. Every difference that mattered was found there, and none by the spike's own tests.

**What the spike left undone, and what closing it took:**

- **About 300 tests.** The spike's suite had 768 tests against `main`'s 1,072, and nobody knew which 300 were missing. Closing it meant a table with a row for every test on `main`: 293 were written again, 742 were already protected by a test the port had (most of them the tests of the pure modules, which did not change), and 37 test something that no longer exists. The suite is 1,123 tests. The table found two real faults in the port: a note left open with nothing to close it, because its control belongs to one component and the reason for closing it to another, and a Tab key that no longer did what it did. The first was a bug. The second was a difference to decide.
- **Every browser check.** The spike had seen a tone read and the microphone close. The app had its browser scripts from its Foldkit days: the screen-reader walk, layout at each width, the picker and the menu while off, Add to Home Screen, the offline worker, a forced crash. A few more were written: the keyboard on each page, the picker's keys, addresses, hydration, what is stored. Each was run on `main` and on the port, and every difference was either fixed or written down with a judgement. That is the method to copy: **the old build is the specification, and the scripts are how it is read.** A script that needed changing to pass on the port said at its top what was changed and why.
- **What those checks found,** none of which a test would have shown:
  - The picker's name was read twice, because a combobox is named from outside and a button from inside.
  - A nameless group stood round each open popup, in Chrome's accessibility tree.
  - A failed tuner left the page with two first-level headings, and the keyboard's focus on an element that had gone.
  - An address with a trailing slash lost its query string, campaign parameters included.
  - A crash report arrived with no Model and no Message.
  - The Router kept scroll positions in session storage, and a copy of the Model in the history entry. The Privacy page promises to say what is saved, and said nothing of either.
- **An upgrade in the middle.** `effect` went from 4.2.0 to 4.2.1 between the spike and the finish, a patch release, and changed four things the app could feel: how one malformed address is read, which keys the picker takes, when a popup closes, and which lint rule fires. Two of the four were found only by the keyboard walk.
- **Three decisions that a spike can skip and a release cannot.** Whether the framework may save scroll positions, with a sentence on the Privacy page to say so (yes). Whether a Tab key that behaves differently is a bug or the new behaviour (the new behaviour). Whether the site says what it is built with (yes: "Built with Effect UI").
- **A read by someone who did not write it.** With 1,123 tests passing and every browser check green, a fresh reader was given the core source and asked for defects the tests would not catch. It found three, and each was then made to fail in a test before it was fixed:
  - A page change could leave the focus on a heading the renderer had reused, so a screen reader said nothing. The checks had asked where the focus was, and not whether it had arrived.
  - A start that waited for ever on the audio context kept the microphone open after the page was left, because the first half of `acquireRelease` cannot be interrupted.
  - A crash report could name a child's Message in place of the failed component's own.
    Two of the three are properties of the new framework that no amount of porting the old tests would have shown. Have the read done before the pull request is called ready.
- **The devtools.** Installed in the spike and never run. Run for real, they turned out to want the same one service as the crash reporter, and the two had to be combined.
- **The comments and the documents.** The source is commented for teaching and every comment about the framework was about Foldkit. `FOLDKIT.md` gave way to `EFFECT-UI.md`, the vendored copy of Foldkit's source went, and `FINDINGS.md` has a line under each of the 84 entries that the port touched, saying whether it still holds, and 20 new entries.

**What changed in the spike's own lists.** Of "what got worse, or is missing", above:

- **No Listbox:** still none. The picker is a combobox, its name is fixed, and nobody has heard it with a screen reader. That is the first thing to do after release.
- **No lint plugin:** still none.
- **No hook for an unhandled failure:** still none, and no longer needed. The runtime writes what it does to a log service, and a log of our own makes the whole report from it, Model and Message included.
- **The router rewrites the address:** it does. The app now makes the same rewrite first and keeps the query string, so the router finds nothing to drop.
- **The router restores a component's Model on Back:** switched off for the whole app, with the tuner's own switch kept as a second lock.
- **A Layer that fails to build fails its component:** unchanged, and handled where the Layer is made.
- **The script:** 553 kB and 193 kB gzipped, against `main`'s 530 kB and 170 kB. On the wire a first visit is 13% more.

And one of "what got better" changed on 4.2.1: Tab in a popup is still the browser's own, and the kit now closes a popup that focus has left.

|                             | Spike, 2026-12-04      | 0.18.0, 2026-12-09                             |
| --------------------------- | ---------------------- | ---------------------------------------------- |
| `effect`                    | 4.2.0                  | 4.2.1                                          |
| Tests                       | 768                    | 1,127, with every test on `main` accounted for |
| Script                      | 533 kB, 184 kB gzip    | 553 kB, 193 kB gzip                            |
| Browser checks run          | a tone, the microphone | every script run on `main`, on both builds     |
| axe-core, twelve screens    | not run                | no finding (`main`: one, on two screens)       |
| Crash report                | the error, rebuilt     | the error, the Model and the Message           |
| Saved in the browser, known | not looked at          | looked at, and on the Privacy page             |
| Heard with a screen reader  | no                     | no                                             |

The detail is in `FINDINGS.md`, under "Effect UI".

### What to choose for the next port

Corrected on 2026-12-09, after the port was finished.

- **A new standalone app:** Effect UI, knowing it is experimental. Pin `effect` to an exact version, and treat every upgrade, a patch included, as a change to walk through in a browser. Starting on Foldkit 0.x now means a port later, and Foldkit's authors say so themselves.
- **An existing Foldkit app that is somebody's product, with nothing pressing:** the advice of 2026-12-04 stands. Stay, and port when the guide exists or when the app needs an `effect` newer than 4.1.
- **An existing Foldkit app that exists to learn from:** port now. That is what OK Tuner did. Ask the owner which kind of app it is before recommending either.
- **What a port costs, now that one is finished.** The translation was an hour for an agent with the package's own documents. The finish was a day of several agents' work, and it is not optional: it is where every fault a visitor would have met was found. One thing is still owed that no agent can do, an hour of a person with a screen reader. The earlier figure here, "an hour, plus the tests it did not carry over", was the spike's and was too low by most of the work.
- **The order that worked for the finish:** account for every test of the old app; run every browser check on both builds and list each difference; look at what the new framework stores and sends that nobody asked it to; walk the keyboard at a person's pace; then the comments and the documents.
- **A feature embedded in another framework's page** (the pattern under "Embedding, not moving"): Effect UI, by the measurements in the next section, once it has settled enough to trust. Keep the bridge: it is what made the change cheap.

Everything above it in this playbook still applies to either framework: how to read the Svelte source, the tagged union for state, the order of work, how it was checked, the habits. Where it names a Foldkit API, look up the Effect UI one in `ai-docs/src/90_ui/`: the mapping the spike made had 32 rows and none was "cannot be done".

### The embedded form on Effect UI: lighter, and simpler

The pilot under "Embedding, not moving" put a Foldkit program with no view behind a Svelte component, through a bridge of two files. On 2026-12-05 that bridge and the tuner's machine were rewritten on Effect UI in a scratch branch of Stem Shovel, never pushed, to see what a host app gains or loses.

**The bridge did its job.** Nine files changed: the dependencies, the Vite configuration, the bridge's Foldkit half, the machine, its input, and their tests. Everything above the bridge was left byte for byte as it was: the Svelte half, the tuner's component, their tests, every call site. All 6,549 of the host's tests passed, and the page was identical to the Foldkit one in DOM, classes, ARIA and computed styles. That is what the two-file bridge was for, and it held on the first change of framework it met.

**How a program with no view runs on Effect UI.** It is written with `Component.define(...).logic(...)`, which imports no host, and mounted with `Renderer.mount` on a host object that draws nothing. Effect UI publishes that host interface so that others can implement one. No DOM node is involved, so Foldkit's "container must have an id" trap is gone.

|                                       | On Foldkit                     | On Effect UI                          |
| ------------------------------------- | ------------------------------ | ------------------------------------- |
| The machine's script, gzip            | 105.4 kB                       | 72.4 kB                               |
| The framework's share of the bundle   | Foldkit 27%, renderer included | `effect/ui` 17%: no HTML host, no kit |
| A press as early as the button exists | 363 ms                         | 313 ms                                |
| Script time over 5 s of listening     | 611 ms                         | 541 ms                                |
| The bridge's Foldkit half, lines      | 147                            | 170                                   |
| The machine, lines                    | 375                            | 347                                   |

Foldkit could not leave its renderer out of a program that draws nothing. Effect UI can, because the host is separate from the core, and that is most of the saving.

**What the bridge now does by hand,** each of which Foldkit gave:

- **Checking what comes in.** A Foldkit Port decoded every value against its Schema. `root.send` trusts its caller, so the bridge decodes each event itself and refuses, with a warning, one it cannot read.
- **Knowing the state changed.** There is no "subscribe to the Model" on a mounted program. The bridge uses the host's `commit` hook, which runs once after each batch of updates, reads the Model and sends a snapshot if it differs. That hook is an ordinary, documented part of the host interface, not a development tool.
- **The Model and Message of a crash.** Effect UI hands a failure its cause and nothing else. The bridge wraps `update` to remember the Model and Message it was given, so the report to Sentry is as full as before.

**What it no longer has to do:** close the microphone after a crash. The runtime closes whatever the failed program held.

**What is lost:** Foldkit's lint rules for the machines, with nothing in their place. A Model kept across a hot edit, and the devtools, which attach to Effect UI's own browser host and not to a custom one.

**And the app's Effect is free to move.** Foldkit asks for `effect ~4.1.0`. With it gone, the host's server code went to 4.2.0 and nothing outside the machines needed a change.

**The recommendation made from it: move at the gate, not before.** The form is better on every number measured. It rests on three things in a framework that was three days old and is marked unstable throughout: the host interface, `mount`'s fallback, and when `commit` runs. A change to any of them is the bridge's to absorb again, in one file. Not seen: a real phone.

## The checklist

- [ ] Decided: leave, embed or move. Written down with the reason.
- [ ] Source component read and sorted: state, derived values, live objects, things over time, things saved, edges, surroundings.
- [ ] Every way it fails listed, with what the person sees.
- [ ] Design approved: goals, non-goals, anti-goals, the approach for the hard part.
- [ ] Pure logic ported with its tests, and the two apps agree on the same inputs.
- [ ] One tagged union for the feature's state. No pair of flags that can disagree.
- [ ] Every live object is a managed resource, a subscription or a service. None in the Model, none in a module.
- [ ] `init` and `view` read nothing from the browser.
- [ ] Story tests for `update`, Scene tests for the view, and a browser check for what neither can see.
- [ ] A crash closes what the app holds open, and the crash view's links work.
- [ ] Error reports name what is and is not a fault, and a test report was seen to arrive.
- [ ] Looked at 320 pixels wide, with the keyboard alone, and in Chrome's accessibility tree.
- [ ] What a person must check on a real device is listed, and reported as untried until tried.
- [ ] `AGENTS.md`, `FINDINGS.md` and the backlog exist and were kept up in every change.

For a move from Foldkit to Effect UI, add ("From spike to production", above):

- [ ] Every test of the old app accounted for: written again, already covered, or about something that no longer exists.
- [ ] Every browser check run on the old build and on the new, and each difference fixed or written down with a judgement.
- [ ] What the browser holds looked at on the new build: session storage, local storage, the history entry's state, cookies. The Privacy page still true.
- [ ] `effect` pinned to an exact version, and what an upgrade must be walked through written down.
- [ ] What nobody has heard with a screen reader listed, for a person to try.
