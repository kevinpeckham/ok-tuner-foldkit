# An installable app, and "Add to Home Screen": design

Asked for by Kevin on 2026-11-30: "a button for mobile users that would add an app tile to their home screen if they would like to make the tuner easy to access". He approved the plan the same day, and the main decisions came with the task (marked "given" below). Written and built on 2026-12-01. Version 0.15.0.

## Intent

A player keeps a tuner on their phone. Ours is a web page, which is one step further away than an app: a browser, then a bookmark or a typed address. A phone can put a web page on its home screen as a tile that opens in a window of its own, but few people know that, and on an iPhone the way there is three taps deep in a menu. Make the site something a phone can install properly, and put one quiet control on the home page that either starts the installation (where the browser lets a page do that) or says how (where it does not).

## Goals

- The site is installable: a web app manifest, icons in the sizes a phone asks for, and the head tags that point to them (given).
- A control, "Add to Home Screen", on the home page, on the line of the "Instructions" link and to its right (given).
- It is there only on a phone or tablet, and only when pressing it does something: the browser's own install prompt where the browser has offered one, or a short note with the steps on an iPhone or iPad. Everywhere else there is no control (given).
- It is absent from the first Model and so from the HTML the build writes (given).
- Nothing below the line moves when the control arrives.
- The page still fits 320 px with the control showing.
- The browser's events arrive as Messages through a Subscription, the first look at the device is a Command, and the Model holds a tagged union of what can be offered (given).
- The how-to page says the tuner can be added to a home screen, in words true on both platforms (given).

## Not goals

- Offline use and a service worker. That is the next change, agreed, and nothing here adds one (given).
- App-store listings, a desktop install prompt, push notifications, screenshots in the manifest (given).
- Analytics events for the control or the installation (given). Nothing new leaves the browser, so the Privacy page does not change.
- A splash picture for iOS (`apple-touch-startup-image`). It needs a picture per screen size, more than twenty-five of them.

## What the sources say

Fetched on 2026-12-01 with curl into a scratch folder. Each claim below names where it comes from.

### Chrome on Android

- **What Chrome asks before it fires `beforeinstallprompt`** (web.dev, "What does it take to be installable?", last updated 2024-09-19): the app is not already installed; the person has clicked or tapped the page at least once and has spent at least 30 seconds on it, at any time; HTTPS; and a manifest with `name` or `short_name`, `icons` with a 192 px and a 512 px icon, `start_url`, `display` one of `fullscreen`, `standalone`, `minimal-ui` or `window-controls-overlay`, and `prefer_related_applications` absent or false. MDN ("Making PWAs installable") lists the same members for Chromium browsers and adds that `localhost` counts as secure.
- **No service worker is required.** Chrome for Developers, "Revisiting Chrome's installability criteria" (2023-12-05): "we have removed the requirement to have a service worker that implements the fetch() method for installation from the menu, since version 108 on mobile and 112 on Desktop". The web.dev list above has no service worker in it, and MDN says "While not a requirement for a PWA to be installable, many PWAs use service workers". Chrome's own verdict on our build agrees: see "Checking it".
- **The event** (MDN, `beforeinstallprompt`; web.dev, "How to provide your own in-app install experience"): it fires on `window` when the browser finds the site installable, at no guaranteed time. The page keeps the event object and calls its `prompt()` from its own button. `preventDefault()` on the event stops the "mini-infobar" Chrome on Android would otherwise show. `userChoice` is a promise of `{ outcome: 'accepted' | 'dismissed' }`. "You can only call prompt() on the deferred event once. If the user dismisses it, you'll need to wait until the beforeinstallprompt event fires again, typically immediately after the userChoice property has resolved." `appinstalled` fires on `window` however the app was installed.
- **Who fires it** (MDN browser-compat-data, `api.Window.beforeinstallprompt_event`): Chrome 44 and later, Edge, Opera, Samsung Internet 5 and later. Firefox: no. Safari: no.
- **Whether the page is already installed** (web.dev, same article): `matchMedia('(display-mode: standalone)').matches`, or `navigator.standalone` on iOS.

### iPhone and iPad

- **A page cannot start the installation.** MDN, "Making PWAs installable", on triggering the prompt with `beforeinstallprompt`: "This is not supported on iOS." web.dev, "Learn PWA: Installation": "A browser prompt to install your PWA doesn't exist on iOS and iPadOS ... These apps have to be added manually to the home screen using a browser share menu."
- **Other browsers on iOS can do it too, since iOS 16.4.** WebKit blog, "Web Push for Web Apps on iOS and iPadOS" (2023): "third-party browsers can now offer their users the ability to add websites and web apps to the Home Screen from the Share menu". MDN names Safari, Chrome, Edge, Firefox and Orion. Before 16.4, Safari only. A browser built into another app need not offer it.
- **What the person taps** (Apple Support, iPhone User Guide, "Turn a website into an app in Safari on iPhone"). The iOS 26 edition: "Tap [the More button], then tap Share. If your Tabs layout is Bottom or Top, tap [the Share button]. Scroll down the list of options, then tap Add to Home Screen. If you don't see Add to Home Screen, you can add it. Scroll down to the bottom of the list, tap Edit Actions, then tap Add to Home Screen. Turn on Open as Web App. Tap Add." The iOS 27 edition is the same but for the first button, which it calls "the Page Menu button" and draws as lines, not dots. (The names are the pictures' alternative text in the page.) So the item is "Add to Home Screen", the menu is "Share", the last button is "Add", and in Safari's compact layout the Share button sits inside another button whose name and look changed between two versions.
- **The manifest's `display` is honoured.** WebKit blog, same post: "any website with a Manifest file that sets the display member to standalone or fullscreen will open as a web app when a user taps its icon. This is true no matter which browser added the website to the Home Screen." web.dev, "Learn PWA: Installation": only `standalone` is supported there. From iOS 26, every site added to the home screen opens as a web app by default, manifest or not (WebKit blog, "News from WWDC25").
- **The icon.** WebKit blog: manifest icons have been read since iOS 15.4, and "If you do both, apple-touch-icon will take precedence over the Manifest-declared icons". Apple's archive ("Configuring Web Applications") documents `<link rel="apple-touch-icon">`. web.dev: iOS fills a transparent icon with a colour of its own, so the icon is a solid square. Ours already is (`public/apple-touch-icon.png`, 180 px).
- **The name under the tile.** Apple's archive: "By default, the `<title>` tag is used. To set a different title, add a meta tag": `apple-mobile-web-app-title`. No source I could reach says iOS takes the name from the manifest, and our title is long ("OK Tuner | Chromatic Instrument Tuner"), so the tag is added.
- **Deprecated.** `apple-mobile-web-app-capable`: web.dev ("Learn PWA: Web app manifest") says of the old meta elements "Do not use these `<meta>` elements today", and that with it a browser that cannot load the manifest falls back to an app that ignores `start_url` and `scope`. The manifest's `display` does its job. `apple-mobile-web-app-status-bar-style`: Apple's archive says it "has no effect unless you first specify full-screen mode" with the tag above, so it is left out with it. What the strip behind the clock looks like is on the list for a real phone.
- **Telling an iPad from a Mac.** An iPad asks for the desktop site by default and then calls itself a Mac. WebKit's source says so (`UserAgentIOS.mm`: the desktop user agent is `Macintosh; Intel Mac OS X 10_15_7`), and says what still differs (`Navigator.cpp`): `navigator.maxTouchPoints` is 5 on iOS and iPadOS and 0 everywhere else, a Mac included. `navigator.standalone` is no test: WebKit compiles it in on every Apple platform (`PlatformEnableCocoa.h`).

### Firefox on Android

It does not fire `beforeinstallprompt` (browser-compat-data: `firefox_android` mirrors `firefox`, which is `false`). MDN: Firefox on Android adds "a browser-badged home-screen shortcut that opens the site in the browser", from its own menu. A page cannot start that, and we cannot tell that Firefox from any other browser that has made no offer, so it gets no control. Mozilla's own help page answered curl with a bot check and was not read.

### The manifest file

- **Name and type** (MDN, "Web application manifest"): "The `.webmanifest` extension is specified in the Media type registration section of the specification (the response of the manifest file should return `Content-Type: application/manifest+json`). Browsers generally support manifests with other appropriate extensions like `.json`". So `public/manifest.webmanifest`.
- **Credentials** (same page): the manifest is fetched without cookies unless the link says `crossorigin="use-credentials"`.
- **Content Security Policy** (MDN, `manifest-src`): it falls back to `default-src`. Ours is `default-src 'self'`, and the manifest is on the site, so `vercel.json` does not change.
- **Maskable icons** (web.dev, "Learn PWA: Web app manifest"): a square picture whose subject sits inside "a circle centered in the icon with a radius of 40 percent of the width of the icon", at least 512 px. Without one, a device "may shrink your icon and make it into the shape they need with a white background".

## Approaches

### 1. Where the saved event lives

The event object has to be kept from the moment the browser fires it until the person presses the control, and `prompt()` has to be called on that very object. It cannot go in the Model: the Model is a Schema of plain data, which the dev tools encode, save and restore, and a browser event is none of that.

1. **One small module holds it, outside the Model, in a module variable (the plan, given). Changed during the build: see "Changes during the build".** `src/install.ts` would keep the one event in a variable. The Subscription puts it there, the Command that shows the prompt takes it out, and the Command that looks at the device asks whether one is there. `update` and the view never see it: the Model holds a plain fact, "a prompt can be offered", like any other.
2. **A ManagedResource.** Foldkit's ManagedResource is a handle the runtime acquires when the Model starts asking for it and releases when the Model stops: the microphone. The install event is the other way round. The app cannot acquire it: the browser hands it over when it likes, or never. It is not released, it is spent by one use. Written as a resource, `acquire` would be "wait for an event that may never come", required from start-up, and after each use the Model would have to stop asking and ask again to wait for the next. That is a Subscription with extra steps, so it was not used.
3. **Keep the event in a Message and the Model.** Not possible: both are Schemas.

### 2. How the Model learns what to offer

Two things decide it, and they arrive at different times: what the device is (known at once), and whether the browser has offered a prompt (known whenever it fires, on a first visit at least 30 seconds in).

1. **One Command asks the outside world, each time something may have changed (chosen).** `DetectInstallOffer` reads the facts (user agent, touch points, the two standalone flags, the pointer, and whether a prompt is held) and passes them through one pure function, `installOfferOf`, to one value of the union. `init` returns it; the `beforeinstallprompt` Message returns it again; so does the answer to a prompt. The Model is always "what the last look found". The pure function is tested with no browser.
2. **Detect once, and let `update` combine.** The Model would hold the device and the prompt as two fields, or a variant "waiting for a prompt", and `update` would merge them. More states, and one of them ("a prompt arrived before the device was known") needed only to cover an ordering.
3. **Let the Subscription decide.** The listener could read the pointer itself and only speak on a phone. Then part of the rule lives in a stream and cannot be tested as a function.

The cost of 1: a Command reads state that is not in the Model. It is the same kind of read as `navigator.userAgent`: a fact about the outside world, read where side effects are allowed. What must not happen is `update` or the view reading it, and they cannot: they are pure.

### 3. The note on an iPhone

1. **`@foldkit/ui`'s Popover, with `anchor.portal: false` (chosen).** The Popover already does what was asked: focus moves into the panel on opening and back to the button on closing, Escape closes it, and so does a tap outside. It floats, so opening it moves nothing. The settings menu's two costs come from its panel being moved to the start of `<body>`: Tab order goes by the document, and the panel is outside every landmark. The anchor has an option that leaves the panel where it is drawn, `portal: false` (`repos/foldkit/packages/ui/src/anchor/anchor.ts`). The note's panel then sits in `<main>` straight after its button: Tab goes button, panel, Close, footer, with no handler of ours, and axe-core's `region` rule has nothing to say about it.
2. **A disclosure held in the Model.** A `Told { isNoteOpen }` variant, two focus Commands, an Escape handler and a decision about where the note goes. All of it would be code the Popover already has and has tested, and an inline note pushes the footer down.
3. **A modal `<dialog>`.** Heavier than three lines of text deserve, and it blocks the page.

The cost of 1: whether the note is open is in the Popover's own Model, a field beside the union, not a variant of it. The union says what can be offered; the Popover says whether its panel is showing. Leaving the "can only be told how" state closes the note, so the two cannot disagree for long.

### 4. Whether to stop Chrome's own banner

`preventDefault()` on the event stops Chrome on Android from showing its mini-infobar. It is called on every `beforeinstallprompt`, on every device, because the listener cannot know the pointer without reading the browser, and because both sources recommend it for a page with its own control. On a desktop, where we show no control, Chrome's install icon in the address bar should not be affected: web.dev says of `preventDefault()` only that it stops "the mini-infobar from appearing on mobile". That was not seen here, since headless Chrome has no address bar, and is on the list for a person to check. On an Android tablet with a mouse, neither Chrome's banner nor our control shows, and Chrome's menu still has "Add to Home screen".

### 5. Icons

`purpose: any` at 192 and 512 px are `public/favicon.svg` as it is: the mark on a navy disc, corners transparent. The maskable icon is a full square of the disc's navy (`#01061c`) with the mark drawn at 78% of its size about the centre, so that its farthest point is 33% of the width from the centre (measured on the finished file), inside the 40% safe circle whatever shape a phone cuts. All three are drawn by headless Chrome from the SVG, by `scripts/icons.ts`, as the first icons were (`FINDINGS.md`, "An SVG that a browser draws inline can still fail as an image").

## Design

### The manifest and the head

`public/manifest.webmanifest`: `name` and `short_name` "OK Tuner", `description` the home page's own sentence, `id`, `start_url` and `scope` all `/`, `display: standalone`, `theme_color` and `background_color` `#000416`, and the three icons.

`#000416` is the page's ground. `--color-oxford-dark` in `src/styles.css` is `oklch(0.115 0.048 259.91)`. Converted with the matrices of CSS Color 4 (OKLCH to OKLab to linear sRGB, then the sRGB transfer curve) it comes to red -0.08, green 3.88, blue 22.42 out of 255: red is just outside sRGB and is clipped to 0. Chrome paints the same three bytes (a canvas filled with the `oklch()` value reads back 0, 4, 22). `src/site.test.ts` does the conversion again from the stylesheet, so a change to the colour there fails the test until the manifest and the head follow.

`DOCUMENT_HEAD` gains three tags: `<link rel="manifest" href="/manifest.webmanifest">`, `<meta name="theme-color" content="#000416">` and `<meta name="apple-mobile-web-app-title" content="OK Tuner">`. The existing `apple-touch-icon` stays. The 404 page shares the head.

### The Model

```ts
// src/install.ts
export const InstallOffer = defineTaggedUnion({
  Unavailable: {}, // nothing to offer, and the first Model
  Promptable: {}, // the browser has offered its prompt, on a phone or tablet
  Prompting: {}, // the prompt is open
  Explainable: {}, // an iPhone or iPad: the person can be told how
})
```

Two new fields: `installOffer: InstallOffer`, and `installNote: Popover.Model` for the iPhone's note.

`installOfferOf(facts)`, in order: running from the home screen (either flag) gives `Unavailable`; a held prompt and a coarse pointer give `Promptable`; an iPhone, iPad or iPod by user agent, or a "Macintosh" with more than one touch point, gives `Explainable`; anything else `Unavailable`. It never answers `Prompting`: only a press leads there.

### Messages, Commands, the Subscription

| Message                                  | From                                | `update` does                                                                                      |
| ---------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| `CompletedDetectInstallOffer { offer }`  | the `DetectInstallOffer` Command    | stores the offer, unless a prompt is open; closes the note if the offer is no longer `Explainable` |
| `OfferedInstallPrompt`                   | Subscription, `beforeinstallprompt` | returns `DetectInstallOffer`                                                                       |
| `InstalledApp`                           | Subscription, `appinstalled`        | `Unavailable`, from any state                                                                      |
| `ClickedAddToHomeScreen`                 | the control                         | `Promptable` becomes `Prompting` and returns `ShowInstallPrompt`; otherwise nothing                |
| `CompletedShowInstallPrompt { outcome }` | the `ShowInstallPrompt` Command     | `Prompting` becomes `Unavailable`, and returns `DetectInstallOffer`                                |
| `GotInstallNoteMessage { message }`      | the note's Popover                  | folded into `installNote`                                                                          |
| `ClickedCloseInstallNote`                | the note's Close button             | the Popover's own `close`                                                                          |

- `init` returns `DetectInstallOffer` beside `LoadPreferences`. The first Model says `Unavailable`, for every visitor and for the build. `Booting` is untouched: the tuner still becomes ready on `CompletedLoadPreferences`.
- `ShowInstallPrompt` takes the event out of the store, calls `prompt()`, waits for `userChoice` and reports `Accepted` or `Dismissed`, or `Unavailable` if there was no event or it threw. Whatever the answer, the event is spent, so the control goes. `update` then looks again: Chrome usually fires a new event straight after a dismissal, and if it got there first the look finds it, and if it comes later its own Message does. Either order ends the same.
- The two events are two entries of `subscriptions`, each a `Subscription.persistentEntry` round `Dom.streamFromEventFilterMapPreventDefault` (for `beforeinstallprompt`, so that the cancelling happens inside the browser's dispatch) and `Dom.streamFromEvent` (for `appinstalled`). The target is given as a function, `() => window`, because `src/main.ts` is also loaded by the build, where there is no `window`.
- Leaving the tuner's page closes the note, as it closes the settings menu.

### The view

The line under the tuner becomes a row of its own: the "Instructions" link, then the control. It was a `<span>` inside the paragraph; it is now a `<div>` after it, because the note is block content and a `<p>` cannot hold it. Margins are unchanged.

- `Unavailable`: nothing.
- `Promptable` and `Prompting`: a `<button>` built with `Button.view`, with the look of a text link. While the prompt is open it is disabled, as the On / Off button is while starting.
- `Explainable`: the Popover's button, the same look, and when open a panel named "Add to Home Screen" with three steps, one line for a browser that has no such item, and a Close button.

The note's words: "1. Tap Share in your browser. If you see no Share button, look in the menu beside the address. 2. Scroll down the list and tap Add to Home Screen. 3. Tap Add." Then: "If Add to Home Screen is not in the list, look under Edit Actions at its end, or open this page in Safari." The first step names no button but Share, because the button that hides it in Safari has had two names. It holds for Safari with any tab layout, and for Chrome, Edge and Firefox on iOS, whose Share buttons are in different places.

### Other outside-world notes

- **The start address.** A tile opens at `/`, in a window with no address bar. A link to GitHub or another site from there leaves the manifest's scope: Android opens it in a Chrome Custom Tab over the app and iOS in an in-app Safari sheet, each with its own way back. Neither was seen on a phone.
- **A preview deployment.** Vercel's previews are behind a sign-in and the manifest is fetched without cookies, so a preview will log a manifest error and will not be installable. Production has no sign-in.

## Calls made for Kevin

- **`apple-mobile-web-app-title` is added, `apple-mobile-web-app-status-bar-style` is not.** If iOS already takes "OK Tuner" from the manifest the first is redundant and harmless. If the status bar in the installed app comes out light over the dark page, the second is the fix, one line.
- **The description in the manifest is the home page's sentence, whole.** A test holds the two equal.
- **Chrome's mini-infobar is suppressed on every Android device**, including one where we show no control.
- **After a dismissed prompt the control comes back** as soon as Chrome fires its event again, which is usually at once. Nothing remembers a "no".
- **No `crossorigin` on the manifest link.** A preview is not installable.
- **The event is kept in a runtime resource, not a module variable** (see "Changes during the build"). If a module variable is wanted after all, the change is contained: `src/install.ts`, the two Commands and one stream in `src/main.ts`, and one option in `src/entry.ts`.
- **`vercel.json` gained one rule,** the manifest's `Content-Type`, because Vercel's documentation does not say what it sends for `.webmanifest`. If Vercel turns out to send the right type by itself, the rule is redundant and harmless.
- **The note's panel is not moved to the start of the document** (`portal: false`), unlike the settings menu's. If something is ever found to clip it, take the option out and handle Tab as the settings menu does.
- **The first step of the note names no button but Share.** Shorter and vaguer than Apple's own steps, on purpose: Apple's name for the button changed between iOS 26 and iOS 27.

## Left to the builder

The classes of the row and the note, measured at 320 px. The fixture names in the tests. Whether Chrome's verdict needs anything not foreseen here.

## Changes during the build

- **The event is held by a service the runtime owns, not by a module variable.** The plan was a variable in `src/install.ts`, as `src/microphone.ts` keeps its open streams. Foldkit's own lint refused it: `foldkit/no-module-level-mutable-state`, "Module-level let/var holds state outside the Model. Move the data into the Model, or scope a live handle to a lifecycle primitive". A `const` holding a mutable box would have passed the rule and missed its point. Foldkit has a place for one long-lived instance shared by Commands and Subscriptions: `resources`, a Layer the runtime builds once. So `src/install.ts` defines a service, `InstallPrompts` (`hold`, `take`, `isHeld` over one `MutableRef`), and `src/entry.ts` passes its Layer. It is still one small module and still state outside the Model, said plainly in its comments. What changed is who owns it: each run of the app has its own store, each test starts with an empty one, and the types of `init`, `update` and the subscriptions say that they need it. A ManagedResource was weighed again and still does not fit, for the reason in Approach 1.
- **The note's first step was reworded.** The first draft said "In Safari it can be under the More button (three dots)", from Apple's guide for iOS 26. The guide for iOS 27 calls the same button "the Page Menu button" and draws it as lines. The step now names only Share: "If you see no Share button, look in the menu beside the address." The fallback line gained Apple's own remedy, "Edit Actions".
- **Nothing reads the store to forget an event when the app is installed.** The first version emptied it on `appinstalled`. No test could tell whether it did, because nothing looks at the device again after that Message. The store is emptied by use, and an unused event costs nothing.
- **`vercel.json` gained a `Content-Type` rule for the manifest.** Not foreseen: Vercel's documentation does not say what type `.webmanifest` gets. Chrome turned out not to care (it read the manifest as `text/plain` and as `application/octet-stream`).
- **`vitest.config.ts` gained one option,** so that a test can read the stylesheet as text: Vitest gives an empty string for any imported stylesheet, `?raw` included.
- **The control has no extra padding.** A first version made it taller than the link beside it for a finger. Both are now one line of the row tall, 24.3 px, which meets the 24 px that WCAG 2.2 asks of a target, and their focus rings match.
- **`apple-mobile-web-app-title` stayed, `-status-bar-style` stayed out,** as planned.
- **Chrome's verdict needed a browser with a profile.** In Playwright's ordinary contexts Chrome answers `in-incognito` for any site.

## Checking it

In headless Chrome 150 against the build, served with the site's headers on `http://localhost:5296` (`add-to-home-screen.ts` in the session's smoke folder, which prints PASS or FAIL per check):

1. **A desktop** (1280 by 900, a mouse): no control, before or after a synthetic install event. The event is cancelled.
2. **An Android phone** (Playwright's Pixel 7): no control until a synthetic `beforeinstallprompt`. Then the control is on the line of "Instructions", 24 px to its right, and the footer and the page's height are unchanged. A press calls the fake `prompt()` once, the control is disabled while the prompt is open and a second press calls nothing, and the control goes when the prompt is answered. A new event brings it back. No control on the how-to page.
3. **An iPhone** (Playwright's iPhone 13): the control appears with no event. A tap opens the note inside the window and inside `<main>`, focus moves to the note, and Escape, Close and a tap outside each close it, the first two handing focus back to the control. Tab goes note, Close, then the footer, closing the note; Shift+Tab goes back to the control.
4. **The same iPhone with `navigator.standalone` true:** no control.
5. **320 px:** the row is one line, its right edge at 273 px, nothing scrolls sideways, and the open note is whole, from 16 to 304 px.
6. **Chrome's verdict**, in a browser with a profile: `Page.getAppManifest` errors `[]`, `Page.getInstallabilityErrors` `[]`, the manifest served as `application/manifest+json` and the icons as `image/png`, none cached as unchanging. Chrome fired a real `beforeinstallprompt` 131 ms after the page began, with no service worker registered, and the control appeared.
7. **axe-core** with the control showing, with the prompt open and with the note open at 390 and 320 px: no violation.

The older checks (`pages.ts`, `csp.ts`, `crash.ts`, `waiting.ts`, `rough-edges.ts`, `screen-readers.ts`, `picker-while-off.ts`, `settings-while-off.ts`, `layout-follow-ups.ts`, `scrollbars.ts`) pass against the same build, and `axe.ts` reports only the `region` violation it already reported, for the open tuning list and the open settings menu.

Not checked, because it cannot be here: anything on a real phone. `FINDINGS.md`, "What is still untried on a real phone", is the list, in order.
