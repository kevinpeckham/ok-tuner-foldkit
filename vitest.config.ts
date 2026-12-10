// vitest.config.ts: how the tests run (`bun run test`, which is `vitest run`).
//
// What this file is. Vitest is the test runner. It is built on Vite, and
// when this file exists Vitest reads it and not `vite.config.ts`. That
// separation is deliberate: none of the build's plugins load here, so the
// tests never contact 1Password and need no `.env.local` (the Sentry design,
// "Varlock and 1Password").
//
// What the tests are. The app is built with Effect UI (`effect/ui`), whose
// `update` and view are pure functions, and whose test tools come in four
// strengths. Each file's header says more; the short of it:
//
//   - a STORY (`*.story.test.ts`) sends Messages to `update` and checks the
//     Model and the Commands that come back. No view is drawn.
//   - a SCENE (`*.scene.test.ts`) draws the view from a Model and finds
//     elements by role and name, as a screen reader would. Commands are
//     answered by hand.
//   - a PLAY (`*.play.test.ts`) mounts the component on a test host with
//     its real Commands and Subscriptions, and stand-ins for the microphone
//     and the address bar. Time is a clock the test moves.
//   - a MOUNT (`*.mount.test.ts`) mounts it in happy-dom's document, for
//     the few things only a document has: where the focus is, a key
//     pressed on the page, and a link the browser Router takes.
//
// `src/entry.server.test.ts` draws the pages as the build writes them and
// hydrates each one. The other test files check the plain modules (`pitch`,
// `tuning`, `preferences`, `microphone`, `sentry`, `route`, storage and the
// rest), and `src/view.test.ts` the page titles and canonical addresses.

// The same `defineConfig` idea as in `vite.config.ts`, from Vitest's own
// entry point so that the `test` field is typed.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Which files are tests: anything under `src` ending in `.test.ts` or
    // `.spec.ts`. Tests sit beside the code they cover. The pattern also
    // keeps Vitest out of every other folder, `node_modules` and the
    // worktrees under `.claude` among them.
    include: ['src/**/*.{test,spec}.ts'],
    // Tests do not run in a browser, so there is no real `window` or
    // `document`. happy-dom is a simulated browser environment that supplies
    // them. Some tests need one: `sentry.test.ts` calls `initSentry`, which
    // reads `window.location.hostname` (it is `localhost` here),
    // `storage.test.ts` uses `localStorage`, `entry.server.test.ts` parses
    // the pages with its `DOMParser`, and the two `mount` tests draw into
    // the document, move the focus and click links. `crash.mount.test.ts`
    // also uses its `history` and `location`.
    environment: 'happy-dom',
    // Files run before each test file. This one has nothing to do at
    // present: see `src/vitest-setup.ts`.
    setupFiles: ['./src/vitest-setup.ts'],
    // Vitest gives a test an empty string for any stylesheet it imports,
    // because a test has no use for styles. That includes a stylesheet
    // imported as text (`?raw`), which is not what `?raw` means anywhere
    // else. `src/site.test.ts` reads one colour out of `src/styles.css`
    // that way, to hold the manifest's colour to the page's, so that one
    // import is let through. Nothing is compiled: `?raw` is the file's
    // text, and no test imports the stylesheet as a stylesheet.
    css: { include: [/\/src\/styles\.css\?raw$/] },
  },
})
