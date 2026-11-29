# Vercel Speed Insights: design

Asked for by Kevin on 2026-11-29, who switched Speed Insights on for the project in Vercel himself the same day. Written on 2026-11-29 (the file's name follows the other designs here). The main decisions were made with the task (marked "given" below). Version 0.12.0.

## Intent

Kevin wants to know how fast the live site is for the people who use it: how long a page takes to appear and how quickly it answers a press. Vercel Speed Insights measures that in each visitor's browser and shows it per page. The site already counts visits with Vercel Web Analytics (`2026-11-25`, FINDINGS, "Visits are counted, on the live site only"), and this follows it closely.

## Goals

- The live site sends Vercel its page-speed measurements, and nothing else changes for a visitor.
- It runs on the live site only, by the same hostname rule as the visit counts. One rule, not two copies (given).
- Starting it can never stop the tuner from starting (given).
- Each page's measurements land under that page, after a fresh load and after a move from page to page inside the app (given).
- The Privacy page says what is now sent, in the same commit (given).
- The Content Security Policy is not widened (given).

## Not goals

- Speed Insights Plus, custom events, a sample rate, or a `beforeSend` filter (given).
- A way to see measurements in development. The package has a debug mode that loads a script from another site: see approach 2.
- Vercel's "Resilient Intake", where the build passes the script a path of its own. It needs the build's environment read under `src`, which this project does not do (`AGENTS.md`, "Environment and secrets").
- Changing how visits are counted.

## What was read first

The package (`node_modules/@vercel/speed-insights/dist/index.mjs`, 2.1.0), the script the live site serves at `/_vercel/speed-insights/script.js` (it calls itself version 0.1.3), and Vercel's pages: quickstart, package, privacy policy, metrics, limits and pricing. What they say:

- **The function for a plain app is `injectSpeedInsights(options)`.** It adds one `<script>` tag to the head and returns `{ setRoute }`, or `null` if it added nothing. It has no `mode` option, unlike `inject` of `@vercel/analytics`.
- **Which script it loads.** `scriptSrc` if given. Otherwise, when `process.env.NODE_ENV` is `development` or `test`, a debugging script from `https://va.vercel-scripts.com`. Otherwise `/_vercel/speed-insights/script.js`, on the site's own address. So the same trap as the analytics package, with a different way out.
- **Where the script sends.** To `/_vercel/speed-insights/vitals` on the site's own address, unless a `dsn` or an `endpoint` is given, and this app gives neither. One `POST` holds one or more measurements.
- **When it sends.** As soon as it has both the time to first byte and the first paint of a page load. Whatever comes later (the largest paint, layout shift, the response to a press) is held until the page is hidden or left, or for thirty seconds, whichever is first.
- **It sends nothing from an automated browser,** by the same test as the analytics script: `navigator.webdriver`, or "Headless" in the user agent.
- **A move from page to page inside the app is measured without help, in Chromium browsers only.** The script asks the browser for its "soft navigation" entries, and each measurement carries the address it belongs to. No other browser reports such entries today, so there only a page load is measured.
- **The route is only ever what the app says.** The script reads it from a `data-route` attribute on its own tag, which `setRoute` writes. The framework versions of the package (SvelteKit, Vue, Next.js) call `setRoute` on every change of page. The plain function does not, because it knows no router. With no route given, a measurement carries its address and no route.
- **It sets no cookie and stores nothing:** the script does not touch `document.cookie`, `localStorage` or `sessionStorage`. Vercel's privacy page for Speed Insights does not use the word "cookie" at all, so that sentence on our Privacy page rests on the script, not on the documentation.

## Approaches

### 1. The package and its version (given)

`@vercel/speed-insights`, pinned at exactly 2.1.0. 2.1.1 was three days old on 2026-11-29, and this workspace takes no release younger than seven days. 2.1.0 is the first version with soft navigations, which is what measures a change of page in this app.

### 2. Which script, and how development is kept out

1. **Pass `scriptSrc: '/_vercel/speed-insights/script.js'` (chosen).** An explicit `scriptSrc` wins over the package's guess, in every build. It is the same address the package would choose for a production build, written down. This is the counterpart of `inject({ mode: 'production' })` for the analytics package.
2. **Pass nothing and rely on the hostname check.** The function is only ever called on the live hostnames, and the live site is always a production build, so the debugging script would never load in practice. Rejected: that holds only while two unrelated things stay true, and the cost of being wrong is a script from another site, which the Content Security Policy would refuse and the Privacy page does not mention.

Cost of the choice: if Vercel ever moves the script, the constant is wrong, and nothing is measured until it is changed. The package is pinned and holds the same constant, so that is no worse than the package's own default.

### 3. Where it runs (given), and the name of the rule

On the production hostnames only: `www.oktuner.com`, the bare domain and the two Vercel addresses. The script exists only where Vercel serves it, and a preview is not the site.

The rule is `countsVisitsFrom` in `src/analytics.ts`. Its name would now be untrue for one of its two callers, so it is renamed `measuresFrom`: whether this hostname is measured at all, counted and timed. It is still one line over `environmentOf` in `src/sentry.ts`, so the list of production hostnames stays in one place.

### 4. Where the code lives (given a choice)

1. **Extend `src/analytics.ts` (chosen).** It becomes the one file for both of Vercel's measurement packages. The rule in `AGENTS.md` stays one rule: only that file and its test import `@vercel/analytics` or `@vercel/speed-insights`. The two start functions share the hostname rule, and a reader finds everything the site measures about its visitors in one place. The file roughly doubles and is still short.
2. **A second file, `src/speedInsights.ts`.** Rejected: the hostname rule would be imported across, the "only this file" rule becomes two rules, and the Privacy page's header would point at two files for one subject.

`src/entry.ts` calls `startSpeedInsights` on the line after `startAnalytics` (given).

### 5. Routes

The app has four fixed pages and a not-found page. What makes a measurement land under its page is two things: its address, which the script gets right without help, and its route, which is only what the app tells it. Vercel's dashboard has a view by route ("the actual pages you built") and a view by path ("the URLs requested by the visitor"). Vercel's documentation does not say what the route view shows for a measurement with no route.

1. **Tell it the route, and keep it in step with the address (chosen).** `injectSpeedInsights` is given the route of the address the page was opened at, and `setRoute` is called whenever the address changes. Both views are then right whatever Vercel does with a missing route, and every address that is not a page falls under one route, as a framework's catch-all would.
2. **Give no route.** What Vercel's quickstart shows for a plain app. Each measurement would carry its address only. Rejected because the route view could then be empty or lumped together, and that cannot be found out before the site has data. The cost of approach 1 is about twenty lines.
3. **Give the route once, at the start, and never update it.** Wrong: the script records the route beside each new address when the address changes, so every page reached by a link would be filed under the page the visit started on.

**How the route is named.** By the app's own router, so that "which page is this address" stays one rule: `urlToAppRoute` (`src/route.ts`), then the path each router builds (`/`, `/how-to`, `/built-with`, `/privacy`). A trailing slash and a query string are dropped that way, as they are for the app. An address that is no page is `/[...not-found]`: the square brackets are how Vercel's own code writes a route that stands for many addresses (`computeRoute` in the package writes `/[...name]`).

**How a change of address is heard.** Three ways were weighed:

1. **The browser's Navigation API, in plain code (chosen).** `window.navigation` fires `currententrychange` for every change of the address, whoever made it: a link the Foldkit runtime followed with `pushState`, and back and forward. It is what Vercel's script listens to itself, and every browser that reports soft navigations has it. Where it is missing nothing is listened to, and nothing needs to be: such a browser measures the page load only, and the route given at the start is that load's route. The listener is registered before the script's own, so the script finds the new route already written when it looks.
2. **A Command returned from `update` on `ChangedUrl`.** The Foldkit way to do something when the address changes. Rejected for the reason the visit counts are not a Command (FINDINGS, "Visits are counted, on the live site only"): measuring is not part of what the app does and nothing in the Model depends on it. It would also need a Message for the Command's result, a change to every story that handles `ChangedUrl`, and the script's handle kept outside the Model.
3. **A side effect inside `onUrlChange` in `src/entry.ts`.** Rejected: that function's job is to turn an address into a Message, and this app is read as an example.

Cost if the choice is wrong: a measurement filed under another page's route in the route view. The view by path does not depend on any of this.

### 6. The Privacy page

1. **A section of its own, "Page speed", after "Visitor counts" (chosen).** The two collect different things for different reasons, and a visitor scanning the headings should see that the site times its pages. Each section then stays two short paragraphs.
2. **One wider section for both.** Rejected: it would be one long list of everything either service records, and the reader could not tell which fact belongs to which.

What it says comes from Vercel's privacy page for Speed Insights, which lists what is stored with each measurement, and from the script for two things the page does not mention: the kind of page load each measurement carries, and that no cookie is set.

"Nothing is shared beyond the two services above" stops being true as a count of services. It becomes the two companies, named: Sentry and Vercel.

## Design

- **`package.json`.** `@vercel/speed-insights` at `2.1.0`, exact. Version `0.12.0`.
- **`src/analytics.ts`.**
  - `measuresFrom(hostname)`: the hostname rule, renamed.
  - `startAnalytics(hostname)`: as before.
  - `SPEED_INSIGHTS_SCRIPT`: the script's address on the site.
  - `NOT_FOUND_ROUTE`: `/[...not-found]`.
  - `measuredRouteOf(href)`: the route for an address, by the app's router. Pure. A new page is a compile error here until it has a case.
  - `startSpeedInsights(hostname)`: does nothing off the live site. On it: calls `injectSpeedInsights({ scriptSrc, route })`, registers the listener, and from then on calls `setRoute` on each `currententrychange`. All inside a `try`, separate from the one in `startAnalytics`, so that neither can stop the other or the app.
- **`src/entry.ts`.** One more call, beside `startAnalytics`.
- **`src/page/privacy.ts`.** The "Page speed" section, the closing sentence, the header comment.
- **`src/view.ts`.** The Privacy page's description says that page speed is measured as well.
- **`src/page/builtWith.ts`.** Vercel's card says it measures page speed too.
- **`vercel.json`.** No change. The script and its requests are on the site's own address, which `script-src 'self'` and `connect-src 'self'` already allow.
- **Docs.** `AGENTS.md` ("Privacy"), `README.md`, `FINDINGS.md`.

## Testing

- **`src/analytics.test.ts`.** The hostname table under its new name. `measuredRouteOf` over every page path the build writes (`pagePaths`), with a trailing slash and a query string, and for addresses that are no page. `startSpeedInsights`: called once on each live hostname with the script's address and the route of the current address, never anywhere else, never throws when the package throws or returns `null`, calls `setRoute` with the new route when the address changes, and does not need `window.navigation` to exist.
- **Scene.** The Privacy page has the "Page speed" heading and the link to Vercel's page.
- **Server entry.** The prerendered Privacy page names Vercel Speed Insights. The other pages are compared with a build of `main`: only the Privacy page, the Built With card and the version may differ.
- **Headless Chrome on the built pages, on `localhost`.** No request to a Speed Insights address. The regression scripts pass.
- **Headless Chrome with the live hostname pointed at a local server.** Nothing on `localhost` runs the code, and the live site must only be read. So Chrome is started with `www.oktuner.com` resolved to a local server that serves the build, a saved copy of Vercel's script, and an endpoint that records what is posted. This shows the real script running under the site's Content Security Policy, and what route each measurement carries after a load and after a change of page.
- **A script for the live site, for after the merge:** `speed-insights.ts <base>`, which presents as an ordinary browser and prints every request to a Speed Insights address.

## Calls made for Kevin

- **Routes are sent.** See approach 5. If the route view turns out to be right without them, the listener can go.
- **`countsVisitsFrom` is renamed `measuresFrom`.**
- **The Privacy page says "no cookies" on the strength of the script,** since Vercel's page for Speed Insights does not say it.
- **The free tier is shared.** Vercel's pricing page gives Speed Insights 10,000 measurements over thirty days, shared across the team, and pauses collection for at least fourteen days when that is passed, without charging. A visit sends several. No sample rate is set (given), so a busy month could pause it for every Lightning Jar project that uses it.

## Left to the builder

The wording of the Privacy section, the test stand-in for `window.navigation`, and the local server for the browser check.

## Changes during the build

- **The listener is added after the script tag, not before.** The design said before. A script added from code never runs inside the call that adds it, so a listener added on the next line is still ahead of the script's own, and the code needs no variable that is filled in later. The script also watches its tag for a new route, so the order is not the only safeguard.
- **Headless Chrome 150 reports no change of page by default.** The browser check found no `soft-navigation` entries until Chrome was started with `--enable-features=SoftNavigationHeuristics`. With the flag, every change of page was measured and filed under its own route. Without it, only page loads are. How many visitors' browsers report them is not known (FINDINGS, "Chrome does not report a change of page unless it is asked to").
- **Giving the route once was tried in the browser check, and is wrong as predicted:** every page reached by a link was filed under `/`.
- **The Privacy page gives one sentence as Vercel's account.** The script holds measurements back and sends them together, so one request can carry those of several pages of a visit. Vercel's privacy page says it stores nothing that would let a browsing session be rebuilt. The page says "By Vercel's account" for that sentence, and "It sets no cookies" in its own voice, which the script and the browser check support.
- **The Privacy page also says each measurement records "how the page was opened",** which the script sends (a first load, a reload, back or forward, a change of page) and Vercel's list leaves out.
- **Two browser scripts changed.** `picker-while-off.ts` looked for the text "0.11.0" in the footer and now accepts that version or later, as `settings-while-off.ts` already did. `speed-insights.ts` and `speed-insights-server.ts` are new.
- **The tests were run against four broken copies of `startSpeedInsights`** (no hostname check, a route that never changes, no `try`, no `scriptSrc`): each failed the test written for it and no other.
- **Bundle.** The app's script grew by 3.1 kB, 0.7 kB as gzip.
