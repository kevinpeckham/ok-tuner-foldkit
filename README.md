# OK Tuner

A chromatic instrument tuner that runs in the browser, built with [Foldkit](https://foldkit.dev). It listens to the microphone, shows the nearest note and how many cents sharp or flat it is, and lights the nearest string of the chosen tuning. To a screen reader it says the note and whether it is flat, in tune or sharp. Nothing is recorded.

It is a port of the tuner in Stem Shovel, written to learn Foldkit. Live at <https://www.oktuner.com/>.

## How it is built

- `src/pitch.ts`: pitch detection (McLeod's method) and note naming. Pure.
- `src/tuning.ts`, `src/preferences.ts`: the tunings (guitar, bass, ukulele, mandolin and banjo, and Chromatic for anything else), and the tuning and A4 saved in `localStorage`.
- `src/intonation.ts`: the one rule for flat, in tune and sharp, and what the tuner says aloud to a screen reader: the note and its state, once they have held steady for a third of a second.
- `src/microphone.ts`: opening and closing the microphone, reading one measurement, and closing whatever is still open when the app crashes.
- `src/install.ts`: what the "Add to Home Screen" control can offer on this device, the rule that decides it, and the service that keeps the browser's install event until it is used.
- `src/main.ts`: the Model, Messages, `update`, the microphone as a managed resource, three subscriptions (the 50 ms readings, and the browser's two install events), and one Mount, on the A4 field.
- `src/entry.server.ts`: how the build writes each page as an HTML file. `src/entry.ts` is the browser's half, which takes that HTML over.
- `src/route.ts`: the pages as routes: the tuner at `/`, "How to Use the Tuner" at `/how-to`, "Built with" at `/built-with`, "Privacy" at `/privacy`, and a not-found page.
- `src/sentry.ts`: everything that touches the Sentry SDK. `src/instrument.ts` starts it before the rest of the app loads.
- `src/view.ts`: what every page shares, and the tuner's face. `src/page/` holds the other pages, `src/header.ts` the brand at the top and `src/footer.ts` the footer. `src/layout.ts` holds the classes of the frame they are all drawn in.
- `src/crash.ts`: the screen shown when the app has crashed, in place of Foldkit's own. It says the tuner has stopped and offers a link that loads the page again. It also builds the hook that reports the crash and then closes the microphone, which a crashed runtime leaves open.
- `src/analytics.ts`: counting page views and measuring page speed on the live site. Everything that touches `@vercel/analytics` and `@vercel/speed-insights`.
- `src/offline.ts` and `src/worker/`: working without a connection. A service worker keeps the site's own pages and files on the device. `src/worker/` is that worker, a small second program with no Foldkit or Effect in it: what is kept (`kept.ts`), what to do with a request (`decide.ts`), the work itself (`work.ts`), and the two files that wire it to the browser (`sw.ts`, and `retire.ts`, which removes it again). `scripts/offline.ts` is the build step that writes it to `/sw.js`.
- `src/site.ts`: the version and the addresses the footer and the Built With page link to.

The design and the implementation plan are in `docs/superpowers/`. Gotchas, and the reasons behind the less obvious choices, are in [`FINDINGS.md`](./FINDINGS.md). Planned work is in [`docs/backlog.md`](./docs/backlog.md). What the port taught, written for the next one, is in [`docs/sveltekit-to-foldkit-playbook.md`](./docs/sveltekit-to-foldkit-playbook.md).

## Reading the code

The source is commented for someone learning Foldkit: each file opens with what it is and where it sits, and each declaration says what it does. A good order:

1. `src/entry.ts`: how the app is handed to the Foldkit runtime in the browser. Then `src/entry.server.ts`: how the same app is drawn into HTML files by the build.
2. `src/main.ts`: the Model, the Messages, `update`, Commands, a Mount, the managed resource and the subscriptions. Most of Foldkit is here.
3. `src/route.ts`: routing, in one short file. Read it with the ROUTING part of the header of `main.ts`.
4. `src/view.ts`, then `src/page/`: how the Model becomes the page, and how the page sends Messages.
5. `src/story.test.ts` and `src/scene.test.ts`: how `update` and the view are tested. Then `src/app.runtime.test.ts`: the whole app started in a test, for what only a running runtime does (a link followed, the microphone opened and read).
6. `src/microphone.ts`, `src/pitch.ts`, `src/intonation.ts`, `src/tuning.ts`, `src/preferences.ts`, `src/install.ts`, `src/sentry.ts`: the parts Foldkit calls into. `src/intonation.ts` is short, and shows a piece of state that had to go in the Model: what a screen reader was last told. `src/install.ts` shows the opposite, a live browser object that cannot go in the Model, kept in a service the runtime owns. Read it with ADD TO HOME SCREEN in `src/main.ts`: a browser event caught by a Subscription, a Command that waits for a person's answer, and a tagged union for what the page may offer.
7. `src/crash.ts`: what Foldkit does when the app crashes, and what still works on a page whose runtime has stopped. `src/crash.runtime.test.ts` shows it with a runtime that really crashes.
8. `src/offline.ts`, then `src/worker/` in the order its first file gives: a service worker, which is not a Foldkit app, written the way this one is: a pure function that decides, and plain functions that are handed the browser's objects so that they can be tested without a browser.
9. `vite.config.ts`, `scripts/offline.ts`, `.env.schema`: the build.

[`FOLDKIT.md`](./FOLDKIT.md) is Foldkit's own guide to the architecture and its conventions.

## Commands

```bash
bun install
bun run dev        # http://localhost:5173
bun run test
bun run typecheck
bun run lint
bun run format
bun run build      # writes dist/client (the site, with its service worker) and dist/server
bun run preview    # serves dist/client; open /how-to/ with the trailing slash
bun run og:image   # retakes public/og-image.png (needs 1Password access)
bun run icons      # redraws the home-screen icons from public/favicon.svg (needs Chrome)
```

The microphone needs a secure origin: `localhost` or HTTPS.

## Environment

`.env.schema` declares the environment, loaded with [Varlock](https://varlock.dev). The tuner itself reads no environment variable. There are two secrets: `SENTRY_AUTH_TOKEN`, used only when a Vercel build uploads source maps, and `BROWSERLESS_API_KEY`, used only by `bun run og:image`. They live in a 1Password environment; `.env.local` (git-ignored) holds the two values that reach it, `OP_TOKEN` and `OP_ENV_ID`.

Without 1Password access, leave Varlock out:

```bash
SKIP_VARLOCK=1 bun run dev
SKIP_VARLOCK=1 bun run build
```

Tests, lint and typecheck need neither.

## Privacy

Three things leave the browser, and the site's Privacy page (`src/page/privacy.ts`, at `/privacy`) tells visitors about each: error reports, page-view counts, and page-speed measurements. The microphone's sound never does. The page also says what is saved on the device: the chosen tuning and reference pitch, and the site's own pages and files, kept so that it opens without a connection.

## Visitor counts

The live site counts page views with [Vercel Web Analytics](https://vercel.com/docs/analytics) (`src/analytics.ts`). The script is served from the site's own address, sets no cookie, and is loaded on the production hostnames only: not on previews, the dev server or `localhost`. Web Analytics also has to be switched on for the project in Vercel.

## Page speed

The live site measures how fast its pages load and respond with [Vercel Speed Insights](https://vercel.com/docs/speed-insights) (`src/analytics.ts`), on the same hostnames as the visit counts and by the same rule. Its script is served from the site's own address too and sets no cookie. The app tells it which page each address is, so that a page's measurements are listed under that page. Speed Insights has to be switched on for the project in Vercel as well, which Kevin did on 2026-11-29.

## Error reporting

Errors go to [Sentry](https://sentry.io), and nothing else goes there:

- A crash (through Foldkit's `crash.report` hook) and any uncaught error. The visitor is shown the crash screen (`src/crash.ts`), which says nothing about the report: it cannot know whether one was sent.
- A microphone that fails to open for a reason the app does not know. `update` returns a `ReportProblem` Command for it. A refused permission, an unsupported browser, no microphone, a microphone in use elsewhere, and a microphone unplugged mid-session are not reported: each gets a plain sentence on the page.

A visit where nothing goes wrong sends Sentry nothing. There is no session tracking, tracing or replay, no cookies or user identifiers, and the SDK is told not to record the IP address. Refusing the microphone and blocking site storage are choices, not errors, and are not reported.

An error report does carry the page URL, the browser's locale and timezone, and the clicks and console lines just before it. Sentry also adds an approximate location (country, sometimes a city) on its side, although it stores no IP address.

Reports are sent only from the project's own hosts, listed in `src/sentry.ts`, and tagged `production` or `development` by hostname: the live site and the project's dev server. A fork, a Vercel preview, or `bun run dev` on `localhost`, reports nothing. The Sentry project's Allowed Domains setting holds the same hosts, so Sentry drops a report from anywhere else.

## License

[Apache License 2.0](./LICENSE), the same as Stem Shovel, which the tuner is ported from. © 2026 Lightning Jar.

## Search engines and link previews

The live site is public. Each page has a canonical address, a description and Open Graph tags, written into its HTML by `src/entry.server.ts`; `public/sitemap.xml` and `public/robots.txt` are served as they are. The preview picture, `public/og-image.png`, is a screenshot of the home page taken through [Browserless](https://www.browserless.io) by `bun run og:image`. Only `www.oktuner.com` is indexed: `vercel.json` marks every other host `noindex`, and sets the Content Security Policy and the other security headers.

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
