// vite.config.ts: how the app is served in development and built for
// production.
//
// What this file is. Vite is the build tool. It runs this file in Node, never
// in the browser, when `bun run dev` or `bun run build` starts, and the
// object exported at the bottom configures both.
//
// The site is prerendered: a build writes each page as an HTML file by
// running the app once for it, through `src/entry.server.ts`, and the
// browser's script, `src/entry.ts`, then takes that HTML over ("hydrates"
// it). `index.html` at the top of the project is the template every page is
// written into: it holds the tags that are the same on every page and a
// marker, `<!--app-html-->`, where the page itself goes. Effect UI's plugin
// below sets this up.
//
// It sets up five plugins:
//   1. Varlock loads the environment: `.env.schema`, with values from
//      1Password.
//   2. Tailwind turns the utility classes written in `src/view.ts` into CSS.
//   3. Effect UI's server plugin draws the pages, in development and in a
//      build. Its comment below says how.
//   4. Effect UI's devtools, in development only.
//   5. Sentry uploads source maps, on Vercel builds only.
//
// Two things to know before changing it.
//   - It is not type-checked or linted: `tsc` and the lint cover `src` only.
//     A mistake here shows as a failed or wrong build (FINDINGS.md,
//     "`vite.config.ts` is not type-checked or linted").
//   - The dev server may need a restart afterwards (AGENTS.md, "Environment
//     and secrets").
//
// The tests do not use this file. Vitest reads `vitest.config.ts`, which is
// why tests need no 1Password access.
//
// Background: the Sentry design
// (docs/superpowers/specs/2026-11-24-sentry-design.md, "Source maps" and
// "Varlock and 1Password") and FINDINGS.md, "Varlock and the build".

// `defineConfig` returns the object it is given. It is there for the types:
// the editor can complete and check the options.
import { plugin as effectUiServer } from 'effect/ui/html/HtmlServerVite'
import { defineConfig } from 'vite'

import { DevToolsVite } from '@effect/ui-devtools/node'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import tailwindcss from '@tailwindcss/vite'

// Varlock resolves .env.schema, with its values from 1Password, the moment its
// plugin is imported, and puts the result in process.env. So it is imported
// only when it is going to be used: SKIP_VARLOCK=1 leaves it out, for anyone
// without 1Password access. Never set SKIP_VARLOCK on Vercel.
//
// How that is written:
//   - An `import` statement at the top of a file always runs, so it cannot
//     be made conditional. `await import(...)` is the dynamic form, used
//     here at the top level of the module, inside one branch of a
//     conditional.
//   - The result is a list of no plugins or one, which is spread into
//     `plugins` below.
//   - `process.env` is read directly because this file runs in Node at build
//     time. Nothing under `src` reads the environment.
// When the environment is invalid or cannot be resolved, the plugin ends a
// build with an error and, in development, serves an error page in place of
// the app (the Sentry design, "Varlock and 1Password").
const varlockPlugins = process.env['SKIP_VARLOCK']
  ? []
  : [(await import('@varlock/vite-integration')).varlockVitePlugin()]

// Source maps go to Sentry from Vercel builds only, with the token Varlock
// just resolved. .env.schema makes the token required there, so a Vercel build
// without it fails. A local build never uploads and makes no maps.
//
// A source map is the file that maps the minified bundle back to the source.
// With it, a stack trace in Sentry names files under `src/` and their lines.
//
// These lines have to come after the Varlock import above, because that
// import is what puts SENTRY_AUTH_TOKEN into `process.env`. `VERCEL` is a
// variable Vercel sets on its own builds. Both are required: a local build
// with a token does not upload, and neither does a Vercel build without one
// (which `.env.schema` stops before it gets this far).
const sentryAuthToken = process.env['SENTRY_AUTH_TOKEN']
const uploadsSourceMaps =
  Boolean(process.env['VERCEL']) && Boolean(sentryAuthToken)

export default defineConfig({
  plugins: [
    // Varlock, when it is in use: the list built above holds no plugins or
    // one. What it does in development and on Vercel is in FINDINGS.md,
    // "Varlock and the build".
    ...varlockPlugins,
    // The Vite plugin of Tailwind CSS v4. `src/styles.css` begins with
    // `@import 'tailwindcss'`, and this plugin generates the CSS for the
    // utility classes the source files use. It needs nothing special for
    // Effect UI: the view gives class names as plain strings
    // (`.class('...')`).
    tailwindcss(),
    // Effect UI's server rendering. It is a module of the `effect` package
    // itself, not a separate plugin package.
    //   - In `vite dev` every request for a page is answered by running
    //     `src/entry.server.ts`, so the dev server sends the same HTML a
    //     build would write, and the browser hydrates it.
    //   - In `vite build` it builds the browser's bundle, then the server
    //     entry, asks the server entry for each address in its `prerender`
    //     list, and writes each answer as an HTML file in `dist/client`.
    //     The server bundle is thrown away afterwards: nothing runs on a
    //     server in production.
    //   - `entry` is the server entry. `origin` is the site the pages are
    //     drawn for: the app reads it to write each page's canonical link
    //     and to decide the page may be indexed (`src/site.ts`).
    // A build writes `/how-to` as `how-to.html`. The site serves it as
    // `how-to/index.html`, so `scripts/pages.ts` moves the files afterwards
    // (see `package.json`, "build").
    effectUiServer({
      entry: '/src/entry.server.ts',
      origin: 'https://www.oktuner.com',
    }),
    // Effect UI's devtools, from the `@effect/ui-devtools` package. The
    // plugin does something only in `vite dev`: a build, a preview and the
    // tests get nothing from it, so none of it reaches a visitor.
    //   - It puts an inspector in a corner of the page: every Message, the
    //     Model before and after, the Commands issued, and a slider that
    //     repaints the page as it was at any earlier Message.
    //   - It keeps the page's state across an edit where it can ("hot"
    //     edits).
    //   - It runs a local server at `http://127.0.0.1:4774/mcp` that a
    //     coding agent can connect to (`.mcp.json` names it), to read the
    //     same log. `dispatch: true` also lets the agent send a Message to
    //     the running app, which is how it can press On / Off without a
    //     browser of its own.
    DevToolsVite.plugin({ dispatch: true }),
    // Sentry's Vite plugin. On a build where it is enabled it uploads the
    // source maps to Sentry and writes a release name into the bundle, which
    // the SDK in `src/sentry.ts` picks up.
    //   - `org`, `project`: the Sentry project the maps belong to.
    //   - `authToken`: the token that permits the upload. It is the one
    //     secret in this project, and it is used at build time only.
    //   - `telemetry: false`: the plugin does not send Sentry data about its
    //     own errors and performance during the build.
    //   - `disable`: true switches the whole plugin off. So it does nothing
    //     in development, in a local build, or without a token.
    // The plugin's version matters: it must stay at 11.16.0 or later
    // (AGENTS.md, "Error reporting"; FINDINGS.md, "Source maps resolved one
    // line off").
    //
    // The build now makes two bundles, and Vite calls each one's set of
    // settings an "environment": `client` for the browser and `ssr` for
    // Node. Only the browser's bundle ever runs where Sentry is listening,
    // so only its maps are worth uploading. `applyToEnvironment` is Vite's
    // way of limiting a plugin to some environments: it is called with each
    // one, and the plugin's build hooks run only where it answers true.
    // (Vite marks the option experimental, and a plugin's `config` hooks
    // still run for every environment.) `sentryVitePlugin` may return one
    // plugin or several, hence `flat` and `map`.
    ...[
      sentryVitePlugin({
        org: 'lightning-jar',
        project: 'ok-tuner',
        authToken: sentryAuthToken,
        telemetry: false,
        disable: !uploadsSourceMaps,
        // The maps are for Sentry, not for the site: the browser bundle's
        // are removed once uploaded.
        sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
      }),
    ]
      .flat()
      .map(plugin => ({
        ...plugin,
        applyToEnvironment: environment => environment.name === 'client',
      })),
  ],
  build: {
    outDir: 'dist/client',
    // Where the built files go is left to Vite's defaults, and one of them
    // is relied on elsewhere: the script and the stylesheet are written to
    // `assets/` (`build.assetsDir`) with a hash of their contents in the
    // name. `vercel.json` tells browsers to keep everything under `/assets/`
    // for a year, which is only right for names like that (AGENTS.md,
    // "Prerendering").
    //
    // `'hidden'` makes Vite write the source map files but leave out of each
    // bundle the comment that points to its map. The maps exist for the
    // upload, and nothing served to a browser refers to them. `false`, for
    // every other build, writes no maps at all.
    sourcemap: uploadsSourceMaps ? 'hidden' : false,
  },
  // Settings for one environment override the ones above. The Node bundle
  // exists only to draw the pages during the build, and nothing reports
  // errors from it, so it gets no source map.
  environments: {
    ssr: { build: { sourcemap: false } },
  },
  server: {
    watch: {
      // Claude Code keeps the working copies its agents use under
      // `.claude/worktrees/`, inside this folder. Each is a whole copy of
      // the project, and without this line the dev server would reload the
      // page whenever a file changed in one of them.
      ignored: ['**/.claude/**'],
    },
  },
  optimizeDeps: {
    // In development Vite pre-bundles the app's dependencies, and it finds
    // them by crawling from the entry points. `entries` names the one entry
    // point to crawl, so that the crawl does not depend on what
    // `index.html` happens to hold.
    entries: ['src/entry.ts'],
  },
})
