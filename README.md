# OK Tuner

A chromatic instrument tuner that runs in the browser, built with [Effect UI](https://ui.effect.website), the frontend framework inside [Effect](https://effect.website). It listens to the microphone, shows the nearest note and how many cents sharp or flat it is, and lights the nearest string of the chosen tuning. To a screen reader it says the note and whether it is flat, in tune or sharp. Nothing is recorded.

It is a port of the tuner in Stem Shovel, written to learn Foldkit and moved to Effect UI, Foldkit's successor, in version 0.18.0 to learn that. Live at <https://www.oktuner.com/>.

Effect UI is experimental: every module of it is marked so, and a patch release can change behaviour. This app runs on it on purpose, as a place to try it. [`EFFECT-UI.md`](./EFFECT-UI.md) has the conventions and what an upgrade involves.

## How it is built

The app is two components. The root holds what belongs to the whole site, and the tuner is its child, drawn only on the tuner's page.

- `src/main.ts`: the root component, `App`. Its Model is the page being shown, what can be offered for "Add to Home Screen", and whether the tuner has failed. It draws the header, the page and the footer, declares each page's title and head tags, and listens for the Router and for the browser's two install events.
- `src/tuner.ts`: the tuner's logic, with no view: its Model, its Messages, `update`, its Commands, and the one Subscription that opens the microphone, reads it every 50 ms and closes it.
- `src/view.ts`: the tuner's face, which gives that logic a view for the browser, and each page's title and description. The tuning picker and the two popups are Effect UI's own `Select` and `Popover`.
- `src/route.ts`: the pages as routes: the tuner at `/`, "How to Use the Tuner" at `/how-to`, "Built with" at `/built-with`, "Privacy" at `/privacy`, and a not-found page. `src/pages.ts` lists the paths the build writes.
- `src/page/`: the other pages. `src/header.ts` is the brand at the top and `src/footer.ts` the footer. `src/layout.ts` holds the classes of the frame they are all drawn in.
- `src/entry.ts`: the browser's entry. It takes over the HTML the build wrote, and provides what only a browser has: the Router, storage, the microphone, and the log that reports crashes. `src/entry.server.ts` is the build's entry, which draws each page as HTML. `src/platform.ts` holds the services each of the two provides. `index.html` is the template every page is poured into.
- `src/pitch.ts`: pitch detection (McLeod's method) and note naming. Pure.
- `src/tuning.ts`, `src/preferences.ts`: the tunings (guitar, bass, ukulele, mandolin and banjo, and Chromatic for anything else), and the tuning and A4 saved in `localStorage`.
- `src/intonation.ts`: the one rule for flat, in tune and sharp, and what the tuner says aloud to a screen reader: the note and its state, once they have held steady for a third of a second.
- `src/microphone.ts`: opening the microphone as a resource with a Scope, so that whatever closes the Scope closes the microphone, and reading one measurement.
- `src/install.ts`: what the "Add to Home Screen" control can offer on this device, the rule that decides it, and the service that keeps the browser's install event until it is used.
- `src/crash.ts`: what is shown when something fails, and how a failure is reported. A failed tuner is replaced by a panel that says the tuner has stopped and offers a link that loads the page again, while the rest of the site goes on working. A failure of the whole app shows the same panel on a screen of its own. The report is made from the runtime's own log, with the app's state at the moment of the failure.
- `src/sentry.ts`: everything that touches the Sentry SDK. `src/instrument.ts` starts it before the rest of the app loads.
- `src/analytics.ts`: counting page views and measuring page speed on the live site. Everything that touches `@vercel/analytics` and `@vercel/speed-insights`.
- `src/offline.ts` and `src/worker/`: working without a connection. A service worker keeps the site's own pages and files on the device. `src/worker/` is that worker, a small second program with no Effect in it: what is kept (`kept.ts`), what to do with a request (`decide.ts`), the work itself (`work.ts`), and the two files that wire it to the browser (`sw.ts`, and `retire.ts`, which removes it again). `scripts/offline.ts` is the build step that writes it to `/sw.js`.
- `src/site.ts`: the version and the addresses the footer and the Built With page link to.

The designs and the implementation plans are in `docs/superpowers/`. They are the record of what was decided at the time, most of it while the app was on Foldkit, and are not brought up to date. Gotchas, and the reasons behind the less obvious choices, are in [`FINDINGS.md`](./FINDINGS.md), which also says why the app moved to Effect UI and what that took. Planned work is in [`docs/backlog.md`](./docs/backlog.md). What the first port taught, from SvelteKit to Foldkit, and what the second added, is in [`docs/sveltekit-to-foldkit-playbook.md`](./docs/sveltekit-to-foldkit-playbook.md).

## Reading the code

The source is commented for someone learning Effect UI: each file opens with what it is and where it sits, and each declaration says what it does. A good order:

1. `src/entry.ts`: how the app is mounted in the browser, and what is provided to it there. Then `src/entry.server.ts`: how the same app is drawn into HTML files by the build.
2. `src/tuner.ts`: a component's logic: the Model, the Messages, `update`, Commands and a Subscription that holds a live resource. Most of the architecture is here.
3. `src/view.ts`: how the Model becomes the page, how the page sends Messages, and how the kit's components are placed and styled.
4. `src/main.ts`, with `src/route.ts`: the root component. Routing, the document's head, a child component with its events and its failure, and a service provided to a component.
5. `src/page/`: the pages, which are plain functions of the view builder.
6. The tests, in four kinds. `src/tuner.story.test.ts` drives `update` alone, and ends with a check of three rules over every order of events. `src/tuner.scene.test.ts` and `src/app.scene.test.ts` drive one component through its view. `src/tuner.play.test.ts` and `src/app.play.test.ts` run the real tree on a test clock: a page left, the microphone opened and closed. `src/tuner.mount.test.ts` mounts the tuner in a document, for where the keyboard's focus goes. The header of each says what that kind can and cannot see.
7. `src/microphone.ts`, `src/pitch.ts`, `src/intonation.ts`, `src/tuning.ts`, `src/preferences.ts`, `src/install.ts`, `src/sentry.ts`: the parts the components call into. `src/intonation.ts` is short, and shows a piece of state that had to go in the Model: what a screen reader was last told. `src/install.ts` shows the opposite, a live browser object that cannot go in the Model, kept in a service the root component provides.
8. `src/crash.ts`: what happens when a component fails, what still works on a page after that, and how a report is made from the runtime's log. `src/crash.mount.test.ts` shows it with an app that really fails, and `src/crash.report.test.ts` shows what the report holds.
9. `src/offline.ts`, then `src/worker/` in the order its first file gives: a service worker, which is not an Effect UI app, written the way this one is: a pure function that decides, and plain functions that are handed the browser's objects so that they can be tested without a browser.
10. `vite.config.ts`, `index.html`, `scripts/pages.ts`, `scripts/offline.ts`, `.env.schema`: the build.

Effect UI's own guides come with the package: `node_modules/effect/ai-docs/src/90_ui/`, starting at `index.md`. [`EFFECT-UI.md`](./EFFECT-UI.md) is this project's summary of the architecture and its conventions, and [`AGENTS.md`](./AGENTS.md) holds the rules particular to OK Tuner.

## Commands

```bash
bun install
bun run dev        # http://localhost:5173, with Effect UI's devtools in the page
bun run test
bun run typecheck
bun run lint
bun run format
bun run build      # writes dist/client: the site, with its service worker
bun run preview    # serves dist/client; open /how-to/ with the trailing slash
bun run og:image   # retakes public/og-image.png (needs 1Password access)
bun run icons      # redraws the home-screen icons from public/favicon.svg (needs Chrome)
```

The microphone needs a secure origin: `localhost` or HTTPS.

`bun run test` runs 1,123 tests in Vitest, none of which needs a browser or a secret. `bun run lint` is oxlint, then Effect's own rules, with a warning from those counted as a failure. What only a real browser can show (layout, where the keyboard's focus lands, a real microphone, the service worker, the security policy) is checked in headless Chrome with scripts kept outside the repository: `FINDINGS.md`, "Checking the real page in headless Chrome, with and without a microphone".

Vite's preview does not answer as the live site does: it gives an empty 404 at `/how-to`, where Vercel serves the page, so a reload on any page but the tuner's fails there.

While the dev server runs, Effect UI's devtools show every Message and the Model before and after it, in the page and to an agent over MCP (`.mcp.json`). They are not in a build.

## Environment

`.env.schema` declares the environment, loaded with [Varlock](https://varlock.dev). The tuner itself reads no environment variable. There are two secrets: `SENTRY_AUTH_TOKEN`, used only when a Vercel build uploads source maps, and `BROWSERLESS_API_KEY`, used only by `bun run og:image`. They live in a 1Password environment; `.env.local` (git-ignored) holds the two values that reach it, `OP_TOKEN` and `OP_ENV_ID`.

Without 1Password access, leave Varlock out:

```bash
SKIP_VARLOCK=1 bun run dev
SKIP_VARLOCK=1 bun run build
```

Tests, lint and typecheck need neither.

## Privacy

Three things leave the browser, and the site's Privacy page (`src/page/privacy.ts`, at `/privacy`) tells visitors about each: error reports, page-view counts, and page-speed measurements. The microphone's sound never does. The page also says what is saved on the device: the chosen tuning and reference pitch, the site's own pages and files, kept so that it opens without a connection, and how far down each page was scrolled, which the tab forgets when it is closed.

## Visitor counts

The live site counts page views with [Vercel Web Analytics](https://vercel.com/docs/analytics) (`src/analytics.ts`). The script is served from the site's own address, sets no cookie, and is loaded on the production hostnames only: not on previews, the dev server or `localhost`. Web Analytics also has to be switched on for the project in Vercel.

## Page speed

The live site measures how fast its pages load and respond with [Vercel Speed Insights](https://vercel.com/docs/speed-insights) (`src/analytics.ts`), on the same hostnames as the visit counts and by the same rule. Its script is served from the site's own address too and sets no cookie. The app tells it which page each address is, so that a page's measurements are listed under that page. Speed Insights has to be switched on for the project in Vercel as well, which Kevin did on 2026-11-29.

## Error reporting

Errors go to [Sentry](https://sentry.io), and nothing else goes there:

- A component that fails, and any uncaught error. Effect UI has no hook for a failure, so the report is made from the runtime's log (`reportingLog` in `src/crash.ts`): the error, the app's state, and the Message that led to it. The visitor is shown a panel (`src/crash.ts`) that says nothing about the report: it cannot know whether one was sent.
- A microphone that fails to open for a reason the app does not know. The tuner's `update` issues a `ReportProblem` Command for it. A refused permission, an unsupported browser, no microphone, a microphone in use elsewhere, and a microphone unplugged mid-session are not reported: each gets a plain sentence on the page.

A visit where nothing goes wrong sends Sentry nothing. There is no session tracking, tracing or replay, no cookies or user identifiers, and the SDK is told not to record the IP address. Refusing the microphone and blocking site storage are choices, not errors, and are not reported.

An error report does carry the page URL, the browser's locale and timezone, and the clicks and console lines just before it. A report of a failed component also carries the app's state: which page, the tuner's state and reading, the tuning and reference pitch, and which popups were open. Sentry also adds an approximate location (country, sometimes a city) on its side, although it stores no IP address.

Reports are sent only from the project's own hosts, listed in `src/sentry.ts`, and tagged `production` or `development` by hostname: the live site and the project's dev server. A fork, a Vercel preview, or `bun run dev` on `localhost`, reports nothing. The Sentry project's Allowed Domains setting holds the same hosts, so Sentry drops a report from anywhere else.

## License

[Apache License 2.0](./LICENSE), the same as Stem Shovel, which the tuner is ported from. © 2026 Lightning Jar.

## Search engines and link previews

The live site is public. Each page has a canonical address, a description and Open Graph tags, declared by the root component (`head` in `src/main.ts`) and written into its HTML by the build; `public/sitemap.xml` and `public/robots.txt` are served as they are. The preview picture, `public/og-image.png`, is a screenshot of the home page taken through [Browserless](https://www.browserless.io) by `bun run og:image`. Only `www.oktuner.com` is indexed: `vercel.json` marks every other host `noindex`, and sets the Content Security Policy and the other security headers.

## Home screen

The site can be installed on a phone: a tile on the home screen that opens the tuner in a window of its own. `public/manifest.webmanifest` gives the name, the colours, the start address and the icons, and every page's head links to it. The icons in it are drawn from `public/favicon.svg` by `bun run icons`.

On the home page, a control called "Add to Home Screen" appears beside "Instructions" on a phone or tablet, when it can do something. In Chrome, Edge and Samsung Internet on Android it shows the browser's own install prompt. On an iPhone or iPad, where no page can start that, it opens a note with the steps. Everywhere else there is no control. `src/install.ts` has the rule.

Installing was built with no phone to hand. It has since been used from an iPhone's home screen, offline too (2026-12-01), and not yet on Android: `FINDINGS.md`, "What is still untried on a real phone", has what was seen and what is left.

## Offline

Since 0.16.0 the site opens with no connection, once it has been opened with one. A service worker (`src/worker/`, served as `/sw.js`) keeps the four pages, the not-found page, the script, the stylesheet, the icons and the manifest on the device, as one set from one build. The tuner itself never needed the network: the microphone and the pitch detection are in the browser.

- **With a connection nothing changes.** A page load goes to the network first, and the kept page is used only when the network gives no answer, or none within three seconds.
- **A new deploy** ships a new worker, which fetches the new set in the background on the next visit and replaces the old one.
- **What is never kept or answered by the worker:** error reports to Sentry, Vercel's two scripts and what they send, `robots.txt`, the sitemap and the link-preview picture. Offline, a report or a page view is lost, not saved up.
- **The list of kept files is made by the build** (`scripts/offline.ts`), which fails if a page names a file that is not on it.
- **The worker can be retired** with one setting, `OFFLINE_MODE` in `src/offline.ts`: the build then serves a worker that deletes the kept files and unregisters. `AGENTS.md`, "Offline", has the steps and the rules for changing any of this.

It does not register on the dev server.

## Deployment

The site is prerendered: a build writes each page as an HTML file, and Vercel serves the files in `dist/client` with the settings in `vercel.json`. There is no server at run time. Pull requests get a preview, `main` is production. An address with no file is a 404, answered with `404.html`: the app's own not-found page, drawn by the build like the others. The script and the stylesheet have a hash of their contents in their names, and a browser keeps them for a year without asking again; a page, and the service worker's file, is checked with the server on every visit. The Vercel project holds only `OP_TOKEN` and `OP_ENV_ID`. Each build uploads the browser bundle's source maps to Sentry and removes them from the output; a build without the token fails. Responses from any host other than `www.oktuner.com` carry `X-Robots-Tag: noindex`.
