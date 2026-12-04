// platform.ts: what the app needs from where it runs. (Effect UI spike.)
//
// Each component provides its own domain Layers (`Component.provide`). What
// is left for an entry module is the platform: here a store for the
// preferences and the microphone, besides the Router. There are three
// platforms: the browser (`src/entry.ts`), the build that draws the pages
// (`src/entry.server.ts`), and a test's own fakes.
import { Effect, Layer } from 'effect'
import { KeyValueStore } from 'effect/persistence'

import { BrowserKeyValueStore } from '@effect/platform-browser'

import { Microphone, MicrophoneError, MicrophoneFailure } from './microphone'

// Where the preferences are kept: the browser's `localStorage`.
//
// NOTE: a browser with site storage blocked throws on the first touch of
// `localStorage`, and this Layer touches it when it is built. A Layer that
// fails to build fails the component that asked for it, so without the
// fallback a visitor who blocks storage would get the crash panel in place of
// the tuner. (Foldkit provided the store inside each Command, under the
// Command's own catch.) The fallback is a store in memory: the tuner works,
// and the choice lasts until the page is closed.
export const preferencesStoreLayer: Layer.Layer<KeyValueStore.KeyValueStore> =
  BrowserKeyValueStore.layerLocalStorage.pipe(
    Layer.catchCause(() => KeyValueStore.layerMemory),
  )

export const BrowserPlatform = Layer.mergeAll(
  preferencesStoreLayer,
  Microphone.layer,
)

// The build has no storage and no microphone. Neither is ever asked for
// there: Commands and Subscriptions do not run on the server. The Layers
// exist so that the page's requirements are met.
export const ServerPlatform = Layer.mergeAll(
  KeyValueStore.layerMemory,
  Layer.succeed(Microphone, {
    open: Effect.fail(
      new MicrophoneError({ failure: MicrophoneFailure.Unsupported() }),
    ),
  }),
)
