// microphone.ts: opening and closing the microphone. (Effect UI spike port.)
//
// Everything that touches the browser's audio APIs lives here. What changed
// from the Foldkit version:
//
//   - There is no `ManagedResource`. The microphone is a service,
//     `Microphone`, whose one member `open` is a scoped Effect: it opens the
//     stream and registers its release with the Scope it runs in. The tuner's
//     `microphone` Subscription (src/tuner.ts) runs it, and Effect UI closes a
//     Subscription's Scope when its key leaves the list `subscriptions`
//     returns, when the instance unmounts, and when the instance fails. So
//     "the microphone exists exactly while the Model says so" is the
//     Subscription's key, and nothing else.
//   - The module-level set of open streams, and `closeOpenMicrophones`, are
//     gone: a crashed instance is closed by the runtime, which runs the
//     release. (Verified in the browser; see the spike report.)
//   - The failure kinds are a `UiSchema.TaggedEnum` in place of
//     `defineTaggedUnion`.
import {
  Context,
  Data,
  Effect,
  Layer,
  Option,
  Predicate,
  Schema,
  type Scope,
  String,
  pipe,
} from 'effect'
import { UiSchema } from 'effect/ui'

import { type Measurement, measure } from './pitch'

// How many samples one reading looks at.
export const WINDOW = 4096

export const REFUSED =
  'Microphone access was refused. Allow it in the browser to tune.'
export const UNSUPPORTED = 'This browser cannot open the microphone.'
export const NOT_FOUND =
  'No microphone was found. Connect one, then switch the tuner on again.'
export const BUSY =
  'The microphone could not be started. It may be in use by another app. Close that app, then switch the tuner on again.'
export const LOST =
  'The microphone was disconnected. Reconnect it, then switch the tuner on again.'
const UNEXPLAINED = 'The microphone could not be opened.'

const REFUSED_ERROR_NAME = 'NotAllowedError'
const NOT_FOUND_ERROR_NAME = 'NotFoundError'
const BUSY_ERROR_NAME = 'NotReadableError'
const UNKNOWN_ERROR_NAME = 'Unknown'

const AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    sampleRate: { ideal: 48000 },
    channelCount: { ideal: 1 },
  },
}

export type MicrophoneHandle = Readonly<{
  stream: MediaStream
  context: AudioContext
  analyser: AnalyserNode
}>

// The kinds of failure, kept in the Model.
export const MicrophoneFailure = UiSchema.TaggedEnum({
  Refused: {},
  Unsupported: {},
  NotFound: {},
  Busy: {},
  Lost: {},
  Unexpected: { name: Schema.String, detail: Schema.String },
})
export type MicrophoneFailure = typeof MicrophoneFailure.Type

export class MicrophoneError extends Data.TaggedError('MicrophoneError')<{
  failure: MicrophoneFailure
}> {}

const textProperty =
  (property: string) =>
  (error: unknown): Option.Option<string> =>
    Predicate.hasProperty(error, property) &&
    Predicate.isString(error[property])
      ? Option.some(error[property])
      : Option.none()

const nameOf = (error: unknown): string =>
  pipe(
    textProperty('name')(error),
    Option.filter(String.isNonEmpty),
    Option.getOrElse(() => UNKNOWN_ERROR_NAME),
  )

const detailOf = (error: unknown): string =>
  Option.getOrElse(textProperty('message')(error), () => '')

export const microphoneFailure = (error: unknown): MicrophoneFailure => {
  if (error instanceof MicrophoneError) {
    return error.failure
  } else if (nameOf(error) === REFUSED_ERROR_NAME) {
    return MicrophoneFailure.Refused()
  } else if (nameOf(error) === NOT_FOUND_ERROR_NAME) {
    return MicrophoneFailure.NotFound()
  } else if (nameOf(error) === BUSY_ERROR_NAME) {
    return MicrophoneFailure.Busy()
  } else {
    return MicrophoneFailure.Unexpected({
      name: nameOf(error),
      detail: detailOf(error),
    })
  }
}

export const failureSentence = (failure: MicrophoneFailure): string =>
  MicrophoneFailure.match(failure, {
    Refused: () => REFUSED,
    Unsupported: () => UNSUPPORTED,
    NotFound: () => NOT_FOUND,
    Busy: () => BUSY,
    Lost: () => LOST,
    Unexpected: ({ detail }) =>
      String.isNonEmpty(String.trim(detail)) ? detail : UNEXPLAINED,
  })

const toMicrophoneError = (error: unknown): MicrophoneError =>
  new MicrophoneError({ failure: microphoneFailure(error) })

const openStream: Effect.Effect<MediaStream, MicrophoneError> = Effect.suspend(
  () => {
    const mediaDevices: MediaDevices | undefined = navigator.mediaDevices
    if (
      Predicate.isUndefined(mediaDevices) ||
      !Predicate.isFunction(mediaDevices.getUserMedia)
    ) {
      return Effect.fail(
        new MicrophoneError({ failure: MicrophoneFailure.Unsupported() }),
      )
    } else {
      return Effect.tryPromise({
        try: () => mediaDevices.getUserMedia(AUDIO_CONSTRAINTS),
        catch: toMicrophoneError,
      })
    }
  },
)

const stopTracks = (stream: MediaStream): Effect.Effect<void> =>
  Effect.sync(() => {
    stream.getTracks().forEach(track => track.stop())
  })

const closeContext = (context: AudioContext): Effect.Effect<void> =>
  Effect.ignore(Effect.tryPromise(() => context.close()))

const resumeIfSuspended = (context: AudioContext): Effect.Effect<void> =>
  context.state === 'running'
    ? Effect.void
    : Effect.ignore(Effect.tryPromise(() => context.resume()))

const connectAnalyser = (
  stream: MediaStream,
  context: AudioContext,
): Effect.Effect<AnalyserNode, MicrophoneError> =>
  Effect.try({
    try: () => {
      const analyser = context.createAnalyser()
      analyser.fftSize = WINDOW
      analyser.smoothingTimeConstant = 0
      context.createMediaStreamSource(stream).connect(analyser)
      return analyser
    },
    catch: toMicrophoneError,
  })

const listenTo = (
  stream: MediaStream,
): Effect.Effect<MicrophoneHandle, MicrophoneError> =>
  Effect.gen(function* () {
    const context = yield* Effect.try({
      try: () => new AudioContext(),
      catch: toMicrophoneError,
    })
    const analyser = yield* pipe(
      resumeIfSuspended(context),
      Effect.andThen(connectAnalyser(stream, context)),
      Effect.onError(() => closeContext(context)),
    )
    return { stream, context, analyser }
  })

export const acquireMicrophone: Effect.Effect<
  MicrophoneHandle,
  MicrophoneError
> = Effect.flatMap(openStream, stream =>
  Effect.onError(listenTo(stream), () => stopTracks(stream)),
)

export const releaseMicrophone = ({
  stream,
  context,
}: MicrophoneHandle): Effect.Effect<void> =>
  Effect.andThen(stopTracks(stream), closeContext(context))

export const hasEnded = ({ stream }: MicrophoneHandle): boolean =>
  stream.getTracks().every(track => track.readyState === 'ended')

export const readMeasurement = (
  { analyser, context }: MicrophoneHandle,
  buffer: Float32Array<ArrayBuffer>,
): Measurement => {
  analyser.getFloatTimeDomainData(buffer)
  return measure(buffer, context.sampleRate)
}

// THE SERVICE

// What the tuner sees of an open microphone: whether it has gone away, and
// one reading. A test's fake gives the same two functions with no audio.
export type OpenMicrophone = Readonly<{
  hasEnded: () => boolean
  read: () => Measurement
}>

// `open` needs a Scope: the microphone is closed when that Scope closes. The
// tuner runs it inside its `microphone` Subscription, whose Scope the runtime
// owns.
export class Microphone extends Context.Service<
  Microphone,
  Readonly<{
    open: Effect.Effect<OpenMicrophone, MicrophoneError, Scope.Scope>
  }>
>()('Microphone') {
  // The real one, over `getUserMedia` and the Web Audio API.
  static readonly layer: Layer.Layer<Microphone> = Layer.succeed(Microphone, {
    open: Effect.map(
      Effect.acquireRelease(acquireMicrophone, releaseMicrophone),
      handle => {
        const buffer = new Float32Array(WINDOW)
        return {
          hasEnded: () => hasEnded(handle),
          read: () => readMeasurement(handle, buffer),
        }
      },
    ),
  })
}
