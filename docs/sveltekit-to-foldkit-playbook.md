# Moving a SvelteKit feature to Foldkit: a playbook

Written 2026-12-02, after OK Tuner. For whoever does the next one, person or agent.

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

|                                                   | Do this when                                                                                                                                                                                                   | Cost                                                                                                     |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Leave it in SvelteKit**                         | The feature is mostly forms, lists and data from the server. SvelteKit's remote functions, load functions and server rendering are doing the work, and Foldkit would replace them with nothing better.         | None.                                                                                                    |
| **Embed a Foldkit element in the SvelteKit page** | The feature is a self-contained machine that runs in the browser: it has states, timing, and something live to hold open (a microphone, an audio graph, a socket). The page around it should stay SvelteKit's. | A second way of writing code in one repository. See "Embedding, not moving", below. Not yet tried by us. |
| **Move it to a standalone Foldkit app**           | The feature can stand as a product of its own, or the point is to learn Foldkit on something real.                                                                                                             | Everything in this playbook.                                                                             |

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

Foldkit can run inside a page it does not own. This was read from the installed package (`foldkit` 0.170.0) and from Foldkit's own example, `repos/foldkit/examples/embedding`. **We have not run it inside SvelteKit.** Everything under "What to find out" is a question, not a result.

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

The Svelte side would be a thin component. A sketch, untried:

```svelte
<script lang="ts">
	import { onMount } from 'svelte'
	import { Runtime } from 'foldkit'
	import { makeTunerElement } from '$lib/tuner/element'

	let { source, onrunning } = $props()
	let container: HTMLElement

	onMount(() => {
		const handle = Runtime.embed(makeTunerElement(container, { a4: 440 }))
		const stop = handle.ports.runningChanged.subscribe(onrunning)
		handle.ports.sourceChanged.send(source)

		return () => {
			stop()
			handle.dispose()
		}
	})
</script>

<div bind:this={container} style="min-height: 400px"></div>
```

The original's props map straight onto it: `source` is an inbound Port, `onrunning` an outbound one, `autostart` a Flag.

### What it would give

- **States that cannot contradict each other,** for features whose bugs are of that kind: an audio tool that reads as off while the microphone is open.
- **Behaviour tested with no browser.** Every Message and every Command is a value a test can assert on.
- **Resources tied to the Model.** A managed resource exists exactly while the Model says so, and `dispose` releases it when the page leaves.
- **Crash reports with the Model and the Message that broke it,** and Foldkit's devtools: the history of Messages, replayed.
- **A typed edge.** The host cannot reach into the element. What crosses is a Flag or a Port, each with a Schema.

Stem Shovel would not gain new telemetry by it: it already has Sentry. It would gain better evidence in a report, and fewer states to report about.

### What it would cost

- **Two ways of writing code in one repository,** with two sets of rules, two test styles and two lint configurations. This is the real cost, and it is paid by every later change and every agent.
- **Bytes on the routes that use it.** Effect and Foldkit were about 300 kB of OK Tuner's script before compression. Stem Shovel imports Effect in three of its state modules, so part of that may already be paid: not measured.
- **No server rendering for the element.** `Runtime.hydrate` takes a whole application, not an element, so an embedded element is drawn in the browser after the page loads. The container must hold its room, or the page jumps.
- **One version of Effect for both.** Foldkit 0.170.0 asks for `effect` `~4.1.0`. Stem Shovel is on 4.0.6 and would move to 4.1 first.

### What to find out, with a spike

1. Does `@foldkit/vite-plugin` sit beside SvelteKit's plugin under Vite+? Is it needed at all for an embedded element, or only for hot reload and the devtools?
2. Does UnoCSS pick up class names from the Foldkit source files, the multi-line class strings included?
3. `@foldkit/ui` moves open lists and menus to a portal at the start of `<body>`. Does that sit correctly over Stem Shovel's layout and its own popovers?
4. What does one route's script weigh before and after?
5. Does a client-side navigation away always reach `dispose`, and is the microphone closed when it does?
6. Does a crash inside the element leave the rest of the page working, and does the report reach the host's Sentry with the Model attached?

A day's work would answer all six: embed OK Tuner's tuner in a scratch branch of Stem Shovel at `/tuner`, beside the Svelte one, and measure.

### Which features would be worth it

The ones that are machines, not forms: the tuner, the metronome, the drum machine, the looper, the practice amp, the idea recorder, the multitrack recorder, the piano and the chord player. Each has states, a clock and an audio graph, runs in the browser, and can be told what it needs through a handful of Flags and Ports.

Not worth it: anything built on remote functions, forms and the database (projects, songs, sessions, settings, sign-in, admin). SvelteKit is the right tool there, and an embedded element would only be asking the host for everything it needs.

A fair rule: embed when the feature's hard bugs are about **state and time in the browser**. Leave it when they are about **data and the server**.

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
