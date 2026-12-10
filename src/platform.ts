// platform.ts: what the app needs from where it runs.
//
// What this file is. A component asks for a service by name, and something
// has to provide it. In Effect UI there are two places that can. A service
// that belongs to one component is provided by that component, with
// `Component.provide(layer)` (the install prompts, at LAYER in src/main.ts,
// and the tuner's Commands, in src/view.ts). A service that depends on
// where the app is
// running is provided by an entry module, and this file holds those: a
// store for the preferences, and the microphone. See EFFECT-UI.md,
// "Components and children".
//
// There are three platforms: the browser (src/entry.ts), the build that
// draws the pages (src/entry.server.ts), and a test, which brings fakes of
// its own. The compiler checks each: a mount whose Layers leave out a
// service the tree asks for does not compile.
//
// A Layer is Effect's recipe for building a service. `Layer.Layer<A>` is
// one that provides `A` and needs nothing itself.
import { Effect, Layer } from 'effect'
// `KeyValueStore` is Effect's service for a store of strings by key.
// src/preferences.ts reads and writes through it and does not know what is
// behind it.
import { KeyValueStore } from 'effect/persistence'

// The same service over the browser's `localStorage`, from Effect's package
// for browsers.
import { BrowserKeyValueStore } from '@effect/platform-browser'

import { Microphone, MicrophoneError, MicrophoneFailure } from './microphone'

// Where the preferences are kept: the browser's `localStorage`.
//
// NOTE: a browser with site storage blocked throws on the first touch of
// `localStorage`, and this Layer touches it when it is built. A Layer that
// fails to build fails the component that asked for it, so without the
// fallback a visitor who blocks storage would get the crash panel in place of
// the tuner. `Layer.catchCause` gives a Layer another to build if it fails
// for any cause, a thrown error included. The fallback is a store in
// memory: the tuner works, and the choice lasts until the page is closed.
// Held by src/storage.test.ts. See FINDINGS.md, "A service that fails to
// build fails the component that asked for it".
export const preferencesStoreLayer: Layer.Layer<KeyValueStore.KeyValueStore> =
  BrowserKeyValueStore.layerLocalStorage.pipe(
    Layer.catchCause(() => KeyValueStore.layerMemory),
  )

// The browser's platform: the store above and the real microphone
// (`Microphone.layer` in src/microphone.ts). `Layer.mergeAll` joins Layers
// that do not depend on each other into one that provides all their
// services.
export const BrowserPlatform = Layer.mergeAll(
  preferencesStoreLayer,
  Microphone.layer,
)

// The build's platform. The build has no storage and no microphone, and
// neither is ever asked for there: Commands and Subscriptions do not run on
// the server. The Layers exist so that the page's requirements are met. The
// store is in memory, and the microphone is one that cannot be opened: its
// `open` fails at once with `Unsupported`. The tests that draw a page the
// way the build does use it too (src/render.testing.ts).
export const ServerPlatform = Layer.mergeAll(
  KeyValueStore.layerMemory,
  Layer.succeed(Microphone, {
    open: Effect.fail(
      new MicrophoneError({ failure: MicrophoneFailure.Unsupported() }),
    ),
  }),
)
