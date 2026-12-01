# Agent Development Notes

This is a Foldkit app. Read [`FOLDKIT.md`](./FOLDKIT.md) before writing any code in this project. It covers the architecture, the APIs, and the conventions the project is built on.

Foldkit owns `FOLDKIT.md` and replaces it whole on upgrade. This file is yours. Anything you want an agent to know about this project goes below, where an upgrade won't touch it.

`FOLDKIT.md` reads the line below to decide whether it has already offered to vendor the Foldkit source. Leave it in place.

subtree_prompted: true

## Project Notes

Domain vocabulary, deployment steps, local conventions that differ from Foldkit's defaults: write them here.

### Dev server on the lj-bench VM

A persistent dev server runs as the systemd user service `ok-tuner-dev` (launcher `~/bin/ok-tuner-dev`) on `localhost:5273`. Caddy serves it at <https://ok-tuner.bench.lj.dev/>, reachable only from the tailnet. Do not start a second `bun run dev`: edit the source and the running server hot-reloads.

- Restart: `systemctl --user restart ok-tuner-dev`
- Logs: `journalctl --user -u ok-tuner-dev -f`

The port and the allowed host are passed by the launcher, so `vite.config.ts` carries nothing specific to the VM.

### What this app is

OK Tuner is a port of the Stem Shovel guitar tuner (`~/projects/stem-shovel`, `src/lib/components/Tuner.svelte`), written to learn Foldkit. The design is `docs/superpowers/specs/2026-11-24-tuner-design.md`. It is live at <https://www.oktuner.com/>.

### Pages

The app has routing: the routes are in `src/route.ts`, and the route is a field of the Model. To add a page, add its route and router there, a view under `src/page/`, and its case in `pageTitle` and `view` in `src/view.ts` (the compiler asks for both, for the case in `enterRoute` in `src/main.ts`, and for the one in `measuredRouteOf` in `src/analytics.ts`, which names the page for Speed Insights). Nothing asks for the router to be listed in `Route.oneOf` in `urlToAppRoute`: leave it out and the page shows "Page not found", so add a row to `src/route.test.ts`. Nothing asks for its path in `prerenderPaths` in `src/entry.server.ts` either: leave it out and opening the address directly is a 404. Give the page one `<h1>` with `pageHeadingAttributes`, which is where focus moves when the page appears. Links are plain `<a>` elements built with `textLink` and a router, never a typed-out path. A link to another site is the same element with a full address: the runtime tells the two apart. Addresses used in more than one place are constants in `src/site.ts`. The header (`src/header.ts`) and the footer (`src/footer.ts`) are drawn over and under every page by `view`, outside the `<main>`. The classes of that frame (the page ground, the `<main>` and the column) are the constants of `src/layout.ts`. Every page has exactly one `<h1>`, which names the page and carries `pageHeadingAttributes`. "OK Tuner" is the brand link in the header, never a heading. Only `ChangedUrl` sets the route. A Scene test cannot follow a link: `src/app.runtime.test.ts` clicks through in a running app, and `FINDINGS.md` says how the rest of navigation is tested.

### The crash screen

`src/crash.ts` is what a visitor sees when the app has crashed. It is drawn once, by a runtime that has stopped, so the rules for a page do not apply and these do:

- **Every link on it carries `target="_top"`** (`browserHandled`). A plain link does nothing after a crash: the runtime still cancels the click and then drops the Message (`FINDINGS.md`, "A plain link does nothing after a crash"). A test counts the links and the targets.
- **Nothing on it may need a Message or a script.** Its builder is an `HtmlBuilder<never>`, and the Content Security Policy refuses an inline handler such as `onclick`.
- **It is for a visitor.** No error text, no stack, no Model. It does not say the problem was reported, because it cannot know.
- **It does not import `src/view.ts` or `src/main.ts`,** the code that may have just thrown. The frame's classes come from `src/layout.ts`, so a change to the site's look there reaches it.
- **A crash closes the microphone, because Foldkit will not.** A crashed runtime releases no managed resource. The `crash.report` hook in `src/entry.ts` is `Crash.reportThenClose(reportCrash, closeOpenMicrophones)`: it reports, then stops every stream `src/microphone.ts` has open. Anything else the app ever holds open that must not outlive a crash is closed there too (`FINDINGS.md`, "A crash releases nothing, so the app closes the microphone itself").
- **Look at it after changing it.** No page leads to it. Force a crash in headless Chrome against a build served with the site's headers (`FINDINGS.md`, "A crash is forced in the real page from outside the app").

### The tuner's face

- **One rule says "in tune", in one place.** The needle rounded to a whole cent, within `IN_TUNE_CENTS`: `intonationOf` in `src/intonation.ts` works it out, for the view and for `update` alike. The word, the needle's colour, the lit chip's colour, the green zone and what a screen reader is told all come from there. Do not compare cents with `IN_TUNE_CENTS` anywhere else: the number and the word once disagreed because two places did.
- **One piece of code starts the tuner, and one control reaches it.** `startTuner` in `src/main.ts` makes the start, and its only caller is the `ClickedPower` handler, from `Off` and from `Failed`. The tuner, and with it the microphone, starts from the On / Off button and from nothing else (Kevin, 2026-11-28, 0.11.0). Do not write a second way to reach `Starting`: not from the picker, the settings menu, the pointer or focus. That is Kevin's decision to change, and it would change the Privacy page, which says that only the On / Off button switches the tuner on.
- **The picker and the settings menu work whenever the app is running, and neither switches the tuner on.** A chosen tuning and a new A4 are preferences: each is stored and saved, in every state, and changes nothing else. After a failure neither tries the microphone again: On / Off does. Their handlers (`foldTuningListboxOutMessage`, `applyA4Input` and the Popover's fold) do not read `model.tuner`, and must not start to. The stories under "choosing a tuning never starts the tuner" and "the settings menu while the tuner is ..." hold this in every state. In 0.9.0 and 0.10.0 a choice of tuning did start the tuner, and it was undone (`FINDINGS.md`, "A chosen tuning changes only the tuning"). Opening the menu, typing in it and closing it leave the tuner's state alone as well.
- **The how-to page and the Privacy page say how the tuner is switched on:** choose the tuning and the reference pitch first, then press On / Off. Keep them true if any of this changes.
- **The two controls share one rule for when they can be used:** `areControlsDisabled` in `src/view.ts`, true only in `Booting`. A control added to that row reads it, for its `isDisabled` and for its look, and does not write a test of its own. Never disable the settings menu in a state it can be open in: `isDisabled` reaches the button only, and the open panel would stay (`FINDINGS.md`, "A Popover's `isDisabled` reaches its button, not an open panel").
- **Words that come and go are drawn on the tuner's screen.** The waiting line and the failure line are drawn by `messagesView`, a layer laid over the note and the detail line, which are empty whenever either shows. The screen has a fixed height and the layer takes no room, so the page does not move. A new line of that kind goes in the same layer, and nothing is drawn beside the On / Off button. The layer holds five lines of text. After changing it, or the sentences in `src/microphone.ts`, measure in headless Chrome at 320, 375 and 1280 px: the longest sentence must show whole at 320 px, with a scrollbar taking room as well, and the pedal must be the same height off, waiting and failed (`FINDINGS.md`, "The waiting line and the failure line are on the tuner's screen").
- **The page works at 320 px wide.** It has no minimum width (`src/layout.test.ts` pins that), because a desktop browser zoomed to 400% is a 320 px window (WCAG 2.1, 1.4.10 Reflow). After changing anything on a page, look at it at 320 px, with scrollbars that take room too: nothing may scroll sideways and no text may be cut short (`FINDINGS.md`, "The page has no minimum width").

### Add to Home Screen

Built in 0.15.0 with no phone to hand. `FINDINGS.md`, "What is still untried on a real phone", lists what a person should check first. The design, with its sources, is `docs/superpowers/specs/2026-11-26-add-to-home-screen-design.md`.

- **What can be offered is one field of the Model, decided by one rule.** `installOffer` is an `InstallOffer` (`src/install.ts`), and `installOfferOf` is the only place that turns facts about a device into one. A new case (a browser, a device, a sign of being installed) is a change to that function and a row in `src/install.test.ts`. Do not test the user agent, the pointer or `display-mode` anywhere else, and never in a view.
- **The first Model offers nothing.** The build draws the page from it and has no device to ask, so the control must not be in the prerendered HTML (a test in `src/entry.server.test.ts`). Anything about the device arrives by the `DetectInstallOffer` Command.
- **The control is on the tuner's page only,** in the row with "Instructions", and its arrival must move nothing below it. After changing the row, measure before and after in headless Chrome, at 320 px too.
- **The browser's install event lives in the `InstallPrompts` service** (`resources` in `src/entry.ts`), never in the Model, a Message or a Command's arguments, which are all Schemas, and never in a module variable, which Foldkit's lint refuses.
- **It is offered on phones and tablets only,** by the main pointer being coarse. Desktop Chrome has its own install icon. A desktop prompt is not planned.
- **The manifest is a static file, and `src/site.test.ts` holds every fact in it to the app:** the name (`SITE_NAME`), the description (the home page's sentence, `TUNER_TEXT` in `src/view.ts`), the colours (`THEME_COLOR` in `src/site.ts`, which the test converts again from `--color-oxford-dark` in `src/styles.css`), the start address, and the icon files and their sizes. Change one side and the test says what else to change.
- **The manifest's `id` and `start_url` never change.** A phone knows the installed app by them, and would take a change for another app.
- **The icons are drawn by `bun run icons`** from `public/favicon.svg`. Run it again if that file changes, and look at each icon before committing it, the maskable one cut to a circle (`FINDINGS.md`, "Two kinds of icon for a home screen").
- **The manifest and the icons have fixed names, so they are never under `/assets/`,** which a browser keeps for a year (a test).
- **No `apple-mobile-web-app-capable` tag.** It is deprecated, and the manifest's `display` does its job.
- **The service worker came later, in 0.16.0,** and installing does not depend on it. Its rules are in "Offline" below.
- **No analytics event for the control or for an installation,** and nothing else that leaves the browser, without asking Kevin: the Privacy page says what leaves.
- **After changing any of it,** run the browser check (`FINDINGS.md`, "Chrome's own verdict on the manifest, and a real install event with no window"): it asks Chrome itself whether the site is installable, which no test in the suite can.

### Offline

Since 0.16.0 a service worker keeps the site's own pages and files on the device, so the tuner opens with no connection after one visit with one. Built with no phone to hand: `FINDINGS.md`, "What is still untried on a real phone", lists what a person should check. The design, with its sources, is `docs/superpowers/specs/2026-11-26-offline-design.md`. The code is `src/offline.ts` (the page's side), `src/worker/` (the worker) and `scripts/offline.ts` (the build step that writes `/sw.js`).

- **A worker outlives a deploy.** A broken page is fixed by the next deploy. A broken worker is kept by every browser that fetched it and can go on answering after the site is fixed. So nothing under `src/worker/`, and nothing in `scripts/offline.ts`, changes without the browser check, all of it, before merging (`FINDINGS.md`, "A service worker is tried in headless Chrome, with the network switched off").
- **The way out is to retire the worker, and it is one setting.** If the worker is ever found to be serving something wrong and the fix is not obvious, do this first and investigate afterwards:
  1. In `src/offline.ts`, set `OFFLINE_MODE` to `'Retiring'`.
  2. In `src/offline.test.ts`, change the test "the setting is on Keeping" to expect `'Retiring'`. It is there so that the setting cannot change by accident.
  3. Remove the Privacy page's paragraph about the site's own files and the how-to page's tip about working without a connection, with their two tests in `src/scene.test.ts`. Both are untrue without the worker.
  4. `bun run test`, then `SKIP_VARLOCK=1 bun run build`. The build must print `wrote /sw.js: the RETIRING worker`.
  5. Merge and deploy, then check: `curl -s https://www.oktuner.com/sw.js | head -1` says "the retiring service worker".

  What that does: the build writes `src/worker/retire.ts` to `/sw.js` in place of the real worker, and no page registers anything. A browser that holds the real worker finds different bytes at the same address on its next visit with a connection, installs the retiring worker, and is left with no worker and no kept files. That visit and every later one load from the network, as before 0.16.0. A browser that does not visit keeps the old worker until it does.

- **Leave the retiring worker deployed** for as long as any browser may still hold the old one: months, not days. To bring offline use back, set `OFFLINE_MODE` to `'Keeping'` again.
- **Deleting `sw.js` does not remove the worker from anyone's browser.** A browser that finds no file at the worker's address keeps the worker it has. For the same reason `/sw.js` is never renamed or moved (`WORKER_PATH` in `src/worker/kept.ts`), and `CACHE_PREFIX` there never changes: a cache under another prefix would never be found and deleted.
- **A page load goes to the network first.** The kept page is for when the network gives no answer, or none in three seconds. Never answer a page from the device first: that is how a site gets stuck on an old version.
- **The worker answers only what it keeps.** Everything else is left alone, which means the browser makes the request as if there were no worker: anything that is not a GET, anything on another origin (Sentry), everything under `/_vercel/` (the visit counts and the page speeds), `robots.txt`, `sitemap.xml`, `og-image.png`. The rules are one pure function, `decide` in `src/worker/decide.ts`. A new rule is a change there and a row in `src/worker/decide.test.ts`.
- **The kept set is one build's files, whole.** It is fetched in one step when the worker installs (`keep` in `src/worker/work.ts`), into a cache named for the build, and nothing is written to it afterwards. Do not add a write at any other time: the type the worker's code is given has no way to store a single response, on purpose.
- **Taking over at once is safe only while the app is one script.** A new worker replaces the old one without waiting (`skipWaiting`, `clients.claim`) and deletes the old build's cache. A page that is still open from the old build needs nothing from that cache, because its script and stylesheet are already loaded. A second script loaded later (a dynamic `import()`, code splitting) would break that. Before adding one, read "Updates" in the design and make the argument again.
- **`src/worker/` imports nothing:** not Effect, not Foldkit, nothing from the app. It is bundled into a file every visitor's browser fetches. The app imports one constant from it.
- **A new file in `public/` is kept on visitors' devices** unless its name is added to `NEVER_KEPT` in `src/worker/kept.ts`. The build fails if a page or the manifest names a file that is not kept.
- **Every file under `/assets/` must be named by every page.** The worker's install checks it in the browser, to catch a deploy landing mid-install, and fails without it. The build step asks the same thing of the pages it wrote and fails first (`assetsNotNamedBy` in `src/worker/kept.ts`). A font, or anything else that only the stylesheet or the script names, will stop the build: decide then what the rule should say, and do not loosen one of the two checks without the other.
- **The worker registers on a built site only.** `src/entry.ts` passes `import.meta.env.PROD`, a constant Vite writes in, which is not the environment that "Environment and secrets" below keeps out of `src`. The dev server never has a worker. A build served on `localhost` does register one, in the browser that opened it, for that port.
- **Nothing on the tuner's face says "offline".** No badge, no notice of a new version, no prompt to reload (Kevin, 2026-12-01).
- **Nothing is saved up while offline.** An error report or a page view that cannot be sent is lost. Keeping either for later would change what leaves the browser and when: ask Kevin first.
- **`bun run typecheck` runs the compiler twice,** once for the app and once for the two worker files, which need the types of a worker in place of the types of a page (`src/worker/tsconfig.json`).

### Screen readers and keyboard

Built in 0.8.0 with no screen reader to hand. `FINDINGS.md`, "What is still unheard", lists what a person with one should check first. What is in place rests on these rules:

- **A control is named by what is on it.** `aria-label` and `aria-labelledby` replace the name a control's content gives. So a control with visible text takes neither: words that have to be added go inside it, off screen (`sr-only`), and the name then contains the visible text, whole and in order. The tuning picker is the example ("Tuning: Guitar - Standard"). `aria-label` is for a control that shows no text at all, like the settings button.
- **One live region speaks for the reading, and only `update` changes what it says.** It is `announcementView` in `src/view.ts`, off screen, drawn in every state and empty until there is something to say. Its words come from the `announcer` inside the `Listening` state, which `update` steps once a reading (`stepAnnouncer` in `src/intonation.ts`): a note and state are spoken once they have been shown for seven readings in a row. Never put `aria-live`, `role="status"` or `role="alert"` on anything that changes with the readings: the detail line changes twenty times a second.
- **A live region is in the page before it has anything to say,** the prerendered file included. Only an `alert` may arrive with its text.
- **Words for speech are spelt out.** A sharp is "F sharp 3", not "F♯3" (`spokenNoteLabel` in `src/pitch.ts`): a screen reader may pass over the sign in silence.
- **A string chip shows a letter and is read with its octave.** The letter is hidden from assistive technology and the name is off-screen text inside the chip. The lit chip carries `aria-current="true"`.
- **Tab in the settings menu is handled by the app** (`leaveOnTab` in `src/view.ts`), because an open Popover's panel sits at the start of the document and the browser's own Tab would go to the far end of the page. The A4 field is the menu's only stop. A second control in the menu means rethinking that handler.
- **Contrast is measured, not judged.** Text on the pedal sits on a gradient, darkest at the foot, where black itself reaches only 5.1 to 1, and text on the screen sits on a dark gradient that is lightest at one corner. After changing a colour on either, or the ground, measure in headless Chrome against the worst ground the text can sit on: the darkest for dark text, the lightest for light text (`FINDINGS.md`, "How dark the failure line has to be" and "The waiting line and the failure line are on the tuner's screen"). The classes whose contrast was measured are pinned in `src/scene.test.ts`.
- **After changing markup on the tuner's page,** read the names from Chrome's accessibility tree, walk the page with the keyboard and run axe-core on it, all in headless Chrome (`FINDINGS.md`, "What a screen reader is given is read from Chrome, and what it says is not"). No such check is in the suite yet.

### Tunings

The tunings are the list `TUNINGS` in `src/tuning.ts`. To add one:

- Add it at the end of the list: the order of the list is the order of the picker.
- Its `id` is what people's browsers save, so it never changes afterwards. An instrument's usual tuning is named for the instrument (`bass`, `mandolin`), a variant takes a suffix (`bass-5`), and guitar tunings are named for the tuning (`drop-d`).
- List the strings in the order they sit on the instrument, as a player reads them, not sorted by pitch. Strings tuned together to one note are listed once.
- Add the id to the list pinned in `src/tuning.test.ts`. The other guards need nothing: the detector's test runs every string of every tuning, and the key test checks that no two chips of a row share a key.
- Update the how-to page's first tip (`src/page/howTo.ts`), which names the tunings in words. A test fails if the instrument is new and the page does not name it.
- Look at the open list in a browser, at 1366 by 768 as well as on a tall window. It must show every tuning there without scrolling: it opens upwards when there is too little room below. Eleven tunings fit there with 9 px to spare, so a twelfth will not: the list has 361 px above the picker, a row is 30.5 px from 640 px wide up, and the list's own padding is 16 (`FINDINGS.md`, "The open list's rows are shorter from 640 pixels up"). A window too short for the list on both sides gets a scrolling list with a soft edge where there is more (`scroll-cue` in `src/styles.css`), which is what a phone gets today. Do not make a row shorter below 640 px: it is pressed with a finger.
- Never give the list a `max-h-...` class. The Listbox sizes the list itself, and a height class makes it open on the wrong side (`FINDINGS.md`, "A height class on the open list stopped it opening upwards").

### The site is public

Since 2026-11-25 the live site can be indexed. What that rests on:

- **A page has a canonical address and a description.** `canonicalOf` and `pageDescription` in `src/view.ts` take a case for every route (the compiler asks), and `public/sitemap.xml` lists every page (`src/site.test.ts` holds it to `pagePaths`).
- **Only `www.oktuner.com` is indexed.** `vercel.json` adds `X-Robots-Tag: noindex` on every other host, and the 404 page carries its own `noindex`.
- **The Content Security Policy is in `vercel.json`.** Scripts and stylesheets come from the site only, and requests go to the site and to Sentry. Anything new that loads from or sends to another origin has to be allowed there, and the policy only applies on Vercel, so try it against a build served with those headers before merging (`FINDINGS.md`).
- **The link-preview picture** is `public/og-image.png`, a screenshot of the live home page. Retake it with `bun run og:image` when the home page's look changes, after the new look is deployed.

### Privacy

The footer says the site is ad-free and privacy-respecting, and `/privacy` (`src/page/privacy.ts`) says exactly what leaves the browser: error reports to Sentry, page-view counts to Vercel Web Analytics, and page-speed measurements to Vercel Speed Insights. It also says what is saved on the device: the chosen tuning and reference pitch, and, since 0.16.0, the site's own pages and files. Keep the footer and the page true.

- A change that alters what leaves the browser, or what is saved in it, changes the Privacy page in the same commit. Ask Kevin before adding anything new that leaves.
- Visits are counted and page speed is measured on the production hostnames only, by one rule for both (`measuresFrom` in `src/analytics.ts`). Only that file and its test import `@vercel/analytics` or `@vercel/speed-insights`.
- Both of Vercel's scripts are loaded from the site's own address, which is given by hand (`mode: 'production'` for the one, `scriptSrc` for the other). Left to choose, either package loads a debugging script from another site in a development build. Do not remove either option.
- Speed Insights is told each page's route by the app (`measuredRouteOf` and `startSpeedInsights`). No sample rate, no `beforeSend`, no custom events and no Speed Insights Plus: each is Kevin's decision to change. After changing any of it, run the browser check that points the live hostname at a local server (`FINDINGS.md`, "The live hostname can be pointed at a local server").
- No adverts, no advertising or cross-site trackers, no cookies, no accounts.

### Version

The footer shows the version in `package.json` (`VERSION` in `src/site.ts`). Raise it in the same pull request as each change that alters what a visitor gets: the minor number for a feature, the patch number for a fix. A docs-only change leaves it alone.

### Prerendering

The build writes each page as an HTML file (`src/entry.server.ts`), and the browser takes the HTML over with `Runtime.hydrate`. There is no `index.html` and no server at run time.

- `init` and `view` run in Node during the build. Keep them free of `window`, `document` and `localStorage`, and keep the first Model the same for every visitor: anything read from the browser arrives by a Command, as the saved preferences do.
- Foldkit marks server rendering experimental. After a Foldkit upgrade, run `SKIP_VARLOCK=1 bun run build`, check that both pages are generated and that `dist/client/how-to/index.html` holds the how-to text, then `bun run preview` and click through before anything else. Open `/how-to/` with the trailing slash: Vite's preview answers `/how-to` with the tuner's file, and the browser quietly rebuilds a page that does not match.
- Head tags go in `DOCUMENT_HEAD` in `src/entry.server.ts`. The 404 page shares it.
- **A browser keeps anything under `/assets/` for a year without asking again** (`Cache-Control: public, max-age=31536000, immutable`, a rule in `vercel.json`). That is right only for a file whose name holds a hash of its contents, which is what Vite writes there. Never put a file with a fixed name under `/assets/` (a `public/assets/` folder would): a browser would go on using its first copy. A page must never get that header: it is the page that names the current script. After changing the rules, run the browser check that visits twice (`FINDINGS.md`, "A browser's cache is watched from Chrome's own network events").
- The 404 page is the app's not-found page, drawn at `NOT_FOUND_PATH` and moved to `dist/client/404.html` by the `build` script in `package.json`. Keep that page the same for every address: it is one file served for all of them. The service worker keeps a copy and serves it the same way.
- The `build` script's last step, `bun scripts/offline.ts`, writes `dist/client/sw.js` from the files the build wrote ("Offline", above). It needs Bun, which is what runs the build here and on Vercel.
- `renderPage` needs a build id that only a real build has. Tests call `renderApplication` with an id of their own (`src/entry.server.test.ts`).

### Findings

[`FINDINGS.md`](./FINDINGS.md) is the log of gotchas and of why things are the way they are. Read the section for the area you are about to change. Add an entry whenever a tool, a pattern or our own process does something that was not obvious, in the same change that met it. A rule to follow goes in this file, not there.

### Environment and secrets

- `.env.schema` (committed) declares the environment; Varlock loads it, with values from one 1Password environment. Read the `varlock-docs-mcp` server before changing the schema.
- `BROWSERLESS_API_KEY` is the second secret, used only by `bun run og:image`. No build needs it.
- `.env.local` holds only `OP_TOKEN` and `OP_ENV_ID`. Never open or print it, and never run `varlock load --format …`, `varlock printenv` or `varlock reveal` in a session. `bunx varlock load --agent` is the safe look.
- A new secret goes in `.env.schema`, marked sensitive, and its value into 1Password, which Kevin does. Never into `.env.local` or the Vercel project, which holds only `OP_TOKEN` and `OP_ENV_ID`.
- Nothing under `src` imports `varlock/env`. Doing so changes what tests and `SKIP_VARLOCK` builds need: decide that first.
- The dev server needs `.env.local`. After changing `vite.config.ts` or `.env.schema`, restart it and check it still serves the page.

### Error reporting

- Sentry project `ok-tuner` in the `lightning-jar` organisation. Only `src/sentry.ts` and its test import `@sentry/browser`.
- Errors only: a visit where nothing goes wrong sends Sentry nothing. Do not add tracing, replay, the session integration, or anything that identifies a visitor.
- `@sentry/vite-plugin` must stay at 11.16.0 or later. Earlier versions bundle an upload tool (`sentry` 0.49.0) that, on Vite 8, adds a line to the uploaded copy of the bundle, so every stack frame in Sentry resolves one line off ([sentry-javascript #26658](https://github.com/getsentry/sentry-javascript/issues/26658)). After changing its version, send a test report from production and check that its frames name files under `src/`.
- A caught failure worth reporting is reported by a Command returned from `update` (`ReportProblem`), not from inside the code that caught it. A person's own choice or situation is not reported: refusing the microphone, blocking storage, having no microphone, having it in use elsewhere, unplugging it. To send a test report, make `getUserMedia` reject with an error name the app does not know (`FINDINGS.md`).
- Reports are sent only from our own hosts (`reportsFrom` in `src/sentry.ts`): production (`www.oktuner.com`, the bare domain and the two Vercel addresses) and the dev server at `ok-tuner.bench.lj.dev`, tagged `development`. `localhost` and Vercel previews report nothing. Resolve test issues you create.
- The Sentry project's Allowed Domains setting (Kevin set it on 2026-11-25) holds the same hosts, and Sentry drops a report from any other origin while still answering 200. A new domain reports nothing until it is in both: `PRODUCTION_HOSTNAMES` in `src/sentry.ts`, and Allowed Domains, which Kevin changes. Then send a test report from the new address and check that it appears in Sentry.

### Conventions that differ from Foldkit's defaults

- `src/pitch.ts` uses `for` and `while` loops and mutable locals on purpose. Each reading compares millions of samples, so this one module is exempt from the "no loops" rule. Keep the exemption to that file.
- Commit messages carry no `Co-Authored-By` or other attribution lines.
- **Two pieces of state live outside the Model, on purpose,** each a live browser object that a Schema cannot hold. The set of open microphone streams in `src/microphone.ts` is kept only so that a crash can close them, and nothing may read it to decide anything. The browser's install event is kept by the `InstallPrompts` service in `src/install.ts`, which the runtime owns (`resources` in `src/entry.ts`): a Subscription writes it and two Commands read it, and `update` and the view cannot reach it. Neither is a precedent: state belongs in the Model. A live object that has to be shared goes in a service, as the second does, not in a module variable.
- **The code is commented for teaching.** `FOLDKIT.md` says not to add comments that explain code. This project is an example for learning Foldkit, so it does the opposite on purpose (Kevin, 2026-11-24): each file opens with what it is and where it sits, and each declaration says what it does, with the most words spent on what is particular to Foldkit. When you change code, change the comments beside it in the same commit: a comment that no longer matches the code teaches the wrong thing. Check any statement about Foldkit against `FOLDKIT.md` or the source in `repos/foldkit/` before writing it. `// NOTE:` keeps its meaning: behaviour that would mislead a careful reader.

### Deliberately later

The full list is [`docs/backlog.md`](./docs/backlog.md). Everything there is planned, not forgotten. Do not add an item as a side effect of other work. The ones most likely to be added by accident:

- Starting to listen when the pointer enters the page. Since 0.11.0 the microphone starts only from the On / Off button, by decision: this one needs Kevin's yes or no before anyone builds it.
