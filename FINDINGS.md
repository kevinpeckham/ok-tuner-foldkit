# Findings

Gotchas and insights from building OK Tuner: what a tool, a pattern or our own process did that was not obvious, why a choice was made, and what to do about it. Add an entry whenever one surfaces, in the same change that met it. Newest at the top of each section; say where the lesson lives so the code can be found.

Rules to follow belong in [`AGENTS.md`](./AGENTS.md). Planned work belongs in [`docs/backlog.md`](./docs/backlog.md). The designs in `docs/superpowers/specs/` record what was decided before each build; this file records what was learned during and after.

Sections: [Why it is built this way](#why-it-is-built-this-way) · [Effect UI](#effect-ui) · [Foldkit, until 0.17.0, and Effect](#foldkit-until-0170-and-effect) · [Testing](#testing) · [Sentry](#sentry) · [Varlock and the build](#varlock-and-the-build) · [The page and its assets](#the-page-and-its-assets) · [Vercel and domains](#vercel-and-domains) · [The dev server and the VM](#the-dev-server-and-the-vm) · [Tooling and process](#tooling-and-process)

**Since 0.18.0 the app runs on Effect UI, not Foldkit** ("The app moved from Foldkit to Effect UI", below). This file is a dated log, so the older entries are kept as they were written. Where the port changed what an entry says, a last line beginning "On Effect UI:" says whether it still holds, no longer applies, or what replaced it. An entry with no such line is about something the port did not touch.

File names in entries dated before 2026-12-09 are the names of that day. `src/main.ts` held the whole app: it is now the root component, and the tuner is `src/tuner.ts`. `src/story.test.ts` and `src/scene.test.ts` became `src/tuner.story.test.ts`, `src/main.story.test.ts`, `src/tuner.scene.test.ts` and `src/app.scene.test.ts`. `src/app.runtime.test.ts` and `src/crash.runtime.test.ts` became `src/app.play.test.ts`, `src/tuner.play.test.ts`, `src/tuner.mount.test.ts` and `src/crash.mount.test.ts`. `FOLDKIT.md` and the copy of Foldkit's source in `repos/foldkit/` are gone from the repository, and `EFFECT-UI.md` stands where the first was.

## Why it is built this way

### The app moved from Foldkit to Effect UI (2026-12-09, Effect UI)

- **What happened.** Foldkit was retired in favour of Effect UI, a framework of the same shape that ships inside the `effect` package (`docs/sveltekit-to-foldkit-playbook.md`, "Foldkit became Effect UI"). OK Tuner was ported to it as a spike on 2026-12-04, on `effect` 4.2.0, and the port was finished on 2026-12-09, on 4.2.1, as version 0.18.0.
- **The first decision was to wait (2026-12-04).** That was my recommendation and Kevin took it. The reasons: nothing in the app needed the new framework, Foldkit 0.x still received critical fixes, and Effect UI was days old. Three things were to be waited for: an upgrade guide, a Listbox in the kit or a screen reader's acceptance of the combobox that stands in for it, and a public hook for unhandled failures.
- **It was reversed five days later (Kevin, 2026-12-09).** "This app is meant to test new technologies anyway, and FoldKit is permanently retired, so Effect UI is where we're heading. So let's bring it to production and learn from it." The recommendation had weighed the app as a product that should not be disturbed. Kevin weighs it as the place where a new thing is tried first, and by that measure waiting learns nothing.
- **None of the three conditions was met, and each was answered another way.** There is no upgrade guide, so this file keeps our own ("Upgrading Effect UI", below). The picker is a combobox and no person has heard it with a screen reader yet ("What is still unheard", below). There is no hook for failures, and the runtime's log does the job ("The runtime's log is the crash hook", below).
- **What it cost, in numbers.**
  - The script is 553 kB, 193 kB gzipped, where `main`'s is 530 kB and 170 kB. A first visit to `/` is 13% more bytes on the wire (175,755 against 155,425, Brotli, measured during the port).
  - The tuner's page is 18.2 kB of HTML where it was 13.1 kB: the picker's eleven options are in the page, inside a closed popup, and each file carries the Model it was drawn from.
  - Nearly all of the tests that touch the framework were written again. Of the 1,072 tests on `main`, 293 were ported, 742 were already protected by a test the port had (most of them the tests of the pure modules, which did not change), and 37 test something that no longer exists. The suite is now 1,127 tests in 29 files.
  - The change to `src/` is 9,752 lines added and 14,185 removed, tests included.
  - One new thing is saved in the browser, and the Privacy page had to say so ("The Router has two kinds of memory", below).
  - Nothing checks the conventions by machine any more: Foldkit's lint plugin has no successor yet.
- **What it gained.**
  - The microphone is closed by the runtime in every case, a failure included, and the app's own list of open streams is gone ("A live resource is a scoped Effect inside a Subscription", below).
  - A failure of the tuner no longer takes the site down: the header, the footer and the other pages go on working.
  - 28 Message tags became 24, 17 in the tuner and 7 in the root. The wrappers round a child's Messages are gone, and so are the Messages that carried nothing and only said a Command had ended.
  - axe-core finds nothing on any of twelve screens. On `main` it had one finding on two of them, the open list and the open menu.
  - Tests of the running app (`*.play.test.ts`) and of hydration (`ssr`) are the framework's own tools, where they were written by hand.
- **What a visitor may notice** is listed under "The kit's Select", "The kit's Popover" and "Tab in a popup is the browser's own", below. The one loss that was accepted knowingly: Alt+ArrowDown no longer opens the tuning list.
- **How it was checked.** Every browser check that had been run on `main` was run on both builds, and each difference was fixed or written down. Counts of checks passed, port against `main`: the screen-reader walk 76 and 69, layout 164 and 164, the picker while off 91 and 91, the settings menu while off 82 and 80, Add to Home Screen 54 and 53, addresses 142 and 142, hydration 52 on the port, the Content Security Policy 13 on the port, and the offline check 91, three times: on the port alone, and on an upgrade to it from `main`'s build and from the build that was live.
- **Checked last, on the finished branch.** Every browser check was run once more on the build of the last source commit, and all passed. A microphone that fails for an unexpected reason was tried in headless Chrome with Sentry's address answered by the check: on the live hostname one report, named after the browser's error and grouped by it; for a refusal none; on another hostname none. The preview that Vercel built from the branch was read through Vercel's own signed-in fetch: version 0.18.0, `X-Robots-Tag: noindex`, and the security policy as `vercel.json` has it.
- **Not checked.** No real screen reader and no real phone. No report has been received by Sentry from a deployment of the port, because only the live hostnames report: the first one that arrives after the merge is the proof.
- **Where.** `EFFECT-UI.md` for the conventions; the section "Effect UI", below, for what was learned.

### The tuner works offline: a service worker keeps one build's files, whole (2026-12-01, offline)

- **What was asked.** An installed tuner should open in a rehearsal room with no signal (Kevin, 2026-11-30). Version 0.16.0. The tuner never needed the network once loaded. Loading it did.
- **What is kept.** The four pages, the not-found page, the script, the stylesheet, the icons and the manifest: 14 files, about 645 kB before compression, 528 kB of it the script. Not kept: the link-preview picture, `robots.txt`, the sitemap, and anything of Vercel's or Sentry's.
- **One set from one build.** A page names its script by a hash of the script's contents, and Foldkit refuses to start a page with another build's script. So the set is fetched in one step when the worker installs, into a cache named for the build, and never added to afterwards. The worker reads only its own build's cache.
- **Three guarantees, each resting on something outside our code.** `Cache.addAll()` stores everything or nothing (the specification, "Batch Cache Operations"). A worker whose install promise rejects is thrown away, and the one before it stays (MDN, web.dev). And the old build's cache is deleted only on `activate`, which a worker that did not install never reaches. Seen in Chrome: with one listed file answering 404, the new worker went "redundant", the old one stayed in charge with its cache whole, and offline the site was still the old build.
- **`addAll` cannot see a deploy landing between two of its requests.** Then the pages would be the newer build's and name a script that is not kept: a page that opens offline and never starts. So after fetching, every kept page must name every kept file under `/assets/`, or the install fails. Not seen to happen. The window is under a second per visitor per deploy.
- **The build asks the same question first.** That check would also fail, in every browser and on every visit, if the build ever kept a file under `/assets/` that no page names: a font that only the stylesheet names, or a second script that is loaded later. Nothing would say so. The site would only stop working offline. So the rule is one function, `assetsNotNamedBy` in `src/worker/kept.ts`, asked in the browser on install and in `scripts/offline.ts` on the pages the build wrote, and the build fails on it. Tried: with a stray file put under `dist/client/assets/`, the build step first wrote a worker that listed it (found in review, before merging), and now stops with a sentence naming the file and each page.
- **A failed install deletes the cache it opened.** `caches.open` makes the cache before anything is fetched, so without that each failed install left an empty cache behind. The cache's name holds a hash of the worker's own code too, so no other worker can be reading it.
- **A page load goes to the network first.** A visitor with a connection gets exactly what they got before there was a worker. The kept page is used when the request fails, or has not begun to be answered after three seconds: measured, a page load whose answers were held back ten seconds showed the kept page after 3.0 s.
- **The wait is a race, not a cancelled request.** Cancelling means making the browser's navigation request again with an abort signal, which changes its mode, and an abort after the answer has begun would cut the page off. The late answer is thrown away.
- **Whatever the network answers is used,** a 404 or a 500 included. Only no answer falls back. In the backlog.
- **Everything else is left alone,** which is a real thing a worker can do: not call `respondWith`, and the browser makes the request itself. Anything that is not a GET, another origin, `/_vercel/`, an address that names a file. Offline those fail as they always did.
- **A new worker takes over at once** (`skipWaiting`, `clients.claim`), which is the choice the sources warn about: a page loaded under the old worker is then served by the new one. It is safe here because the app is one script and one stylesheet, both loaded before the page can do anything. Seen in Chrome: a page left open from build A, after B had taken over and deleted A's cache, still followed its links and read a tone, online and offline, and became B, whole, when reloaded. If the app is ever split into several scripts this has to be argued again (`AGENTS.md`, "Offline").
- **Nothing was slowed.** The worker registers after the page's `load` event. Time until the On / Off button could be pressed, five first visits each way on `localhost`: a median of 115 ms with the worker and 115 ms with service workers blocked, and never more than 4 ms apart in five runs.
- **What a first visit pays for it.** After the page has loaded, the install made 14 requests and transferred 55 kB (measured on `localhost`, gzip): the other pages, the icons and the manifest. The script and the stylesheet cost nothing more: they were taken from the browser's HTTP cache, where the page's own load had just put them. A repeat visit, measured the same way: one request, made by the worker, for the page, answered 304 in 691 bytes. Everything else came from the kept copies.
- **Every deploy is a new worker, a documents-only one included.** Seen on the live site on 2026-12-01: a merge that changed two documents and nothing the site serves took `/sw.js` from build `4af28f8a6da698e1` to `9468b1126f10e31a`, because the script was renamed ("Three things rename the script on a deploy that did not change it", under the build). So each deploy costs every returning browser one more fetch of the kept set, the script included. Harmless, and a reason not to deploy for a document alone.
- **`import.meta.env.PROD` is not the environment.** `AGENTS.md` keeps `varlock/env` out of `src` because it changes what tests and `SKIP_VARLOCK` builds need. `PROD` is a constant Vite writes in while building, `true` in a build and `false` on the dev server. It is read once, in `src/entry.ts`, and passed to `startOffline` as an argument.
- **Not a Command.** Registering the worker is plain code called from `src/entry.ts`, like the visit counts: nothing in the Model depends on it and nothing on the page shows it.
- **Where.** `src/offline.ts`, `src/worker/`, `scripts/offline.ts`. The design, with its sources, is `docs/superpowers/specs/2026-11-26-offline-design.md`. The rules are in `AGENTS.md`, "Offline".

### The way out was built first (2026-12-01, offline)

- **Why it matters.** A page is replaced by the next deploy. A service worker is not: a browser keeps the one it has until it finds another at the same address. A worker that answers page loads wrongly can go on doing so after the site is fixed.
- **Deleting the file does not help.** A browser that asks for `/sw.js` and gets a 404 keeps its worker (web.dev, "The service worker lifecycle").
- **What does.** A second worker at the same address that has no `fetch` listener, deletes every cache of ours on `activate`, and unregisters itself: `src/worker/retire.ts`. Chrome's own documentation recommends having exactly that to hand ("Removing buggy service workers").
- **One setting.** `OFFLINE_MODE` in `src/offline.ts`. Set to `'Retiring'`, the build writes the retiring worker to `/sw.js` and the page registers nothing. A test pins the setting to `'Keeping'`, so it cannot change by accident. The steps are in `AGENTS.md`, "Offline".
- **Tried before the real worker was shipped,** in headless Chrome, with a build made exactly that way. A page controlled by the real worker, with its cache, visited the retiring build once: the page loaded, the tuner worked, and then there was no registration and no cache. The visit after that had no worker at all. A page left open from the old build throughout still followed a link and ran the tuner. A browser that never had the worker got none, and never asked for `/sw.js`.
- **The page must stop registering too.** Otherwise every visit would install a worker whose only job is to remove itself. That is why the setting is read in two places.
- **A retired worker's thread can still be listed.** After the visit, the page saw no registration, and Chrome's own account (the DevTools protocol's `ServiceWorker` domain) gave the registration as deleted and both workers as "redundant", the end state: a redundant worker is sent no more events. Playwright's `context.serviceWorkers()` still listed one a minute later. It counts threads, not registrations, so it is not the thing to check.
- **What retiring leaves untrue:** the Privacy page's paragraph about kept files and the how-to page's tip. The steps say to remove them in the same change.
- **Where.** `src/worker/retire.ts`; `retire` in `src/worker/work.ts`; `OFFLINE_MODE` in `src/offline.ts`; the Retiring branch of `scripts/offline.ts`.

### What is still untried on a real phone (2026-12-01, home screen and offline)

Version 0.15.0 made the site installable and added the "Add to Home Screen" control, and 0.16.0 made it work offline (the last list below), and nobody held a phone: everything was checked in headless Chrome, which is desktop Chrome made to look like a Pixel or an iPhone. It has no home screen, no install dialog and no Safari. A person should check these, in this order, on the live site.

**On an Android phone, in Chrome:**

1. **Does the control appear, and when?** Open `https://www.oktuner.com/`, tap the page once, and wait. Chrome's documentation says it makes its offer after a tap and 30 seconds on the page, at any time, so on a first visit expect "Add to Home Screen" to arrive beside "Instructions" about half a minute in, and at once on a later visit. Nothing under it should move. If it never comes, open Chrome's menu: "Add to Home screen" or "Install app" there means Chrome finds the site installable and only our control is at fault.
2. **Does Chrome show a banner of its own?** It should not: no bar at the foot of the page offering to add OK Tuner.
3. **Press the control.** Expected: Chrome's install dialog, with the name "OK Tuner" and the tuning-fork icon. Dismiss it first. The control should go and come back within a moment. Press again and accept.
4. **The tile.** The icon is the yellow fork on navy, filling whatever shape the phone uses (circle, squircle), with no white ring round it and the fork not cut. The name under it is "OK Tuner".
5. **Open it from the tile.** Expected: a window with no address bar, the tuner at once, a dark status bar that matches the page, and a dark screen with the icon while it opens. There should be no "Add to Home Screen" control inside it.
6. **The microphone inside the installed app.** Press On / Off. Does Android ask for the microphone, and does the tuner then hear a string? Close the app fully, open it again and press On / Off: does it ask again?
7. **A link out.** Tap "GitHub" in the footer. Expected: the page opens over the app in a Chrome tab with a way back, not inside the app's own window with no way back.
8. **Back in Chrome,** on `www.oktuner.com` with the app installed: the control should not be offered.
9. **Samsung Internet and Edge,** if to hand: the same first three steps. **Firefox:** no control at all is the expected result, and its own menu has "Add to Home screen".

**On an iPhone, in Safari:**

1. **Does the control appear?** At once, beside "Instructions".
2. **Press it.** Expected: a note above the control with three steps and a Close button, nothing under it moving. Tap Close, then open it again and tap outside it: both should close it.
3. **Follow the steps.** Are they true for this iPhone? Is Share where step 1 says (on screen, or in the menu beside the address), and is "Add to Home Screen" in the list after scrolling? Is the last button really called "Add"? On iOS 26 there is an "Open as Web App" switch on that sheet: it should be on by itself.
4. **The name offered** on that sheet should be "OK Tuner", not the long page title.
5. **The tile.** The yellow fork on navy with iOS's rounded corners, no black or white edge.
6. **Open it from the tile.** Expected: no Safari bars. Look at the strip behind the clock: is it dark like the page, with a clock that can be read? If it is white with the page dark below, add `<meta name="apple-mobile-web-app-status-bar-style" content="black">` to `DOCUMENT_HEAD`, which was left out because Apple's own page says it does nothing without a tag that is deprecated. There should be no "Add to Home Screen" control inside the app.
7. **The microphone inside the installed app.** Press On / Off. Does iOS ask, and does the tuner hear a string? **Close the app, open it again and press On / Off: does iOS ask for the microphone again every time?** Safari remembers the answer for a site, and a home-screen app is known to keep its own storage apart from Safari's. Whether it keeps the microphone's answer was not found in any source.
8. **What was saved.** A tuning chosen in Safari before installing will not be chosen in the app: the app's storage is its own (web.dev, "Learn PWA: Detection"). Check that choosing one in the app is remembered there.
9. **A link out.** Tap "GitHub" in the footer. Expected: a sheet over the app with a Done button.
10. **Chrome on the iPhone:** the control and the note are the same, and Share is in the address bar. Check that "Add to Home Screen" is in Chrome's list.
11. **An iPad,** in Safari with its default setting (it asks for the desktop site): the control should still appear. That rests on the iPad reporting touch points where a Mac reports none, read from WebKit's source and not seen.
12. **VoiceOver:** the control should be read "Add to Home Screen, button, collapsed", and opening it should move VoiceOver into the note and read its heading.

**On a desktop, in Chrome:** no control on the page, and Chrome's own install icon still in the address bar. The page cancels Chrome's install event on every device, and the sources say that only stops the banner on a phone.

**Offline, since 0.16.0.** The service worker was checked in headless Chrome with the network switched off, which has no aeroplane mode, no home screen and no Safari. A person should check these on the live site, on an Android phone and on an iPhone alike unless a step says otherwise:

**Tried on an iPhone (Kevin, 2026-12-01, version 0.16.0),** from the home-screen tile:

- **A first visit with no connection does not load.** Expected: there is nothing on the device to show until one visit with a connection has fetched it.
- **After one visit with a connection the tile opens offline** (step 1 below). Loaded with a connection, closed, aeroplane mode on, opened again: the tuner came up.
- **The microphone works there** (step 2).
- **The other pages open offline** (step 3).
- **A deploy did not break the installed app** (2026-12-02). After the documents-only deploy that changed `/sw.js` (build `4af28f8a6da698e1` to `9468b1126f10e31a`), the tile was opened once with a connection, closed, and opened again in aeroplane mode: it worked. That is step 5 as far as it can be seen without a new version number. It shows the tile survives a new worker. It does not show which build the phone then held: the footer said 0.16.0 before and after.
- **iOS shows an alert over the tuner,** worded about like "Turn Off Airplane Mode to Access Data". Dismissed, and everything worked. It is the system's own alert, shown when an app asks for the network in aeroplane mode, and not something of Safari's or ours. Three things ask for the network on such a visit: the worker's page load, which goes to the network first; the page's request for Vercel's two scripts; and the browser's own check for a newer `/sw.js`, which no page can stop. So it may not be ours to remove (`docs/backlog.md`, "Installing and offline").
- **Still not tried on the iPhone:** Safari without the tile (step 4), a release with a new version number, to see the footer change (step 5), a poor signal (step 6), and steps 7 and 8. Whether the alert also comes with mobile data on and no signal, which is the rehearsal room and not aeroplane mode, is not known. Android: nothing yet.

1. **The tile opens in aeroplane mode.** With a connection, open the tuner from its tile once and leave it open for ten seconds, so the worker has time to fetch its files. Close the app fully. Switch aeroplane mode on (Wi-Fi off too). Open the tile. Expected: the tuner, at once, looking as usual, with the version in the footer. Not the browser's "no connection" page, and not a blank window.
2. **The microphone works there.** Still in aeroplane mode, press On / Off and play a string. Does the phone ask for the microphone as it does online, and does the tuner read the note?
3. **The other pages open.** Still offline: "Instructions", "Privacy" and "Built with Foldkit" from the links, then close the app, open it again and go to one of them. The saved tuning should still be chosen.
4. **In the browser, without installing.** The same first two steps in Chrome on Android and in Safari on an iPhone, from a bookmark or the typed address: after one visit with a connection, the page should load in aeroplane mode.
5. **A new release reaches an installed app within a visit or two.** Note the version in the footer of the installed app. After the next release is live, open the tile with a connection: the page comes from the network first, so the footer should show the new version on that very visit. Close it, switch to aeroplane mode, open it again: the new version still. If the first online visit shows the old version, or the offline visit goes back to it, something is wrong, and `AGENTS.md`, "Offline", says how to retire the worker.
6. **One bar of signal.** Somewhere with a poor connection, open the tile: the tuner should appear within about three seconds, not hang.
7. **An iPhone that only has the tuner as a Safari tab, weeks later.** Safari deletes what a site has stored after seven days of use without a visit to that site, and does not do so for a site on the home screen (WebKit's own account, quoted in the design). Open the tuner in Safari once, do not open it for two weeks while using Safari for other things, then try it in aeroplane mode. Expected, from the sources and not seen: it will not open. The how-to page's tip says to open it once beforehand for that reason.
8. **On an iPhone, does the tile need its own first visit?** An app on an iPhone's home screen keeps its storage apart from Safari's (web.dev, "Learn PWA: Detection", as step 8 of the iPhone list above says of the saved tuning). If that holds for a service worker's files too, a tile added in Safari and first opened in aeroplane mode will not open, although Safari itself has the site kept. Add the tile, switch to aeroplane mode before ever opening it, and open it.

- **Where.** `docs/superpowers/specs/2026-11-26-add-to-home-screen-design.md` has the sources for the home screen, and `docs/superpowers/specs/2026-11-26-offline-design.md` for offline use. The browser checks are `add-to-home-screen.ts` and `offline.ts` in the session's smoke folder ("Chrome's own verdict on the manifest" and "A service worker is tried in headless Chrome", under Testing).

### The site can be installed, and one control offers it where it can (2026-12-01, home screen)

- **What was asked.** "A button for mobile users that would add an app tile to their home screen" (Kevin, 2026-11-30). Version 0.15.0.
- **Two halves.** The site is made installable by files: `public/manifest.webmanifest`, three icons, three tags in the head. That alone puts "Add to Home screen" in Chrome's menu on Android and makes an iPhone open the tile as an app. The control on the page is the second half, and only a pointer to the first.
- **Three browsers, three answers.** Chrome, Edge and Samsung Internet on Android fire `beforeinstallprompt` and let the page show the install prompt from its own button. On an iPhone or iPad no page can start it, in any browser: the person uses the Share menu, so the control opens a note that says how. Everywhere else, Firefox on Android included, there is nothing a page can do, and no control.
- **No service worker was needed.** Chrome dropped the requirement in version 108 on Android and 112 on desktop. Chrome 150 here reports no installability errors for the build and fires the event with none registered.
- **The states.** `InstallOffer` in `src/install.ts`: `Unavailable`, `Promptable`, `Prompting`, `Explainable`. The first Model says `Unavailable`, so the page the build writes has no control and no browser ever shows one and takes it away.
- **One Command decides.** `DetectInstallOffer` reads the device (user agent, touch points, the two signs of running from the home screen, the pointer) and whether an install event is held, and one pure function, `installOfferOf`, turns those into a state. It runs at start-up, when the event arrives, and after a prompt is answered. So the rule "phones and tablets only" is in one function with a test per case, and the order in which things arrive does not matter.
- **Phones and tablets only** means the main pointer is coarse (`pointer: coarse`), not that the screen is small or touch exists: a laptop with a touch screen has a mouse for its main pointer.
- **After an answer the control goes, whatever the answer.** Chrome accepts `prompt()` once per event. After a dismissal it fires a new event, usually at once, and the control comes back. Nothing remembers a "no".
- **An iPad that says it is a Mac** is told apart by its touch points: more than one with "Macintosh" in the user agent. WebKit reports five on iOS and iPadOS and none on a Mac. `navigator.standalone` would not do: WebKit has it on every Apple platform.
- **Where it sits.** On the line of the "Instructions" link, to its right, in a row that is already a line tall. Measured in headless Chrome at 412, 390 and 320 px: the footer and the page's height are the same to a hundredth of a pixel before and after it appears. The row itself is now a `<div>` after the paragraph, not a `<span>` inside it: the footer is where it was on `main` at 320, 375, 768 and 1280 px.
- **It is a button that looks like a link,** because it does something and sits among links. On an iPhone it says whether its note is open (`aria-expanded`).
- **Chrome's own banner is stopped on every device,** by cancelling the event, because the listener cannot know the pointer and both sources recommend it for a page with its own control.
- **The note's words** name no button but Share: "Tap Share in your browser. If you see no Share button, look in the menu beside the address." In Safari's compact layout the Share button is inside another button, which Apple's guide calls "More" for iOS 26 and "Page Menu" for iOS 27, with a different picture. The first draft said "the More button (three dots)", from the iOS 26 page, and was already out of date. In the other two layouts Share is on screen.
- **What it does not do.** No analytics event, nothing new leaves the browser, and the Privacy page is unchanged. No offline use: that is the next change (`docs/backlog.md`).
- **Where.** `src/install.ts`; `DetectInstallOffer`, `ShowInstallPrompt` and the ADD TO HOME SCREEN handlers in `src/main.ts`; `installControlView` in `src/view.ts`; the design is `docs/superpowers/specs/2026-11-26-add-to-home-screen-design.md`.

### The install event is kept by the runtime, not in the Model and not in a module (2026-12-01, home screen)

- **The problem.** The browser's install event must be kept from the moment it fires until the person presses the control, and `prompt()` must be called on that very object. It cannot be in the Model, which is a Schema of plain data.
- **The plan was a module variable,** as `src/microphone.ts` keeps its open streams. Foldkit's lint refused it: `foldkit/no-module-level-mutable-state`, "Move the data into the Model, or scope a live handle to a lifecycle primitive". (The microphone's set passes because it is a `const` holding a `Set`, which the rule does not look inside.)
- **What was done.** A service, `InstallPrompts`, with three functions (`hold`, `take`, `isHeld`) over one `MutableRef`, and a Layer that builds it. `src/entry.ts` gives the Layer to the runtime as `resources`. The Subscription that hears the event asks for the service and writes to it, and the two Commands ask for it and read. Each run of the app has its own, and so has each test.
- **Why not a ManagedResource.** A managed resource is opened and closed by the Model. The app cannot open this: the browser hands it over when it likes, or never, and it is spent by one use, not released. `acquire` would be "wait for an event that may never come".
- **What it costs.** `InstallPrompts` appears in the types: `init`'s, `update`'s return type and the subscriptions' (`AppServices` in `src/main.ts`). That is also the gain: leave `resources` out of `src/entry.ts` and it does not compile.
- **It is still state outside the Model,** the second piece after the microphone's streams. `update` and the view cannot reach it: they are not Effects and cannot ask for a service.
- **Where.** THE HELD EVENT in `src/install.ts`; `resources` in `src/entry.ts`.
- **On Effect UI:** still true, by another route. The service is provided by `Component.provide` on the root component (`App` in `src/main.ts`), where Foldkit took it as `resources` in `src/entry.ts`. The two events are Subscriptions of the root, and the two Commands are `Command.Service` classes whose Layers are provided with it. The requirement is inferred and no longer written into three types by hand. No lint rule refuses a module variable now, so review does. It is the only state outside the Model that is left: the microphone's set of streams is gone ("A live resource is a scoped Effect inside a Subscription", under "Effect UI").

### The waiting line and the failure line are on the tuner's screen (2026-11-30, look)

- **What changed (0.14.0).** "Waiting for the microphone…" and the sentence that says why the microphone could not be opened are drawn on the dark screen, where the note and the detail line go. From 0.7.2 they had a block of their own by the On / Off button, with its room always kept ("A line that comes and goes must have its room kept", below).
- **Why the screen.** The two lines belong to `Starting` and `Failed`, and in exactly those states the screen shows no reading: no note, no detail line, no needle marker. The screen has a fixed height (`h-[165px]`), so words on it cannot move the page, and no room has to be kept anywhere.
- **How they are placed.** The note and the detail line sit in a block of their own, `readoutView`, 80 pixels tall in every state. The lines are in a layer laid over it (`messagesView`: `absolute inset-0`), which takes no room. Measured in headless Chrome while listening: every part of the screen and of the controls is where it was before, to a tenth of a pixel, at 375 and 1280 px.
- **What it gives back.** The pedal is 398.5 px tall at 320, 375 and 1280 px, in every state, the height it had before 0.7.2. A phone's pedal had been 466.5. What is under the tuner starts at 494.5 px (320 and 375) and 531.5 (1280), off, waiting and failed alike. The screen is 165 px in all three.
- **What it costs.** The On / Off button is back where it was before 0.7.2 (`mt-8`), 11.5 px lower on a desktop than in 0.7.2 to 0.13.0, when it was raised to make room for a line beside it.
- **The type.** The detail line's: monospaced, 13 px, on lines 16 px tall, centred. A monospaced letter is 0.6 of the type size wide in nearly every font, so the number of lines can be worked out, which it cannot for the system's own font. The longest sentence (`BUSY`) is two lines at 1280 px, four at 375 and five at 320, which is all of the 80 px.
- **A long message from the browser** (an `Unexpected` failure shows the browser's own text, of any length) is cut after five lines with an ellipsis (`line-clamp-5`), and a word too long for a line breaks inside itself (`wrap-anywhere`). Tried with 200 characters: four lines and whole at 1280 px, five lines and cut at 375 and 320. The cut is for the eye only: the whole text is in the page and a screen reader is given all of it. The same text goes to Sentry in full.
- **The colours, measured.** The waiting line is the screen's own light text at the detail line's strength: 11.7 to 1 against the lightest ground under it. The failure line is `failure` in `src/styles.css`, now a light red, `oklch(0.76 0.14 26)`: 8.8 to 1. 4.5 is asked for. The screen's ground is a gradient, lightest at the bottom right, and for light text the lightest ground is the worst, so that is what the text is measured against: its own colour made transparent, a screenshot of its box, the lightest pixel. The near-black red the line had on the pedal was made for a light ground and cannot be read on a dark one.
- **Colour is not the only sign of a failure.** The sentence says what is wrong and what to do, it stands where a note would be, the power light is dark and the button is back to "On / Off". No icon or leading word was added: the design has none.
- **Screen readers lose nothing.** The waiting line is still a `status` region that is in the page from the first drawing, empty, prerendered file included. The failure line is still an `alert`. Neither is inside anything `aria-hidden` (the needle bar and its numbers are siblings of the readout), and the region that speaks the note is outside the screen, so nothing is said twice. Read from the markup and pinned in `src/scene.test.ts`. Not heard with a screen reader.
- **The settings menu covers no message now.** Its panel opens under the three dots, over the foot of the pedal, where there is nothing left to cover. Seen at 320, 375 and 1280 px with the failure line showing.
- **The words can still be selected.** The screen is `pointer-events-none`, which would have made a browser's error message impossible to copy. The two paragraphs take the pointer back (`pointer-events-auto`).
- **Where.** `readoutView`, `messagesView`, `startHintView` and `failureView` in `src/view.ts`; `--color-failure` in `src/styles.css`; "the waiting line and the failure line are on the screen" in `src/scene.test.ts`; "has the status region inside the screen" in `src/entry.server.test.ts`; the design is `docs/superpowers/specs/2026-11-26-layout-follow-ups-design.md`.

### The page has no minimum width (2026-11-30, layout)

- **What changed (0.14.0).** `min-w-[360px]` is gone from `PAGE_CLASS`. With it, a window narrower than 360 px scrolled sideways.
- **Why it matters.** WCAG 2.1's success criterion 1.4.10 (Reflow) asks that content work at a width of 320 CSS pixels without scrolling in two directions. That is not only an old phone: a desktop browser 1280 px wide, zoomed to 400% by someone with low vision, is a 320 px window.
- **A 320 px window is 305 px where scrollbars take room.** Windows and most Linux desktops, which is where the zoomed case lives. So everything was measured at both widths (Playwright hides scrollbars unless launched with `ignoreDefaultArgs: ['--hide-scrollbars']`).
- **What stopped fitting on the tuner, and the smallest change for each.** All of them apply below 360 px only (`min-[360px]:` puts back what was there), so nothing moves from 360 px up: measured.
  - The longest tuning label, "Chromatic: Any Instrument" (177 px), was cut with an ellipsis: the list gives a label 168 px and the picker's button 140. Below 360 px a label wraps. The button is two lines tall while Chromatic is chosen, and the row of controls lines its buttons up at the top there, or the grid stretched the settings button's frame into an empty box.
  - Six string chips at 12 px of side padding are 258 px, and the pedal gives them 248. The sixth went to a row of its own. Below 360 px the padding is 8 px: 210 px, which also fits the 233 left beside a scrollbar. A smaller gap between the chips was tried first: it fits 320 (238 px), and by the sums not 305.
  - The detail line ("110.0 Hz · 0 cents · in tune", 218 px at 13 px type) wrapped onto a second line, which was drawn over the needle. It is `whitespace-nowrap` now, at every width, and 12 px below 360. A line with a four-figure frequency measured 209 px against the 208 the screen gives it, and the longest there can be is about 216 by the sums. The rest runs into the screen's own padding, 16 px a side, evenly on both sides: a centred grid item wider than its cell overflows on both sides, not only to the right.
  - The longest failure sentence needed six lines of 13 px type beside a scrollbar, one more than fit. The two lines take the detail line's size, 12 px below 360: five lines, with and without the scrollbar.
- **The other screens needed nothing.** How-to, Built With, Privacy, the not-found page and the crash screen were looked at and measured at 320 px: no sideways scroll, nothing over the edge, nothing cut.
- **Not changed.** The footer's last row breaks after a divider at 320 px, which leaves a "|" at the end of a line. It did the same inside the 360 px page.
- **Tailwind still writes the old rule.** `.min-w-\[360px\]` is in the built stylesheet because comments and a test name it, and Tailwind reads comments ("Tailwind reads comments and documents as if they were markup", below). Nothing uses it.
- **Where.** `PAGE_CLASS` in `src/layout.ts`, pinned in `src/layout.test.ts`; `stringView`, `controlsView`, `tuningPickerView`, `readoutView` and `MESSAGE_CLASS` in `src/view.ts`; "below 360 pixels…" in `src/scene.test.ts`.

### The open list's rows are shorter from 640 pixels up (2026-11-30, look)

- **Symptom.** Since the tuner moved to the top of the page the open tuning list had 361 px above the picker in a window 1366 by 768 and needed 396, so the banjo, the last of eleven, was out of sight. The same at 1024 by 768, 1280 by 720 and 1280 by 600.
- **Fix (0.14.0).** A row has 4 px of padding where it had 6, from Tailwind's `sm` width up (`sm:py-1`): 30.5 px a row, and 352 for the list. Below 640 px a row is as it was, 34.5 px: on a phone it is pressed with a finger, and it was already under the 44 px usually asked of a touch target.
- **Where all eleven show now, measured in headless Chrome with the page not scrolled.** 1920 by 1080, 1440 by 900, 1366 by 768, 1366 by 657, 1280 by 720, 1280 by 600, 1024 by 768, 820 by 1180, 768 by 1024 and 640 by 768. On a phone held upright, from about 800 px tall: 430 by 932, 414 by 896, 390 by 844, 375 by 812 and 360 by 800, which open downwards and were whole before too.
- **Where the list still scrolls, with its soft edge.** A short phone: 375 by 667 and 360 by 640 (324 px for a list of 396), and 320 by 568 (324 for 418: the first label is two lines there). A phone on its side: 667 by 375 and 844 by 390 (323 for 352). And any window once the page is scrolled far enough to take the room above the picker away.
- **There are 9 px to spare at laptop height.** A twelfth tuning will not fit.
- **Weighed and left: a list that covers its own button.** See "A Listbox cannot be asked to cover its button", under Foldkit and Effect.
- **Where.** `itemToConfig` in `tuningPickerView`, `src/view.ts`; "a row of the open list is shorter from 640 pixels up" in `src/scene.test.ts`.

### The footer starts below the first screen, and a phone shows no sentences (2026-12-02, layout)

- **What changed.** Three edits by Kevin's hand in Zed, version 0.17.0, reviewed and shipped as they were but for two redundant classes.
- **The `<main>` is at least a window tall** (`min-h-screen` in `MAIN_CLASS`), on every page. With the header above it, the footer starts exactly one window below the top of the `<main>`: measured at six window sizes, `footer top = header height + window height` on the home page and the not-found page. The first screen is the brand, the tuner and what is under it.
- **So every page scrolls,** the not-found page included, with three lines on it and a scrollbar. That is the price, and it was the intention.
- **On a phone the two sentences under the tuner are not shown.** Below 640 pixels the paragraph is `sr-only`: one pixel, clipped, still in the page. A screen reader reads it and a search engine finds it, and the page's description in the `<head>` is the same text at every width. From 640 pixels up `sm:not-sr-only` shows it again, at 90% opacity.
- **Two classes of the hand edit were taken out, with no change on screen:** `sm:block` (a paragraph is a block) and the first of two `mt-7` (a clipped one-pixel element needs no space above it). Measured before and after at 320, 390, 639, 640, 1024 and 1440 pixels: the same boxes, and 28 pixels above the paragraph wherever it shows. `sm:mt-7` is needed: `sm:not-sr-only` sets the margin to nothing, and the build puts the margin rule after it.
- **Text that is hidden from the eye on a phone is a risk with a search engine,** which reads the phone's page first and may give less weight to what a visitor cannot see. Not measured. The description in the `<head>` and the how-to page do not depend on it.
- **The brand is 18 pixels on every window.** It was 22 from the `lg` width up. The header has 32 pixels above it on a phone, where it had 16.
- **On an iPhone the open note now covers most of the tuner.** It opens upwards from the row under the tuner, and on a phone the paragraph is no longer between the two. Seen in headless Chrome at an iPhone's size: the note covers the foot of the screen, the chips, the list and the On / Off button, until it is closed. In the backlog.
- **The link-preview picture is a little out of date:** it shows the brand at 22 pixels. Not retaken.
- **Checked.** `layout-edits-2.ts` in the session's smoke folder measures the paragraph, the brand and the footer at six sizes. The other browser checks pass unchanged, the sideways-scroll check among them.
- **Where.** `MAIN_CLASS` in `src/layout.ts`; `tunerPageView` in `src/view.ts`; `src/header.ts`. Tests: `src/layout.test.ts`, and "the sentences about the site" in `src/scene.test.ts`.

### The layout is full width and left aligned, by Kevin's hand (2026-11-30, layout)

- **What changed.** Kevin edited the layout himself, in his editor against the dev server, and this entry records the result. Every screen was one centred column 600 pixels wide. Now the page fills the window, with side space that grows with it (`page-x-padding`), and each piece of content sets its own limit: the tuner 600 pixels, running text a readable line length (`max-w-prose`), the Built With cards the full width.
- **The home page leads with the tuner.** The two sentences about what it is come after, with a link named "Instructions". The same two sentences are the page's description for search engines (`TUNER_TEXT` in `src/view.ts`).
- **The brand** is small capitals in the monospaced face and the accent colour. The page's text is still "OK Tuner": `uppercase` is only how it is drawn.
- **Headings are in title case,** small words in lower case ("How to Use the Tuner", "What is Saved on Your Device"). The tab titles were left as they were.
- **The footer's "Learn More" link became a "Privacy" link** in the second row.
- **Below 360 pixels the page scrolls sideways** (`min-w-[360px]`). Before, it fitted a 320 pixel window. Undone in 0.14.0 ("The page has no minimum width", above).
- **What it costs.** The link-preview picture is a screenshot of the old home page until it is retaken (`bun run og:image`, after the new look is live).
- **The open tuning list scrolls again at laptop height.** With the tuner at the top of the page there is less room above the picker, which is where the list opens. Measured in headless Chrome: the list needs 396 pixels and gets 361 in a window 1366 by 768 (ten of eleven tunings show) and 324 at 375 by 667. The scroll shadow added in 0.7.2 shows that there is more. Since 0.14.0 the rows are shorter from 640 pixels up and the list shows whole at laptop height ("The open list's rows are shorter from 640 pixels up", above).
- **Where.** `src/layout.ts`, `src/header.ts`, `src/footer.ts`, `src/page/`, `tunerPageView` in `src/view.ts`, `page-x-padding` in `src/styles.css`.

### Page speed is measured, on the live site only (2026-11-29, analytics)

- **Why.** Kevin asked for Vercel Speed Insights, to see how fast the site is for the people using it, and switched it on for the project in Vercel himself. The site already counted visits, and this follows that closely: one more script from the site's own address, on the same hostnames, started from `src/entry.ts`.
- **What is sent,** by Vercel's documentation: with each measurement the page's address and route, the timing and the page element it came from, the speed of the connection, the country, and the kind of device, operating system and browser. Vercel says it is not tied to a visitor or an IP address.
- **One rule says where.** `countsVisitsFrom` became `measuresFrom`, and both start functions ask it. Two copies of a hostname rule would drift, and the Privacy page describes one site.
- **The script's address is given by hand.** The package has no `mode` option. It reads `process.env.NODE_ENV`, and for `development` or `test` it loads a debugging script from `va.vercel-scripts.com`. `scriptSrc: '/_vercel/speed-insights/script.js'` wins over that guess in every build. A production build by Vite folds the guess to "production" anyway, so this is a second lock, not the only one.
- **The app tells the script each page's route.** The script files a measurement under its address by itself, but the route, the page as the app names it, is only ever what the app writes on the script's tag. Vercel's dashboard lists measurements by route and by path, and its documentation does not say what the route list shows when no route was given. So the route is given at the start and written again on every change of address: the page's own path, and `/[...not-found]` for every address that is no page.
- **Why that is not a Command.** A change of address is heard from the browser's Navigation API (`currententrychange`), in plain code. The Foldkit way would be a Command returned on `ChangedUrl`, and it was decided against for the reason the visit counts are not a Command: measuring is not part of what the app does and nothing in the Model depends on it. It would also have needed a Message for the result and the script's handle kept outside the Model.
- **Tried and wrong: giving the route once.** With the route set at the start and never again, a browser check showed every page reached by a link filed under the page the visit began on.
- **What it costs.** The app's script grew by 3.1 kB (0.7 kB as gzip). Vercel's script is a separate 20 kB file (7.3 kB when compressed with gzip here), fetched on the live site only. Vercel's pricing page gives the free tier 10,000 measurements over thirty days, shared by every project of the team, and says collection pauses for at least fourteen days once that is passed, with no charge. Vercel's documentation expects three to five from a visit, and each change of page that is measured adds more. No sample rate is set, by decision.
- **Where.** `src/analytics.ts`; `src/page/privacy.ts`; `AGENTS.md`, "Privacy"; `docs/superpowers/specs/2026-11-26-speed-insights-design.md`.
- **On Effect UI:** still true. `measuredRouteOf` works the route out from the address with the port's `hrefToAppRoute`. Where this entry says the Foldkit way would be a Command returned on `ChangedUrl`, the Message is now `ChangedRoute`, and the reasoning is unchanged. One difference in what is filed: `/how-to/` is now measured and counted as `/how-to`, because the Router rewrites the address.

### A chosen tuning changes only the tuning (2026-11-28, tuner)

- **What was tried.** 0.9.0 made the tuning picker work while the tuner is off, and made a choice of tuning switch the tuner on: from `Off` and from `Failed`, by the same code as the On / Off button ("Choosing a tuning switches the tuner on, by the same code as the button", below). 0.10.0 made the settings menu work while off as well, without starting anything.
- **What it cost.** Kevin's reasons for undoing the second half, the same day, agreed with the session that briefed the work. Choosing from a list is a preference: having it open the microphone, and on a first visit bring up the browser's permission prompt, is a side effect nobody asked for, and sits badly with a site that says the tuner listens only while it is switched on. It caused a confusion at the button: pick a tuning, press On / Off meaning to switch on, and switch it off, because the choice had already started the tuner and the button is a toggle. The two controls of the row disagreed: changing A4 did not start the tuner and choosing a tuning did, and the code, the tests and the how-to page each had to explain why. A screen reader's user was told nothing when a choice started the tuner. And the saving was small: the tuning is remembered, so a returning visitor presses On / Off anyway.
- **What 0.11.0 does.** A chosen tuning is stored and saved, in every state, and nothing else changes. That includes `Failed`: a choice no longer tries the microphone again, and On / Off still does. The tuner, and with it the microphone, starts from the On / Off button and from nothing else.
- **What was kept.** The picker and the settings menu can be used in every state but `Booting`, by the one rule `areControlsDisabled`, and look as they did. A choice of the tuning already chosen still arrives and is still saved. `startTuner` is still the one piece of code that starts the tuner.
- **The code.** `switchOn`, the step that said which states a start may come from, had one caller left and is gone. The `ClickedPower` handler is again one exhaustive `TunerState.match` with a line for each of the five states, so a sixth state is a compile error there, which the `matchOrElse` it replaced would have let through. `foldTuningListboxOutMessage` is one step and never reads `model.tuner`, which is what makes "in every state" true without a `match`: there is no state for it to get wrong. `applyA4Input` was already so.
- **The tests were turned round, and failed first.** The 0.9.0 stories compared a choice with a press of the button. They now compare the whole Model after a choice with the Model before (only `tuningId` may differ), name every Command with `Command.expectExact`, and ask the managed resource whether the microphone is wanted, in seven states. Run against the 0.10.0 code, 14 failed (10 stories and 4 scenes), every one in `Off` or `Failed`. The rows for `Booting`, `Starting` and `Listening` passed already, as they should: a choice changed only the tuning there before.
- **Seen in headless Chrome,** on the built pages with the site's headers. Tuner off: "Bass - Standard" chosen by mouse, then "Bass - 5-string" by keyboard. 1.6 seconds after each (longer than the slow-start timer) the button was unpressed and not busy, the chips had changed and kept their dimmed look, the choice was saved and survived a reload, and `getUserMedia` had not been called. One press of On / Off then started the tuner on the five-string bass with one request. With no microphone: On / Off showed the sentence after one request, a choice of tuning left the count at one and the alert in place (it was not removed and put back), and On / Off made the second request. With the microphone's answer held back three seconds: a choice made during the start changed the chips under the waiting line and asked for nothing more.
- **Words a visitor reads.** The how-to page's first paragraph: "You can choose your tuning and reference pitch first. Then press On / Off to switch the tuner on. The first time, your browser asks to use the microphone." The Privacy page: "The tuner listens only while it is switched on, and only the On / Off button switches it on." The second half of that sentence is a promise, so a later second way to start the tuner changes the Privacy page.
- **What a screen reader is given.** After a choice, focus is back on the picker, whose name is the new tuning ("Tuning: Bass - Standard", focused, in Chrome's accessibility tree). Nothing else has changed, so nothing else needs saying. The backlog's item about a start that was not announced went with its cause, and so did the one about On / Off switching off after a choice.
- **No hint was added to the pedal.** Off with a tuning chosen is the picture of a first visit with other letters on the chips: dimmed strings over an unpressed "On / Off". Looked at on screenshots at 1280 and 375 px.
- **Where.** `foldTuningListboxOutMessage`, `startTuner` and the `ClickedPower` handler in `src/main.ts`; "choosing a tuning never starts the tuner" in `src/story.test.ts`; "controls" in `src/scene.test.ts`; `src/page/howTo.ts` and `src/page/privacy.ts`; the design is `docs/superpowers/specs/2026-11-26-tuning-choice-does-not-start-design.md`.
- **On Effect UI:** still true. The handler is `PickedTuningSelect` in `src/tuner.ts`, which does not read `$.model.tuner`. The tests are "choosing a tuning never starts the tuner" in `src/tuner.story.test.ts`, which now reads which Subscriptions are listed where it asked the managed resource, and "controls" in `src/tuner.scene.test.ts`. What a screen reader is given changed: the picker is a combo box named "Tuning" whose value is the tuning, not a button named "Tuning: Bass - Standard". And one thing is new: a letter typed on the closed picker is a choice ("The kit's Select", under "Effect UI").

### The settings menu works while the tuner is off, and never starts it (2026-11-28, tuner)

- **Superseded in part by 0.11.0.** Where this entry says that a tuning starts the tuner, that the two controls differ, or quotes the Privacy page's sentence about what switches the tuner on, it describes 0.10.0. Since 0.11.0 neither control starts the tuner, and that sentence was rewritten ("A chosen tuning changes only the tuning", above). Everything it says of the menu itself still holds.
- **What changed.** Until 0.10.0 the three-dot menu, which holds A4, was disabled unless the tuner was listening, as in the original. A returning visitor could not see or change their A4 without switching on and answering the microphone prompt. Kevin's answer to the backlog's question: it should work while the tuner is off, without starting the tuner.
- **Only the view changed.** `applyA4Input`, the Popover's fold and its `Closed` handler never read the tuner's state: the menu was held back by `isDisabled: !display.isListening` alone. `update` does today what it did before, in every state.
- **One rule for the row of controls.** `areControlsDisabled` in `src/view.ts` returns `display.isBooting`, and the picker and the menu both read it, for `isDisabled`, for their classes and for the picker's caret. Before, the picker's rule was written inline three times and the menu had another. The On / Off button keeps its own rule: it is also disabled while starting.
- **Why A4 does not start the tuner, when a tuning does.** A choice of tuning says "I want to tune now". The reference pitch is a preference. It is also typed a digit at a time, and every value in range applies as it is typed, so there is no one Message that is "the choice", and a start can bring up the browser's microphone prompt, which would open over a half-typed number. The cost is two neighbouring controls that differ. Accepted.
- **Escape puts back what was half typed, not what was applied.** With "44" in the field, Escape (or Tab, or a click outside) closes the menu and the field reads 440 next time. A value in range has already been applied and saved when it was typed, so Escape after "442" leaves A4 at 442. Seen in headless Chrome with the tuner off. It was the same while listening.
- **While starting, and when a start finishes.** The menu opens while the browser is still asking for the microphone, and A4 can be changed then. When the microphone opens the tuner starts listening under the open menu: the panel stays, and focus stays in the field (seen with the microphone's answer held back three seconds).
- **After a failure.** The menu works, the failure line stays where it is, and using the menu does not try the microphone again (one `getUserMedia` call, before and after).
- **A microphone lost with the menu open.** The backlog had this as a defect: the panel stayed open under a button that had just become disabled and still said it was expanded. Now the button stays enabled, so there is nothing wrong left: the panel stays open with focus in the field and the half-typed text in it, a value typed then applies and is saved, Escape closes it with focus back on the button, and the "microphone was disconnected" line shows beside it. A failure does not close the menu on purpose: it would drop what the person was typing because of something that happened elsewhere.
- **How it looks.** The three dots at the strength of the picker's text (`text-blue-100/80`), the pointing hand and a brighter icon under the pointer, whenever the menu can be used, off included. A tenth of that, with the ordinary cursor, only while booting. The hover colour is new for this button in every state. What says the tuner is off is the rest of the pedal. Looked at on screenshots at 1280 and 375 px.
- **What a screen reader is given.** While off the button is "Tuner settings", not disabled, not expanded (Chrome's accessibility tree). Open, it is expanded, the panel is a group of the same name and the field is "A4 (Hz)", focused. None of the names changed.
- **Words a visitor reads.** The how-to page's tip about the menu and the Privacy page's sentence about what switches the tuner on were read against the new behaviour and left as they are: both are still true, because A4 does not switch anything on.
- **Where.** `areControlsDisabled`, `settingsMenuLook` and `settingsMenuView` in `src/view.ts`; the comments at `applyA4Input` and `foldA4PopoverOutMessage` in `src/main.ts`; "the settings menu while the tuner is ..." in `src/story.test.ts`; "controls" and "the settings menu, with the tuner ..." in `src/scene.test.ts`; the design is `docs/superpowers/specs/2026-11-26-settings-while-off-design.md`.
- **On Effect UI:** still true. The handlers are `UpdatedA4Input` and the two `Requested...SettingsPopover` handlers in `src/tuner.ts`, and none reads the tuner's state. The panel is a dialog that is not modal, where it was a group, and the control's input is `disabled`, not `isDisabled`. Tab from the field now closes the menu and goes on to On / Off, and Shift+Tab leaves it open behind the settings button ("Tab in a popup is the browser's own", under "Effect UI"). Closing still puts a half-typed value back.

### Choosing a tuning switches the tuner on, by the same code as the button (2026-11-28, tuner)

- **Superseded in part by 0.11.0, the same day.** A choice no longer switches the tuner on, from any state, and `switchOn` is gone ("A chosen tuning changes only the tuning", above). What still holds from this entry: the picker works whenever the app is running, it is disabled only in `Booting`, it looks as described, and `startTuner` is the one piece of code that starts the tuner. The bullets below are as they were written for 0.9.0.
- **What changed.** Until 0.9.0 the tuning picker was disabled unless the tuner was listening, as in the original. Someone who wanted the bass had to switch on and answer the microphone prompt first. Kevin's answer to the backlog's question: the picker should work while the tuner is off, and it is reasonable that changing it turns the tuner on. Both were built.
- **One piece of code starts the tuner.** `startTuner` in `src/main.ts` makes the start (count it, move to `Starting`, return the timer). `switchOn` says which states a start may come from: `Off` and `Failed`, and nothing in `Starting`, `Listening` or `Booting`. The On / Off button's handler is "listening: switch off; otherwise `switchOn`", and a chosen tuning is "store and save, then `switchOn`" (`Update.combine`). The stories compare the two: a choice must give the Model and Commands that `ClickedPower` gives on the same Model, plus the tuning and the save.
- **Why not send `ClickedPower` from the picker.** A Message is a fact, and no button was clicked. It would also switch a listening tuner off.
- **What counts as a choice.** Any option clicked, or chosen with Enter or Space, the current tuning included ("A Listbox reports a choice of the option already chosen", below). Opening the list, the arrow keys, the pointer over an option, Escape and a click outside start nothing.
- **After a failure a choice tries again,** as the button does. With no microphone, each choice asks the browser once more and the sentence is shown anew (seen in headless Chrome: two requests, the alert inserted twice).
- **While starting or listening a choice changes only the tuning.** The picker is not disabled during a start: it would flicker for the tenth of a second a start takes.
- **The picker is disabled only in `Booting`,** when the page is still the build's drawing ("A prerendered page looks ready before it is", below). With the script held back 2.5 seconds in headless Chrome, a click on the picker in that time opened nothing, and the picker came alive when the app did.
- **How it looks.** Full-strength text, the pointing hand and a brighter text under the pointer whenever it can be used, off included. Dimmed only while booting. What says the tuner is off is the rest of the pedal: the dark light, the empty screen, the dimmed chips. Looked at on a screenshot at 1280 and 375 px. The hover colour is new in every state: the picker had none.
- **Where a visitor is told.** The how-to page's first paragraph, and one sentence on the Privacy page, which still says the tuner listens only while it is switched on. Nothing was added to the tuner's face: the "Starting…" button and, after 1.2 seconds, the waiting line already say what is happening, whichever control started it (seen with the microphone's answer held back three seconds).
- **What a screen reader is given.** While off the picker is no longer exposed as disabled (Chrome's accessibility tree), and its name is unchanged. After a choice, focus is back on the picker's button. Nothing announces that the tuner has started, as nothing does after a press of the button beyond the button's own state (`docs/backlog.md`).
- **The settings menu was left alone then.** It followed in 0.10.0, without starting the tuner ("The settings menu works while the tuner is off, and never starts it", above).
- **Where.** `startTuner`, `switchOn`, `foldTuningListboxOutMessage` and `ClickedPower` in `src/main.ts`; `tuningPickerView` and `tuningPickerLook` in `src/view.ts`; "choosing a tuning while the tuner is not on" in `src/story.test.ts`; "controls" in `src/scene.test.ts`; the design is `docs/superpowers/specs/2026-11-26-picker-while-off-design.md`.

### What is still unheard (2026-11-27, screen readers)

Version 0.8.0 made the tuner usable without sight, and nobody listened to it: no screen reader was to hand. What was checked is what a screen reader is given (Chrome's accessibility tree, the ARIA and HTML specifications, how `@foldkit/ui` wires its components). What a screen reader says was inferred. A person with VoiceOver (macOS and iOS), NVDA (Windows) or TalkBack (Android) should check these first, in this order:

1. **Is the reading spoken at all, and once?** Switch on, play one string and hold it. Expected: the note and its state once, about a third of a second after the note shows ("A2, in tune"), and nothing more while it rings. Not the note alone, not twice, not the cents.
2. **Turning a peg.** Bring a flat string up to pitch. Expected: "flat" first, then "in tune" as it arrives, each once. Listen for announcements piling up behind the playing: a tone crossing the edge every 0.6 seconds produced seven or eight announcements in five seconds (`docs/backlog.md`).
3. **Silence, then the same string again.** Expected: nothing said when the sound stops, and the same words again on the next pluck. This rests on a screen reader not reading out a region that has been emptied and reading it again when the same text returns, which the specification implies and which was not heard.
4. **How a sharp note is said.** "F sharp 3, in tune" was written in words on purpose. Check that it does not come out as "F sharp three sharp" where the second word could be taken for part of the note, and how "E2" is said ("E two" is what is wanted).
5. **The picker.** Expected on focus: "Tuning: Guitar - Standard" and that it is a button that opens a list. Since 0.9.0 it is not "dimmed" or "unavailable" while the tuner is off. Since 0.11.0 a choice there changes the tuning and nothing else: listen for the picker's new name after the choice, and for nothing more, since the tuner stays off until On / Off is pressed. On opening: "Tuning", list box, the chosen tuning, its place among eleven. Check that the chosen tuning is not said twice.
6. **The settings menu.** Expected on opening: focus in the field, "A4 (Hz)", its value, and that it can be edited. Escape, Tab and Shift+Tab should each land on "Tuner settings", collapsed. On a phone there is no Tab key: check that swiping out of the menu leaves it in a sensible state.
7. **The string chips.** Moving through them should read "E2", "A2" and so on, in a list called "Strings", with "current" on the lit one. `aria-current` is in the page on that chip, and Chrome's DevTools protocol does not list it among a node's properties, so that Chrome passes it on was not confirmed from this side.
8. **The open list and menu in reading order.** They sit at the start of the document (`docs/backlog.md`). Check that reading on from the open list does not strand the user above the header.
9. **Braille.** The same text goes to a braille display. "F sharp 3" will be long there.
10. **Voice control.** Saying "click Guitar Standard", or "click Tuning", should reach the picker: its name contains the words on it.

- **Where.** The backlog's "Screen readers and keyboard" section holds the known limits. The design is `docs/superpowers/specs/2026-11-26-screen-readers-design.md`.
- **On Effect UI:** items 1 to 4, 7 and 9 stand as written: the live region, the chips and the spoken words did not change, and the browser checks found the same regions and the same announcements on both builds. Items 5, 6 and 8 describe the Foldkit controls and are replaced by the six below, which are what 0.18.0 changed and nobody has heard. Item 10 changed too: the picker's name is now "Tuning" alone, so "click Tuning" should reach it, and whether "click Guitar Standard" still does was not tried. With VoiceOver (Mac and iPhone), NVDA and TalkBack:
  1. **The picker.** Is "Tuning", then "combo box", then the tuning spoken, and the tuning once?
  2. **The open list.** Is each tuning spoken as the arrows move, with its place ("3 of 11") and "selected" on the chosen one? On a phone, can the options be swiped through and one chosen with a double tap?
  3. **A letter typed on the closed picker.** The tuning changes with the list closed. Is the new tuning spoken?
  4. **The settings menu.** What is spoken on entering: "Tuner settings, dialog", then "A4 (Hz)" and the number? Is anything spoken twice?
  5. **Shift+Tab from the A4 field.** Focus goes to the settings button and the menu stays open. Is "Tuner settings, button, expanded" spoken, and is it clear that the menu is still open?
  6. **The Add to Home Screen note on an iPhone.** The same two questions as for the menu: what is spoken on entering the dialog, and is anything spoken twice?
- **Not on the list: a failed tuner.** Its panel is an alert whose heading also takes focus, which may be spoken twice. It cannot be made by hand, so a person cannot be asked to listen for it.

### The tuner says the note and which way it is off, a third of a second late (2026-11-27, screen readers)

- **Symptom.** A screen reader's user heard the note's name and nothing about which way to turn the peg. Only the big note was a live region, because the line with "sharp" and "flat" in it changes twenty times a second.
- **Fix.** One polite live region, off screen, says the note and one of three states: "E2, flat", "E2, in tune", "E2, sharp". Never the cents. Its text changes only when the note and state on the screen have been the same for seven readings in a row (Kevin's decisions: on a change of state, by the display's own rule for in tune, without chatter at the edge, one region, in the Model).
- **Why it is in the Model.** "The same for seven readings" is memory, and a view has none. The `Listening` state holds an `announcer`: what is spoken, the candidate, and how many readings the candidate has held. `update` steps it once for each reading (`stepAnnouncer`). Time is counted in readings, so there is no timer and no clock, and a Story test plays any stretch of time by sending readings.
- **Why seven.** A reading comes every 50 ms, so seven is 0.3 seconds from the first to the last and 0.35 from the last reading that showed something else. A string at the edge of in tune flips within a few readings. The first readings after a pluck are unsteady. And it is short enough to hear "in tune" while still near where the peg stopped. It also sets the most the region can say: one change every 0.35 seconds.
- **What was measured,** in headless Chrome with tones 5.5 cents sharp of A2, the edge between "in tune" and "sharp", for five seconds each. Held steady: one announcement, or two when the reading drifted across the edge once. Wobbling across the edge 2.5 times a second: the word on the screen changed 24 or 25 times, the region once. Wobbling 0.8 times a second, so that each state lasts 0.6 seconds: seven or eight announcements, 0.5 to 0.7 seconds apart. The same over several runs.
- **Silence.** The screen holds a note through 0.6 seconds of quiet and then clears. The announcer follows the screen: nothing changes while the note is held, and when the screen clears the region is emptied. Emptying is not read out (removed text is not among the changes a live region announces by default), and because the region is then empty, the next note is spoken even when it is the same note in the same state.
- **Why not `role="status"`.** The waiting line already is the page's status region. `aria-live="polite"` with `aria-atomic="true"` is what the note had, and Chrome exposes both regions as polite and atomic.
- **The note and the detail line are ordinary text now.** They can be moved to and read, cents included, and are never announced on their own.
- **Not heard.** See "What is still unheard", above.
- **Where.** `src/intonation.ts`; `shownAnnouncement`, `hearPitch` and `hearNothing` in `src/main.ts`; `announcementView` in `src/view.ts`; "what is spoken" in `src/story.test.ts`.

### In tune is decided in a file of its own, for the view and for `update` (2026-11-27, tuner)

- **What changed.** The rule of the entry below ("In tune is decided on the number as shown") was in `src/view.ts`. `update` now needs the same answer, for what a screen reader is told, and `src/main.ts` cannot import the view, which imports it. A second copy in `main.ts` is how the number and the word came apart before 0.7.2.
- **Fix.** The rule moved to `src/intonation.ts`: `IN_TUNE_CENTS`, `wholeCents`, the green zone's edge, and `intonationOf`, which answers flat, in tune or sharp. The view's word, its two colours, and the announcement all come from that one function. `IN_TUNE_CENTS` is no longer exported from `main.ts`.
- **The rule to keep** is the same: nothing else compares cents with `IN_TUNE_CENTS`.
- **Where.** `src/intonation.ts` and its test; `toDisplay` in `src/view.ts`.

### A control is named by its content, and the extra word goes off screen (2026-11-27, screen readers)

- **Symptom.** The tuning picker was called "Tuning" and nothing said which tuning. It showed "Guitar - Standard".
- **Cause.** The Listbox was given `ariaLabel: 'Tuning'`, which it writes as `aria-label` on its button. An `aria-label` replaces the name the button's content would give (and so does `aria-labelledby`).
- **Fix.** No label attribute. The button's content starts with the word in a span that is off screen (`sr-only`), then the visible label, so the name Chrome computes is "Tuning: Guitar - Standard": what it is, what is chosen, and the visible words whole and in order, which is what someone using voice control says.
- **The open list** is named by the Listbox after its button, which would say the chosen tuning twice on opening. The word has an id, and the view hands the Listbox an `aria-labelledby` for the list that points at it: the list is "Tuning". This relies on a later attribute replacing the Listbox's own (see "A later attribute replaces the one a component set", below).
- **The settings button** keeps its `aria-label`: it shows only an icon, so there is no content to name it.
- **Where.** `tuningPickerView` in `src/view.ts`; "what a screen reader is told" in `src/scene.test.ts`.
- **On Effect UI:** still true of a button, and no longer of the picker. The picker is a combobox, whose content is its value, so its name is given from outside it: the word "Tuning" sits beside the button and both the button and the list point at it ("A combobox is named from outside it", under "Effect UI"). The kit's `Select` takes no `ariaLabel`: a name is an attribute the app writes on the element it hands the kit.

### A string chip shows a letter and is read with its octave, and a sharp is a word (2026-11-27, screen readers)

- **Symptom.** The two E strings of a guitar read the same, and the banjo's row read G D G B D.
- **Fix.** A chip holds two spans: the letter, hidden from assistive technology, and the note with its octave, off screen. Chrome exposes "E2 A2 D3 G3 B3 E4". It is text inside the chip and not an `aria-label`, because a chip is a list item, not a control, and a label on a plain list item is not reliably read.
- **Why the letter is hidden and the whole name repeated,** where the brief asked only for the octave to be added. A tuning a half step down is D♯ G♯ C♯ F♯ A♯ D♯. A screen reader may say the sign "♯", name it some other way, or pass over it in silence, and "D2" for a D sharp is the wrong note. So what is read is written in words, "D sharp 2" (`spokenNoteLabel` in `src/pitch.ts`), and the announcement uses the same. The cost: if every screen reader reads the sign well, the words were not needed.
- **The lit chip** carries `aria-current="true"`, as before.
- **Where.** `stringView` in `src/view.ts`; `spokenNoteLabel` in `src/pitch.ts`.

### The chosen tuning can be read while the tuner is off (2026-11-27, look)

- **Symptom.** While off, the picker's text was at 5% and the chips' letters at 10%, as in the original: 1.07 and 1.09 to 1. The tuner looked as if it had no tuning.
- **Fix.** The picker's text is `text-blue-100/55`, 5.22 to 1 against the button (4.5 asked for; the live state is 10.5). The letters are at `opacity-70`, 3.44 to 1 against the chip (3 asked for; live is 6.1). The caret fades to 30% while the picker cannot be opened, and the three dots stay at 10%: the icons are what says "not now".
- **How it was measured.** Computed colours composited in a canvas in the page, so alpha and opacity are counted, then the WCAG ratio.
- **Not changed then.** The picker and the menu stayed disabled while off. Since 0.9.0 the picker works while off and is drawn at full strength, 10.53 to 1, and `text-blue-100/55` is its look only before the app is running ("Choosing a tuning switches the tuner on, by the same code as the button", above). The chips are as described here. Since 0.10.0 the settings menu works while off too, and its three dots are at a tenth only before the app is running ("The settings menu works while the tuner is off, and never starts it", above).
- **Where.** `tuningPickerView` and `stringView` in `src/view.ts`; the classes are pinned in `src/scene.test.ts`.

### How dark the failure line has to be (2026-11-27, look)

- **Symptom.** The failure line was `text-red-950` on the pedal. The backlog said about 4.1 to 1. Measured: 3.91 against the darkest ground under it, 4.07 against the lightest.
- **Cause.** The pedal is a gradient, darkest at the foot, where the line sits. There the ground is about rgb(108, 126, 152), and black itself only reaches 5.08 to 1. A colour that reads as red cannot reach 4.5.
- **Fix.** A colour of the project's own, `failure` in `src/styles.css`: `oklch(0.15 0.06 26)`, a red that is nearly black. 4.79 to 1 at the darkest ground, at 1280, 375 and 320 px (two, three and four lines of text). For comparison, the waiting line's `slate-950` is 4.87.
- **How it was measured.** The line's text is made transparent, a screenshot is taken, and the darkest pixel in the line's box is the ground. The text colour is opaque, so the ratio is exact.
- **If the pedal changes,** measure again: there is under half a point of room.
- **Since 0.14.0** the failure line is on the tuner's dark screen and `failure` is a light red ("The waiting line and the failure line are on the tuner's screen", above). No text of ours is left on the foot of the pedal but the badge. What this entry says about the pedal's ground still holds for anything put there.
- **Where.** `failureView` in `src/view.ts`; `--color-failure` in `src/styles.css`.

### In tune is decided on the number as shown (2026-11-26, tuner)

- **Symptom.** A needle at 5.4 cents read "+5 cents · sharp", and one at 5.0 read "+5 cents · in tune": the same number with two different words. A needle a hair flat read "-0 cents", and one a hair sharp "+0 cents". Read from the code first, then seen in headless Chrome with a tone 5.3 cents sharp and one 0.3 cents flat played as the microphone.
- **Cause.** Two rules. The word, the needle's colour and the lit chip's colour came from the needle as the Model holds it, compared with 5. The number was that needle rounded, by `toFixed(0)`, which also writes negative zero as "-0".
- **Fix.** One rule (Kevin's decision): the needle rounded to a whole cent is in tune when it is within `IN_TUNE_CENTS`. `toDisplay` rounds once (`wholeCents`: a half goes away from zero on both sides, and nothing rounds to negative zero) and derives `isInTune` from the result. The detail line prints that number, takes sharp or flat from its sign, and adds a plus only above zero. The marker and the chip read the same `isInTune`.
- **What it changes for a player.** In tune now reaches to just under 5.5 cents either side, where it stopped at 5.0. The green zone of the needle bar is drawn to match, 5.5 either side, from the same constant: at 5 a green needle would have sat outside it.
- **The rule to keep.** Nothing else in the view compares cents with `IN_TUNE_CENTS`. A second comparison somewhere else is how the number and the word came apart.
- **Where.** IN TUNE in `src/intonation.ts` since 0.8.0 (the entry above), before that in `src/view.ts`; "the colours agree" in `src/scene.test.ts`, which checks the number, the word and both colours in one scene for each boundary.

### A line that comes and goes must have its room kept (2026-11-26, look)

- **Symptom.** The "waiting for the microphone" line and the failure line each took their room only when they appeared. Measured in headless Chrome on `main`: the pedal was 398.5 px tall with no line, 450.5 with either at 1280 px, and at 375 px 470.5 with the waiting line and 490.5 with the longest failure sentence, which ran to four lines. The link under the tuner moved down and back by as much.
- **Fix.** Both lines are drawn in one block that always keeps its room (`messagesView`). From 640 px up the block is beside the On / Off button, two lines of text tall, which is the button's own height: the pedal is 399.5 px in every state, one pixel more than before. Below 640 px it is under the button, three lines tall: the pedal is 466.5 px in every state.
- **The cost.** A phone's pedal is 68 px taller all the time. In the backlog, with the way out that was weighed and left (showing the lines on the tuner's screen).
- **How the two lines clear the badge.** The badge sits in the bottom right corner, out of the flow. The row carries `pb-3`, which with the pedal's own padding ends the last line of text 2 px above the badge's lettering, so a line may run the full width. On `main` the four-line sentence on a phone ran 6 px into the badge. To make that room on the desktop the button sits 11.5 px higher than it did.
- **What still moves the page.** The longest sentence at 320 px (four lines, where three are kept) and a long message from the browser itself. In the backlog.
- **The room is measured for one font.** Three lines and two are what headless Chrome on Linux needs. A system font with wider letters could need a line more.
- **Since 0.14.0 there is no such room.** Both lines are on the tuner's screen, the block by the button is gone, and the pedal is 398.5 px at every width ("The waiting line and the failure line are on the tuner's screen", above). The rule in the title still holds: the room is now the screen's.
- **Where.** `powerRowView` and `messagesView` in `src/view.ts`; "the room kept for a line" in `src/scene.test.ts`; the design is `docs/superpowers/specs/2026-11-26-rough-edges-design.md`.

### The title does not say "ad-free" or "tracker-free" (2026-11-26, page content)

- **What was asked.** An early backlog item: say "ad-free and tracker-free" in the page title.
- **Decision.** Kevin's, on 2026-11-26: leave the title alone. The site counts visits since 2026-11-25, so "tracker-free" would claim too much, and Sentry attaches an approximate location to an error report ("Sentry attaches a location even when it stores no IP address", below). "Ad-free" is already said where it can be explained: the footer and the Privacy page.
- **Where.** `pageTitle` in `src/view.ts` is unchanged. The backlog item and its note are gone.

### The crash screen is written for a visitor, and announced as an alert (2026-11-26, crash screen)

- **What it replaces.** Foldkit's default crash screen: a white card headed "Application Crash" with the error's message, a pointer to the browser console and a note on how to customise it. It is written for whoever is building the app.
- **What it says.** That the tuner has stopped, and that reloading the page starts it again. One link reloads, one goes to the repository's issues page. No error text, no stack and no Model: Foldkit still logs the error to the console, and the report still goes to Sentry.
- **What it does not say.** That the problem was reported. A report is sent only from the live hosts, and a visitor's browser may block it, so the screen cannot know (Kevin, 2026-11-26).
- **Why an alert and not focus.** A change of page moves focus to the page's heading with a Command. After a crash no Command runs, a view may not touch the DOM, `autofocus` on an inserted element is honoured only while nothing in the page has been focused (seen in Chrome: it took focus on an untouched page and not after a link had been focused), and the Content Security Policy refuses an inline script. `role="alert"` on the heading and the sentence needs none of those: an alert inserted with its text is announced. Seen in headless Chrome: the alert arrives as a new element, not as an old one given a new role. Not checked with a screen reader.
- **Why the reload control is a link.** A button needs either an inline handler, which the policy refuses, or a form, which works but leaves a `?` on the address and replaces a query string. A link to the page's own address is announced as a link, which is what it is.
- **Why there is no footer.** Each of its links would need the `target` described under "A plain link does nothing after a crash", and none is what someone whose tuner has just stopped is after. The version is shown on its own, for someone who writes to us.
- **Why the frame's classes moved to `src/layout.ts`.** The crash screen must look like the site without calling the app's `view`, which may be what threw, and must not fall behind when the look changes. The page ground, the `<main>` and the column are stated once and read by `view`, the header, the footer and the crash screen.
- **Where.** `src/crash.ts`; `crash` in `src/entry.ts`; `src/layout.ts`; the design is `docs/superpowers/specs/2026-11-26-crash-screen-design.md`.
- **On Effect UI:** the words, the alert, the link that reloads and the absent footer stand, and the runtime still logs the failure to the console. Three things changed. There are two cases now, a failed tuner and a failed root ("A failed child is replaced by its fallback, and focus has to be handed to it", under "Effect UI"). When the tuner fails the root is still running and a Command can run, so focus is moved to the panel's heading as well as the alert being given; after a failed root it is the alert alone, for the reasons given here. And there is no default screen behind ours: a fallback that throws leaves the page empty.

### A string chip is keyed by its tuning and its place, not by its note (2026-11-26, tunings)

- **What was wrong.** Each chip's key was its MIDI note. That is unique in every tuning on the list, so nothing broke. But a tuning with two strings on one note would have put two chips with one key in the same row, and Foldkit's differ finds an earlier element by its key: with two alike it can patch the wrong one. It warns about a duplicate key in development only (`warnOnDuplicateKeys` in `repos/foldkit/packages/foldkit/src/snabbdom/init.ts`, behind `import.meta.hot`), so a test run and a production build say nothing.
- **The rule it broke first.** FOLDKIT.md, "View": key by a stable identifier, never by array position, and never from displayed data. The note is what the chip displays.
- **Fix.** `stringKey(tuning, position)` gives `banjo-0`: the tuning's id and the string's place in that tuning. A string has no id of its own, and that pair is what identifies it. The place is safe because a tuning is a constant: its strings are never added to, removed or reordered while the app runs, which is what the rule against positions is about. The place alone would not do: the first string of a guitar and the first of a bass would share a key.
- **What it changes.** On a change of tuning every chip is now a new element, where a chip whose note was in both tunings used to be kept (seen in headless Chrome: none of the old chips survives). The chips hold no state and have no transition, so nothing shows.
- **Not chosen.** An id written on every string in the data: each tuning would become a list of records, for ids nothing else uses.
- **The guard.** A made-up tuning with notes 55, 55, 62, 62 must get four different keys, and so must every tuning on the list. The view cannot be handed a made-up tuning, which is why the key is a function of its own with a unit test, and a Scene test pins that the chips carry what it returns.
- **Where.** `stringKey` in `src/tuning.ts`; `stringsView` and `stringView` in `src/view.ts`; "stringKey" in `src/tuning.test.ts`; the design is `docs/superpowers/specs/2026-11-26-more-tunings-design.md`.

### A tuning follows the instrument: four chips for a mandolin, the banjo's high string first (2026-11-26, tunings)

- **The mandolin.** Eight strings in four pairs, each pair tuned to one note: G3 D4 A4 E5. The tuning lists each pair once, so there are four chips. The tuner hears a note and cannot tell which string of a pair made it, and a player tunes the two one at a time against the same target. Kevin's decision.
- **The banjo.** Five strings in open G: G4 D3 G3 B3 D4. The short fifth string is the highest and sits where a guitar's lowest would, so it is listed first, as a player reads the instrument. The ukulele's high G was already listed that way. `nearestString` takes the nearest note wherever it is in the list. Kevin's decision.
- **The ids** are `mandolin` and `banjo`, in the style of `bass` and `ukulele`: an instrument's usual tuning is named for the instrument, and a variant takes a suffix, as `bass-5` does. An id is saved in people's browsers, so it cannot change later.
- **The notes were checked** against the English Wikipedia articles "Mandolin" and "Banjo" on 2026-11-26. The sentences are quoted in the design.
- **Adding one more.** The steps are in `AGENTS.md`, "Tunings".
- **Where.** `TUNINGS` in `src/tuning.ts`.

### The tuner says what it is waiting for, by the clock (2026-11-26, microphone)

- **Symptom.** While the browser's permission prompt was open, the On / Off button said "Starting…" and nothing else. Someone who had not noticed the prompt saw a tuner that seemed stuck.
- **Fix.** A press that starts the tuner returns a Command, `WaitBeforeSlowStartHint`, which sleeps 1.2 seconds and reports with a Message. If the tuner is still `Starting` then, `update` sets `isSlow` inside that state, and the view shows one line under the button: "Waiting for the microphone. If your browser is asking for permission, allow it." Leaving `Starting`, in any direction, removes it.
- **Why the clock and not the Permissions API.** Kevin's decision. `navigator.permissions.query({ name: 'microphone' })` can say that the person has yet to be asked. The reason given was that Firefox does not support that name. That is out of date: MDN's compatibility data lists it in Firefox from version 132 (October 2024), Chrome from 64 and Safari from 16. The clock still has two things the query has not: it works in a browser older than those, and it also speaks up when a start is slow with no prompt open. Using the query to show the line at once, with the clock as the fallback, is a possible later change.
- **Why the attempts are numbered.** A Command runs to its end once returned, so a timer can report after its start is over. In any state but `Starting` the report changes nothing. But switch the tuner on, off and on again inside 1.2 seconds, and the first timer reports during the second start. Unnumbered, that showed the line for 0.2 seconds on a start that then opened (seen in headless Chrome with the comparison taken out). So the Model counts starts (`startCount`), `Starting` carries its `attempt`, the Command and its Message carry the same number, and `update` acts on a report only for the attempt in progress. `@foldkit/ui`'s hover intent numbers its delays the same way.
- **Why the status region is always in the page.** The line is announced through `role="status"`. A screen reader announces a change inside a live region it already knows about, and may say nothing when a region arrives with its text already in it (MDN, "ARIA live regions": include the region in the initial markup). So the region is drawn empty from the first render, prerendered file included, and only the paragraph inside it comes and goes. A `role="alert"`, like the failure line, is the exception browsers make. Not checked with a screen reader.
- **What a visitor sees.** A start that needs no prompt took about 0.11 seconds in headless Chrome, so it never shows the line. The line's contrast against the pedal is 4.9:1 at its lowest. The pedal grew by the height of the line while it showed, until 0.7.2 kept its room ("A line that comes and goes must have its room kept", above). Since 0.14.0 the line is on the tuner's screen, not under the button, at 11.7 to 1.
- **No cancel button.** The browser's prompt has one.
- **Where.** `WaitBeforeSlowStartHint`, `startTuner` and `CompletedWaitBeforeSlowStartHint` in `src/main.ts`; `startHintView` in `src/view.ts`; "waiting for the microphone" in both test files; the design is `docs/superpowers/specs/2026-11-26-microphone-polish-design.md`.
- **On Effect UI:** still true. `WaitBeforeSlowStartHint` is a `Command.make` in `src/tuner.ts`, the attempts are still numbered, and the line is drawn by `messagesView` in `src/view.ts`. The tests are "waiting for the microphone" in `src/tuner.story.test.ts` and `src/tuner.scene.test.ts`, and a Play that moves a test clock past 1.2 seconds ("the tuner, running" in `src/tuner.play.test.ts`).

### A missing, busy or lost microphone is not a fault (2026-11-25, microphone)

- **Why.** The alert used to show the browser's own words ("Requested device not found"), and the failure went to Sentry as a fault. No microphone, a microphone another program is using, and a microphone unplugged mid-session are the person's situation: there is nothing in a report for us to fix. Each is now a kind of its own (`NotFound`, `Busy`, `Lost`) with a sentence that says what to do, and none is reported. Kevin left the reporting question open in the backlog; this was my call.
- **What it changes for testing.** The usual way to send a Sentry test report was a browser with no microphone, which is now `NotFound` and sends nothing. To send one, make `getUserMedia` reject with an error the app does not know, for example a `DOMException` named `AbortError`, from an init script in the browser.
- **Where.** `MicrophoneFailure`, `microphoneFailure` and `failureSentence` in `src/microphone.ts`; `failWith` in `src/main.ts`.

### A lost microphone is noticed by the readings, not by an event (2026-11-25, microphone)

- **Symptom.** With the microphone unplugged, or its permission taken back, the tuner stayed switched on and silent: the analyser goes on answering, with silence.
- **Fix.** The readings Subscription already runs twenty times a second. Before each reading it asks whether every track of the stream has ended (`hasEnded`), and if so sends `LostMicrophone` in place of a reading. `update` moves the tuner to `Failed` with the kind `Lost`, and `Failed` does not require the microphone, so the runtime closes what is left.
- **Why not the track's `ended` event.** It would need a listener added when the microphone opens and removed when it closes, and a way to turn it into a Message. The poll costs nothing new and cannot leak.
- **Checked.** In headless Chrome, stopping the stream's tracks from outside the app switched the tuner off with the sentence within half a second, and switching it on again worked.
- **Where.** `hasEnded` in `src/microphone.ts`; `measureInput` and `LostMicrophone` in `src/main.ts`.

### The site is public, and only at one address (2026-11-25, going public)

- **What changed.** The `noindex` tag left the pages, each page gained a canonical address, a description and Open Graph tags, and `robots.txt` and `sitemap.xml` were added.
- **Only `www.oktuner.com` is indexed.** The same build answers at Vercel's own addresses. `vercel.json` adds `X-Robots-Tag: noindex` when the host is not the live one (a `missing` condition on the host), and every page's canonical address names the live site whatever host served it.
- **The 404 page keeps `noindex`** and has no canonical address. That is also how the build tells it apart: `renderDocument` is given the rendered page, not the request, so it reads the route back from the page's canonical address, and a page without one is the not-found page.
- **The description is not in the view.** Foldkit's `Document` carries the title and the canonical address, and the runtime keeps both in step as the page changes. It has no field for a description, so `pageDescription` sits beside `pageTitle` and the build writes the tag. It does not change when the page changes inside the app, which only matters to a crawler, and a crawler loads each address fresh.
- **Where.** `canonicalOf` and `pageDescription` in `src/view.ts`; `pageHead` in `src/entry.server.ts`; `vercel.json`; `public/robots.txt`, `public/sitemap.xml`; `src/site.test.ts`.
- **On Effect UI:** still true of what is served: every page's head is the same, tag for tag, as on `main`. How it is made changed. The title, the description, the canonical link, the social tags and the not-found page's `noindex` are the root's `head` in `src/main.ts`, written into each file by the build and kept in step by the host as the page changes, the description included. `renderDocument` and `pageHead` are gone, and nothing reads the route back from a canonical address. The `X-Robots-Tag` rule in `vercel.json` is unchanged and was not exercised for the port: no local server applies a rule that depends on the host.

### The link-preview picture is taken by a script, not by the build (2026-11-25, going public)

- **Why.** Kevin asked for a screenshot of the home page, taken with Browserless. A build cannot photograph the site it is about to become, and a build that depended on another service's answer could fail for reasons that have nothing to do with the code. So `bun run og:image` takes the picture of the live home page and the file is committed.
- **What it costs.** The picture goes stale when the look changes: retake it after the new look is deployed.
- **Details.** 1200 by 630 pixels. The page is taller than that, so the browser drew a scrollbar down the right edge. Since 2026-11-30 the page is loaded in a window tall enough to hold it and the picture is cut from the top (`clip`): the first version added a style to hide the scrollbar, and the site's own Content Security Policy refuses a style added to the page, so it had silently stopped working when the policy went live. The key is `BROWSERLESS_API_KEY`, optional in `.env.schema` because no build needs it, and the script never prints the request's address, which holds the key.
- **Where.** `scripts/og-image.ts`; `OG_IMAGE_URL` in `src/site.ts`.

### Visits are counted, on the live site only (2026-11-25, analytics)

- **Why.** Kevin asked for Vercel Web Analytics, with a Privacy page that says so. Until now the site sent nothing on a visit where nothing went wrong, and the README said so. It now sends one page view per page.
- **What is sent,** by Vercel's documentation: the page, the referring site, the time, an approximate location, and the kind of device, operating system and browser. No cookie. Visitors are told apart by a hash of the request that is discarded after 24 hours.
- **Where it runs.** On the production hostnames only. The script lives at `/_vercel/insights/script.js`, an address Vercel serves, so the dev server has nothing to load; and a preview is not the site. The package's own guess of "development" would load a debugging script from another site, so the mode is set by hand.
- **Why it is not a Command.** Counting is not part of what the app does and nothing in the Model depends on it. The script reports page changes by itself, by watching the address. So it is one call in `src/entry.ts`, like starting Sentry.
- **Where.** `src/analytics.ts`; `src/page/privacy.ts`; `AGENTS.md`, "Privacy".

### Every page has its own first heading, and the site's name is a brand (2026-11-25, pages)

- **Why.** Each page's `<h1>` was "OK Tuner", with the page's name second. Kevin asked for the page's name to be the `<h1>` and the site's name to be a brand in the header, linked to the home page. A screen reader's list of headings then starts with where you are.
- **The home page's heading is not shown.** It is "Tuner", with Tailwind's `sr-only` class: the tuner needs no title above it. It is still where focus moves when you arrive from another page, so there is no visible sign of focus on arriving there. A screen reader reads it out.
- **Landmarks.** The `<header>` and `<footer>` sit beside the `<main>`, not inside it, so they are the page's banner and contentinfo. Foldkit's Scene follows the same rule: `role('banner')` does not find a header inside `<main>`.
- **"Learn More".** The footer's link reads "Learn More" on screen, and carries " about privacy" off screen, so that it means something in a list of links. The visible words come first, so voice control still finds it by them. Superseded on 2026-11-30: the footer now has a plain "Privacy" link in its second row, and the sentence has no link.
- **Where.** `src/header.ts`, `src/footer.ts`, `view` in `src/view.ts`; 'pages' in `src/scene.test.ts`.
- **On Effect UI:** still true. Every page's heading is drawn with `pageHeading(h, page)` (`src/page/link.ts`) by the root's view or a function it calls, the tuner page's included, because the ref it carries resolves only in the component that focuses it. It is left out while the tuner's failure panel, which has a heading of its own, is shown. The tests are "pages" in `src/app.scene.test.ts` and "the headings a screen reader is given" in `src/app.play.test.ts`.

### The footer shows a version, not a commit (2026-11-25, footer)

- **Why.** Stem Shovel's footer shows the version and the commit. A commit hash is a value from the build's environment, and a prerendered page needs every value to be the same in the build and in the browser, so it would have to be compiled into both. The version is already in `package.json`, which both read.
- **How.** `src/site.ts` re-exports `version` from `package.json`. Vite takes one field of a JSON file when it is imported by name, so the built script holds the string and not the file: checked by searching the built script for other fields of `package.json`.
- **What it costs.** The number is raised by hand (`AGENTS.md`, "Version"), and says less than a commit would.
- **Where.** `src/site.ts`; `resolveJsonModule` in `tsconfig.json`.

### The pages are prerendered (2026-11-25, prerender)

- **Why.** The server used to send an empty page and a 497 kB script that drew everything. Now the build writes `/` and `/how-to` as HTML (8 kB and 2.4 kB), so the page shows before the script runs, an unknown address is a real 404, and the site is ready to be crawled when `noindex` comes off.
- **Why not render per request.** The app has no per-visitor data on a server, so a function on every visit would add cost and nothing else. The host stays static.
- **How.** Foldkit's Vite plugin bundles the app twice, for the browser and for Node, then calls `renderPage` in `src/entry.server.ts` once for each path in `prerenderPaths` and writes the result. The browser's script calls `Runtime.hydrate`, which takes the HTML over where `Runtime.run` would draw the page from nothing.
- **What it costs.** Foldkit marks this experimental and says to expect breaking changes: after a Foldkit upgrade, run a build and the browser check before anything else. The app no longer shows Foldkit's Flags. A page added to `src/route.ts` must also be added to `prerenderPaths`, and nothing checks that.
- **A page that looks ready before it is.** See the next entry.
- **The script's name changes on every build.** Every deploy, a docs-only one included, makes a returning visitor download the script again. The random build id compiled into it is one of three causes: see "Three things rename the script on a deploy that did not change it".
- **An old page whose script is gone** shows the tuner with a dead On / Off and no message, where it used to be blank. How often Vercel produces that was not checked.
- **Tried first.** A throwaway spike on a branch answered the open questions before the design was written: the views needed no change, and the saved preferences did (next entry).
- **Where.** `src/entry.server.ts`, `src/entry.ts`, the `ssr` option in `vite.config.ts`, `outputDirectory` in `vercel.json`. The design is `docs/superpowers/specs/2026-11-25-prerender-design.md`.
- **On Effect UI:** still prerendered, by other means: `HtmlServerVite.plugin` in `vite.config.ts`, `layerHttp` in `src/entry.server.ts`, the list of paths in `src/pages.ts`, and `HtmlHydrate.hydrate` in the browser ("The build writes a page as a file, and a script moves it into a folder", under "Effect UI"). Server rendering is experimental here too, as all of Effect UI is. There is no build id, so that cause of a renamed script is gone. A page added to `src/route.ts` must still be added by hand, now in two places: `pagePaths` and `scripts/pages.ts`.

### A prerendered page looks ready before it is (2026-11-25, prerender)

- **Symptom.** The tuner was drawn before the script had run, and a press on On / Off in that time was lost: nothing replays it. With the script held back three seconds, a click at 0.14 s left the tuner off. Found by the review of the prerender branch.
- **Fix.** The tuner has a fifth state, `Booting`, which is where every visit starts and what the build draws. In it the On / Off button is disabled and dimmed, and so are the tuning picker (since 0.9.0) and the settings menu (since 0.10.0), which work in every other state. The first Message the running app sends itself, `CompletedLoadPreferences`, moves the tuner to `Off`, so the button comes alive the moment a press can be heard.
- **Why a state and not a flag.** The first version was a boolean, `isReady`, beside the tuner's state. FOLDKIT.md ("Code Style") asks for a union variant where a flag would allow combinations that mean nothing, such as "not ready" and "listening".
- **What a visitor sees.** On a fast connection the button is alive before the page is first painted. On a slow one it is dimmed until the script has loaded.
- **Where.** `TunerState` and `CompletedLoadPreferences` in `src/main.ts`; `powerButtonView` in `src/view.ts`; "before the app is running" in `src/scene.test.ts`.
- **On Effect UI:** still true. `TunerState` and `CompletedLoadPreferences` are in `src/tuner.ts`, and the test is "before the app is running" in `src/tuner.scene.test.ts`. In `Booting` the picker and the settings button now carry the browser's `disabled`, written by the kit, and On / Off carries `aria-disabled`, written by the app. The rule about a union variant in place of a flag is in `EFFECT-UI.md`, "Code style".

### A prerendered page cannot start from what the browser has saved (2026-11-25, prerender)

- **Symptom.** In the spike, with "Bass" saved, the prerendered page came back as "Guitar - Standard". The client-rendered site showed "Bass".
- **Cause.** The saved tuning and A4 were Flags, read from `localStorage` before `init`. In a prerendered app the Flags are written into the HTML by the build, and the browser reads them back from there and computes none of its own. The build has no visitor.
- **Fix.** Flags left the app. `init` starts everyone on the defaults and returns a `LoadPreferences` Command, which the runtime runs in the browser after it has taken the page over. Its result sets the tuning and A4.
- **What it costs.** A returning visitor with a saved tuning can see the default tuner first. Measured in headless Chrome: on a fast connection the saved tuning was in place before first paint; on a simulated 4G connection first paint came at 0.36 s and the saved tuning at 0.64 s. The simulation is rough and probably flatters it.
- **The alternative** was to draw the tuning picker and the strings blank until the preferences were read. Then nobody sees a wrong tuning, and everybody sees an empty tuner.
- **Where.** `init`, `LoadPreferences` and `CompletedLoadPreferences` in `src/main.ts`; `src/storage.test.ts`.
- **On Effect UI:** still true. Effect UI has no Flags. The build writes the Model it drew from into the page and the browser starts from that copy, so the first Model must be the same for everyone. `LoadPreferences` is a `Command.Service` in `src/tuner.ts`, issued by the tuner's `init`.

### Leaving the tuner's page switches the tuner off (2026-11-25, routing)

- **Why.** "Nothing is recorded" would ring hollow with a microphone open on a page that shows no tuner. Any address change to a route other than `Tuner` sets the tuner to `Off`, and `Off` is all the runtime needs to release the microphone. A failure message is cleared the same way.
- **What it costs.** Coming back from the how-to page, the tuner has to be switched on again.
- **Checked.** In headless Chrome the microphone track read `live` on the tuner's page and `ended` straight after the link was clicked.
- **Where.** `enterRoute` in `src/main.ts`; "routing" in `src/story.test.ts`.
- **On Effect UI:** still true, with no code for it. The tuner is a child drawn only on its page, so leaving unmounts it, and the runtime closes its Scope and the microphone with it. `enterRoute` is gone. Coming back draws a new tuner, off, from the saved preferences. Held by "the app, running" in `src/app.play.test.ts`, from every state of the tuner, and seen in headless Chrome.

### The route is set in one place, by the address (2026-11-25, routing)

- **Why.** A link click does not change the route. `update` answers `ClickedLink` with a Command that changes the address, the runtime then sends `ChangedUrl`, and only that sets the route. A click goes round the loop twice, and in return the back and forward buttons, which send `ChangedUrl` alone, need no code of their own.
- **What follows.** A link is a plain `<a href>` with no handler. The runtime catches the click on the document, and leaves alone a modified click, a link whose `target` is another tab or frame, and a download link. A link to anything on the same origin counts as internal, so a link to a file such as `/favicon.svg` would be drawn as "Page not found".
- **Where.** `ClickedLink`, `ChangedUrl` and `NavigateInternal` in `src/main.ts`; the `routing` option in `src/entry.ts`; `src/route.ts`.
- **On Effect UI:** still true, and shorter. The browser Router follows a link its routes can read, so there is no `ClickedLink` and no navigation Command: a click changes the address, and `Router.subscription` sends `ChangedRoute`, the one Message that sets the route. Back and Forward arrive the same way. Whether a link to a file on the same origin is still drawn as "Page not found" was not tried.

### Reports are sent only from a list of our own hosts (2026-11-24, Sentry)

- **Why.** The repository is public and the Sentry address (the DSN) is in the source, as it must be for a browser app. Without a check, a fork on someone else's Vercel account, or `bun run dev` on any machine, would report into our project.
- **What it costs.** `localhost` reports nothing, so a development proof must use `https://ok-tuner.bench.lj.dev/`. Vercel previews report nothing either, since 2026-11-25: see [Previews report nothing](#previews-report-nothing-2026-11-25-sentry). And a new domain reports nothing until it is added: see [A new domain reports nothing until it is listed](#a-new-domain-reports-nothing-until-it-is-listed-2026-11-24-sentry).
- **Where.** `reportsFrom` and `PRODUCTION_HOSTNAMES` in `src/sentry.ts`.

### A caught failure is reported by a Command, not where it is caught (2026-11-24, Sentry)

- **Why.** Three ways were weighed (the Sentry design, "Approaches"). Reporting from inside the microphone module is the least code, but it hides a side effect in a mapping function that `update` never sees. A Command returned by `update` shows in the devtools history and is tested like every other Command.
- **What it needed.** `update` has to tell a refusal from a fault, so a microphone failure is a tagged union (`Refused`, `Unsupported`, `Unexpected`) and not a sentence. The view turns the kind into the sentence.
- **Where.** `MicrophoneFailure` in `src/microphone.ts`; `ReportProblem` and `failWith` in `src/main.ts`.
- **On Effect UI:** still true. `ReportProblem` is a `Command.Service` in `src/tuner.ts` with no `success` Schema, so `update` has no Message for its end. `failWith` is there too.

### The environment tag comes from the hostname (2026-11-24, Sentry)

- **Why.** Nothing under `src` reads an environment variable, so tests, lint, typecheck and a `SKIP_VARLOCK` build need no 1Password access. The hostname is the only thing the browser has to say which deployment it is.
- **What it costs.** A hostname cannot say which build it is serving. While previews reported, the production build reached at a deployment's own address (`ok-tuner-git-main-…` or the hashed one) was tagged `preview`. Since 2026-11-25 there are two tags, `production` and `development`, and those addresses report nothing, so the wrong tag can no longer reach Sentry. Telling builds apart properly means a build-time value in `src`, which reopens what tests and `SKIP_VARLOCK` builds need.
- **Where.** `environmentOf` in `src/sentry.ts`.

### One 1Password environment for every stage (2026-11-24, Varlock)

- **Why.** The only secret is the token that uploads source maps, and it is the same for development, preview and production. Vercel holds `OP_TOKEN` and `OP_ENV_ID` and nothing else.
- **Watch for.** A variable set on the Vercel project overrides 1Password without a word. If a second secret ever differs by stage, this choice is the one to revisit.
- **Where.** `.env.schema`.

### The microphone is a managed resource and the readings a subscription (2026-11-24, tuner)

- **Why.** Kevin picked it over one subscription that owns everything (which hides "starting" and "refused" inside a stream) and over wrapping the original engine in a custom element (which leaves the interesting logic outside Foldkit). It is the shape of Foldkit's `websocket-chat` example.
- **What it costs.** Twenty Messages a second through `update` and the devtools history. The history limit is raised from 100 to 500 so it holds more than five seconds of readings.
- **Where.** `managedResources.microphone` and `subscriptions.readings` in `src/main.ts`; `DEVTOOLS_MAX_ENTRIES` in `src/entry.ts`. The tuner design, "Approaches".
- **On Effect UI:** no longer the shape. The microphone and its readings are one Subscription, with the microphone a scoped Effect inside it ("A live resource is a scoped Effect inside a Subscription", under "Effect UI"). That is close to the "one subscription that owns everything" that was turned down, with the objection met another way: "starting" and "refused" are still states of the Model, because opening and failing arrive as Messages. Twenty Messages a second still pass through `update`. `DEVTOOLS_MAX_ENTRIES` is gone: the devtools are Effect UI's and their settings are left as they come.

### Pitch detection runs in plain loops (2026-11-24, tuner)

- **Why.** Each reading compares millions of samples. Foldkit's "no loops" rule yields here, as it does in Foldkit's own `examples/pixel-art/src/grid.ts`. The exemption is for `src/pitch.ts` alone.
- **On Effect UI:** still true. The rule it is exempt from is in `EFFECT-UI.md`, "Code style".

### The note name stays blue-white when in tune (2026-11-24, tuner)

- **Why.** The design said both "the note turns green in tune" and "colours match the original". In the live original the green class is overridden and never shows. Kevin looked at the result and kept it as it is.

## Effect UI

What was learned in moving the app to Effect UI and running it there, from 0.18.0 on. The conventions are in `EFFECT-UI.md`. The section after this one is what was learned on Foldkit.

### Effect UI is experimental (2026-12-09, Effect UI)

- **What the package says.** Every module under `effect/ui` is marked `@stability experimental`: the guides say so in one sentence (`node_modules/effect/ai-docs/src/90_ui/index.md`), and each module's source carries the mark. In 4.2.0 the mark was `unstable`. The package does not say what either word promises.
- **What it has meant.** Behaviour changed in a patch release: see the next entry. So the risk the lint names is real.
- **The lint rule is off, on purpose.** Effect's lint has a rule for each mark, `effecttsgo/unstable-api-usage` and `effecttsgo/experimental-api-usage`, and its `correctness` preset switches both on. The whole app is written on Effect UI, so the second fired on nearly every line once 4.2.1 had changed the mark, and a warning fails the lint. Both are off in `.oxlintrc.effect.json`. A rule that flags everything checks nothing.
- **What stands in for it.** The versions are exact in `package.json` and raised together. An upgrade is reviewed like a change of our own, with a list of what to try in a browser (`AGENTS.md`, "Upgrading `effect`"). A weekly task watches Effect UI's releases and reports on GitHub issue #36.
- **Why it is accepted.** Kevin, 2026-12-09: the app exists to try new technology early ("The app moved from Foldkit to Effect UI", at the top of this file).
- **Where.** `.oxlintrc.effect.json`; `package.json`; `EFFECT-UI.md`, "It is experimental".

### Upgrading Effect UI (2026-12-09, Effect UI)

One part for each upgrade, newest first. Add to it in the pull request that upgrades.

- **4.2.0 to 4.2.1 (2026-12-09).** A patch release, and four things changed for this app.
  - **An address with a doubled slash.** On 4.2.0 the Router read `//how-to` as no page. On 4.2.1 it is the how-to page again, as it was on Foldkit, and the test that compares the worker's reading of an address with the Router's passes without an exception for it (`src/worker/decide.test.ts`).
  - **The stability mark.** Every module went from `unstable` to `experimental`, which is a different lint rule (the entry above).
  - **A popup is no longer left open behind focus.** On 4.2.0 the spike found that a popup could stay open with focus elsewhere on the page. On 4.2.1 a popup closes once focus is on neither it nor its button ("Tab in a popup is the browser's own", below).
  - **The picker ignores a key pressed with Alt, Control or Command.** Alt+ArrowDown therefore no longer opens the tuning list. It did on 4.2.0 and on Foldkit ("The kit's Select", below).
- **How these were found.** The suite found the first and the lint the second. The other two were found by walking the built site in headless Chrome with the scripts that had been run on `main`. Nothing in the suite would have shown them.
- **What was read.** The package ships no changelog. The differences above were seen in the app, not read from release notes.
- **Where.** `AGENTS.md`, "Upgrading `effect`", for the list of what to try.

### The runtime's log is the crash hook (2026-12-09, Effect UI)

- **What is missing.** Foldkit handed its `crash.report` hook the error, the Model and the Message. Effect UI has no hook. A parent's `onFailure` and a `fallback` are given the failure's cause and nothing else. The spike reported from `onFailure` with a Command, and the report held an error rebuilt from text, no Model and no Message.
- **What there is.** The runtime writes what it does to a service, `MessageLog`: an entry when a component mounts, when an `update` runs, when a Command ends, when a component unmounts and when one fails. A mount's and an `update`'s entries hold the Model, an `update`'s holds the Message, and a failure's holds the cause. The package describes the service as a hook for development and tests.
- **What was built on it.** `Crash.reportingLog(report)` is a `MessageLog` that remembers the last Model of each mounted component and the Messages a failure could still be traced to, and calls `report` when a `Failed` entry arrives. It keeps no history: a component that unmounts is forgotten.
- **Which Message is "the" Message.** An `update` that throws: the Message it was given, which is on the failure's entry. A Command that fails: the Message whose `update` issued it (`issued.seq` names that entry). A view or a `head` that throws: the Message that made the component need drawing again (`causedBy`). A Subscription that fails: none. Those are the cases Foldkit's hook covered, and `src/crash.report.test.ts` holds each.
- **The report's shape changed.** `model` is now one object per mounted component, keyed by its place in the tree: `/App`, `/App/Tuner[/]`, and the kit's picker and popups under the tuner. It holds what the one Model held, in another arrangement, and for the same failure it was smaller (5.6 kB against 7.4 kB). By counting levels, Sentry's depth of ten is still enough for it ("Crash reports flattened the Model", under "Sentry"): I did not read a report in Sentry to see it.
- **One report for each component that fails,** where Foldkit sent one for the app. A visitor whose tuner fails, who goes to another page, comes back and fails again sends two.
- **Report in one place only.** The root's `onFailure` handler and the fallbacks report nothing. A second report from either would send every failure twice.
- **`record` must not throw.** The runtime calls it in the middle of its own work. `reportingLog` wraps its work in a `try`, so a reporter that fails is silent.
- **A log must say it is on.** The runtime builds entries only for a log whose `enabled` is true. The log's own work was measured at about 0.1 microseconds an entry. What it costs the runtime to build each entry could not be told from the noise on a busy machine.
- **Not seen.** A report from a deployed build. On `localhost` nothing is sent, and the check pointed the production hostname at a local server ("The live hostname can be pointed at a local server", under "Testing").
- **Where.** THE REPORT in `src/crash.ts`; `ReportingLog` in `src/entry.ts`; `src/crash.report.test.ts`; "reports once, before the screen is drawn" in `src/crash.mount.test.ts`.

### One `MessageLog`, shared with the devtools (2026-12-09, Effect UI)

- **Symptom.** With the crash-report log provided, the devtools' inspector stayed empty in development.
- **Cause.** `MessageLog` is one service, and a service has one provider. The devtools' Vite plugin provides its own log to a root that has none, and leaves alone a root that brings one.
- **Fix.** `MessageLog.fanout([ReportingLog, DevTools.layer()])`: one log that passes every entry to each of the Layers it is given. It is used only in development.
- **The devtools need a second package.** `@effect/ui-devtools` asks for `@effect/platform-node` as a peer, which is why that package is in the `devDependencies` of an app that runs in a browser. The spike installed the devtools without it and never ran them.
- **Nothing of it is in a build.** The devtools are imported with a dynamic `import()` inside `if (import.meta.env.DEV)`, a branch the bundler drops from a build, so none of the devtools reaches a visitor and the built site is still one script.
- **The trap in the other direction.** Anything else that provides a `MessageLog` to the root without going through `fanout` replaces the reporting log, and crash reports stop with nothing to say so.
- **Where.** `Log` in `src/entry.ts`; `DevToolsVite.plugin` in `vite.config.ts`.

### The Router has two kinds of memory (2026-12-09, Effect UI)

- **Scroll positions.** The browser Router scrolls a new page to its top and puts the reader back where they were on Back, Forward and a reload. To do that it keeps, for up to 50 history entries, a random key and two numbers, in the tab's session storage under `effect/ui/scroll`, and the key in the history entry's state. It writes when a page is left. The browser empties session storage when the tab closes.
- **Models.** By default (`restore: true`) it also saves the Model of every component into the history entry when a page is left, and starts the components from that copy on Back, Forward and a reload.
- **Why the second is off.** A tuner restored as `Listening` opened the microphone on Back with no press of On / Off: seen in the spike, and held by a test since. A page restored as "the tuner has failed" would show the panel over a tuner that works. Nothing in this app is worth bringing back that way. `BrowserRouter.layer({ restore: false })` stops it for every component, and the tuner's own `restore: false` in `Component.define` stays as a second lock, on purpose: it is the one that matters if the first is ever removed.
- **Why the first is on.** Decided on 2026-12-09 by the agent doing the port, and put to Kevin in the pull request as his to reverse, between two ways of keeping the Privacy page true: say what is kept, or pass `scroll: false` and write our own scroll to the top, as the Foldkit app had. The Router's scrolling is part of what the port is meant to learn from, so it stays, and the Privacy page gained a sentence: "So that Back returns you to the place you left, your browser also remembers how far down each page you had scrolled. It forgets when you close the tab."
- **The rule it comes from.** A framework can save things in the browser that the app never asked for. `AGENTS.md` requires the Privacy page to say what is saved, so what the browser holds is looked at after every upgrade: session storage, local storage, the history entry's state, cookies, caches.
- **What was measured,** in headless Chrome, with `restore` still at its default: session storage held the one key; the history entry's state held a counter and the scroll key, and an entry left by a link also held a copy of the root's Model; local storage held `oktuner.tuner` as before; there were no cookies. With `scroll: false, restore: false` session storage stayed empty and the entry held the counter alone. With the pair the app now uses, scrolling on and `restore` off, session storage held the one key, and every history entry held the counter and the scroll key and no Model, an entry left by a link included.
- **The Router's focus and announcement are off too** (`focus: false, announce: false`), because the app moves focus to the page's heading itself, as it did on Foldkit. The Router's own were not tried.
- **Where.** `BrowserRouter.layer` in `src/entry.ts`; `TunerDef` in `src/tuner.ts`; `src/page/privacy.ts`; "says that the place on each page is remembered until the tab is closed" in `src/app.scene.test.ts`; "Back to a page that was listening does not open the microphone" in `src/app.play.test.ts`.

### The Router rewrites an address to its one form, and drops what it does not know (2026-12-09, Effect UI)

- **Symptom.** `/how-to/?from=bookmark` became `/how-to` in the address bar. The visit was counted without its query string, and a reload lost it.
- **Cause.** The Router prints the route it parsed and replaces the address with that. A trailing slash goes, which is wanted: it matches the canonical link. A query string the route does not declare goes with it.
- **Fix.** `addressTheRouterKeeps` in `src/route.ts` makes the same rewrite first, before the app mounts, keeping the query string and the fragment. The Router then finds nothing to change.
- **What a visitor sees.** `/how-to/`, `/how-to/?a=1` and `/how-to/#mic` become `/how-to`, `/how-to?a=1` and `/how-to#mic`. On Foldkit they were left as typed. A page is now counted under one address.
- **Where.** `addressTheRouterKeeps` in `src/route.ts`, called from `src/entry.ts`; "addressTheRouterKeeps" in `src/route.test.ts`.

### The kit's Select: what it draws and what it leaves to the app (2026-12-09, Effect UI)

- **There is no Listbox in the kit.** The nearest thing is `Select`: a button with the role `combobox` that opens a list of options. The tuning picker is one.
- **It is controlled.** Whether the list is open is a field of the tuner's Model (`isTuningOpen`). The Select asks with events (`RequestedOpen`, `RequestedClose`, `Picked`) and the tuner answers in `update`.
- **Where focus is.** On the option itself, moving from option to option. Foldkit's Listbox kept focus on the list and pointed at an option with `aria-activedescendant`.
- **Keys.** ArrowDown, ArrowUp, Enter and Space open it. In the list the arrows stop at the ends, where Foldkit's wrapped. Home, End, Enter, Space and Escape do what they did. Typing letters looks from the tuning after the chosen one, wraps, and forgets what was typed after 0.75 seconds.
- **A letter typed on the closed picker picks at once,** list closed: the first tuning with that letter is chosen and saved, as in a `<select>` on Windows. That is new. The tuner does not start, because a pick never starts it.
- **A pick of the tuning already chosen still arrives** when it is made from the list, as it did from the Listbox. The handler saves it again and changes nothing else ("choosing the tuning already chosen changes nothing, and saves it again" in `src/tuner.story.test.ts`).
- **Since 4.2.1 it ignores a key pressed with Alt, Control or Command.** So Alt+ArrowDown, which the combobox pattern lists as optional, no longer opens the list. A handler of our own was tried and removed: opening the list from outside the kit put focus on the last tuning. Accepted as the one thing that got worse.
- **A click outside the open list** puts focus back on the picker, and Shift+Tab in the list closes it with focus on the picker. On Foldkit the first left focus on the page and the second sent it to the top of the document.
- **Before the app is running** the kit writes the browser's `disabled` on the button, where Foldkit wrote `aria-disabled`. Tab passes it by.
- **The list is drawn in the browser's top layer,** as an element with the `popover` attribute. It stays where it is in the document, after its button, and the closed list stays in the page, hidden and out of the accessibility tree. That is part of why the tuner's page grew by 5 kB.
- **A `popover` element brings the browser's own look:** a border, a background, padding. `POPOVER_RESET` in `src/view.ts` takes them off the backdrop and the positioner.
- **The height is the app's to limit.** The kit measures the room between the button and the edge of the window and gives it as a CSS variable, `--available-height`. The list carries `max-h-(--available-height)` and scrolls inside it: nothing limits it otherwise. A fixed height (`max-h-64`) is still wrong, for the reason it always was: it is right for one window. Measured on the built site at 1366 by 768: the list opens upwards, needs 352 px and shows 352, with a row 30.5 px tall.
- **The `z-10` and `z-20` classes are still there** on the backdrop and the positioner. Whether the top layer makes them unnecessary was not tried.
- **Where.** `tuningPickerView` in `src/view.ts`; `PickedTuningSelect` and the two `Requested...TuningSelect` handlers in `src/tuner.ts`.

### A combobox is named from outside it (2026-12-09, Effect UI)

- **Symptom.** Chrome's accessibility tree gave the picker the name "Tuning" and the value "Tuning: Guitar - Standard". A screen reader would say the word twice.
- **Cause.** On Foldkit the picker was a button, and a button is named by its content, so the word "Tuning:" sat inside it, off screen. A combobox is different: its content is its value, and its name is whatever the author gives it.
- **Fix.** The word is an off-screen element beside the button (`#tuning-name`), and the button and the list both carry `aria-labelledby` to it. The button holds the tuning alone. Chrome now reads a combo box named "Tuning" whose value is "Guitar - Standard", and a list named "Tuning".
- **The rule that still holds for a button.** `AGENTS.md`, "Screen readers and keyboard": a button with visible text takes no `aria-label`. The combobox is the stated exception.
- **Not heard.** By the tree only. Whether a screen reader says the name, the role and the tuning in a sensible order, and the tuning once, is first on the list in "What is still unheard".
- **Where.** `TUNING_NAME_ID` and `tuningPickerView` in `src/view.ts`; "the names and roles Chrome reads" in `src/tuner.scene.test.ts`.

### The kit's Popover: a dialog that is not modal, and a portal that needs a role (2026-12-09, Effect UI)

- **What it is.** The settings menu and the Add to Home Screen note are the kit's `Popover`. The popup has the role `dialog` and is not modal, and its button gains `aria-haspopup="dialog"`. On Foldkit the settings panel was a `group`. A screen reader will say "dialog" on entering.
- **A nameless group stood round each open popup.** Chrome gives an element with the `popover` attribute the role `group` unless it has a role of its own. The kit marks the parts it draws itself (a Select's backdrop and positioner are `presentation`). A Popover's portal is drawn by the app, so the app gives it one: `PORTAL` in `src/view.ts` is a `<div role="presentation">`.
- **Names.** The settings menu is named by `aria-label` on the popup. The note is named by its heading, drawn with the kit's `popover.title`.
- **Where focus starts.** Left alone the kit puts focus on the first thing in the popup that Tab reaches. For the settings menu that is the A4 field, which is what is wanted. For the note it would be the Close button, past everything the note says, so the note is given `initialFocus` and takes focus itself.
- **A field focused from code is still not selected.** The A4 field keeps its own Mount, `AttachA4SelectOnFocus`, which selects the text on focus, as on Foldkit ("The Popover's `focusSelector`, and a field focused from code", in the next section).
- **Where focus goes on closing.** Escape, the Close button and a click outside all put focus back on the popup's button. On Foldkit a click outside left it on the page.
- **Where.** `settingsMenuView`, `installNoteView` and `PORTAL` in `src/view.ts`; `src/tuner.mount.test.ts`.

### Tab in a popup is the browser's own (2026-12-09, Effect UI)

- **What changed underneath.** Foldkit moved an open panel to the start of `<body>`, so Tab from inside it followed the document to the top of the page, and the app took the key itself (`leaveOnTab`, `PressedTabInSettingsMenu`). The kit draws a popup in the browser's top layer and leaves it where it is in the document, after its button. Tab follows the document and the document is in the right order.
- **So the app handles no key in a popup.** The handler and its Message are gone.
- **What the kit adds.** A popup closes when focus is on neither it nor its button.
- **What happens, seen in headless Chrome on 4.2.1.** From the A4 field, Tab closes the menu and focus goes on to On / Off, one press fewer than before. Shift+Tab from the field goes to the settings button and the menu stays open, with the button saying it is expanded: Tab goes back in, Enter or Space closes it, and Shift+Tab again leaves the button and closes it. In the note, Tab reaches Close, and Tab again closes the note and goes on to the next link.
- **This is not what the spike found.** On 4.2.0 a popup could be left open behind focus.
- **It was first recorded as a gap.** The menu no longer does what it did on `main`, where Tab closed it with focus on the settings button, and a test carried over from `main` was marked as expected to fail. The walk in Chrome showed what happens now, it was accepted, and the test was replaced by the one below.
- **happy-dom does not move focus on Tab.** So the mount test shows the half it can: focus that leaves the menu for the page closes it. Where the key lands is checked in a real browser, and must be checked again after an upgrade.
- **Where.** "the focus leaving it for the page closes it" in `src/tuner.mount.test.ts`.

### Keys in a browser check are pressed at a person's pace (2026-12-09, Effect UI)

- **Symptom.** A walk of the popups in headless Chrome failed now and then: Tab from the note's Close button, Shift+Tab out of a popup, End in a list that had just opened. The key was lost, or its move undone.
- **Cause.** The kit settles focus over a frame or two after a popup opens or closes. A key sent in that instant arrives before focus has landed.
- **How fast is too fast.** It happened with no gap between keys, and once at 15 ms. Never at 40 ms or slower, in eight walks of each popup.
- **What to do.** Press those keys 150 ms apart in a check, and say so in the script. A person cannot press faster than that. Software that sends keys faster than a person, such as some switch and voice tools, could meet it: not tried.
- **Where.** `picker-keys.ts` and the adapted scripts in the session's smoke folder, not in the repository.

### `onPropsChange` is how a child acts on a change its parent made (2026-12-09, Effect UI)

- **Symptom.** On an iPhone the note with the steps is open. The offer then changes kind, and the control that opened the note is no longer drawn. The note stayed open with nothing to close it. On Foldkit one `update` held both the offer and the note and closed the note in the same step. A test carried over from `main` found it.
- **Why it is not obvious now.** The offer is the root's and arrives in the tuner as a prop. Whether the note is open is the tuner's. A component's `update` hears Messages, and a changed prop is not a Message.
- **The bridge.** `onPropsChange: (props, previous) => Message | undefined`, in the component's logic. The runtime calls it with the new props and the ones before, and sends what it returns through `update` before the next render. The tuner compares the offers' tags and sends `ChangedInstallOffer`, which closes the note.
- **Compare as little as possible.** Only a change of kind matters, so only the tags are compared. Comparing whole props would send a Message on every render in which the parent built a new object.
- **Where.** `onPropsChange` and `ChangedInstallOffer` in `src/tuner.ts`; "the note, when the offer changes" in `src/tuner.scene.test.ts`.

### A failed child is replaced by its fallback, and focus has to be handed to it (2026-12-09, Effect UI)

- **Every child is a failure boundary.** When the tuner fails, the runtime closes it, draws the `fallback` the root gave in its place, and tells the root through `onFailure`. The header, the footer and the other pages go on working. On Foldkit any failure replaced the whole page.
- **Focus was left on an element that had gone.** The tuner fails while focus is on On / Off. The button is removed, and in Chrome the next Tab went to the footer's first link, past the panel's two links. Shift+Tab reached them.
- **Fix.** The root's `FailedTuner` handler issues `HtmlCommand.focus` on the page's heading ref, and the panel's heading is drawn with `pageHeading(h)`, so it carries that ref. Focus lands on "The tuner has stopped" and Tab goes on to the panel's links.
- **A ref resolves only inside the component that issues the Command.** The fallback is drawn by the root's view, so the root can focus into it. A child's own elements could not be reached that way.
- **Two first-level headings.** The page's own heading, "Tuner", is off screen and belongs to the root. With the panel showing there were two. The root now leaves its own out while `hasTunerFailed` is true, and puts it back when the tuner's page is entered again.
- **The panel is still an `alert`,** and focus now moves to its heading as well. Whether a screen reader says it twice has not been heard.
- **A fallback has no `head`.** For a failed tuner the root is still running and its `head` gives the title. For a failed root nothing is, and the runtime puts the title back to what it found when it started, which on a prerendered page is nothing. `Crash.keepTitle` sets the title and puts it back if it is emptied.
- **A fallback that throws leaves the page empty.** There is no default screen behind it, as Foldkit had. So the root's fallback draws and keeps the title and does nothing else.
- **A child with neither a fallback nor `onFailure` fails quietly.** The kit's picker and popups are placed that way. If one fails it is reported, nothing is drawn where it was, and the tuner carries on. Accepted for now, and in the backlog.
- **After the root fails, a plain link is still dead.** The browser Router is still listening and cancels the click, with no app to tell. `target="_top"` on the crash screen's links is still what makes them work ("A plain link does nothing after a crash", in the next section). After a failed tuner only, the Router and the page's links work as usual.
- **Where.** `FailedTuner` and the tuner's placement in `src/main.ts`; `Crash.panel`, `Crash.view` and `keepTitle` in `src/crash.ts`; "a failed tuner" in `src/app.scene.test.ts` and `src/main.story.test.ts`; `src/crash.mount.test.ts`.

### A live resource is a scoped Effect inside a Subscription (2026-12-09, Effect UI)

- **What replaced the managed resource.** Effect UI has no type of that name. A Subscription's Stream runs in a Scope of its own, which the runtime closes when the Subscription's key leaves the list. The microphone is opened by a scoped Effect inside the Stream of the `microphone` Subscription, and that Subscription is listed exactly while the Model is `Starting` or `Listening` (`wantsMicrophone`).
- **So it is closed in every case with no code of ours:** on Off, on leaving the tuner's page (the tuner unmounts), on a lost device, and on a failure, because the runtime closes a failed component's Scope. Seen in a Play with a fake microphone that counts opens and closes, and in headless Chrome, where the track read `ended`.
- **What went.** The module-level set of open streams, `closeOpenMicrophones`, the crash hook that called it, and about 150 lines of code and tests. The one piece of state outside the Model that is left is the install event.
- **Opening and reading are one Stream.** A failure to open is an element of the Stream, a Message like any other, and so is a lost device. A Subscription's Stream cannot fail.
- **The case the Foldkit app could not close** was a microphone that the browser handed over after the app had crashed. The Scope covers it, though not by interrupting: the wait for the browser cannot be interrupted (next entry), so it goes on until the prompt is answered, and a stream that then arrives is stopped at once, with its audio context. Seen in the simulated browser with a stand-in for `getUserMedia`, and not with a real permission prompt.
- **Where.** `microphoneEvents` and `wantsMicrophone` in `src/tuner.ts`; `src/microphone.ts`; "the tuner, running" in `src/tuner.play.test.ts`; "lets go of what the app held open" in `src/crash.mount.test.ts`.

### The first half of `acquireRelease` cannot be interrupted, so nothing in it may wait for ever (2026-12-09, Effect UI)

- **Symptom,** found by an independent read of the code before the merge and then shown in headless Chrome: with an audio context whose `resume()` never settled, the tuner sat in "starting" with the stream open, and leaving the page did not close it. The track stayed `live` until the tab was reloaded.
- **Cause.** `Effect.acquireRelease(acquire, release)` runs `acquire` uninterruptibly, so that a request to stop cannot land between getting a resource and registering its release. The runtime stops a Subscription by interrupting it. The whole start was the `acquire`: the permission prompt, the audio context, the resume, the wiring. An interrupt waited for all of it, and so for a Promise that never settled.
- **Which waits are right to protect.** The permission prompt: a stream that the browser hands over late must still be caught and stopped, and abandoning the wait would leave it open with nothing holding it. The resume is the opposite case: the stream is already open, and nothing is gained by waiting.
- **Fix.** `Effect.interruptible` round the resume alone (`resumeIfSuspended`). An interrupt lands there, the start ends as a failure, and the `Effect.onError` steps already round it close the context and stop the stream.
- **What it does not fix.** While the visitor stays on the page, a resume that never settles still leaves the tuner in "starting" with On / Off unavailable, as it did on Foldkit. A reload clears it. In the backlog.
- **Whether a browser does this** is not known. iOS can hand back a suspended context, which is why the resume is there at all; a resume that stays pending was made in the check by replacing `resume`.
- **The rule.** Inside the first half of an `acquireRelease`, every wait is either one that must finish for the release to be registered, or marked interruptible with its own cleanup.
- **Where.** `resumeIfSuspended` and `Microphone.layer` in `src/microphone.ts`; "a context that never wakes does not keep the microphone" in `src/microphone.test.ts`.

### An element the focus is sent to needs a key, or the renderer reuses it (2026-12-09, Effect UI)

- **Symptom,** found by the same read and shown in headless Chrome: Tuner, then Privacy, then Back. The page changed, the focus did not move, and no focus event fired, so a screen reader would have said nothing. On Foldkit the focus arrived on every page.
- **Cause.** The renderer compares the old view with the new and keeps a node for an element of the same tag in the same place. Four of the five pages begin `<div><h1 id="page-heading">`, so one `<h1>` served them all, with its text changed. After the first change of page the focus was on it, and focusing an element that has the focus does nothing. The how-to page escaped only because its heading sits inside a `<section>`.
- **Why no check caught it.** The Story test saw the focus Command issued. The browser checks asked where the focus was after a change of page, and it was on the heading. The question that matters is whether the focus arrived, which is an event, not a place.
- **Fix.** `pageHeading(h, page)` gives the heading a `key`, the page's name. A node is kept only for the same key, so every page gets a heading node of its own.
- **The rule.** Where a Command moves the focus to say that something changed, the element it lands on must be new when the thing is new: give it a key that changes with it. And test the arrival (`focusin`), not `document.activeElement`.
- **Where.** `pageHeading` in `src/page/link.ts`; `src/app.mount.test.ts`, which mounts the whole app with the browser Router and follows links.

### A failure's `causedBy` names the fact the chain began with, not the failed component's Message (2026-12-09, Effect UI)

- **Symptom,** found by the same read and then by a test: a view that failed after a child's event was reported with the child's Message. For the tuner that would have been the Message inside the kit's `Select` when a tuning is chosen, and not the tuner's own `PickedTuningSelect`.
- **Cause.** Every entry of the runtime's log that is a consequence carries `causedBy`, and it is the number of the fact the whole chain began with, however many steps lie between (`MessageLog.ts`, "Fields every entry has"). A click in a child that the child reports with an event is the child's entry; the parent's `update` and the parent's failed draw both name it.
- **Fix.** For a failed view or head, the log looks first at the failed component's own last Message, and uses it if it belongs to the same chain: it is the fact, or it followed from it. Otherwise the draw came from somewhere else, most often a parent's new props, and the fact's Message is used as before.
- **Where.** `messageBehind` and `ownMessageIn` in `src/crash.ts`; "a view that fails after a child's event" in `src/crash.report.test.ts`.

### A service that fails to build fails the component that asked for it (2026-12-09, Effect UI)

- **Symptom.** With site data blocked, the spike showed the crash panel where the tuner should be.
- **Cause.** A component's services are Layers. Reading `localStorage` throws while `BrowserKeyValueStore.layerLocalStorage` is being built, and a Layer that cannot be built fails the component that needs it. On Foldkit the same throw was caught inside the two Commands.
- **Fix.** The Layer is given a fallback where it is made: `layerLocalStorage.pipe(Layer.catchCause(() => KeyValueStore.layerMemory))`. Blocked storage then means default preferences and a choice kept for the visit only, as before.
- **The build needs the services too,** though it never uses them: `ServerPlatform` gives it a store in memory and a microphone that cannot be opened.
- **Where.** `preferencesStoreLayer`, `BrowserPlatform` and `ServerPlatform` in `src/platform.ts`; `src/storage.test.ts`.

### Hydration repairs a page that does not match (2026-12-09, Effect UI)

- **There is no build id.** Foldkit stamped each prerendered page with the id of its build and refused, by its documentation, to take over a page from another. Effect UI has nothing by that name.
- **What a page carries in its place.** The Model of every component it was drawn from, as JSON in `<script type="application/json" id="state">`. `HtmlHydrate.hydrate` starts each component from it and adopts the elements that are already there.
- **What happened to a page that did not match.** Tried in the spike, on 4.2.0: another page's HTML, changed markup, and a state with a field missing. Each time the browser ended on the right page. The first gave one console warning. On the built site the case a visitor could meet is `/index.html`, which the file's own page is drawn for and the Router then reads as no page: "Page not found" replaces it, with a warning in the console. Production redirects that address.
- **Do not lean on it.** A repaired page is a page drawn twice. The tests under "hydration" in `src/entry.server.test.ts` render each prerendered path and hydrate it with `ssr()`, and fail if the browser's first drawing would differ from the build's.
- **`BrowserHost.mount` adds to what a container holds.** Mounted over prerendered HTML it draws the page a second time under the first. So `src/entry.ts` hydrates when the page carries a state, and empties the container before mounting when it does not.
- **Seen on the port.** Five pages at two widths in headless Chrome: no warning, nothing drawn twice, no shift.
- **Where.** `src/entry.ts`; "hydration" in `src/entry.server.test.ts`.

### The build writes a page as a file, and a script moves it into a folder (2026-12-09, Effect UI)

- **What the plugin does.** `HtmlServerVite.plugin` builds the browser's script, runs the server entry in Node, and asks it for each path it is given. An answer of 200 is written to `<path>.html`, an answer of 404 to `404.html`, and any other answer fails the build. The Node bundle is not kept unless `serverOutDir` is set, so the output is `dist/client` alone.
- **The snag.** `/how-to` is written as `how-to.html`. The site is served from folders, `how-to/index.html`, which is what the worker's build step and the checks read. Asking the plugin for `/how-to/` fails the build: the router answers a trailing slash with a redirect ("answered 301").
- **Fix.** `scripts/pages.ts`, run between `vite build` and `scripts/offline.ts`, moves each page into its folder. A new page has to be added to its list by hand.
- **The 404 page needs no moving any more.** The app's not-found page is asked for at `/404`, a path no route has, so the answer is a 404 and the plugin writes `404.html` itself.
- **The template is `index.html`.** The plugin pours each page into it at `<!--app-html-->`. So the project has a source `index.html` again, which the Foldkit build did not read. A comment in it would be served ("Comments in a hand-written HTML file are served", under "The page and its assets"): it has none.
- **The script's tag is in the head now,** and the file under `/assets/` is named `index-<hash>.js`, where it was `app-<hash>.js`. A module script runs after the page is parsed wherever its tag is.
- **Where.** `vite.config.ts`; `src/entry.server.ts`; `src/pages.ts`; `scripts/pages.ts`; `index.html`.

### What a Scene and a Play cannot do (2026-12-09, Effect UI)

- **A Scene runs one component.** It draws the parts of a child that the component's view places, and never runs the child's `update`. So a Scene of the tuner cannot open the picker by clicking it. It plays the child's part: `childEmit(Select, 'tuning', event)` sends the Message that the tuner's `onEmit` maps the event to. `childFailure` does the same for a failed child. Whether a press makes the kit emit the event is the kit's business.
- **A Scene has no browser.** It works on the tree the view returned. Nothing in it knows about focus, layout, the top layer or the document's head.
- **A Play mounts the real tree** on a test host, children and their `update`s included, with a test clock, a memory Router and fake Layers. It can click the real picker. It still has no document, so it cannot see where focus goes or a link being followed by the browser Router: `router.push(route)` is what stands for a click.
- **What needs a document is a mount test.** The kit moves focus with real elements and a listener on the document. `*.mount.test.ts` mounts with `BrowserHost.mount` in happy-dom and reads `document.activeElement`. There is no test clock there: a test waits for the page.
- **What needs a browser is still checked in headless Chrome:** where Tab lands (happy-dom does not move focus on Tab), where an open list lands, what is drawn on top, the accessibility tree, a real microphone, the service worker, the security policy.
- **A Command must be settled, a silent one too.** A Command with no `success` Schema reports nothing, and in a Story or a Scene it is still pending until the test resolves it with `Component.noop`.
- **A test cannot import `src/entry.server.ts`.** It imports `virtual:effect/ui/document`, which only the Vite plugin provides. `src/render.testing.ts` does in a test what that module does in a build, and the list of pages lives in `src/pages.ts` so that tests can import it.
- **`Story.explore` is the new tool.** It checks a rule over every order of a set of Messages and Command results to a given depth, and gives the shortest path that breaks it. The tuner's three rules ("the microphone is wanted only in `Starting` and `Listening`" among them) run in about 50 ms.
- **Where.** The headers of `src/tuner.scene.test.ts`, `src/tuner.play.test.ts`, `src/app.play.test.ts` and `src/tuner.mount.test.ts`; "every order of presses, timers and microphone news" in `src/tuner.story.test.ts`.

### The size of the script on Effect UI (2026-12-09, build)

- **The script is 553 kB, 193 kB gzipped,** in the build of 0.18.0. `main`'s is 530 kB and 170 kB.
- **Over the wire,** measured during the port with Brotli, which is about what Vercel serves: the script 166,774 bytes against 147,215, and a first visit to `/` (page, script and stylesheet) 175,755 against 155,425. That is 13% more.
- **Where the growth is.** In the spike, nearly all of it was the kit's `Select` and `Popover`: the framework's share of the script was 258 kB, of which the kit 80 kB, against Foldkit's 216 kB. Not measured again on the finished port.
- **Speed.** Measured on a machine that was busy with other work, so the only reading is "no worse": until On / Off can be pressed, 188 and 238 ms against 286 and 216 ms on `main`.
- **The tuner's page** is 18.2 kB against 13.1 kB ("The kit's Select", above).
- **Vite's warning** that a chunk is over 500 kB is still printed by every build. One script, loaded once and kept by the worker, is the design (`AGENTS.md`, "Offline").
- **Where.** "Where the script's bytes are", under "The page and its assets", is the Foldkit measurement.

## Foldkit, until 0.17.0, and Effect

What was learned while the app ran on Foldkit, up to version 0.17.0 of the app (Foldkit 0.170.0, `effect` 4.1.0). Foldkit is no longer in the app. Each entry about a Foldkit API ends with a line that says what became of it. An entry about Effect itself, the browser or Sentry has such a line only where the port changed it.

### `portal: false` keeps a Popover's panel where it is drawn (2026-12-01, Foldkit)

- **What the settings menu taught.** An open Popover moves its panel to the start of `<body>`. Tab then goes by the document and lands at the top of the page ("Tab in the settings menu went to the far end of the page", below), and the open panel is outside every landmark, which is axe-core's one finding on the site.
- **The option.** `anchor: { ..., portal: false }` (`AnchorConfig` in `repos/foldkit/packages/ui/src/anchor/anchor.ts`). `anchorSetup` then skips `portalToContainingRoot`, and the panel stays a sibling of its button. Floating UI still places it, flips it and keeps it inside the window.
- **What it gave the note under the tuner.** Seen in headless Chrome: Tab goes control, note, Close, then the first footer link, with the note closing as focus leaves it (the Popover's own `BlurredPanel`), and Shift+Tab from the note goes back to the control. No handler of ours. axe-core reports no violation with the note open.
- **When it would not do.** If an ancestor clips (`overflow: hidden`) or makes a stacking context, which is what the portal is for. Nothing round that row does either. The settings menu sits inside the pedal, a positioned `<section>`, and was not changed.
- **The backdrop is still moved,** by its own Mount (`PortalPopoverBackdrop`), which has no such option. It is an empty layer, and axe-core does not count it.
- **Where.** `installNoteView` in `src/view.ts`; "the open note stays in the page, after its button" in `src/scene.test.ts`.
- **On Effect UI:** no longer applies. The kit draws a popup in the browser's top layer and leaves it where it is in the document, after its button, so there is nothing to keep in place. Both popups are drawn that way, and axe-core finds nothing with either open.

### A shared live object goes in `resources`, and its type goes everywhere (2026-12-01, Foldkit)

- **The pattern.** `class InstallPrompts extends Context.Service<InstallPrompts, InstallPromptStore>()('InstallPrompts') {}` names the service, `Layer.sync(InstallPrompts, make)` is its recipe, and `Runtime.makeApplication({ resources: layer })` has the runtime build it once and provide it to every Command and Subscription. Foldkit's guide is `repos/foldkit/packages/website/src/page/core/resources.md`.
- **A Command that asks for it** is written as usual: its `execute` is an Effect that does `yield* InstallPrompts`. The requirement then shows in three types, each of which had to be widened by hand: `Runtime.RoutingApplicationInit<Model, Message, void, InstallPrompts>` for `init` (the third argument is the Flags), `Update.Return<Model, Message, MicrophoneService | InstallPrompts>` for `update`, and the third argument of `Subscription.make`.
- **A stream that asks for it** is built in two steps: `Stream.unwrap(Effect.gen(function* () { const prompts = yield* InstallPrompts; return Dom.streamFromEvent...({ ... }) }))`.
- **The build needs nothing.** `Server.renderToString` runs no Command, so `src/entry.server.ts` is unchanged, although `init` returns a Command that needs the service.
- **In a test** the Layer is provided to the one Effect that is run (`withStore` in `src/install.test.ts`), which makes a fresh store per test. A runtime started in a test takes `resources` like the real one (`src/app.runtime.test.ts`).
- **Synchronous state inside a service** is a `MutableRef` (`make`, `get`, `set`, `getAndSet`). An event listener cannot wait for an Effect.
- **Where.** `src/install.ts`, `src/entry.ts`.
- **On Effect UI:** replaced by `Component.provide(layer)` on the component that owns the lifetime, here the root (`App` in `src/main.ts`). The requirement is inferred, so the three types are no longer widened by hand. A Stream that asks for the service is still built with `Stream.unwrap`, synchronous state inside the service is still a `MutableRef`, and a test still provides the Layer to the Effect it runs.

### A browser event that TypeScript does not know, caught inside its own dispatch (2026-12-01, Foldkit)

- **The types.** `Dom.streamFromEvent({ target: window, type: 'beforeinstallprompt', ... })` does not compile: the event is Chromium's, not a standard, and `WindowEventMap` has no such name. Foldkit's answer is `Dom.TypedEventTarget<{ beforeinstallprompt: InstallPromptEvent; appinstalled: Event }>`: any event target can be given the annotation, and the helpers then go by it.
- **The target is a function.** `src/main.ts` is loaded by the build, in Node, where `window` does not exist. A stream is built when the module loads, so `target: window` would throw there. The helpers take `target: () => window` and read it when the stream starts.
- **Cancelling.** `event.preventDefault()` has to run inside the browser's dispatch. A later step of a stream runs after it, and Foldkit's lint refuses one there (`foldkit/no-prevent-default-in-stream-operator`). `Dom.streamFromEventFilterMapPreventDefault` calls it for every event the function returns `Option.some` for, before the listener returns.
- **Keeping the event** has the same deadline, so the function that maps the event also stores it. That is a side effect in a function that should have none, marked with a NOTE.
- **The listener is in place in time.** The runtime starts every Subscription during boot, before it runs the Commands `init` returned (`repos/foldkit/packages/foldkit/src/runtime/runtime.ts`). In headless Chrome with a real profile, Chrome's own event came 131 ms after the page began and was caught.
- **A Subscription with no dependencies** is `Subscription.persistentEntry(stream)`: no change of Model restarts it.
- **Where.** `installEvents` in `src/install.ts`; THE INSTALL EVENTS in `src/main.ts`.
- **On Effect UI:** replaced. There is no `Dom.streamFromEvent`: `HtmlSubscription.onWindow` covers focus, blur, scroll and resize only, so the two install events are a `Stream.callback` written by hand (`windowEvents` in `src/install.ts`). `preventDefault()` and the keeping of the event are still done inside the listener, for the same reason, and `window` is still read only when the Stream starts. A Subscription with no dependencies is `Subscription.make(key, stream)`. How soon the listener is in place was not timed again; the Add to Home Screen check passed on the port.

### A Listbox cannot be asked to cover its button (2026-11-30, Foldkit)

- **What was wanted.** An open tuning list that uses the whole height of the window when it has to, overlapping the picker's button, so that eleven tunings show where there is too little room above and below.
- **What the component offers.** A Listbox's `anchor` is an `AnchorConfig`: `placement`, `gap`, `offset`, `padding`, `portal` and `isPlacementLocked` (`repos/foldkit/packages/ui/src/anchor/anchor.ts`). The list is placed by Floating UI's `offset`, `flip`, `shift` and `size`, in that order, and `shift` is given only a padding. With a placement above or below, `shift` then moves the list sideways only: sliding it along the other axis, over the button, is an option of `shift` that the component does not pass on.
- **What comes closest.** A negative `gap`. It is handed to `offset` as the distance between button and list, so `gap: -40` lays the list over the button. But it does so always, in every window, by a number of pixels that has to be the button's height written out by hand, and it gains only that height and the gap, about 44 px. By the sums that is enough at 1366 by 768 with 7 px to spare, and not enough on a short phone (324 px for a list of 396). Worked out, not tried.
- **What was done.** Shorter rows from 640 pixels up ("The open list's rows are shorter from 640 pixels up", above). A list that covers its button only when it must would be a change to Foldkit.
- **Where.** `anchor` in `tuningPickerView`, `src/view.ts`.
- **On Effect UI:** not tried on the kit's `Select`. The list still opens above or below its button, in the room the kit measures.

### A Popover's `isDisabled` reaches its button, not an open panel (2026-11-28, Foldkit)

- **What happens.** `Popover.view` uses `isDisabled` in one place: the button's attributes. Disabled, the button gets `aria-disabled="true"` and `data-disabled` and loses its four handlers (pointer down, key down, key up, click). The panel and the backdrop are drawn from the Popover's own Model (`isOpen`, or leaving), whatever `isDisabled` says (`repos/foldkit/packages/ui/src/popover/index.ts`, where `buttonAttributes` and `panelAttributes` are built).
- **So a menu that is open when it becomes disabled stays open,** with its Escape handler, its backdrop and everything in it working, under a button that reports itself disabled and expanded at once. That was the settings menu's edge until 0.10.0, when the microphone was lost with the menu open.
- **What to do.** Either never disable a Popover in a state it can be open in, which is where this app is now (disabled only in `Booting`, where it cannot have been opened), or close it from `update` on the way into that state, with `Popover.close` folded by `Update.foldChildStep` as `ChangedUrl` does.
- **Where.** The NOTE at `isDisabled` in `settingsMenuView`, `src/view.ts`.
- **On Effect UI:** the same trap in another form. The kit's `Popover` is controlled: `disabled` goes to the trigger, and the popup is open for as long as the tuner's `isSettingsOpen` says so. The app still disables it only in `Booting`, where it cannot have been opened.

### A Listbox reports a choice of the option already chosen, and nothing short of a choice (2026-11-28, Foldkit)

- **Since 0.11.0** a choice no longer starts the tuner ("A chosen tuning changes only the tuning", under "Why it is built this way"). What this entry says of the Listbox is unchanged, and the handler still rests on it: a choice of the current tuning arrives and is saved again, and nothing short of a choice reaches the app.
- **The question.** In 0.9.0 choosing a tuning started the tuner, so two things had to be known: does picking the tuning that is already chosen produce the Listbox's `Selected` OutMessage, and can anything other than a choice produce it?
- **Picking the current option does.** Every option that can be clicked carries a click handler that sends `SelectedItem` with its value (`repos/foldkit/packages/ui/src/listbox/shared.ts`, where the items are built). The single-select `update` answers every `SelectedItem` with `Selected` (`single.ts`: `context.closeWithFocus(model, OutMessage.Selected({ value: item }))`). It cannot compare: the selection belongs to the parent and is passed to the Listbox's view, never to its `update`. So a parent that wants "only when it changed" has to compare for itself, and one that wants "whenever something was picked", as here, gets it for nothing.
- **Enter and Space go through a click.** On the open list they send `RequestedItemClick`, whose Command (`ClickItem`) clicks the highlighted option's real element, and that click sends `SelectedItem`. So the keyboard and the pointer arrive at one Message.
- **Nothing else emits an OutMessage.** `makeUpdate` in `shared.ts` attaches one in the `SelectedItem` branch only. Opening (`Opened`, `ClickedButton`, `PressedPointerOnButton`), moving (`ActivatedItem`, `MovedPointerOverItem`, `Searched`) and closing (`Closed`, `BlurredItems`) change the Listbox's own Model and return its own Commands.
- **Choosing with the list closed still reports.** `closeListbox` returns the Model as it is when the list is not open, and the OutMessage is attached all the same. Two older stories rely on it.
- **Where.** The NOTE at `foldTuningListboxOutMessage` in `src/main.ts`; "opening the list, moving through it and closing it change neither the tuning nor the tuner" in `src/story.test.ts` (named "... do not start the tuner" until 0.11.0). Confirmed in headless Chrome with the mouse and with the keyboard alone.
- **On Effect UI:** half true. A pick from the list of the tuning already chosen still arrives, as the kit's `Picked` event, and is saved again. But the `Select` is controlled, so opening and closing reach the app too, as `RequestedOpen` and `RequestedClose`, and a letter typed on the closed picker is a choice ("The kit's Select", under "Effect UI").

### Tab in the settings menu went to the far end of the page (2026-11-27, Foldkit)

- **Symptom.** With the settings menu open and focus in the A4 field, Tab closed the menu and put focus on the first link of the page, "OK Tuner". Shift+Tab went to the panel, and once more to the last link of the footer. Seen in headless Chrome during a keyboard walk. It was there before 0.8.0, one Tab press further in.
- **Cause.** An open Popover moves its panel to `#foldkit-portal-root`, the first child of `<body>`, so that nothing clips it. Tab follows the document, not the picture. The Listbox meets the same thing and sends Tab back through its button (`interceptTab` in `anchorSetup`); the Popover passes `interceptTab: false`, because a panel may hold several controls to tab between.
- **Fix.** The view takes the key: `h.OnKeyDownPreventDefault` on the A4 field returns a Message for Tab, which makes Foldkit call `preventDefault`, and nothing for any other key. `update` answers `PressedTabInSettingsMenu` with the Popover's own `close` (`foldA4PopoverClose`), whose `FocusButton` Command puts focus on the settings button. From there Tab and Shift+Tab carry on in the order the page is drawn. Shift+Tab on the panel itself is taken the same way (`h.OnKeyDownSelfPreventDefault`, which ignores keys coming up from a child).
- **The cost.** One more key press than the ideal, which would be Tab straight to the On / Off button. And the handler assumes the field is the menu's only stop.
- **Where.** `leaveOnTab` in `src/view.ts`; `PressedTabInSettingsMenu` in `src/main.ts`; "Tab in the settings menu" in `src/story.test.ts`.
- **On Effect UI:** no longer applies. The panel is not moved, the handler and its Message are gone, and Tab is the browser's ("Tab in a popup is the browser's own", under "Effect UI").

### The Popover's `focusSelector`, and a field focused from code (2026-11-27, Foldkit)

- **What `focusSelector` is.** A view input of `Popover.view`. The panel's Mount (`AnchorPopover`) positions the panel, makes it visible, and on the next animation frame focuses `document.querySelector(focusSelector)` where it would have focused the panel. `Dom.focus` in a Command could not do it: the panel is still hidden when a Command runs.
- **Where focus goes on closing.** Escape, the button and a click outside all end in `RequestedClose`, which returns `FocusButton`: focus on the settings button. Focus leaving the panel closes the menu with no focus Command.
- **Symptom of the first try.** With focus put in the field from code, typing 442 gave "440442". A field reached with Tab has its text selected by the browser. A field focused from code does not.
- **Fix.** A Mount of the app's own on the field, `AttachA4SelectOnFocus`, adds a `focus` listener that selects the text and removes it when the field leaves the page. It is the shape of `@foldkit/ui`'s `AttachComboboxSelectOnFocus`. A Mount is handed the element, so nothing looks it up.
- **The panel has a role and a name.** The bundle gives it `tabindex="0"`. It is now `role="group"` named "Tuner settings".
- **Where.** `settingsMenuView` and `a4FieldView` in `src/view.ts`; MOUNT in `src/main.ts`.
- **On Effect UI:** replaced by the kit's `initialFocus`, which the note uses. The settings menu needs none: the kit focuses the first thing Tab reaches, which is the A4 field. A field focused from code is still not selected, and `AttachA4SelectOnFocus` is still there, a `Mount.make` in `src/view.ts`. The panel is a `dialog` named "Tuner settings", and a click outside now puts focus on the button.

### A later attribute replaces the one a component set (2026-11-27, Foldkit)

- **What happens.** The Listbox spreads `itemsAttributes` after its own attributes on the list, and an attribute given twice keeps the later value. So `h.AriaLabelledBy(...)` in `itemsAttributes` replaces the `aria-labelledby` the Listbox wrote. Event handlers are the exception: all of them run (`updateDataOn` in `repos/foldkit/packages/foldkit/src/html/index.ts`), which is how the settings panel has the Popover's key handler and ours.
- **It is not a documented promise.** A Scene test names the list by role and name, and fails if an upgrade changes the order.
- **Where.** `itemsAttributes` in `tuningPickerView`, `src/view.ts`.
- **On Effect UI:** not relied on. The app draws each part's element and hands it to the kit (`select.popup(h.ul...)`), so there is no list of extra attributes spread after the component's own. Which wins when the app and the kit set the same attribute was not tried: the test of the names in `src/tuner.scene.test.ts` ("the names and roles Chrome reads") would show a change.

### A crash releases nothing, so the app closes the microphone itself (2026-11-26, Foldkit)

- **Symptom.** After a crash while the tuner was listening, the stream's track was still `live`: the browser went on showing its microphone indicator under a screen that says the tuner has stopped. Seen in headless Chrome against the build of `main`.
- **Cause.** A crash sets a flag that makes the runtime drop every later Message, calls `crash.report`, then `crash.view`, and patches the screen in (`crashWith` in `repos/foldkit/packages/foldkit/src/runtime/renderer.ts`, `renderCrashView` in `crashUI.ts`). It does not close its scope. A managed resource is released when the Model stops asking for it or when the scope closes (`managedResourceFibers.ts`), and after a crash neither happens: the Model never changes again.
- **The hooks are not given the microphone.** They get the error, the Model and the Message. The handle is in a cell inside the runtime.
- **Fix.** `src/microphone.ts` keeps a set of the streams it has open: added when `getUserMedia` answers, removed where the tracks are stopped. `closeOpenMicrophones` stops them. The `crash.report` hook is `Crash.reportThenClose(reportCrash, closeOpenMicrophones)`: the report first, then the closing in a `finally`, so a report that throws does not leave the microphone on, and the report has been made before the closing could throw. The runtime catches whatever the hook throws and draws the screen all the same.
- **This is state outside the Model, on purpose.** It is the only such state in the app. A `MediaStream` is a live browser object and cannot be in the Model, and the runtime, which holds it for us, does not give it up after a crash. Nothing reads the set but `closeOpenMicrophones`, and nothing may decide anything from it: whether the tuner is on is `model.tuner`.
- **Only the tracks are stopped.** That is what turns the microphone and the indicator off. The audio context is left to end with the page.
- **Not covered.** A stream that opens after the crash: the app crashes while the browser is still asking for permission, and the person then allows it. In the backlog.
- **Module state outlives a test.** The set is one per module, so a test that opens a microphone and never releases it leaves a stream for the next test in the file. `src/microphone.test.ts` and `src/app.runtime.test.ts` call `closeOpenMicrophones` in `afterEach`, and a stand-in track needs a `stop` for that.
- **Seen.** Forced crash in headless Chrome: the track read `live` on the build of `main` and `ended` on this one.
- **Where.** OPEN STREAMS in `src/microphone.ts`; `reportThenClose` in `src/crash.ts`; `crash` in `src/entry.ts`; "a crash while the tuner listens" in `src/app.runtime.test.ts`; "the crash hook that reports and then closes the microphone" in `src/crash.runtime.test.ts`.
- **On Effect UI:** no longer applies. The runtime closes a failed component's Scope and the microphone with it. The set of open streams, `closeOpenMicrophones` and `reportThenClose` are gone ("A live resource is a scoped Effect inside a Subscription", under "Effect UI").

### A height class on the open list stopped it opening upwards (2026-11-26, Foldkit)

- **Symptom.** In a window 1366 by 768 the open tuning list showed seven of eleven tunings and scrolled for the rest, with 436 px free above its button. The same at 1024 by 768, and on a 390 by 844 phone.
- **What was believed.** That `max-h-64` on the list did nothing, because the Listbox sets `max-height` inline ("A Listbox's open list sizes itself", below). That is true of the list's final height and false of where it opens.
- **Cause.** The Listbox places the list with Floating UI's `flip`, then `shift`, then `size` (`anchorSetup` in `repos/foldkit/packages/ui/src/anchor/anchor.ts`). `flip` moves the list to the other side of the button if it overflows the window where it is. `size` then writes the room left as an inline `max-height`. On the first pass there is no inline value yet, so the class held the list to 256 px. Under the button there were 270 px: 256 fits, `flip` saw no overflow and kept the list below, and `size` let it grow to 270. Every later pass started from a list 270 px tall, which still fitted.
- **Fix.** No height class and no overflow class on the list. Measured at its full 396 px it overflows below and `flip` opens it upwards. In headless Chrome it now shows whole at 1366 by 768, 1024 by 768, 1280 by 720, 1280 by 600, 390 by 844, 375 by 667 and 360 by 640 (upwards), and at 1280 by 900 and 1920 by 1080 (downwards).
- **Where it still scrolls.** A window with less than about 410 px free on both sides of the button: a phone held sideways (667 by 375), and a 320 by 568 phone with the page scrolled. There the list carries `scroll-cue`, a utility in `src/styles.css` that draws a soft dark edge at the top or bottom of the list while there is more that way. It is four background gradients, two fixed to the box and two that scroll with the content and cover them at the ends, so it needs no script and no state, and the Content Security Policy allows it as it does any rule of the site's stylesheet.
- **Not seen on a real phone or a Mac.** The cue was looked at in headless Chrome only. A browser that does not know `background-attachment: local` drops the whole declaration, the covers then stay over the shadows, and no cue shows: no worse than before.
- **The rule.** Never give a Listbox's list a `max-h-...` class. If a list must be shorter, that is a different change: fewer items, or a shorter row.
- **Where.** `tuningPickerView` in `src/view.ts`; `@utility scroll-cue` in `src/styles.css`; "the open list is given no height of its own" in `src/scene.test.ts`.
- **On Effect UI:** superseded. The kit's `Select` sets no height: it gives the room as `--available-height`, and the list carries `max-h-(--available-height)`. The rule is now "never a fixed height" ("The kit's Select", under "Effect UI"). The list still opens upwards at 1366 by 768 and shows whole, and `scroll-cue` is still on it.

### A plain link does nothing after a crash (2026-11-26, Foldkit)

- **Symptom.** On a crashed page, a click on an ordinary `<a href>` did nothing at all: not a link to another page of the site, not a link to the page's own address, not a link to another site. Seen in headless Chrome, with links added to a crashed page by hand.
- **Cause.** With routing on, the runtime listens for clicks on links across the document, calls `preventDefault()` and sends a Message in the link's place (`addLinkClickListener` in `repos/foldkit/packages/foldkit/src/runtime/browserListeners.ts`). A crash sets a flag that makes the message queue drop every Message (`messageQueue.ts`), and removes nothing: the listener stays. So the browser is told not to follow the link, and the Message that should have replaced the click is thrown away.
- **Fix.** `target="_top"` on every link of the crash screen. The listener leaves alone a link whose `target` is anything but `_self` (and a click with a modifier key or another button, and a `download` link). The site is never framed (`frame-ancestors 'none'`), so the top-level window is the visitor's own tab, and the link behaves as a plain one would on a page with no Foldkit.
- **An empty `href` is "this page".** `href=""` resolves to the page's own address with its query and without its fragment, so the reload link needs to know nothing about where it is. Seen: from `/?a=1#frag` the browser requested `/?a=1` and a working tuner came back.
- **What Foldkit says about it.** Its type for the crash option notes that no handler can be written and says to "reload or navigate with a raw DOM attribute instead" (`CrashConfig` in `crashUI.ts`). It does not mention that a plain link is cancelled.
- **Only Chrome was tried.** That following a link to the address you are at loads the page again is the HTML standard's behaviour, not checked here in Firefox or Safari.
- **Where.** `browserHandled` in `src/crash.ts`; `brandLinkAttributes` in `src/header.ts`; "after the crash" in `src/crash.runtime.test.ts`.
- **On Effect UI:** still true after the root fails, for the same reason in other code: the browser Router goes on cancelling the click on a link its routes can read, with no app left to tell. `target="_top"` still makes a link the Router leaves alone, and every link of the crash screen carries it. After a failed tuner only, the page's links work. The tests are "after the crash, a plain link is still cancelled, and so is dead" and those round it in `src/crash.mount.test.ts`.

### Foldkit's own Reload button is refused by the Content Security Policy (2026-11-26, Foldkit)

- **Symptom.** On Foldkit's default crash screen, pressing Reload did nothing. Seen in headless Chrome against a build served with the site's headers: no page was requested.
- **Cause.** The default screen, and Foldkit's `crash-view` example, reload with an inline handler, `h.Attribute('onclick', 'location.reload()')`. `script-src 'self'` refuses inline event handlers.
- **What it means.** Under the policy, which dates from 2026-11-25, a visitor whose tuner crashed had a button that did nothing, until this change. And it still matters: if our own crash view ever throws, Foldkit falls back to its default screen, with that button.
- **Where.** `defaultCrashView` in `repos/foldkit/packages/foldkit/src/runtime/crashUI.ts`; `headers` in `vercel.json`.
- **On Effect UI:** no longer applies. Effect UI has no default crash screen. If our fallback throws, the page is left empty, which is why the fallback does so little.

### What a crash view is given, and what the runtime does with it (2026-11-26, Foldkit)

- **The arguments.** `crash.view(context, h)`. The context is `{ error, model, message }`: always an `Error` (anything else thrown is wrapped in one), the Model as it was, and an `Option` of the Message being handled. `h` is an `HtmlBuilder<never>`, so an event handler does not compile. A view written for `HtmlBuilder<Message>` does not accept it, which is why `Header.view` became generic.
- **The order.** The runtime logs the error to the console, calls `crash.report`, then `crash.view`, then patches the result where the app's page was. A `report` that throws is caught and logged. A `view` that throws is caught too, and the default screen is drawn in its place. The first crash wins: a second is ignored.
- **The document.** The crash Document's `title` is written to `document.title`. A `lang` that is left out is left as the page has it. A `canonical` that is left out goes back to the one the file was served with. Seen: `lang="en"` and the home page's canonical address were still there after a crash.
- **A prerendered page** makes no difference: by the time anything can crash the runtime has taken the server-drawn root over, and the crash screen is patched in like any render. The build draws none of it. A crash during the takeover's own first render was not tried.
- **A throw in a Subscription is a crash,** with no Message: its stream is run under `Effect.catchCause(cause => crashWith(cause, Option.none()))` (`subscriptionFibers.ts`).
- **The microphone stays open, unless the app closes it.** Nothing closes a managed resource when the runtime crashes: after a crash while listening, the stream's track was still `live`, so the browser went on showing its microphone indicator until the page was reloaded. Since 0.7.2 the report hook closes it ("A crash releases nothing, so the app closes the microphone itself", above).
- **Where.** `repos/foldkit/packages/foldkit/src/runtime/crashUI.ts` and `renderer.ts` (`crashWith`); `src/crash.ts`.
- **On Effect UI:** replaced. A `fallback` is given the failure's cause, and the root's is given an `Html.H<never>`. The Model and the Message come from the runtime's log. A fallback returns content and has no title: the root's `head` or `Crash.keepTitle` sets it. A throw in a Subscription still fails its component with no Message, and the microphone is closed by the runtime ("The runtime's log is the crash hook" and "A failed child is replaced by its fallback, and focus has to be handed to it", under "Effect UI").

### A disabled Button still looks pressable unless the classes say otherwise (2026-11-26, Foldkit)

- **Symptom.** While the tuner was starting, the On / Off button was disabled and still showed the pointing hand and changed colour under the pointer.
- **Cause.** `Button` from `@foldkit/ui` marks a disabled button with `aria-disabled="true"` and `data-disabled` and leaves the native `disabled` attribute off, so that the button can still be reached with the keyboard. The browser therefore treats it as an ordinary button: `cursor-pointer` and a `hover:` class go on applying.
- **Fix.** The cursor and the hover colour are chosen from the state (`powerButtonLook`): the ordinary cursor and no hover colour while booting or starting, the pointing hand and the hover colour otherwise. Starting is not dimmed, because the spinner already says it is busy.
- **Where.** `powerButtonLook` and `powerButtonView` in `src/view.ts`; "the power button under a pointer" in `src/scene.test.ts`.
- **On Effect UI:** still true, and the app now writes the attributes itself: On / Off is a plain `<button>` given `aria-disabled` and `data-disabled`, so that it stays in the tab order. `powerButtonLook` still chooses the cursor and the hover colour. The test is "the power button under a pointer" in `src/tuner.scene.test.ts`.

### The tuner could not hear a five-string bass's low B (2026-11-25, pitch)

- **Symptom.** The list offers "Bass - 5-string", whose lowest string is 30.87 Hz. The detector searched from 40 Hz, so that string read as nothing at all. Listed in the backlog as untested; a test confirmed it.
- **Fix.** The floor is 28 Hz. The window is 4096 samples, which at 48 kHz holds 2.6 periods of that B, above the two the method needs.
- **What it costs.** The search covers about 1,700 lags where it covered 1,200, so each reading does about 40% more arithmetic.
- **The guard.** A test now runs every string of every tuning in the list through the detector at the app's real window length, so a tuning cannot be added whose strings it cannot hear.
- **Where.** `detectPitch` in `src/pitch.ts`; `src/pitch.test.ts`.

### Closing a child component from the parent (2026-11-25, Foldkit)

- **Symptom.** With the settings menu open, going back to another page and forward again showed the menu open on a tuner that was off, and the first press of On / Off only closed it.
- **Fix.** Leaving the tuner's page closes the menu, through the Popover's own `close`, folded with `Update.foldChildStep` and run after the route change with `Update.combine`. Its `Closed` OutMessage puts the A4 text back, as when the person closes it.
- **Not by replacing its Model.** Setting the menu's Model back to a fresh one would skip whatever the component does on closing.
- **What closing returns.** One Command, `FocusButton`. An older test lists `UnlockScroll` and `RestoreInert` beside it with `resolveAll`, which passes although they are never returned: `resolveAllExact` showed it.
- **Where.** `foldA4PopoverClose` and `ChangedUrl` in `src/main.ts`.
- **On Effect UI:** no longer needed. Leaving the tuner's page unmounts the tuner, and its Model goes with it, the open menu included. Coming back draws a new tuner with the menu closed ("leaving with the settings menu open" in `src/app.play.test.ts`). Inside the tuner the menu is controlled, so the tuner closes it by changing its own Model.

### The app's root element is a `<div>`, so the footer can be a landmark (2026-11-25, footer)

- **Why.** A `<footer>` is the page's "contentinfo" landmark only when it is not inside `<main>`. The view's root used to be the `<main>`, and a view has one root, so the root became a `<div>` holding the `<main>` and the `<footer>`.
- **How it is pinned.** Foldkit's Scene knows the rule: `role('contentinfo')` does not find a footer inside a `<main>`. The footer's tests are scoped with `within(footer, ...)`, because the Built With page has links of the same names in its own text.
- **Where.** `view` in `src/view.ts`; `src/footer.ts`; 'footer' in `src/scene.test.ts`.
- **On Effect UI:** still true. The root's view is a `<div>` holding the header, the `<main>` and the footer (`src/main.ts`), and the Scene still knows the rule: the footer is found by `HtmlLocator.role('contentinfo')` in `src/app.scene.test.ts`.

### A link to another site needs nothing special (2026-11-25, footer)

- **What happens.** The footer and the Built With page hold the app's first links to other sites. Each is a plain `<a href>` with a full address. The runtime reports the click as `UrlRequest.External`, and `update` answers with `LoadExternal`, which had been written for the routing change and never run. In headless Chrome a click on "GitHub" loaded github.com.
- **What was left out on purpose.** No `target` and no `rel`: the links open in the same tab, as Stem Shovel's do, and `rel="noopener"` only matters with a new tab.
- **Copying from Stem Shovel.** Its Built With page labels each section with `aria-labelledby="built-{title}"`, and a title such as "The app" makes an id with a space in it, which that attribute reads as two ids. The copy here has no such attribute. The original is as it was.
- **Check the addresses.** Every address was fetched before it went in. The paper on McLeod's pitch method did not answer at the address I had for it, so that card links to this app's `src/pitch.ts`.
- **Where.** `src/footer.ts`, `src/page/builtWith.ts`, `src/site.ts`.
- **On Effect UI:** still nothing special, with less code. The browser Router leaves a link its routes cannot read to the browser, so there is no `UrlRequest.External` and no `LoadExternal` ("before the crash, the Router leaves a link to another site to the browser" in `src/crash.mount.test.ts`).

### What prerendering asks of the code (2026-11-25, prerender)

- **`init` and `view` must not depend on the browser.** The build runs them in Node. Ours needed no change, because they were pure already. The server bundle also imports `sentry.ts` through `main.ts`, which is safe because nothing there runs on import: Sentry starts from `src/instrument.ts`, which only the browser's entry imports.
- **There is no source `index.html`.** The build starts from the script, so a source `index.html` is simply not read. What the plugin refuses is an `index.html` already in the browser output, from `public/` or a stale build. The stylesheet is imported from `src/entry.ts`, which needs `src/vite-env.d.ts` for the compiler to accept it. Head tags move to `renderDocument`.
- **The output moves** to `dist/client`, with the Node bundle in `dist/server`. `vercel.json` has to say so.
- **Commands from `init` run in the browser only.** The build renders the first Model and stops.
- **`container` is null on a prerendered page.** There is no `#root`: the runtime finds the root the build marked. The option is still required.
- **The takeover is strict.** By Foldkit's documentation, a page with no server-drawn root, or with one from another deployment's build, is made inert and the app does not start. Not seen, and not tested.
- **A page that does not match is rebuilt, silently.** The browser keeps the elements that match what it would draw and replaces the rest, with nothing in the console. On the built site that happens at `/index.html` and `/how-to/index.html`: the file's page shows, then "Page not found" replaces it.
- **In development** the dev server renders every address through `renderPage`, so an unknown address is the app's own not-found page with status 200. The page it draws is unstyled until the script has run, because the dev server leaves the stylesheet to the script. One headless run logged a "Slow patch" warning from Foldkit (10.8 ms against a budget of 8 ms) for the first patch. It is a development diagnostic and was not seen on the built pages.
- **Where.** `src/entry.server.ts`, `src/entry.ts`, `vite.config.ts`.
- **On Effect UI:** `init`, `view` and now `head` must still not depend on the browser, and Commands still run in the browser only. The rest changed. There is a source `index.html`, the template each page is poured into. The Node bundle is not kept, so the output is `dist/client` alone. The app is drawn inside `<div id="root">`, which stays. Nothing about the takeover is strict and there is no build id ("Hydration repairs a page that does not match", under "Effect UI"). What the dev server answers at an unknown address was not checked on the port.

### A page change is silent unless the app moves focus (2026-11-25, routing)

- **Symptom.** After a link was activated the new page was drawn, focus sat on `<body>`, and the window stayed scrolled where it had been. A screen reader would have said nothing. Found by the review of the routing branch, in headless Chrome.
- **Cause.** A browser moves focus and scroll when it loads a page. A change of route is not a page load, and the Foldkit runtime does neither for you.
- **Fix.** `ChangedUrl` returns a `FocusPageHeading` Command when the page changes. It scrolls to the top and focuses the heading that names the page, which each page marks with `pageHeadingAttributes` (an id and `tabindex="-1"`). Foldkit's own website does the scrolling half the same way.
- **What was seen after.** Focus on the `h2` of the how-to page and the `h1` of the tuner's, with the window at the top. After the back button the browser restores its own scroll position for that history entry, which is the usual behaviour.
- **In a scene** `tabindex` is the property `tabIndex`: `toHaveAttr('tabIndex', '-1')`.
- **Where.** `FocusPageHeading` and `ChangedUrl` in `src/main.ts`; `src/page/link.ts`.
- **On Effect UI:** still true of this app, by choice. Effect UI's Router can reset focus and announce the page itself, and both are switched off (`focus: false, announce: false` in `src/entry.ts`), because the app focuses the heading as before: `HtmlCommand.focus` on the heading's ref, issued from `ChangedRoute`, which waits for the render that draws it. The scrolling is the Router's now. Every page's heading is an `<h1>`. In a Scene the attribute is read as `tabindex`.

### Routing changes the signature of `init` (2026-11-25, routing)

- **What happens.** A `routing` option lets `init` take the address as a second argument (`Runtime.RoutingApplicationInit`). Nothing forces it: an `init` that still takes the flags alone compiles with `routing` set, and simply never learns the address. The reverse is an error, reported at `makeApplication` in `entry.ts`: an `init` with two arguments and no `routing` option.
- **What it costs.** Every caller of `init` changes, and tests are callers: the fixtures in `story.test.ts` and `scene.test.ts`, and one test in `sentry.test.ts` that builds a Model for a crash report.
- **Where.** `init` in `src/main.ts`; `urlOf` in the test files.
- **On Effect UI:** no longer applies. The root takes its first route as a prop (`Router.props(AppRoute)`), and `init` reads `$.props.route`.

### What a path matches (2026-11-25, routing)

- **What was seen.** `/how-to/`, `/how-to?x=1` and `/how-to#y` are all the how-to page: a trailing slash, a query string and a fragment are ignored. `/How-To` and `/how-to/extra` are not found: matching is case-sensitive, and a router must use up every segment.
- **Where.** `src/route.test.ts` pins each of these.
- **On Effect UI:** still true on 4.2.1, by the same tests in `src/route.test.ts`. One thing is new: the Router rewrites `/how-to/` to `/how-to` in the address bar ("The Router rewrites an address to its one form, and drops what it does not know", under "Effect UI").

### A saved Model that no longer fits the Schema is dropped (2026-11-25, Foldkit)

- **What it is.** In development the Vite plugin restores the Model after a reload. A Model saved before a field was added, such as `route`, fails the Schema's decode, and the runtime then runs `init` as on a first visit.
- **Source.** Read in `runtime.ts` in `repos/foldkit` (`decodePreservedModel`, `onFailure: () => runInit`). Not exercised by hand.
- **On Effect UI:** no longer applies as written: no Vite plugin restores the Model after a reload. The nearest thing is the Router's `restore`, which is off. Whether Effect UI keeps a Model across a hot edit in development, and what it does with one that does not decode, was not looked into.

### Foldkit catches crashes itself, so Sentry's own handlers never see them (2026-11-24, Sentry)

- **What happens.** The runtime catches an error thrown in `update`, in the view, in a Command, in a Subscription or in a managed resource's lifecycle, and shows a crash screen. Nothing reaches `window.onerror`.
- **What to do.** The `crash: { report }` option of `Runtime.makeApplication` is the only route for those. Sentry's global handlers still cover what is thrown outside the runtime.
- **Since 2026-11-26** the crash screen is the app's own (`src/crash.ts`), given as `crash.view` beside `report`. The report is unchanged and still comes first.
- **Where.** `src/entry.ts`, `reportCrash` in `src/sentry.ts`.
- **On Effect UI:** still true of Effect UI. The runtime catches a failure in `update`, a view, a Command or a Subscription and draws a fallback. The route to Sentry is the `MessageLog`, not a `crash` option ("The runtime's log is the crash hook", under "Effect UI"). One report for each failure was seen in the browser check, so Sentry's global handlers did not send a second.

### Sentry must start before any other module is evaluated (2026-11-24, Sentry)

- **What happens.** Imports are evaluated before any statement in the file that imports them. A `Sentry.init()` call written as the first statement of `src/entry.ts` would still run after the whole app had loaded.
- **What to do.** Start it from a side-effect import that is the first import: `import './instrument'`. Tests never import `entry.ts`, so they never start Sentry by accident.
- **On Effect UI:** still true: `import './instrument'` is the first import of `src/entry.ts`.

### Blocked site storage throws while the storage layer is built, outside the typed error channel (2026-11-24, tuner)

- **Symptom.** With site data blocked, the page crashed at start-up and again on saving a preference. The final review found it; no test had.
- **Cause.** Reading `localStorage` throws while `BrowserKeyValueStore.layerLocalStorage` is being built. That is a defect, not a typed failure, so a handler placed before the layer is provided never sees it.
- **Fix.** `Effect.provide(layer)` first, then `Effect.catchCause`. Blocked storage now means default preferences and an unsaved choice.
- **Where.** `LoadPreferences` (which was the `flags` Effect until 2026-11-25) and `SavePreferences` in `src/main.ts`; `src/storage.test.ts`.
- **On Effect UI:** the throw is the same and the catch moved. The store is a Layer provided at the entry module, and a Layer that fails to build fails the component, so the fallback is on the Layer itself, in `src/platform.ts` ("A service that fails to build fails the component that asked for it", under "Effect UI"). `LoadPreferences` and `SavePreferences` are in `src/tuner.ts`.

### In development the page can boot already "listening" (2026-11-24, tuner)

- **What happens.** After a full reload, Vite restores the Model without running `init`. The page can start in `Listening` before the microphone has been acquired again. Production never restores a Model.
- **What it shaped.** The readings stream looks the microphone up on every tick and treats "not available" as an empty tick, where a single lookup would leave the tuner on with no readings. `update` accepts "acquired" while already `Listening`.
- **Still open.** The restored audio context may stay suspended until a click. In the backlog.
- **Where.** `measureInput` in `src/main.ts`.
- **On Effect UI:** no longer applies as written. `measureInput` is gone: the readings come from the Subscription that opened the microphone, so there are none without one. The tuner's `restore: false` and the Router's keep a saved `Listening` from coming back. A hot edit in development was not tried.

### The Effect lint refuses `unknown` in an error channel (2026-11-24, tuner)

- **What happens.** `bun run lint` runs the Effect rules with `--deny-warnings`. An Effect that can fail with `unknown` fails the lint.
- **What to do.** Fail with a typed `Data.TaggedError` and classify the raw value at the edge. Foldkit's `onAcquireError` still hands over `unknown`, so the classifier takes `unknown` and reads the error by property (`name`, `message`), not by `instanceof`.
- **Where.** `MicrophoneError` and `microphoneFailure` in `src/microphone.ts`.
- **On Effect UI:** still true: it is Effect's lint, not Foldkit's. `onAcquireError` is gone, and the classifier still takes `unknown`, now from the `catch` of the Effects that call the browser (`toMicrophoneError` in `src/microphone.ts`).

### An open list or menu hides behind the tuner body without a z-index (2026-11-24, tuner)

- **Symptom.** The open tuning list was drawn behind the tuner. A screenshot showed it; the tests could not.
- **Fix.** `z-20` on the Listbox's items panel and on the Popover's panel, `z-10` on the backdrops.
- **The backdrop needs it too.** Without `z-10` a click on the tuner body does not reach the backdrop, so it would not close the open list.
- **Where.** `tuningPickerView` and `settingsMenuView` in `src/view.ts`.
- **On Effect UI:** the classes are still there, `z-20` on each positioner and `z-10` on each backdrop. The kit draws a popup in the browser's top layer, which is above the page whatever the z-index, so they may no longer be needed: not tried without them.

### The `#root` element does not survive the first render (2026-11-24, Foldkit)

- **What happens.** Foldkit's documentation says the view is patched "into the container". In the running page the view's root element (the `<main>`) takes the container's place: `document.getElementById('root')` is null once the app has drawn.
- **What to do.** Do not style, select or measure `#root`. Seen in headless Chrome while the comments were being written.
- **Since 2026-11-25** the pages are prerendered and there is no `#root` at all: the view's root, now a `<div>` holding the `<main>` and the footer, is in the HTML the build writes.
- **On Effect UI:** no longer true. `index.html` has `<div id="root">`, the build pours each page into it, and the app hydrates inside it. The element stays.

### `update`'s return type must name the microphone service, though no Command uses it (2026-11-24, Foldkit)

- **What happens.** `Runtime.makeApplication` takes the app's set of services from the return type of `update`. The subscription needs the microphone. Remove `MicrophoneService` from `UpdateReturn` and `src/entry.ts` stops compiling, with an error about the subscription.
- **Where.** `UpdateReturn` in `src/main.ts`.
- **On Effect UI:** no longer applies. A component's requirements are inferred from its Commands and Subscriptions, and `Component.provide` or an entry module satisfies them.

### The open tuning list scrolls in a short window (2026-11-26, Foldkit)

- **What happens.** The Listbox gives the open list whatever height is left between the button and the edge of the window, less 8 px, and lets it scroll. With eleven tunings the list wants 396 px. Measured in headless Chrome: at 1280 by 900 it opens downwards and shows whole (401 px allowed). At 375 by 667 and at 1280 by 720 it opens upwards and shows whole. At 1366 by 768 it opens downwards with 270 px, shows seven tunings, and scrolls for the other four. At 320 by 568 it has 325 px and scrolls for the last two.
- **Can every tuning be reached.** Yes: the wheel scrolls the list, and the End key moves to the last option and brings it into view.
- **What was not good.** Nothing said the list scrolled where the system hides scrollbars, and the newest tunings were the ones out of sight.
- **Since 0.7.2** the list opens upwards at 1366 by 768 and shows whole, and carries a cue where it still scrolls. The measurements above are of the list as it was ("A height class on the open list stopped it opening upwards", above).
- **Where.** `tuningPickerView` in `src/view.ts`.
- **On Effect UI:** the kit gives the list the room between the button and the edge of the window, and the app's class applies it. At 375 by 667, 320 by 568 and 667 by 375 the whole list can be reached by scrolling and ends inside the window.

### A Listbox's open list sizes itself (2026-11-24, Foldkit)

- **What happens.** The Listbox's anchoring code sets `max-height` and `overflow-y` as inline styles on the open list, which beat classes. `max-h-64` and `overflow-y-auto` on the tuning list therefore do nothing: in the browser the list was 326 px tall against the 256 px the class asks for.
- **Corrected on 2026-11-26.** "Do nothing" was wrong about `max-h-64`. It did not limit the list's final height, and it did decide which side of the button the list opened on. Both classes are gone ("A height class on the open list stopped it opening upwards", above).
- **Where.** `tuningPickerView` in `src/view.ts`.
- **On Effect UI:** the kit's `Select` sets no height itself: see the entry above and "The kit's Select", under "Effect UI".

### Comments: Foldkit's rule, and why this project breaks it (2026-11-24, process)

- **Foldkit's rule.** `FOLDKIT.md` says not to explain code in comments, and to reserve `// NOTE:` for behaviour that would mislead a careful reader. Plain comments written during the Sentry build were converted in review for that reason. Nothing in the lint checks it.
- **This project.** Later the same day Kevin asked for the opposite: verbose comments throughout, so the code can be read to learn Foldkit and shown to the team. `AGENTS.md` records it as a convention that differs from Foldkit's defaults.
- **What it costs.** Comments go stale. A change to code must change the comments beside it, and a statement about Foldkit must be checked against `FOLDKIT.md` or `repos/foldkit/` before it is written.
- **How it was checked.** The comments were added without touching code: each file, with comments stripped, was compared before and after.
- **On Effect UI:** the rule the project breaks and the reason are unchanged, now for learning Effect UI. A statement about the framework is checked against the installed package (`node_modules/effect/ai-docs/src/90_ui/` and `node_modules/effect/src/ui/`): `FOLDKIT.md` and `repos/foldkit/` are gone.

## Testing

### A service worker is tried in headless Chrome, with the network switched off (2026-12-01, tests)

- **Why a browser.** Vitest has no service worker, no Cache API and no network. The suite tests the rules and the worker's functions with stand-ins (next entry). That the real things behave as the stand-ins do is seen only in a browser.
- **`http://localhost` will do.** A service worker needs a secure context, and `localhost` counts (MDN). The build is served by the smoke folder's static server, answering like Vercel, so the Content Security Policy applies to the page and to the worker's own file.
- **The network is switched off with** Playwright's `context.setOffline(true)`. A page load then answered at all has been answered by the worker, and `response.fromServiceWorker()` says so.
- **A deploy is a link pointed somewhere else.** The server serves a folder that is a symbolic link, and the script points it at build A, then build B, then the retiring build. The address stays the same, as it does on the live site. B is a real second build with the version raised, so the footer shows which build a page is.
- **Playwright's `page.route` cannot slow a page load that a worker passes on.** A route does not see a request made by a service worker, with or without `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS`. What works: the worker is a target of its own in the DevTools protocol. Through `browser.newBrowserCDPSession()`, `Target.getTargets` finds it, `Target.attachToTarget` with `flatten: false` gives a session, and `Target.sendMessageToTarget` sends it `Network.emulateNetworkConditions` with a latency. With 10,000 ms, a reload showed the kept page after 3,053 ms.
- **`page.waitForFunction` takes a promise for a yes.** Given an `async` function it returned at once, because the promise the function returns is truthy. The first run of the script went offline before the worker had installed, and nearly every check failed for that one reason. A question that has to await something (`caches.keys()`, `getRegistrations()`) is asked in a loop of `page.evaluate` calls.
- **Counting what the runtime kept.** Every element the file brought is marked from an init script, on `readystatechange` to "interactive": after the HTML is parsed, before a module script runs. Afterwards the marked elements still in the page are counted. Two traps. The runtime takes `data-foldkit-app` off the root when it takes the page over, so a selector that leans on it finds nothing afterwards. And a saved tuning other than the first makes the app redraw the string chips once it has read the preference, 24 elements of 96, which is the app working and looks like a rebuild: count before saving anything.
- **`display-mode` cannot be emulated.** Playwright's `emulateMedia` has none, and Chrome 150 accepts `Emulation.setEmulatedMedia` with the feature `display-mode` and ignores it. The check replaces `matchMedia`'s answer to that one question from an init script, which is what the app asks, at a Pixel's size. It shows that the manifest's start address opens offline. It is not an installed app.
- **Analytics and Sentry while offline** cannot be seen on `localhost`, where neither starts. The live hostname is pointed at this machine ("The live hostname can be pointed at a local server", below), with one more flag, `--unsafely-treat-insecure-origin-as-secure=http://www.oktuner.com:5298`, because a service worker and the microphone both refuse a plain-HTTP origin that is not `localhost`. There the app asked for Vercel's two scripts, both failed with `ERR_INTERNET_DISCONNECTED`, and those two lines were the only console errors: no crash screen, the tuner worked, and no request to Sentry was attempted, offline or once back online.
- **One script cannot affect the next.** Every smoke script starts its own browser with `chromium.launch`, whose profile Playwright makes and deletes, and each part of `offline.ts` uses a new context. A worker registered in one is gone with it. `add-to-home-screen.ts` uses a profile on disk, a new folder each run.
- **What it showed,** against builds served on `localhost` (Chrome 150): a first visit installs the worker and the cache holds exactly the 14 listed files; offline, every page opens and is taken over with every element kept, the tuner reads a tone, an unknown address is the not-found page with status 404 at the address asked for, and a tuning chosen offline is there on the next offline visit; an update from A to B shows B at once online, then B offline with B's own script; an install with one file missing leaves A whole; and the retiring build leaves nothing.
- **`cache.ts` changed with it.** On a repeat visit the script, the stylesheet and the icon are now answered by the worker and marked "from service worker", not "from disk cache", and the page's own check with the server is made by the worker, so it shows on the worker's network and not the page's. The script listens there too. `add-to-home-screen.ts` had a check that the page registered no service worker, which now checks that it registered one.
- **The script.** `offline.ts` in the session's smoke folder. `bun offline.ts builds <A> <B> <retiring> <vercel.json>` serves the builds itself and runs every part. `bun offline.ts <base url>` runs the parts that need no second build against a site that is already served, the live one included. It resolves every `sentry.io` name to nothing, so nothing can be sent there, and counts attempts.
- **Where.** The design, "Checking it". The script is session scratch, like the others.
- **On Effect UI:** the method stands, and the check passed on the port: 91 checks, on the port alone and on an upgrade to it from `main`'s build and from the build that was live. The count of elements the runtime kept was adapted to Effect UI's markup, which has no `data-foldkit-app` attribute.

### A worker's work is tested with stand-ins, and its two files are read as text (2026-12-01, tests)

- **The problem.** `src/worker/sw.ts` cannot be imported by a test. It needs a worker's global scope, and it is type-checked against a different library from the tests.
- **What was done.** The worker's files hold only wiring: three listeners in one, two in the other. Everything they do is a function in `src/worker/work.ts` that is handed the browser's objects as arguments: the caches, a `fetch`, a timer. A test hands it a cache made of a `Map`, a network that is a function, and a timer that is a promise the test settles by hand, so "the network was slower than the timer" is a matter of which the test settles first.
- **The types are narrower than the browser's on purpose.** `KeptCache` has `addAll` and `match` and no `put`. The browser's `Cache` fits it, a stand-in needs only those two, and nothing in the file can write a single response into a cache: the rule that a network answer is never kept is held by the compiler.
- **The stand-in for `addAll` is all or nothing,** as the specification says the real one is. That is an assumption of the test. The browser check is what holds the real one to it.
- **The files themselves are read as text.** Vite imports any file as a string with `?raw`. A test lists the events each file listens for: `install`, `activate` and `fetch` for the worker, and for the retiring worker `install` and `activate` only, which is the property that matters most about it.
- **happy-dom's `Request` has no `cache` property.** A test cannot ask a request how it was made, so the choice of cache mode for each file is a small function of its own, `requestsFor`, and that is tested.
- **A `const` assertion passes the lint.** `as const` on a test's decision literal is not refused by `consistent-type-assertions`, which refuses every other `as`.
- **Where.** `src/worker/work.ts`, `src/worker/work.test.ts`.

### A test that compares two readings of an address found a third answer (2026-12-01, tests)

- **What the test does.** The worker decides which kept page an address gets, and the app's router decides which page to draw there. If they differed, the kept page would not be the page the app then draws, and the runtime would rebuild it. A test runs a list of addresses through both and compares.
- **What it found.** The first version of the worker's rule dropped one trailing slash. The router drops every empty part of a path (`pathToSegments` in Foldkit's route parser splits on the slash and filters out the empty strings), so to the router `/how-to//` and `//how-to` are the how-to page. The worker called them not found. The worker's rule is now the router's.
- **What the host does with those** is a third thing: Vercel answers `/how-to//` with a 308 to `/how-to/`. So online the difference never showed. Offline it would have.
- **Where.** `pageAddressOf` in `src/worker/decide.ts`; "agrees with the app's router" in `src/worker/decide.test.ts`.
- **On Effect UI:** still true on 4.2.1, whose Router also reads `/how-to//` and `//how-to` as the how-to page. On 4.2.0 it did not read the second ("Upgrading Effect UI", under "Effect UI").

### Chrome's own verdict on the manifest, and a real install event with no window (2026-12-01, tests)

- **The question.** Is the site installable, by the browser's own judgment and not by a checklist?
- **How.** Over the DevTools protocol, through Playwright's `context.newCDPSession(page)`: `Page.getAppManifest` gives the manifest as Chrome read it and a list of parse errors, and `Page.getInstallabilityErrors` gives what stands in the way of installing.
- **An ordinary Playwright context always fails it.** Chrome treats `browser.newContext()` as an incognito window and answers `in-incognito`, whatever the site. The check has to run in `chromium.launchPersistentContext(folder, ...)`, a browser with a profile on disk.
- **What Chrome 150 said of the build,** served on `http://localhost:5296` with the site's headers: manifest errors `[]`, installability errors `[]`. No service worker is registered.
- **It can fail.** With `display: browser` it answered `manifest-display-not-supported`, with no name `manifest-missing-name-or-short-name`, with no icons `manifest-missing-suitable-icon` and `no-acceptable-icon`, and with icons that 404 `no-acceptable-icon`. With the 512 px icon taken out it still answered `[]`: this Chrome asks for one icon of 144 px or more, less than its documentation says.
- **The content type does not matter to Chrome.** The same manifest served as `application/json`, `application/octet-stream` and `text/plain`, with `X-Content-Type-Options: nosniff`, was read without complaint.
- **A real event.** In that browser, with a Pixel's size and touch, Chrome fired `beforeinstallprompt` itself 131 ms after the page began, the app's Subscription caught and cancelled it (Chrome logs "Banner not shown: beforeinstallpromptevent.preventDefault() called"), and the control appeared. This is desktop Chrome's engine: Chrome on Android waits for a tap and 30 seconds.
- **The real prompt cannot be opened.** Headless Chrome has no window for it: `prompt()` was called and never settled, and the control stayed disabled. So a press is checked with a synthetic event whose `prompt()` and `userChoice` the script controls.
- **Playwright's phones** (`devices['Pixel 7']`, `devices['iPhone 13']`) are Chrome with the phone's user agent, size and touch. `pointer: coarse` is true and `navigator.maxTouchPoints` is 1, not the 5 a real phone reports, so the iPad that calls itself a Mac cannot be made here. `navigator.standalone` is added with an init script.
- **The script.** `add-to-home-screen.ts <base>` in the session's smoke folder: a desktop, an Android phone, an iPhone, an iPhone from the home screen, 320 px, the manifest, and axe-core with the note open. It prints PASS or FAIL per check, refuses every request to Sentry and to Vercel's analytics addresses, and opens no microphone.
- **Where.** The design, "Checking it".

### Vitest gives an empty string for a stylesheet imported as text (2026-12-01, tests)

- **Symptom.** `import styles from './styles.css?raw'` was `''` in a test, with no error.
- **Cause.** Vitest replaces every stylesheet a test imports with nothing, to save the work, and its test for "a stylesheet" is the file name (`\.css` followed by the end or a `?`), so `?raw` is caught too (`CSSEnablerPlugin` in `node_modules/vitest/dist/chunks/`).
- **Fix.** `css: { include: [/\/src\/styles\.css\?raw$/] }` in `vitest.config.ts` lets that one import through. Nothing is compiled: `?raw` is the file's text.
- **Why it was wanted.** The manifest and the `theme-color` tag hold the page's ground as a hex colour, and the stylesheet holds it as `oklch()`. `src/site.test.ts` reads the stylesheet, converts, and compares.
- **Where.** `vitest.config.ts`; "and that colour is the stylesheet's, converted from oklch" in `src/site.test.ts`.

### A picture can be held to the code too: its size is in its first bytes (2026-12-01, tests)

- **What was wanted.** A test that the icons the manifest lists are files in `public/`, of the sizes it claims, with no file system: the tests have no Node types ("There are no Node types", below).
- **How.** `import.meta.glob('../public/*.png', { eager: true, query: '?inline', import: 'default' })` gives every PNG in the folder as a `data:` address. Decoded with `atob`, bytes 16 to 23 are the width and the height and byte 25 is the colour type: 6 has transparency, 2 has none.
- **What it catches.** An icon renamed or resized without the manifest, and a maskable icon saved with transparent corners.
- **The manifest itself** is imported with `?raw` and decoded with a Schema that refuses members it does not list, so a member added to the file has to be given a test.
- **Where.** "manifest.webmanifest" in `src/site.test.ts`.

### In a Scene, text is found on every element round it, and `within` looks in the first parent only (2026-11-30, tests)

- **`all.text(words)` counted three elements where the page showed the words once.** A paragraph, the `status` region round it and the layer round that all have the same text, and each is a match. To say "these words are drawn once", count something that cannot nest: the paragraphs inside the tuner (`all.selector('[aria-label="Tuner"] p')`).
- **`within(parent, child)` resolves the parent to one element, the first match, and looks inside that.** So `within(selector('[aria-hidden="true"]'), role('alert'))` being absent says only that the first hidden element holds no alert. A selector with a space in it looks inside every match: `selector('[aria-hidden="true"] [role="alert"]')`. Read from `within` and `selector` in `repos/foldkit/packages/foldkit/src/test/query.ts`.
- **Where.** "the waiting line and the failure line are on the screen" in `src/scene.test.ts`.
- **On Effect UI:** the locators have other names (`HtmlLocator.role`, `Locator.text`, `Locator.attr`, `Locator.inside`, `toHaveCount`), and whether these two traps are still there was not tried. The test named here is in `src/tuner.scene.test.ts` and counts the status region and its layer, not the words.

### Whether a clamped line was cut can be read from its heights (2026-11-30, tests)

- **What happens.** An element with `line-clamp-5` that holds more than five lines is five lines tall, and its `scrollHeight` is the height of all of them. So `scrollHeight > clientHeight` says the text was cut, in a real browser. That is how the browser check tells "the longest sentence shows whole at 320 px" from "it was quietly cut at the fifth line", which look the same to a check that only asks whether the text is inside the screen.
- **Contrast of light text is measured against the lightest ground.** The earlier measurements were of dark text on the pedal and took the darkest pixel. The colour of the text is read from the browser by painting it into a one-pixel canvas, which also turns an `oklch(...)` value into red, green and blue. The sums are done in a blank page, where the site's Content Security Policy does not apply to a `data:` image.
- **Where.** The browser check for 0.14.0, kept outside the repository like the others (`FINDINGS.md`, "Checking the real page in headless Chrome, with and without a microphone").

### The live hostname can be pointed at a local server (2026-11-29, tests)

- **The problem.** The measuring code runs on the production hostnames only, so nothing on `localhost` exercises it, and the live site is not a place to try things.
- **What works.** Chrome started with `--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost` resolves every name to this machine. Opened at `http://www.oktuner.com:5297/`, the app sees the hostname `www.oktuner.com` (a port is not part of a hostname) and starts its measuring. A small server on that port serves the build with the headers of `vercel.json`, a saved copy of Vercel's script at `/_vercel/speed-insights/script.js`, and an endpoint at `/_vercel/speed-insights/vitals` that prints what is posted. The browser script also aborts any request to another host, so a mistake cannot reach Sentry or Vercel.
- **What it showed.** The real script ran under the site's Content Security Policy with no violation, set no cookie, and posted each measurement with the route of its own address: after a load, after links between pages, after the back button, and at an address that is no page.
- **The same script was run against the old build and a broken one first.** Against the 0.11.0 build 16 checks failed. Against a build that gave the route once and never updated it, the checks on the route failed and the others passed.
- **A headless page is never hidden.** The script holds most measurements until the page is hidden. The check sets `document.visibilityState` to `hidden` and dispatches `visibilitychange` itself.
- **One false alarm.** Over plain HTTP at a name that is not `localhost`, Chrome logs that it ignores the `Cross-Origin-Opener-Policy` header. That is the stand-in's doing and the check leaves it out.
- **It needs an ordinary-looking browser,** as the analytics check does: the script sends nothing when `navigator.webdriver` is set or the user agent says "Headless".
- **Where.** The session's smoke folder: `speed-insights.ts <base> [live | mapped | none] [soft]` and `speed-insights-server.ts`. Not in the repository.

### A changed browser check is run against the old behaviour before it is trusted (2026-11-28, tests)

- **The trouble.** The browser script for the picker was written to pass when a choice started the tuner. Brought up to date for 0.11.0, it passed against the new build the first time it ran, like a test written after the code.
- **What was done.** The site as deployed was still 0.10.0, so the updated script was run against it, read-only, before the merge: 23 checks failed, each one a place where a choice had started the tuner or the old sentences were still served (the tuner pressed 1.6 seconds after a choice, a `getUserMedia` call counted, a second request after a choice with no microphone). The same script against the new build: all pass. A script that is changed together with the behaviour has a ready-made broken copy in whatever is live.
- **What makes "nothing happened" checkable.** The script wraps `getUserMedia` before the page's own script runs and counts the calls, and it waits 1.6 seconds after a choice before looking, longer than the 1.2 seconds of the slow-start timer. "The tuner is off" is then four facts and not the absence of one: the button unpressed, not busy, labelled "On / Off", and no call counted. The count starts again on a reload, so it is read before and after.
- **In a Scene** no step simply says "the microphone is not wanted". `ManagedResource.acquire` and `failAcquire` throw unless the Model asks for the resource, and `release` throws while it still does, but `release` also sends the released Message through `update`, which would be reporting something that did not happen (`repos/foldkit/packages/foldkit/src/test/scene.ts`). So the scenes show the press of On / Off being what makes `acquire` possible, and the stories ask the question directly, with `managedResources.microphone.modelToMaybeRequirements`, as the "microphone requirement" group does.
- **Where.** `picker-while-off.ts` in the session's smoke folder (not in the repository); `wantsMicrophone` in "choosing a tuning never starts the tuner", `src/story.test.ts`.
- **On Effect UI:** the habit stands, and the port used it the other way round: each script was run on `main` and on the port. The paragraph about a Scene no longer applies. A Story and a Scene can read which Subscriptions are listed, so "the microphone is not wanted" is one assertion.

### A test for code that did not change is run once against a broken copy (2026-11-28, tests)

- **The trouble.** Making the settings menu work while the tuner is off changed the view and nothing in `update`. So the new stories ("a valid A4 leaves the tuner alone", in six states) passed the first time they ran. A test that has never failed has not been shown to check anything.
- **What was done.** `update` was broken three ways, one at a time, and the suite run each time: a valid A4 also calling `switchOn` (7 tests failed; `switchOn` was the step that started the tuner, folded back into the `ClickedPower` handler in 0.11.0), the Popover's `Opened` calling it (22), and `Closed` calling it (25). Then `areControlsDisabled` returning `false` always (8, among them the server-entry test for the prerendered button). The file was put back from a saved copy each time ("Put a broken line back from a saved copy", below).
- **What makes the stories able to fail.** Each compares the whole Model with the one before (`toEqual` against `modifyFields(start, { ... })` with only the fields the Message may touch), and names every Command with `Command.expectExact`. A start changes `tuner` and `startCount` and returns `WaitBeforeSlowStartHint`, so it cannot hide.
- **Where.** "the settings menu while the tuner is ..." in `src/story.test.ts`.
- **On Effect UI:** the habit stands. The stories are in `src/tuner.story.test.ts`, the Messages are `RequestedOpenSettingsPopover` and `RequestedCloseSettingsPopover`, and `expectExact` names the Commands.

### Playwright will not click a button that sits under its own menu's backdrop (2026-11-28, tests)

- **Symptom.** In headless Chrome, `settings.click()` with the settings menu open timed out: "`<div class="fixed inset-0 z-10">` from `#foldkit-portal-root` subtree intercepts pointer events".
- **Cause.** The open Popover's backdrop covers the whole window above the page, the button included. A person's click where the button is lands on the backdrop, whose handler closes the menu, so to them the button "toggles". Playwright checks that the element it was asked to click is the one that would receive the click, and refuses.
- **Fix.** Click by position: `page.mouse.click` at the middle of the button's box. That is the click a person makes. In a Scene, `click(settingsMenu)` on the open menu goes to the button's own handler instead, which closes it as well, so the two tests reach the same end by different handlers.
- **Also.** A count of `getUserMedia` calls kept on `window` is lost on a reload. The browser script keeps it in `sessionStorage`, so "the microphone was never asked for" holds across the reload that checks the saved A4.
- **Where.** `settings-while-off.ts` in the session's smoke folder ("Checking the real page in headless Chrome, with and without a microphone", below).
- **On Effect UI:** there is no `#foldkit-portal-root` now. The backdrop is still a layer over the whole window, so the advice to click by position should hold: the adapted script is the reference, and I did not check whether Playwright still refuses a plain click.

### Words on a page are a poor sign that a control is there (2026-11-28, tests)

- **Symptom.** Rewording the how-to page and the Privacy page failed two server-entry tests that are not about either sentence. Each asserted that its page does not contain "On / Off", meaning "no tuner is drawn here". The new sentences name the button.
- **Fix.** The tests look for the attribute the view puts on the tuner's big note, `data-tuner-note`, and the tuner page's own test asserts that it is there, so that its absence elsewhere means something.
- **The same trap in the browser scripts.** `pages.ts` counts a tuner by the button named "On / Off" (a role and a name, not a word in the page), which still holds.
- **Where.** `TUNER_MARK` in `src/entry.server.test.ts`.
- **On Effect UI:** still true. The mark is now the tuner's own section, `section[aria-label="Tuner"]` (`TUNER_MARK` in `src/entry.server.test.ts`).

### A Scene cannot finish a choice made with Enter (2026-11-28, tests)

- **What happens.** `keydown(list, 'Enter')` on the open tuning list returns the Listbox's `ClickItem` Command and selects nothing. The selection is made by the click that Command performs on the real element, and a Scene resolves a Command without running it.
- **What the scene shows.** That Enter opens the list, the arrows move through it (`ScrollIntoView` each time), Enter asks for a click and Escape closes, and that the tuner is off after each. A choice is made by `click` on an option, which sends the same `SelectedItem` the real click would.
- **The whole keyboard path** (Tab to the picker, Enter, five arrows, Enter, the tuner listening with a bass's strings, focus back on the picker) was done in headless Chrome. Since 0.11.0 the same path ends with the tuner still off on a bass, and two more Tabs and Space on On / Off start it.
- **Where.** "off: opening with Enter, moving with the arrows and closing with Escape leave the tuner off" in `src/scene.test.ts`.
- **On Effect UI:** a Scene of the tuner cannot use the picker's keys at all, because it never runs a child's `update`. It plays the child's part with `childEmit`. The real picker, clicked, is in `src/tuner.play.test.ts`, and its keys were walked in headless Chrome ("What a Scene and a Play cannot do", under "Effect UI").

### What a screen reader is given is read from Chrome, and what it says is not (2026-11-27, screen readers)

- **Names and states.** Chrome's own accessibility tree comes over the DevTools protocol: `Accessibility.getFullAXTree` on a CDP session gives each node's role, computed name and properties (`disabled`, `expanded`, `selected`, `focused`, `live`, `atomic`). That is where "Tuning: Guitar - Standard" and "A2, in tune" were confirmed. Playwright's `ariaSnapshot()` and `getByRole(..., { name })` agree, and compute names with Playwright's own code, not Chrome's.
- **What the tree does not show.** `aria-current` is not among the properties the protocol lists, so the lit chip was checked as an attribute in the page.
- **How often the region speaks.** A `MutationObserver` in the page records every change of the region's text and of the word on the screen, with times. Sampling from outside would miss changes.
- **A tone at the edge.** A steady tone at the edge of in tune settles on one side. To make the edge flutter, the tone's pitch is swung a cent and a half either side of it, with the phase carried from sample to sample so there is no click.
- **The keyboard.** Tab, Shift+Tab, Enter, Space, the arrows and Escape through the page, printing `document.activeElement` and its computed outline after each, with a screenshot of each focused control.
- **axe-core.** Installed in the scratch folder, not the project. Its source is read from `node_modules` and run with `page.evaluate`, which goes through the DevTools protocol and is not stopped by the site's Content Security Policy. Screens scanned: the tuner off, listening, with the list open, with the menu open, with the waiting line and with the failure line at 375 px, the three other pages, the 404 and the crash screen. One violation, on two screens: `region`, for the open list and the open menu (`docs/backlog.md`). What axe could not decide was text on a gradient, which was measured by hand.
- **Where.** The scripts were session scratch (`screen-readers.ts`, `axe.ts` and `make-wobble-wav.ts` in the smoke folder), like the others ("Checking the real page in headless Chrome, with and without a microphone", below).
- **On Effect UI:** the method stands and was used again for the port. What Chrome reads of the picker is now a combo box named "Tuning" with the value "Guitar - Standard", and axe-core found nothing on twelve screens.

### A `Mount.expectEnded` step works once (2026-11-27, tests)

- **Symptom.** A Scene step made once, `const gone = Mount.expectEnded(A, B, C)`, and used in several scenes passed in the first and failed in the rest, at the end of the scene: "I found Mounts that ended without being acknowledged", naming all three.
- **Cause.** The step copies its list of Mounts with Effect's `Array.fromIterable`, which returns an array as it is, and then removes each Mount it finds from that list. The list is the step's own, so after one use it is empty, and the next scene's step acknowledges nothing. Read in `expectEndedMountsStep` in `repos/foldkit/packages/foldkit/src/test/scene.ts`.
- **Fix.** Make the step afresh for each scene: `const gone = () => Mount.expectEnded(A, B, C)`. An array of `Mount.resolve` steps can be shared, and is.
- **Where.** `settingsMenuGone` in `src/scene.test.ts`.
- **On Effect UI:** no longer applies. A Scene acknowledges a Mount that starts with `expectMount(mount)`, and the port's scenes need no step when the menu closes.

### A Scene's `keydown` calls the handlers of one element (2026-11-27, tests)

- **What happens.** In a browser an Escape pressed in the A4 field travels up to the panel, where the Popover's handler closes the menu. In a Scene, `keydown(field, 'Escape')` reaches only the field's own handler and is ignored. Send the key to the element that holds the handler.
- **Useful with it.** `expectHandled()` passes when the last interaction's handler produced a Message, which is what makes `h.OnKeyDownPreventDefault` call `preventDefault`, and `expectIgnored()` when it produced none. That is how the scenes show that Tab is taken from the browser and a digit is not.
- **Where.** "Tab in the A4 field" and "other keys in the A4 field" in `src/scene.test.ts`.
- **On Effect UI:** the kit's key handlers cannot be reached from a Scene of the tuner (the entry on Enter, above). `expectIgnored` still exists, for a press that no handler turns into a Message. The scenes about Tab went with the handler.

### A boundary is checked in a real browser with a tone a few cents off (2026-11-26, tuner)

- **How.** Chrome plays a WAV file as the microphone, so a tone at 441.349 Hz is an A4 5.3 cents sharp and one at 439.924 Hz is 0.3 cents flat. The detector reads them closely enough: the page settled on "441.3 Hz · +5 cents · in tune" and "439.9 Hz · 0 cents · in tune". On the build of `main` the same tones read "+5 cents · sharp", and "-0 cents" with a few "+0 cents".
- **The needle wanders before it settles.** In the first second the first tone read from +3 to +6, because the fake microphone starts unsteadily and the needle is smoothed. So the check does not rest on one reading. It samples the page forty times and asks two things: that the number, the word and both colours agree in every sample, wherever the needle is, and that the ending seen most often in the second half of the samples is the one expected.
- **One reading of the page per sample.** The line, the marker's class and the chip's class are read in a single call into the page, so they come from the same drawing.
- **Where.** The script was session scratch (`rough-edges.ts` in the smoke folder), like the others ("Checking the real page in headless Chrome, with and without a microphone", below). The same script measures the pedal in three states and opens the tuning list at four window sizes.

### A click that opens a component is three steps in a Scene, and its closing a fourth (2026-11-26, tests)

- **What happens.** `click` on the tuning picker in a Scene is not enough to use the list. The Listbox's update returns a Command (`FocusItems`), and the open list is drawn with two Mounts (`AnchorListbox` on the panel, `PortalListboxBackdrop` on the backdrop). The next interaction throws while any of the three is pending.
- **The steps.** `Command.resolve(Listbox.FocusItems, Listbox.Message.CompletedFocusItems())`, then `Mount.resolve` for each Mount with the Listbox's own Message. They may come in any order. The settings menu is the same without the Command: a Popover that is not modal returns none when it opens, and a modal one would add `LockScroll` and `InertOthers`.
- **Closing needs a step too.** When the list or the menu closes, its two Mounts leave the page, and the scene fails at its end ("Mounts that ended without being acknowledged") unless `Mount.expectEnded(...)` names them, even though both were resolved earlier.
- **Choosing returns two Commands.** With the list open, a choice returns the Listbox's `FocusButton` and the app's `SavePreferences`. With it closed, as two older Story tests have it, only the save.
- **Where it was read.** `repos/foldkit/packages/ui/src/listbox/single.test.ts` ("still opens from the button and closes on Escape"), and `expectEndedMountsStep` in `repos/foldkit/packages/foldkit/src/test/scene.ts`.
- **Where.** OPENING BY A CLICK in `src/scene.test.ts`; "choosing from the open list" in `src/story.test.ts`.
- **On Effect UI:** replaced. Opening is one step, `childEmit(Popover, 'settings', PopoverEvents.RequestedOpen(...))`, and `expectMount` for the A4 field's own Mount. The kit's Commands and Mounts are the child's and never reach the tuner's Scene. A choice returns one Command, the app's `SavePreferences`.

### The real app runs in happy-dom, with a working address bar and no microphone (2026-11-26, tests)

- **What works.** A runtime started on the real app with routing cancels a click on a link, `history.pushState` moves `window.location`, the page, the title and the focus follow, and `history.back()` and `history.forward()` fire `popstate`. `window.location.assign` can be replaced with `vi.spyOn`, which is how a link to another site is tested without happy-dom going to fetch it.
- **What does not exist.** `navigator.mediaDevices` and `AudioContext`. Left alone, the tuner in happy-dom says the browser cannot open the microphone. The test replaces both globals with a stand-in, as `src/microphone.test.ts` does, and the runtime then really opens it, reads it every 50 ms and closes it.
- **Why a runtime and not a unit test for the readings.** `measureInput` asks for the microphone with `Microphone.get`, and the service behind it is a field Foldkit marks internal (`_tag` in `repos/foldkit/packages/foldkit/src/managedResource/managedResource.ts`). Only a runtime supplies it. Foldkit tests its own managed resources the same way (`managedResourceLifecycle.test.ts`).
- **Three traps.** The first drawing of the whole tuner takes longer than one frame in happy-dom, and the runtime prints a warning with the whole Model in it: `slow: false` in `makeApplication` silences it. A Message is handled before the page is drawn again, so the stand-in may already be closed while the button still reads as on: wait for the page, not only for the spy. And the address outlives a test: put it back with `history.replaceState` afterwards.
- **Waiting.** `vi.waitFor(expectation, { timeout, interval })` tries an expectation until it holds and fails with the last error, which is shorter than a loop written by hand. The two checks that readings have stopped are the only fixed waits, 150 ms each.
- **What it leaves to a browser.** `src/entry.ts` itself and `Runtime.hydrate` over a prerendered page (in the backlog), layout, and a real microphone.
- **Where.** `src/app.runtime.test.ts`. Five tests take about 0.9 seconds.
- **On Effect UI:** replaced by Plays (`src/app.play.test.ts`, `src/tuner.play.test.ts`): the real tree on a test host, with a test clock, a memory Router and a fake microphone given as a Layer, where globals were replaced. happy-dom is used by the mount tests only. `measureInput` and `Microphone.get` are gone. `src/entry.ts` is still outside the suite; hydration no longer is (`ssr`).

### The "no IP address" mark is inside the event, and only the transport sees it (2026-11-26, Sentry)

- **What happens.** With `dataCollection.userInfo: false` the browser client puts `settings: { infer_ip: 'never' }` in its SDK metadata (`BrowserClient` in `@sentry/browser`'s `client.js`). For an error report it reaches the wire inside the event, at `sdk.settings.infer_ip`. The envelope's header has an `sdk` field too, with the name and version only.
- **Why `beforeSend` cannot check it.** The SDK merges the metadata into the event while it builds the envelope (`createEventEnvelope` in `@sentry/core`), which is after `beforeSend` has run. The event the hook is handed has `sdk.integrations` and nothing else. An event object kept by the hook does show the mark once `Sentry.flush()` has returned, because the SDK writes to the same object: an assertion there would pass, on a side effect and not on what was sent.
- **How it is read.** From the envelope the recording transport keeps: the first item's payload. The SDK types a payload as any of the things an envelope can carry, and the lint allows no type assertion, so a small helper follows a path of keys through plain data with `Predicate.hasProperty`.
- **Checked the hard way.** With `userInfo: true` the mark reads `'auto'` and the test fails.
- **Where.** "what is put on the wire" in `src/sentry.test.ts`.

### An export of an ES module cannot be replaced by a spy, but the SDK's scope can (2026-11-26, Sentry)

- **Symptom.** `vi.spyOn(Sentry, 'captureException')` throws: `Cannot spy on export "captureException". Module namespace is not configurable in ESM.`
- **What to do.** `Sentry.captureException` calls `getCurrentScope().captureException(...)`, and the scope is an ordinary object: `vi.spyOn(Sentry.getCurrentScope(), 'captureException')` works. With an implementation that throws, the real `reportMicrophoneProblem` throws, which is what the test of `ReportProblem`'s own catch-all needed. The scope outlives `Sentry.close()`, so `vi.restoreAllMocks()` runs after each test.
- **Guard against the SDK changing.** The test first asserts that `reportMicrophoneProblem` does throw. If a later SDK stopped going through the scope, it would fail there and not pass with nothing thrown.
- **What was tried first.** A stack parser that throws, passed as an option. The report did not throw.
- **Where.** "completes when the report itself throws" in `src/sentry.test.ts`.

### The blocked-storage test for Sentry ran with reporting switched off (2026-11-26, Sentry)

- **What was known.** The test passes with or without the `try` in `initSentry`, because this SDK version does not read site storage when it starts with our options. (The only code in it that does is the linked-traces part of browser tracing, which is not installed.)
- **What was not.** It also ran on `localhost` with no `enabled: true`, and an SDK that is switched off sets up no integration at all. So it would have passed even with an SDK that did read storage.
- **What was done.** The test now starts the SDK enabled, and still cannot fail today: its comment says so. A second test stands in for a later SDK: an integration whose `setup` reads `sessionStorage`. With storage blocked that makes `Sentry.init` throw, and the test fails when the `try` is removed.
- **Where.** The two "blocked storage" tests in `src/sentry.test.ts`.

### A test cannot hand `view` a builder, so Foldkit's server renderer calls it (2026-11-26, tests)

- **What happens.** `view(model, h)` wants an `HtmlBuilder<Message>`. The one builder Foldkit exports, `inertHtml`, is an `HtmlBuilder<never>`: it is for markup with no handlers, and the compiler refuses it for the tuner's view. (The crash view takes it, because a crash view sends no Message.)
- **What to do.** `Server.renderToString` calls the real `view` with a builder of its own, and what it returns carries the `title` and `canonical` of the Document the view gave back, unchanged (`repos/foldkit/packages/foldkit/src/experimental/server/server.ts`). `renderApplication` in `src/entry.server.ts` wraps it.
- **It was already covered.** `src/entry.server.test.ts` reads the title of all five pages and the canonical address of four out of the finished HTML. Breaking `view` to return a fixed title fails seven of its tests, and leaving the canonical address out fails nine. The table in `src/view.test.ts` says the same thing where a reader looks for it.
- **Where.** "the Document the view returns" in `src/view.test.ts`.
- **On Effect UI:** replaced. A test draws a page with `HtmlServer.renderToHtml` and `HtmlServer.document` (`src/render.testing.ts`). The title and the canonical link are the root's `head`, tested in "the head follows the page" in `src/main.story.test.ts` and in `src/entry.server.test.ts`. `src/view.test.ts` still holds the table of titles.

### Put a broken line back from a saved copy, not by replacing in reverse (2026-11-26, process)

- **Symptom.** A script broke one line on purpose, ran a test, and undid the break by replacing the new text with the old. The break had turned `[a4FieldView(model, h)],` into `[],`, and the first `[],` in the file was in a comment 800 lines higher. The undo rewrote the comment and left the break in place.
- **What to do.** Keep the file's text from before the break and write that back, then compare. A replacement is only safe in the direction that was checked to match once.
- **The habit this belongs to.** Every test added after the code is broken once to see it fail ("A test can pass because the thing it guards never runs in a test", below). The pull request for the test debt lists each breakage and the test that caught it.

### A browser's cache is watched from Chrome's own network events (2026-11-26, caching)

- **What happens.** Nothing in the suite can see a browser's cache, and neither the dev server nor Vite's preview sends the headers in `vercel.json`.
- **What to do.** Serve the build with a static server that applies the header rules, open the page twice in one browser context (two tabs of one context share a cache), and listen to the DevTools protocol's `Network` events. They say for each file whether it came from the cache and how many bytes crossed the network.
- **Three traps.** A route installed with Playwright's `page.route` switches the browser's cache off, so the script installs none. `Network.responseReceived` reports a file the server answered 304 for as the 200 that is in the cache: the status on the wire is in `Network.responseReceivedExtraInfo`. And a plain file response from Bun carries no `ETag` and answers no conditional request, so without help every repeat visit downloads everything.
- **The static server changed.** It used to add the headers of every rule that has no condition to every response. With the rule for `/assets/` that would have marked the pages immutable. It now applies a rule only where its `source` fits, and with one more argument it answers as Vercel does: the default `Cache-Control`, an `ETag`, a 304, gzip.
- **What it covers.** Before merging, a build served locally. After, the live site: the same script prints each page's `Cache-Control`, and that of a missing file under `/assets/`.
- **Where.** The scripts are session scratch, like the others (the entry "Checking the real page in headless Chrome" below).

### A crash is forced in the real page from outside the app (2026-11-26, crash screen)

- **How.** In headless Chrome, with the fake microphone and the tuner listening, a script replaces `AnalyserNode.prototype.getFloatTimeDomainData` with a function that throws. The next reading throws inside the readings Subscription, and the runtime crashes within a twentieth of a second. No bug is shipped to make it possible.
- **What it checks.** The screen and its words, the title, the alert, that nothing of the error is on the page, the three links and that each one loads its page (the reload by keyboard and by click), a working tuner after the reload, no Content Security Policy violation and no console error but the crash itself, and the fit at 375 px. Since 0.7.2 also that the microphone's track has ended.
- **What it cannot check on `localhost`.** The report to Sentry: only the live hosts report. Run against the live site it does send one, titled by the script's own error text. Resolve it afterwards.
- **Only from the tuner's page.** The other pages have no Subscription running to throw in. The screen and its links do not depend on the page.
- **Where.** The script was session scratch (`crash.ts` in the smoke folder), like the others (see "Checking the real page in headless Chrome, with and without a microphone").
- **On Effect UI:** the method stands. What it finds is different: the tuner's panel in the tuner's place, the header and the footer still there, and the microphone's track ended with no code of ours. The adapted script made 21 checks, the root's own failure among them.

### A crash view drops into a Scene, and a runtime can be started in a test (2026-11-26, crash screen)

- **The Scene.** A crash view is `(context, h) => Document`, the shape of an app's view. `scene({ update, view })` takes it with the crash context as the Model and `never` as the Message: `given(context)`, then the usual locators. The `update` it asks for can never be called. A scene can look and cannot click, which fits a screen that sends no Message.
- **The title** is read from what the view returns, called with `inertHtml` from `foldkit/html`: the builder for code with none in scope, and an `HtmlBuilder<never>` like the one a crash view is passed.
- **The runtime.** What a click does after a crash is the runtime's doing, so `src/crash.runtime.test.ts` starts one, the first test here to do so: `Effect.runFork(application.start())`, a small app with routing whose `update` throws, and `Fiber.interrupt` afterwards. Foldkit tests its own crash screen this way. Eight tests take about a tenth of a second.
- **The container needs an id.** Without one the runtime dies at start with "Runtime container must have an `id` for Model preservation across reloads", and the page stays empty with nothing in the test's output. `fiber.addObserver` showed it.
- **Reading whether a click was cancelled.** A listener on `window` runs after the runtime's on `document`, reads `event.defaultPrevented`, and then cancels the click itself so that happy-dom does not try to load the address.
- **What it pins.** One report, made before the screen is drawn. The screen in place of the app, and not the default one. A plain link cancelled before the crash and still cancelled after it. Each link of the crash screen left to the browser. Removing the `target` from the reload link fails three tests.
- **Where.** `src/crash.scene.test.ts`, `src/crash.runtime.test.ts`.
- **On Effect UI:** the Scene stands (`src/crash.scene.test.ts`). The runtime test is now a mount test, `src/crash.mount.test.ts`: a small app whose `update` throws, mounted with `BrowserHost.mount` in happy-dom, with the browser Router. Its test names say what it pins: one report, made before the screen is drawn, the screen in place of the app, a plain link dead after the crash, each link of the screen left to the browser, and an empty page when the fallback itself throws.

### A Scene selector can read an element's key (2026-11-26, tunings)

- **What happens.** A key is a field of the virtual node, not an attribute, so it is not in the page a browser shows and `toHaveAttr` cannot see it. Scene's selectors can: an attribute test on the name `key` is matched against the node's key (`matchesAttribute` in `repos/foldkit/packages/foldkit/src/test/query.ts`). So `selector('[aria-label="Strings"] [key="banjo-4"]')` finds the fifth chip of the banjo.
- **Why it matters.** It lets a test show that the view passes on the key a function made for it, without exporting the view's parts.
- **Where.** "each chip is keyed by its tuning and its place in it" in `src/scene.test.ts`.
- **On Effect UI:** the key is read another way: a node a Scene returns carries `elementKey` ("each chip is keyed by its tuning and its place in it" in `src/tuner.scene.test.ts`).

### An example of a value that is not on the list will one day be on it (2026-11-26, tunings)

- **Symptom.** The preferences test for "an unknown tuning" used `banjo` as its unknown id. Adding the banjo would have failed that test for a reason that had nothing to do with what it checks.
- **Fix.** It uses `sitar` now. Better still is a value that can never be added, where there is one.
- **The other direction.** The how-to page names the tunings in words, and nothing tied the words to the list. A Scene test now takes the instrument out of every label ("Mandolin - Standard" gives "Mandolin") and looks for it on the page, so a tuning for a new instrument fails until the tip names it. It cannot tell whether a second tuning for an instrument already named is mentioned.
- **Where.** "damaged preferences" in `src/preferences.test.ts`; "the how-to page names the" in `src/scene.test.ts`.

### A test cannot leave a timer pending, so it resolves it with a number no attempt has (2026-11-26, tuner)

- **Symptom.** Once a press returned the timer Command, every Story and Scene test that pressed On / Off and then let the microphone answer failed: "I found unresolved Commands". Neither kind of test sends a Message while a Command is pending, unless the Command is defined as interruptible.
- **Why that is awkward here.** In the app the microphone usually answers first and the timer reports afterwards. Resolving the timer first, with its real Message, marks the start slow, which is the other case.
- **Fix.** The timer's Message carries the number of its attempt, and `update` ignores a number that is not the current attempt's. A test resolves the Command with a number no attempt has (`timerSetAside`), which takes it off the pending list and changes nothing. A Story test then sends the real report by hand, with `message(...)`, at the point in the order it wants. Foldkit's own tests for its hover intent component do the same (`resolveStaleOpen` in `repos/foldkit/packages/ui/src/hoverIntent/story.test.ts`).
- **Where.** `timerSetAside` in `src/story.test.ts` and `src/scene.test.ts`.
- **On Effect UI:** no longer needed. A Story and a Scene have `keepPending(Command)`, which sets a pending Command aside unanswered. The attempt number stays, for the reason in "The tuner says what it is waiting for, by the clock".

### Files that are not code can still be held to the code (2026-11-25, going public)

- **What happens.** `sitemap.xml`, `robots.txt` and `vercel.json` are not TypeScript, so nothing checks them when a page is added or an address changes.
- **What to do.** Vite imports a file as text with `?raw` and a JSON file as data, and Vitest does the same. `src/site.test.ts` reads all three: the sitemap must list exactly `pagePaths`, `robots.txt` must name the sitemap, and the policy's `connect-src` must be the origin of the Sentry DSN.
- **Where.** `src/site.test.ts`.

### The server entry is tested by rendering with a build id of its own (2026-11-25, prerender)

- **What happens.** `Server.renderToString` refuses to render a page that a browser could take over unless it knows the build id, which the Vite plugin compiles in during a real build. A Vitest run has none, so `renderPage` itself fails there with `MissingBuildId`.
- **What to do.** Pass one: the render options take a `buildId`. `renderApplication` in `src/entry.server.ts` exists so that a test can. The tests render each prerendered path, wrap it with `renderDocument`, and check the title, the text, the head tags and that no path comes out as "Page not found".
- **What I got wrong first.** The first version of this entry said the function could not be tested, and pinned only the list of paths and a constant. The review found the option.
- **What is still by hand.** That the files are written and served. `bun run preview` serves `dist/client`, but Vite's preview answers `/how-to` with the tuner's file (open `/how-to/`), and the browser rebuilds a page that does not match without a word, so a click-through looks right even if `how-to/index.html` were missing. Look at the files, or fetch `/how-to` from a Vercel preview.
- **Where.** `src/entry.server.test.ts`.
- **On Effect UI:** there is no build id. Tests render each path with `src/render.testing.ts`. What is still by hand has changed too: on 2026-12-09 Vite's preview answered `/how-to` with an empty 404, not with the tuner's file, so open `/how-to/`.

### A Scene test cannot follow a link (2026-11-25, routing)

- **What happens.** A click on a link becomes `ClickedLink` only because the runtime listens on the real document. A scene has no runtime and no address bar, so clicking a link in one proves nothing about navigation.
- **What to do.** Split the proof in three. A Scene test checks that each page shows what it should and that its link has the right `href`. A Story test checks `update`: `ClickedLink` returns the navigation Command, and `ChangedUrl` sets the route. The click through itself, with back and forward, was a check by hand in headless Chrome until 2026-11-26. It is now a test that starts a runtime (the entry "The real app runs in happy-dom" above). `src/entry.ts` and its `routing` option are still outside the suite: the test wires the app itself.
- **Also.** A scene has no assertion for the document's title, so the title is a pure function, `pageTitle`, with a test of its own.
- **Where.** "pages" in `src/scene.test.ts`, "routing" in `src/story.test.ts`, `src/view.test.ts`, `src/app.runtime.test.ts`.
- **On Effect UI:** still true. A Scene checks each link's `href` ("pages" in `src/app.scene.test.ts`), a Play moves between pages on a memory Router, Back included (`src/app.play.test.ts`), and `src/crash.mount.test.ts` shows the browser Router taking a real click. There is no `ClickedLink` for a Story to test.

### A test can pass because the thing it guards never runs in a test (2026-11-24, Sentry)

- **Symptom.** "Initialising sends nothing" passed with the per-visit session integration still installed.
- **Cause.** The SDK sends a session only when a `release` is set. The build sets one on Vercel; a test does not.
- **Fix.** The test sets a release. It was then checked the hard way: put the integration back and watch the test fail.
- **The habit.** For any test written after the code, break the code once and see the test fail. This was done for the A4 field tests and the microphone clean-up tests too.
- **Where.** `src/sentry.test.ts`, "initialising sends nothing, even with a release set".

### Testing Sentry without the network (2026-11-24, Sentry)

- **How.** `initSentry` takes overrides. A test passes `enabled: true` (tests run on `localhost`, where reporting is off), a `transport` that records envelopes, and a `beforeSend` that records events. `Sentry.close()` runs after each test.
- **Why two recorders.** The lint allows no type assertions, and an envelope's payload is untyped. `beforeSend` receives a typed event, so assertions read from there; the transport answers "was anything sent at all". One group does read inside an envelope, for what the SDK adds after `beforeSend` (the entry on the "no IP address" mark above).
- **Where.** `startRecording` in `src/sentry.test.ts`, the only test file allowed to import `@sentry/browser`.

### There are no Node types, so a test cannot listen for unhandled rejections (2026-11-24, Sentry)

- **What happens.** `process.on('unhandledRejection', …)` fails typecheck: the project has no Node types.
- **What we rely on.** Vitest fails the run on any unhandled rejection. A throwaway test confirmed it. "Completes when Sentry cannot be reached" depends on this and has no assertion of its own for it.

### `Command.resolveAll` passes when a listed Command was never returned (2026-11-24, tuner)

- **What happens.** `resolveAll` resolves the Commands that are pending and ignores the pairs that match nothing. Three Story tests list Listbox and Popover Commands (`FocusButton`, `UnlockScroll`, `RestoreInert`) that `update` does not return on that path, so those lines assert nothing. `resolveAllExact` fails on an unused pair.
- **What to do.** Prefer `resolveAllExact`, or `Command.expectExact` first. The three tests were tightened on 2026-11-26: each now lists only what is returned, and making the Popover or the Listbox modal, which adds the two Commands, fails them.
- **Where.** The "tuning" tests and "closing the A4 menu" in `src/story.test.ts`.
- **On Effect UI:** no longer applies. A Story fails if a Command is left unsettled, and `expectExact` passes only when the Commands it names are the ones pending.

### Story has no managed-resource steps; Scene does (2026-11-24, tuner)

- **What to do.** In a Story test, "the microphone is required exactly while starting or listening" is tested by calling `managedResources.microphone.modelToMaybeRequirements` directly. A Scene test can use `ManagedResource.acquire`, `failAcquire` and `release`.
- **Where.** `src/story.test.ts`, `src/scene.test.ts`.
- **On Effect UI:** replaced. There is no managed resource. A Story reads which Subscriptions are listed (`s.subscriptions`), and a Scene delivers a Subscription's Message with `subscription(key, message)`.

### Scene's `Mount.resolve` takes the child component's own Message (2026-11-24, tuner)

- **Symptom.** A type and schema error when resolving a Popover's mount with `Message.GotA4PopoverMessage({ … })`.
- **Fix.** Pass the component's Message, unwrapped: `Popover.Message.CompletedAnchorPopover()`.
- **On Effect UI:** no longer applies. A child's Mounts are the child's and never reach its parent's Scene.

### Scope a locator to the part of the page it is about (2026-11-24, tuner)

- **Symptom.** A test counted ten strings where there are six, and an "absent" check matched text that was present.
- **Cause.** The how-to text is also a list, and it contains "442 Hz".
- **Fix.** `all.selector('[aria-label="Strings"] li')`, and `/Hz ·/` in place of `/Hz/`.

### Checking the real page in headless Chrome, with and without a microphone (2026-11-24, tuner and Sentry)

- **A working microphone.** Chrome plays a WAV file as the microphone: `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<file.wav>`. A synthesised 110 Hz tone reads as A2, 110.00 Hz.
- **No microphone.** Leave out the last two flags. The VM has no audio device, so the page gets `NotFoundError`, which is the one failure that can be produced on demand to send a real report to Sentry.
- **What it is run with.** `/usr/bin/google-chrome` and the `playwright-core` already installed in `~/projects/stem-shovel`. The scripts were session scratch and are not in the repository.
- **What it covers that the suite does not.** Stacking order and where an open list lands, a real microphone, the takeover of a prerendered page, and everything about what Sentry receives from a built site. Until 2026-11-26 it was also the only click-through of the picker, the menu and the pages. Those are in the suite now.
- **On Effect UI:** the method stands, and every script was run on both builds for the port. The takeover of a prerendered page is in the suite now (`ssr`). Stacking, where a list lands, where Tab lands, a real microphone and what Sentry receives are still seen only there.

## Sentry

### What the SDK's size switches save, and where they work (2026-11-26, Sentry)

- **Measured,** with one build id so the numbers compare, raw and as gzip. As it is: 512.12 kB and 165.76 kB. Debug statements out (`__SENTRY_DEBUG__: false`): 506.82 kB and 163.89 kB, a saving of 5.30 kB, 1.0%. Tracing out (`__SENTRY_TRACING__: false`): 0.15 kB. Both: 5.45 kB, or 1.91 kB as gzip. The four replay switches: nothing, because no replay code is in the script.
- **Decision.** Nothing was changed. One percent is not a saving a visitor can notice, and the tests cannot show that reports stay the same: Vitest does not read `vite.config.ts`.
- **The plugin's option reaches the live build only.** `bundleSizeOptimizations` belongs to the Sentry Vite plugin, and with `disable: true` the whole plugin is swapped for an empty one. This project disables it everywhere but on Vercel. So the option would trim the live script and no other: not a local build, and not the one a browser check runs against. All the option does is replace a flag in the SDK's code, and Vite's `define` does that in every build. The numbers above were made with `define`.
- **What the debug switch removes.** Read through the SDK: its debug logging, and one check of the DSN's shape. Nothing that a report contains. With it, `debug: true` would print nothing.
- **An explicit list of integrations saves 27 bytes.** `Sentry.init` names every default integration itself (`getDefaultIntegrations`), so the bundler keeps them all whatever list it is given. Keeping `BrowserSession` out of the script would mean not calling `Sentry.init` and assembling the client by hand, to save its 485 bytes. One default, `conversationIdIntegration`, is not exported by `@sentry/browser`, so a list written by hand could not name the same set.
- **`@sentry/browser` already resolves to its production build** (`build/npm/esm/prod`), which has no debug statements. The 5.30 kB is in `@sentry/core` and `@sentry/browser-utils`.

### Sentry answers 200 to a report it then drops (2026-11-25, Sentry)

- **What was seen.** With Allowed Domains set, four reports sent by hand with an `Origin` that is not on the list each got `200` and an event id back. None of them ever appeared in Sentry. A fifth, identical but for an allowed `Origin`, appeared within two minutes.
- **What it means.** Neither the browser nor a script can tell that a report was dropped. A report that arrives from the real site does not prove a filter is on, and a `200` does not prove a report was kept. Only what turns up in Sentry does.
- **How to prove a filter.** Send the same report twice: once claiming an allowed origin, as the control, and once claiming one that should be refused. A minimal envelope posted with `curl` to the DSN's `/api/<project id>/envelope/` address with an `Origin` header is enough. Wait two minutes, then look for both by title. Resolve the issue the control creates.
- **What did not help.** The connector's dropped-events query returned nothing for the project, neither kept nor dropped, minutes after both kinds had been sent. Sentry's own Stats page was not checked.

### Previews report nothing (2026-11-25, Sentry)

- **Why.** Kevin set the Sentry project's Allowed Domains to our own hosts on 2026-11-25. No entry can match our preview addresses without matching every project on Vercel (see the Allowed Domains entry below), so Sentry drops what a preview sends. The app sending reports that go nowhere would be a lie in the code, so previews came off `reportsFrom`, and the `preview` environment tag went with them: nothing could carry it any more.
- **What it costs.** A fault that only shows in a preview build is not reported. Previews are behind Vercel's sign-in, so only we see them, and the dev server still reports.
- **To bring them back.** Both lists have to change: `*.vercel.app` in Allowed Domains, which lets any Vercel project that copies our DSN report, and the preview pattern in `reportsFrom`.
- **Where.** `reportsFrom` and `environmentOf` in `src/sentry.ts`, and their tables in `src/sentry.test.ts`.

### A new domain reports nothing until it is listed (2026-11-24, Sentry)

- **Symptom.** `www.oktuner.com` was connected to production. The same failure that sent a report from `ok-tuner.vercel.app` sent nothing from the new domain, and nothing said so.
- **Cause.** The host list in `src/sentry.ts`: an unknown host means the SDK is disabled. It would also have been tagged `development`.
- **Fix.** `www.oktuner.com` and `oktuner.com` added to `PRODUCTION_HOSTNAMES`.
- **For the next domain.** Add it there. If the Sentry project's Allowed Domains is set, add it there too: that is a second list with the same silent failure. Then send a test report from the new address.
- **Where.** `src/sentry.ts`; `reportsFrom` in `src/sentry.test.ts`.

### Sentry's Allowed Domains: what it checks and what it cannot match (2026-11-24, Sentry)

- **Where it is.** Project Settings, General Settings, "Client Security". One entry per line; the default is `*`.
- **What it checks.** The `Origin` header of each incoming report, or `Referer` when there is no `Origin`. A request with neither is always accepted, so it stops a copy of the app running in a browser on another host, and does not stop a script. A rejected report shows in Sentry's Stats as "Disallowed Domain".
- **What an entry can be.** A hostname (`www.oktuner.com`, any scheme and port), a full origin (`https://www.oktuner.com`), `*.oktuner.com` (the domain and every subdomain), or `*:port`. A `*` is honoured only as the whole host or as a leading `*.`; there is no pattern for the middle of a name.
- **What follows.** Our preview addresses (`ok-tuner-<something>-lightning-jar.vercel.app`) cannot be listed narrowly. The only entry that matches them is `*.vercel.app`, which matches every project on Vercel. So with Allowed Domains set to our own hosts, previews stop reporting.
- **Source.** Sentry's documentation ("Inbound Filters", "Allowed Domains") and the matcher itself, `relay-filter/src/origin.rs` in `getsentry/relay`, read on this date.
- **Tested on 2026-11-25,** after Kevin set it. Reports from `www.oktuner.com` and from the dev server arrived. Reports claiming `not-ours.example.org`, `www.oktuner.com.example.org`, `staging.oktuner.com` and a preview-shaped `…-lightning-jar.vercel.app` address were dropped, so neither a look-alike domain nor an unlisted subdomain gets through. The two `vercel.app` production addresses and the bare domain were not tested. The list itself is in Sentry, not in this repository: `reportsFrom` in `src/sentry.ts` is meant to match it.

### Sentry attaches a location even when it stores no IP address (2026-11-24, Sentry)

- **What was seen.** Every report has `ipAddress: null` and still carries a country, and sometimes a city: "US, New York" on the first reports, "US" with no city on a later one, "US, New York" again on one sent after "Prevent Storing of IP Addresses" was switched on for the project.
- **What it means.** Sentry looks the location up from the address the report arrives from, then keeps the location and not the address. Neither the SDK's switches nor the project setting stops it.
- **Why it matters.** It bears on what the page may claim. "Ad-free, ad-tracker-free" holds; a plain "tracker-free" or "we know nothing about you" would claim too much. It is one of the two reasons the title was left alone ("The title does not say 'ad-free' or 'tracker-free'").

### The SDK's privacy switches changed name, and they default to on (2026-11-24, Sentry)

- **What happens.** In `@sentry/browser` 11 the `dataCollection` option replaces `sendDefaultPii`. Its categories default to on, and one of them infers the IP address.
- **What to do.** Switch off the five that carry a visitor's data in a browser, as `sentryOptions` does: user information (which includes the address), cookies, headers, request bodies and query strings. With `userInfo: false` the SDK tells Sentry not to infer the address.
- **Not literally every category.** The option has more (`graphQL`, `genAI`, `mcp`, `databaseQueryData`, `queues`, `stackFrameVariables`, `frameContextLines`), left at their defaults, which are on. Each gates an integration this app does not install, by the SDK's own description; that was read, not tested one by one. The design and one test name say "every category", which overstates it. Switching the rest off as well is in the backlog.
- **Where.** `sentryOptions` in `src/sentry.ts`. Stem Shovel does the same in its `src/hooks.client.ts`.

### A default integration tells Sentry about every visit (2026-11-24, Sentry)

- **What happens.** `BrowserSession` is on by default and sends an envelope on each page load, crash or not. It only sends once a `release` is set, so it is invisible in development and appears on the first Vercel build.
- **What to do.** It is filtered out of the default integrations. The cost: Sentry shows no crash-free-session figures.
- **Check.** A visit to the live site with a working microphone sends no request to Sentry at all.

### Source maps resolved one line off (2026-11-24, Sentry)

- **Symptom.** The first production report had readable stack frames that named the wrong lines and, through them, the wrong files.
- **How it was found.** A local build pushed through the same upload path was byte for byte what production served, and its map on disk resolved all nine frames correctly. Sentry's answers matched a lookup one line up. So the uploaded copy differed from the served one.
- **Cause.** [sentry-javascript #26658](https://github.com/getsentry/sentry-javascript/issues/26658). On Vite 8 the minifier rewrites the snippet that carries the bundle's debug ID. The upload tool bundled with the plugin (`sentry` 0.49.0) no longer recognises it and adds its own line to the uploaded copy.
- **Fix.** `@sentry/vite-plugin` 11.16.0, which bundles `sentry` 0.50.0. `sentry sourcemap inject --dry-run` on a built file shows the difference: the old tool modifies the file, the new one skips it.
- **Guard.** There is no automated test, and there cannot be one in the suite: the frames are resolved by Sentry, from maps that only a Vercel build uploads. After changing the plugin's version, send a test report from production and check that its frames name files under `src/` with the right lines.

### A reported message is titled by the function that sent it (2026-11-24, Sentry)

- **Symptom.** With `attachStacktrace` on, a `captureMessage` report appeared in Sentry titled "reportMicrophoneProblem".
- **Fix.** Send an `Error` whose `name` is `Microphone failed: <browser error name>` and whose text is the browser's message, with a fingerprint and a tag on the error name. The issue is titled "Microphone failed: NotFoundError: Requested device not found".
- **What it costs.** In Sentry it looks like a thrown error, though it was caught and handled.
- **Where.** `reportMicrophoneProblem` in `src/sentry.ts`.

### Crash reports flattened the Model (2026-11-24, Sentry)

- **Symptom.** The Model attached to a crash report showed "[Object]" where the current reading should be.
- **Cause.** The SDK keeps three levels of nested data by default. A `Listening` Model is deeper.
- **Fix.** `normalizeDepth: 10`, with a test that sends a real `Listening` Model.
- **On Effect UI:** still needed. The report's `model` is now an object of Models keyed by component, one level deeper than before. By counting levels, ten is still enough; I did not read a report in Sentry to see it.

### What the Sentry connector can and cannot do (2026-11-24, Sentry)

- **Can.** Create the project, read issues and events (including the resolved stack frames and the location), comment on and resolve issues, read the documentation.
- **Cannot.** Change a project's security settings ("Prevent Storing of IP Addresses", Allowed Domains) or delete uploaded source-map bundles. Those are done by hand in Sentry.
- **Why the build has its own token.** The build uses an Organization Token, which is scoped to uploading source maps and creating releases. Managing the project goes through the connector, so no personal token is stored anywhere.

### A simulated Vercel build really uploads (2026-11-24, Sentry)

- **What happens.** A local build with `VERCEL=1` and the token present uploads its source maps as a release. Three such bundles are in Sentry from proving and debugging the upload. They do no harm and can be deleted by hand.
- **Test issues.** A test report reopens the issue it belongs to as a regression. Resolve it afterwards, with a comment saying it was a test. `OK-TUNER-1` is the test issue for a missing microphone.

### What Sentry added to the bundle (2026-11-24, Sentry)

- **Measured.** 398 kB before, 491 kB after (159 kB compressed). Whether the plugin's `bundleSizeOptimizations` trims it was tried on 2026-11-26: by 1%. See "What the SDK's size switches save, and where they work" above.

## Varlock and the build

### Varlock resolves the environment the moment its plugin is imported (2026-11-24, Varlock)

- **What happens.** Importing `@varlock/vite-integration` reads `.env.schema`, fetches the values from 1Password and puts them in `process.env`. An ordinary import at the top of `vite.config.ts` would do that for everyone, including someone with no 1Password access.
- **What to do.** The plugin is imported with a top-level `await import(…)` only when `SKIP_VARLOCK` is not set. The Sentry plugin then reads the token from `process.env`, so the Varlock plugin must come first.
- **Never** set `SKIP_VARLOCK` on Vercel: the build would pass and upload nothing.
- **Where.** `vite.config.ts`.

### A Vercel build without the token fails, on purpose (2026-11-24, Varlock)

- **Why.** The alternative is a green build that ships stack traces nobody can read. `SENTRY_AUTH_TOKEN` is `@required=forEnv(preview, production)`, and `APP_ENV` falls back from Vercel's `VERCEL_ENV`.
- **Proved by.** Renaming the item in the schema and watching a production-mode build stop.
- **Upload rule.** Source maps are made and uploaded only when `VERCEL` is set and the token is present. They are "hidden" (no pointer in the bundle) and deleted from the output after upload. Since 2026-11-25 only the browser bundle has them: the Node bundle that draws the pages gets none. A local build makes no maps.

### An undeclared variable is treated as a secret (2026-11-24, Varlock)

- **What happens.** Varlock scans what is served for secrets. Vercel's own build variables (`VERCEL`, `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA`) would count as sensitive unless declared.
- **What to do.** They are declared in `.env.schema` as optional and not sensitive. `VERCEL_OIDC_TOKEN` is declared and left sensitive.
- **Also.** In development the Varlock plugin lists the names of the environment's keys in the served page. Names only, development only.

### `vercel link` rewrites `.gitignore` and writes a token to disk (2026-11-24, Vercel)

- **What happens.** `vercel link` created `.env.local` holding a `VERCEL_OIDC_TOKEN` and added `.env*` to `.gitignore`. That pattern would have hidden `.env.schema`, which must be committed.
- **Fix.** The file was removed and the change reverted; only `.vercel/` was added. `.gitignore` ignores `.env.*` and then un-ignores `!.env.schema`.

### A fork's pull request builds with our 1Password token in reach (2026-11-24, Varlock)

- **What happens.** A preview build runs the pull request's own `vite.config.ts` with `OP_TOKEN` in its environment. On a public repository that is a stranger's code.
- **What stops it.** Vercel's Git Fork Protection, which holds a fork's pull request until a team member authorises the build. It was on when checked. Do not switch it off, and read a fork's `vite.config.ts` before authorising it.

### `vite.config.ts` is not type-checked or linted (2026-11-24, tooling)

- **What happens.** `tsc` and the lint cover `src` only. A mistake in the build configuration shows as a failed or wrong build. In the backlog.

## The page and its assets

### The service worker is bundled by Bun after the build, and checked with settings of its own (2026-12-01, build)

- **Why it is built at all.** A service worker here is one classic script: no `import`, no `export`. The request rules had to be importable by a test, so they are modules, and something has to join them. `scripts/offline.ts` runs after Vite, when the hashed names exist, and bundles `src/worker/sw.ts` with `Bun.build`, the bundler in the program that already runs the build. No package was added.
- **`format: 'iife'`, not the default.** Bun's default output for this entry was also a script with no `import` or `export`, but with every top-level `const` turned into a global `var`. In a worker the global scope already has `origin`, `caches`, `name` and more, some of them read-only. The wrapper function keeps the bundle's names to itself.
- **`define` writes a value in at every use.** `__OFFLINE_KEPT__` used twice would put the list in the file twice. The worker reads each name once into a constant.
- **The output is not minified,** 5 kB as it is, so `/sw.js` can be opened and read. Its first line says which build it is: `curl -s https://www.oktuner.com/sw.js | head -1`.
- **The version covers the worker's own code.** The worker is bundled once with an empty version, hashed together with every kept file, and bundled again with the result. So a change to the worker alone gets a cache of its own.
- **"A build that changed nothing ships the same worker" is true and never happens.** Every build has a new random build id, so a new script name, so a new list ("Three things rename the script on a deploy that did not change it", below).
- **Two libraries that cannot be loaded together.** A worker's types (`ServiceWorkerGlobalScope`, `FetchEvent`) are in TypeScript's "WebWorker" library, and the app is checked with "DOM". Each declares `self`. So the two worker files are excluded from `tsconfig.json` and checked by `src/worker/tsconfig.json`, and `bun run typecheck` runs both. The modules they import are checked both ways.
- **`exclude` is inherited.** The second file extends the first, and without an `exclude` of its own it inherited the first one's, which names the very two files it is there to check. It has `"exclude": []`.
- **`declare const self: ServiceWorkerGlobalScope`** inside a file that has imports is local to that file, so it narrows `self` without a type assertion (which the lint refuses) and without clashing with the library's declaration.
- **`URL.canParse` would have broken the worker on older iPhones.** It is newer than iOS 16. Called in a `fetch` listener, it would have thrown on every request there, and a listener that throws answers nothing: offline use would have failed silently on those phones. `new URL` in a `try` is used. Not seen on a phone: read from the compatibility tables, and caught in review of the first draft.
- **Seen on Vercel's build machine,** in the log of the pull request's preview build: Bun 1.4.4 there (1.4.5 here), and the line `wrote /sw.js: 14 files kept`. So the source maps, which only a Vercel build writes, were not counted: the Sentry plugin had deleted them, and the rules would have left them out anyway. The file as Vercel serves it was not fetched: a preview is behind Vercel's sign-in.
- **Where.** `scripts/offline.ts`, `src/worker/tsconfig.json`, the `typecheck` and `build` scripts in `package.json`.

### Two kinds of icon for a home screen, drawn by Chrome from the command line (2026-12-01, icons)

- **`any` and `maskable`.** The manifest's 192 and 512 px icons are the favicon as it is: the fork on a navy disc, corners transparent. Android cuts a tile's icon to a shape of its own and, given only that, would shrink it onto a white ground. So there is a third, `purpose: maskable`: a full navy square with the fork at 78% of its size, so that everything is inside the safe zone, a circle with a radius of 40% of the width. Measured on the file: the farthest yellow pixel is 33% from the centre. At full size it is 43%, which is why the favicon itself does not qualify.
- **How they are drawn.** `bun run icons` (`scripts/icons.ts`) starts `google-chrome --headless --screenshot` on a page that shows the SVG as an image, once per icon. `--default-background-color=00000000` is what keeps the corners transparent, and `--window-size` is the picture's size. No package is needed, only Chrome. The script reads each file back and fails if its size or its transparency is not what was asked.
- **Looked at.** On a checked ground, whole, and cut to a circle, a squircle and the safe zone alone.
- **iOS uses none of them.** It takes `apple-touch-icon.png`, which the head links and which iOS prefers to the manifest's icons.
- **Where.** `scripts/icons.ts`, `public/manifest.webmanifest`.

### The page's ground is #000416, and the favicon's navy is another colour (2026-12-01, home screen)

- **Why a hex was needed.** A manifest and a `theme-color` tag cannot read the stylesheet, where the ground is `--color-oxford-dark: oklch(0.115 0.048 259.91)`.
- **The conversion,** by the matrices of CSS Color 4 (OKLCH to OKLab, to linear sRGB, then the sRGB curve): red -0.08, green 3.88, blue 22.42 out of 255. Red is a hair outside sRGB and is clipped to 0. `#000416`. Chrome agrees: a canvas filled with the `oklch()` value reads back 0, 4, 22.
- **The favicon's disc is `#01061c`,** a shade lighter, and so is the ground of `apple-touch-icon.png` and of the maskable icon. The two navies meet nowhere on a screen, so neither was changed.
- **Held together.** `THEME_COLOR` in `src/site.ts` is the one hex. `src/site.test.ts` converts the stylesheet's value and compares, and holds the manifest's two colours and the head's tag to the constant.
- **Where.** `src/site.ts`, `src/entry.server.ts`, `public/manifest.webmanifest`.

### A page as wide as the screen is wider than the window (2026-11-30, layout)

- **Symptom.** With `w-screen overflow-x-scroll` on the page's outer element, the page scrolled sideways by 15 pixels and had a second scrollbar along its bottom edge. Only where scrollbars take up room: Windows, and most Linux desktops. On a Mac or a phone, where they float over the page, nothing showed, which is how it passed a look in the browser.
- **Cause.** `w-screen` is `100vw`, the window's width with its vertical scrollbar included, so the page was wider than the space beside that scrollbar. `overflow-x: scroll` always draws its scrollbar, with or without anything to scroll.
- **Fix.** `w-full`, and no `overflow-x` at all. `min-w-[360px]` already makes a narrower window scroll, at the level of the document.
- **How to see it in headless Chrome.** Playwright starts Chrome with `--hide-scrollbars`. Launch with `ignoreDefaultArgs: ['--hide-scrollbars']` and compare `document.documentElement.scrollWidth` with `clientWidth`.
- **Where.** `PAGE_CLASS` in `src/layout.ts`; `src/layout.test.ts` pins it.

### A class string can be written one class to a line (2026-11-30, Foldkit)

- **What happens.** `h.Class` takes a template string with a class on each line. Foldkit splits the string on any white space (`classObjectFor` in its `html` module), so the element and the prerendered HTML come out the same as from one long line. Tailwind finds the names either way, since it reads the source as text.
- **Where.** `PAGE_CLASS` in `src/layout.ts`, `LINK_CLASS` in `src/page/link.ts`, the brand in `src/header.ts`.
- **On Effect UI:** still written that way, and the app now splits the string itself: `.class(...)` is given tokens, made by `tokens` in `src/page/link.ts`. The attribute comes out as Foldkit wrote it.

### Three things rename the script on a deploy that did not change it (2026-11-26, build)

- **Symptom.** The script has a new name after every deploy, a docs-only one included, so a returning visitor downloads all of it again (about 171 kB) even though a browser now keeps a hashed file for a year.
- **Cause 1: Foldkit's build id.** `foldkit()` makes a random id for each build and compiles it into the script and onto each page's root element. `Runtime.hydrate` compares the two and stops if they differ, so a script never takes over a page drawn by another build. The plugin accepts an id from the app: the `buildId` option of `foldkit()`, or the `FOLDKIT_BUILD_ID` environment variable (`repos/foldkit/packages/vite-plugin-foldkit/src/buildToken.ts`). With a fixed id, two builds gave the same script and the same pages, byte for byte.
- **Cause 2: Sentry's release.** On a Vercel build the Sentry plugin writes `SENTRY_RELEASE={id:"<the commit>"}` at the top of the script. Read in the live script. The commit is new on every deploy, so the script is too, whatever the build id does. The plugin's documentation for `release.inject` describes exactly this.
- **Cause 3: the stylesheet.** Vite gives the script a new name when the stylesheet changes, although the script's bytes stay the same: three builds gave one script, by its SHA-256, under three names. And the stylesheet changed whenever a document gained a word that Tailwind takes for a class.
- **What was done.** Cause 3, in part: Tailwind now scans `src` only (the entry on Tailwind below).
- **What was not, and why.** A stable build id by itself changes nothing on Vercel, because of cause 2. Removing both means an id made from the files the script is built from, and the release taken out of the script: `release.inject: false` for the plugin, the commit written into each page by `src/entry.server.ts`, and `initSentry` reading it from the page. That moves how a report gets its release, with the proof only on the live site, for a small gain: of the 19 commits on `main` so far, one left the script's inputs alone and one more touched only tests. A change and its documents go in one pull request here, and every release changes the version, which is in the script. In the backlog.
- **Would a stable id be safe?** For hydration, yes. A page names its script by a hash of the script's contents, so a page can only ever load the script it was built with, whatever the two ids say. The id guards the case where that pairing can go wrong: a script with a fixed name, or pages drawn by a server at request time.
- **Where.** `foldkit()` and `sentryVitePlugin()` in `vite.config.ts`; `src/styles.css`. The design is `docs/superpowers/specs/2026-11-26-script-size-and-caching-design.md`.
- **On Effect UI:** cause 1 is gone: Effect UI has no build id. Causes 2 and 3 stand. Whether two builds of one commit now give the same script was not measured.

### Where the script's bytes are (2026-11-26, build)

- **Measured.** The script is 512 kB, 166 kB as gzip. By its source map, in bytes of the minified file: Effect 153.8 kB (30.5%), Foldkit 150.2 kB (29.8%), Sentry 90.6 kB (18.0%), Foldkit UI 47.3 kB (9.4%), the app itself 42.2 kB (8.4%), Floating UI, which Foldkit UI uses, 17.3 kB (3.4%), Vercel Analytics 1.9 kB.
- **What it means.** Three fifths of the script is the framework and Effect. Sentry is under a fifth, and most of that is its core (65.7 kB), which every report passes through. The switches that trim it save 1% (the Sentry section, "What the SDK's size switches save").
- **How.** A build with `build.sourcemap: true`, then each mapped span of the minified file counted against the package its source is in. A throwaway script, not in the repository.
- **On Effect UI:** a measurement of the Foldkit build. The script is now 553 kB, and its split by package was not measured again ("The size of the script on Effect UI", under "Effect UI").

### An SVG that a browser draws inline can still fail as an image (2026-11-24, favicon)

- **Symptom.** The icon file as supplied did not load as an image at all (width 0 in Chrome), so it could not have worked as a favicon.
- **Cause.** Two attributes with no space between them: `xmlns="…"viewBox="…"`. Inline in a page, the HTML parser forgives that. As a file, an SVG is read as XML, which does not.
- **Fix.** One space added in `public/favicon.svg`; nothing else was changed. Check any supplied SVG by loading it in an `<img>` before using it as a file.
- **The set.** `public/favicon.svg` for browsers that take SVG, `favicon-48.png` for those that do not, and `apple-touch-icon.png` (180 px, on a solid square, since a phone's home screen fills transparent corners with black). The two PNGs were rendered from the SVG in headless Chrome; render them again if the SVG changes. Vite serves `public/` at the site root and copies it into `dist/`.
- **Also.** With no icon declared, every page load asked for `/favicon.ico` and logged a 404. The declared icons end that.

### Tailwind reads comments and documents as if they were markup (2026-11-24, build)

- **What happens.** Left to itself, Tailwind 4 scans every file in the project as plain text for class names, comments and Markdown included. An ordinary word that is also a utility name becomes a rule in the built stylesheet.
- **Seen.** The teaching comments added `.contents{display:contents}` (27 bytes) from the word "contents" in a test file's comment. The stylesheet already carried unused rules from prose: `.hidden`, `.static`, `.container`, `.table`, `.filter`, `.visible`, `.invisible`, `.inline`, `.ring`, `.transition`.
- **What it costs.** A few unused rules. No class the page uses is affected. And a new name for the stylesheet whenever such a word is written, which renames the script as well ("Three things rename the script" above).
- **Fix, for the documents (2026-11-26).** `@import 'tailwindcss' source('.')` in `src/styles.css` limits the scan to the stylesheet's own folder, `src`. Writing a document no longer changes the stylesheet. The built file lost one rule, `.transition`, and three theme variables that nothing else used, and went from 27.61 kB to 27.00 kB. Screenshots of every page at two widths were the same, byte for byte, before and after.
- **Still true for comments in `src`.** The other ten rules above are still built: each word is in a comment or a test under `src`. In the backlog.

### Comments in a hand-written HTML file are served (2026-11-24, build)

- **What happens.** Vite does not strip HTML comments. While the project had an `index.html`, its teaching comments took the built file from 0.7 kB to 3.4 kB and were readable in the page source. Since 2026-11-25 every page is written by the build and carries no comments. Comments in TypeScript and CSS are removed by the build.
- **On Effect UI:** the project has an `index.html` again, the template the build pours each page into. It carries no comments, for this reason.

### The lint and TypeScript configuration files carry comments (2026-11-24, tooling)

- **What happens.** `.oxlintrc.json`, `.oxlintrc.effect.json` and `tsconfig.json` have `//` comments. oxlint 1.85.0, `tsc` 7 and oxfmt all accept them, and the lint rules were probed afterwards and still fire. A tool that reads these files as strict JSON would not; an editor without the oxc extension may underline them.

## Vercel and domains

### What Vercel answers at the addresses the worker depends on (2026-12-01, Vercel)

Read from the live site with curl, before the worker was written, because a worker's install fails on any answer that is not a success.

- **`/404.html` is answered 200.** That is where the worker fetches the not-found page from. An unknown address, and `/404` itself, are answered 404 with the same file. Had `/404.html` been a 404 too, `addAll` would have rejected and no worker would ever have installed on the live site.
- **`/how-to` and `/how-to/` are both 200,** with no redirect between them. A worker cannot answer a page load with a response that was redirected, so a redirect there would have needed handling.
- **`/index.html` is a 308 to `/`,** by our own rule, and a doubled slash is a 308 to the clean address, by Vercel's. The worker leaves an address that names a file alone, so the first is the browser's to follow.
- **Every static file gets `Cache-Control: public, max-age=0, must-revalidate`** unless a rule says otherwise. So `/sw.js`, which no rule fits, is checked with the server on every fetch. The page registers it with `updateViaCache: 'none'` as well, which has the browser skip its HTTP cache for the worker whatever the header says.
- **The manifest's type,** with our rule in place: `application/manifest+json; charset=utf-8`.
- **Not seen before merging:** `/sw.js` itself on Vercel, its content type and its headers. `offline.ts https://www.oktuner.com` checks all three after the deploy.
- **Where.** The design, "This project's own facts".

### The manifest's content type is set by a rule, and a preview cannot be installed (2026-12-01, Vercel)

- **The type.** The specification registers `.webmanifest` and `application/manifest+json`. Vercel's documentation does not say what type it gives that extension, so `vercel.json` has a rule for `/manifest.webmanifest` alone that sets `Content-Type`. Chrome reads a manifest of any type ("Chrome's own verdict on the manifest", under Testing), so the rule is for the browsers that were not tried.
- **Not yet seen on Vercel.** That a `headers` rule can replace a static file's `Content-Type` is taken from the documentation's description of the rule, not from a response. After the first deploy, `add-to-home-screen.ts https://www.oktuner.com` prints the type the live site sends.
- **The local server** (Bun's, in the session's smoke folder) sends `application/manifest+json` for the extension by itself.
- **Caching.** The manifest and the icons have fixed names, so they are not under `/assets/` and get Vercel's default: checked with the server on every visit. A test holds that.
- **A preview.** Previews are behind Vercel's sign-in ("Previews are behind Vercel's sign-in", below), and a browser fetches a manifest without cookies unless the link says `crossorigin="use-credentials"` (MDN). So on a preview the manifest request should be answered with the sign-in page, Chrome should log a manifest error, and the site should not be installable there. Read from the two facts, not seen. Production has no sign-in.
- **Where.** `vercel.json`; "is served with the media type registered for a manifest" in `src/site.test.ts`.

### What the Speed Insights script does, read from the script (2026-11-29, Vercel)

- **What was read.** The file the live site serves at `/_vercel/speed-insights/script.js` on 2026-11-29, which calls itself version 0.1.3, and `@vercel/speed-insights` 2.1.0.
- **When it sends.** As soon as it has both the time to first byte and the first paint of a page load, in one request. Everything later (the largest paint, layout shift, the response to a press, and all measurements of a change of page) is held until the page is hidden or left, or until thirty seconds after the first of them was taken, whichever comes first. So a visit usually sends two requests or more.
- **How.** A `POST` to `/_vercel/speed-insights/vitals` on the site's own address, by `fetch` with `keepalive`, or `sendBeacon` where that is missing. The Content Security Policy needed nothing new.
- **What a request holds.** `speed` (the browser's own rating of the connection, such as "4g"), `scriptVersion`, `sdkName`, `sdkVersion`, and `metrics`: for each, an id, the type, the value, the address, the route, how the page was opened (`navigate`, `reload`, `back-forward`, `soft-navigation` and so on) and, for some, the element it came from as a CSS selector, or the kind of press. The browser, the device and the country are not in the request's body, so Vercel must take them from the request itself, as it does for a page view.
- **Two things Vercel's privacy page leaves out.** It does not list how the page was opened, and it never says the word "cookie". The script touches no cookie and no storage, and a browser check found none set. The Privacy page's sentences on both rest on the script.
- **One request can hold several pages.** The measurements held back are sent together, so a request made when the page is hidden can carry those of every page visited since the last one. Vercel's privacy page says nothing is stored that would let a browsing session be rebuilt. The Privacy page therefore gives that as Vercel's account.
- **Automated browsers are ignored,** by the same test as the analytics script: `navigator.webdriver`, or "Headless" in the user agent.
- **How it differs from the analytics script.** Analytics sends one request per page view at once, and needs nothing from the app. This one sends later and in batches, and wants the route from the app. Read alongside it, the analytics script turned out to use `localStorage` in one case: it saves a user's or a group's id under `__va_attribution` if the app hands it one. This app never does, so nothing is saved.
- **How it keeps a route beside an address.** When the address changes it notes the route then on its tag for the new address, and notes it again if the tag's `data-route` changes while that address is current. A measurement is given the route noted for its own address, so a late measurement of an earlier page is still filed correctly.
- **Not used: "Resilient Intake".** Version 2 of the package can load the script from a path Vercel makes up at build time. The plain function only does that if it is handed the build's configuration, which would mean reading the environment under `src`. The fixed path is used.

### Chrome does not report a change of page unless it is asked to (2026-11-29, Vercel)

- **What Vercel says.** A change of page inside an app, a "soft navigation", is measured in Chromium-based browsers, since version 2.1.0 of the package.
- **What was seen.** The script measures one only when the browser lists `soft-navigation` among its performance entry types. Headless Chrome 150 on this VM does not, started fresh. Started with `--enable-features=SoftNavigationHeuristics` it does, and the script then posts a first paint, a largest paint, layout shift and a response time for each change of page, each under the right route.
- **What it means.** How many visitors' browsers report soft navigations is not known here. Where they do not, a visit is measured as its first page load and nothing more, which is still what most visits to a four-page site are.

### Speed Insights is two switches, and only a person could flip the second (2026-11-29, Vercel)

- **What it needs.** As with Web Analytics: the package in the code, and Speed Insights enabled for the project in Vercel. What the script's address answers with only the first was not seen: Kevin had enabled it before this code existed, and the address answered 200 on 2026-11-29 with the site still on 0.11.0.
- **What happened.** The session that briefed this work reported that Vercel's command line refused to enable it without a person, with "Enabling Speed Insights adds a paid feature to this project". Kevin enabled it himself in the dashboard on 2026-11-29.
- **What the documentation says.** Vercel's limits and pricing page says Speed Insights is free on every plan, with a paid tier called Speed Insights Plus. Which of the two the command line meant, and what the project is charged, was not confirmed by this project.
- **Where.** `src/analytics.ts`.

### Hashed files are kept for a year, and a page is checked on every visit (2026-11-26, caching)

- **What was seen.** Every file was served `Cache-Control: public, max-age=0, must-revalidate`, the script and the stylesheet included. That is Vercel's default for a static file. On a repeat visit Chrome asked for the page, the stylesheet, the script and the icon again, and was answered `304 Not Modified` four times. Nothing was downloaded twice (297 bytes in all), but the script could not start until its question was answered.
- **Fix.** A header rule in `vercel.json` for `/assets/(.*)`: `public, max-age=31536000, immutable`. Vite writes the script and the stylesheet into `assets/` with a hash of their contents in the name, so a name never comes to mean other bytes, and a browser may use its copy without asking.
- **How the rules combine.** Every rule whose pattern and conditions fit a request is applied, not only the first, and a rule's `Cache-Control` takes the place of Vercel's default. A page fits only the two older rules, so it keeps the default and is checked with the server on every visit. It has to be: the page is what names the current script. Read in Vercel's documentation for `vercel.json`, whose own example is this rule.
- **Measured, before.** On the live site a first visit made 5 requests and transferred 184,428 bytes, 170,769 of them the script. A repeat visit made 4 requests, each answered 304.
- **Measured, after.** Against a build served locally the way Vercel answers: a repeat visit makes 2 requests, for the page and the icon, and none for the script or the stylesheet.
- **A rule reaches a 404 too.** The live site's answer for a file that does not exist carries the Content Security Policy, which comes from a rule. So a missing file under `/assets/` is very probably marked cacheable for a year as well. A browser asks for a missing file only when it holds a page from an older deploy and not that page's script, and a cached 404 does harm only if that name comes back, as it would after a rollback to that deploy. In the backlog, to be checked on the live site.
- **Vercel compresses as it serves, and not hard.** Chrome was sent the script as Brotli, 170,769 bytes. gzip at its usual setting makes it 164,778, and Brotli at its highest 143,015. Vite's "gzip" figure in the build output is therefore a little under what a visitor downloads.
- **Not checked before merging:** what Vercel itself sends. A preview is behind Vercel's sign-in, so the first proof is the browser check against the live site after the merge (the Testing section, "A browser's cache is watched from Chrome's own network events").
- **Where.** `headers` in `vercel.json`; "only the files under /assets/ are cached for a year" in `src/site.test.ts`. The rule to follow is in `AGENTS.md`, "Prerendering".

### An address ending in `index.html` is redirected (2026-11-25, Vercel)

- **Symptom.** Each page is a folder holding an `index.html`, and Vercel also answered at that file's own address. The app has no route for such a path, so `/index.html` showed the tuner and then replaced it with "Page not found".
- **Fix.** Two permanent redirects in `vercel.json`: `/index.html` to `/`, and any `…/index.html` to its folder. A redirect is applied before any file is served.
- **Where.** `redirects` in `vercel.json`; `src/site.test.ts`.
- **On Effect UI:** still true and still needed. Opened at `/index.html` without the redirect, the port draws the tuner's file and then "Page not found", with a warning in the console.

### The Content Security Policy: what the app needed, and how it was tried (2026-11-25, going public)

- **The policy.** Scripts and stylesheets from the site only, requests to the site and to Sentry's address for this project, no plugins, no framing. Vercel's analytics script and its requests are on the site's own address, so they need no allowance.
- **The one allowance.** `style-src 'self'` alone broke the page: the needle's position and Foldkit's components are set with `style` attributes, which count as inline style. `style-src-attr 'unsafe-inline'` allows those attributes and still refuses an inline `<style>` block. Nothing needed `unsafe-eval`.
- **How it was tried.** The headers live in `vercel.json`, so neither the dev server nor Vite's preview sends them. A small static server that reads the headers from `vercel.json` served the built pages, and a browser script ran the tuner, opened the tuning list and the settings menu, and visited every page, listening for `securitypolicyviolation`. The stricter rule gave violations; the final one gave none.
- **Not tried before merging:** a report to Sentry under the policy, because only the live hosts report. Checked after.
- **Previews.** Vercel's own toolbar on a preview loads from another origin and is refused by the policy. Accepted.
- **Where.** `headers` in `vercel.json`; `src/site.test.ts`.
- **On Effect UI:** the policy is unchanged, and the port gave no violation through full use of the tuner (13 checks). Whether `style-src-attr 'unsafe-inline'` is still needed was not tried without it. Each page now carries its state as `<script type="application/json">`, which is data and not a script, so `script-src 'self'` does not govern it.

### Vercel's analytics script ignores automated browsers (2026-11-25, analytics)

- **Symptom.** After Web Analytics went live, a headless browser loaded the script and no page view was sent.
- **Cause.** The script checks `navigator.webdriver` and looks for "Headless" in the user agent, and sends nothing if either is set. Read in the script the site serves.
- **What it means.** Smoke tests and most bots do not inflate the counts. To see a page view in a test, the browser has to present as an ordinary one: an ordinary user agent, and Chrome started with `--disable-blink-features=AutomationControlled`. That does count as a visit.
- **What a page view's request holds:** the page's address, the referrer, and the versions of the script and the package. The location and the device are worked out by Vercel from the request itself.

### Vercel Web Analytics is two switches (2026-11-25, Vercel)

- **What it needs.** The package in the code, which adds the script tag, and Web Analytics enabled for the project in Vercel (the dashboard, or `vercel project web-analytics enable`). With only the first, the script's address answers 404 and nothing is counted.
- **What the package offers a plain app.** `inject()`. Vercel's documentation says it has "no route support", which means it cannot group addresses with parameters under one route. It does report changes of page inside the app. This app's addresses have no parameters.
- **Where.** `src/analytics.ts`.

### Vercel answers 403 to any address ending in `.map` (2026-11-25, Vercel)

- **What was seen.** On production and on a preview, the address of the script's source map answered 403 with an empty body. So did a made-up `.map` name under `/assets/`, while a made-up `.js` name answered 404.
- **What it means.** A 403 there says nothing about whether the file exists. The proof that no map is deployed is the build: the Sentry plugin deletes the browser bundle's maps after uploading them, and the Node bundle gets none. What blocks the request was not looked into.

### The 404 page is prerendered, then moved (2026-11-25, Vercel)

- **Why.** With the pages prerendered, an address with no file is a real 404, and Vercel sends `404.html` with it if the output has one. That page should look like the rest of the site and share its stylesheet.
- **The obstacle.** Foldkit's prerender writes every path as a folder holding an `index.html`. Asked for `/404.html` it writes a folder of that name, which Vercel does not use.
- **What was done.** The build draws the app's own not-found page at the path `/404`, which no route matches, and the build command then moves `404/index.html` to `404.html`. A build that wrote no such file fails at the move.
- **The page prints no path.** The one file is served for every unknown address. A page that printed the path would show "/404" until the script had run, and would not match the browser's own drawing. In headless Chrome, at an unknown address, all seven elements of the page were kept when the script took over.
- **First version.** For a few hours the page was a hand-written `public/404.html` with its styles inline, because a hand-written file cannot know the hashed name of the stylesheet. Kevin asked for it to share the site's styles, which is what prerendering it gives.
- **Before prerendering.** The app was client-rendered with routing for a day, and `vercel.json` rewrote every path that was not a file to `index.html`. An unknown address was answered 200: a "soft 404".
- **Checking it locally.** Vite's preview does not serve `404.html` for a missing file. A static server that does is a dozen lines of Bun.
- **Where.** `NOT_FOUND_PATH` in `src/entry.server.ts`; the `build` script in `package.json`; `src/page/notFound.ts`.
- **On Effect UI:** no longer moved. Effect UI's plugin writes a 404 answer to `404.html` itself. It is the other pages that are moved now, by `scripts/pages.ts`. `NOT_FOUND_PATH` is in `src/pages.ts`.

### `oktuner.com` redirects to `www.oktuner.com` (2026-11-24, Vercel)

- **What happens.** The bare domain answers with a 308 to `www`. The app never runs on the bare domain, but both are in the production host list in case the redirect is ever turned round.
- **Still `noindex`.** Both `vercel.json` (a header on every response) and the head of every page (a meta tag: `DOCUMENT_HEAD` in `src/entry.server.ts`) say so. Making the site crawlable means changing both. In the backlog.

### A new project's first deployment becomes production (2026-11-24, Vercel)

- **What happens.** Vercel promoted the first deployment of the new project to production. After that, `main` is production and pull requests get previews. Expect it when creating a project before its first merge.

### Previews are behind Vercel's sign-in (2026-11-24, Vercel)

- **What happens.** A preview address asks for a Vercel login. A headless check or a `curl` of a preview sees the login page unless it carries a bypass. Production and the dev server are the easy places to check a real page.

### `vercel git connect` cannot read the exe.dev remote (2026-11-24, Vercel)

- **Symptom.** Connecting the project to GitHub failed: the remote is the exe.dev proxy address, which Vercel does not recognise as GitHub.
- **Fix.** Name the repository: `vercel git connect https://github.com/kevinpeckham/ok-tuner-foldkit`.

## The dev server and the VM

### Restart the dev server after changing the build configuration (2026-11-24, dev server)

- **What happens.** The dev server is a long-running service and serves the working tree. It needs `.env.local`. A change to `vite.config.ts` or `.env.schema` can leave it serving an error page until it is restarted.
- **What to do.** `systemctl --user restart ok-tuner-dev`, then load the page.

### A new bench hostname may not resolve on the VM at first (2026-11-24, VM)

- **Symptom.** Just after its DNS record was created, `ok-tuner.bench.lj.dev` did not resolve on the VM, though it did everywhere else.
- **Cause.** The VM had looked the name up before the record existed and remembered the "no such name" answer.
- **What to do.** Use `http://localhost:5273/` or `curl --resolve` until it clears.

### Caddy leaves its certificate challenge records behind (2026-11-24, VM)

- **What happens.** Caddy's DigitalOcean plugin does not always remove the `_acme-challenge` TXT records it creates in the `bench.lj.dev` zone. Twenty-two were there when this project's name was added. Not caused by this project and not cleaned up.

## Tooling and process

### `bun run format` reformats the documents too (2026-11-24, tooling)

- **What happens.** oxfmt formats Markdown as well as code, including everything under `docs/`. A formatting run after writing a document changes it.
- **What to do.** Run it before committing a document, so the reformat is not a separate commit later. A script that edits a file by matching text can miss after a format run: match again.

### The newest fixed version may be younger than the seven-day wait (2026-11-24, dependencies)

- **What happened.** The workspace takes releases at least seven days old. `@sentry/vite-plugin` 11.16.0 was four days old and was the oldest version with the source-map fix. It was taken, and said so.
- **Dependencies are pinned exactly** where this project added them, so an upgrade is always a deliberate change.

### The final review found what the tests could not (2026-11-24, process)

- **What happened.** Each build ended with one fresh review of the whole branch. It found the blocked-storage crash in the tuner, and in the Sentry work both the flattened crash data and the fact that a public repository would report from anywhere. The production proof then found the source-map fault that no review had.
- **The habit.** Keep both: a fresh review before merging, and a real report from the real site after.
