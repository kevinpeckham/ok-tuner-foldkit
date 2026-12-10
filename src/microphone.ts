// microphone.ts: opening and closing the microphone.
//
// What this file is. Everything that touches the browser's audio APIs
// (`getUserMedia`, `AudioContext`, `AnalyserNode`) lives here, and nothing
// here knows about the Model, the Messages or the view. It exports what the
// tuner needs:
//
//   - `Microphone`: a service with one member, `open`, an Effect that opens
//     the microphone and gives back the two things the tuner does with an
//     open one: ask whether it has gone away, and take a reading.
//   - `MicrophoneFailure` and `microphoneFailure`: what went wrong, sorted
//     into a kind. The tuner keeps the kind in its Model, and src/view.ts
//     turns it into a sentence with `failureSentence`.
//   - `MicrophoneError`: the typed error `open` fails with, which carries
//     the kind.
//
// How the microphone is held. A Command does one piece of work and ends. A
// microphone is not like that: it has to stay open for as long as the Model
// says the tuner is on, and be closed when it is not. In Effect UI that is
// a Subscription's job, and the tool is a Scope. A Scope is Effect's record
// of what has to be cleaned up. `open` is a scoped Effect: it opens the
// stream and registers how to close it with the Scope it is run in. The
// tuner runs it inside the Stream of its `microphone` Subscription
// (src/tuner.ts, SUBSCRIPTION), and the runtime closes a Subscription's
// Scope in three cases: when the Subscription's key leaves the list
// `subscriptions` returns, when the component is unmounted, and when the
// component fails. So "the microphone is open exactly while the Model says
// so" comes down to one key in one list, and the three cases are held by
// src/tuner.play.test.ts. See EFFECT-UI.md, "Subscriptions, and things that
// must be closed", and FINDINGS.md, "A live resource is a scoped Effect
// inside a Subscription".
//
// That covers a crash too. A tuner that fails is closed by the runtime like
// one that is unmounted, and closing it runs the release. This file keeps
// no list of open streams and has nothing for a crash screen to call.
//
// What an Effect is, briefly. Most functions below return an
// `Effect.Effect<A, E, R>`. An Effect is a description of work, not the
// work itself: building one does nothing. It runs only when something runs
// it, which is Effect UI's runtime in the app and `Effect.runPromise` in
// src/microphone.test.ts. `A` is the value it gives on success. `E` is the
// type of the failure it can end with, so the ways this code can fail are
// written in its types. `R` is what it needs to be given before it can
// run. It is left out below where the Effect needs nothing, and it is
// `Scope.Scope` on `open`.
//
// Read src/pitch.ts before this file (it supplies `measure`), and the
// SUBSCRIPTION section of src/tuner.ts after it.

// From Effect: `Context` and `Layer` (a service and the recipe that builds
// it), `Data` (typed error classes), `Effect` (described work), `Option` (a
// value that may be absent, used in place of null), `Predicate` (type
// guards), `Schema` (types that also exist at runtime), `Scope` (as a type
// only), `String` (string helpers; inside this file the name hides the
// global `String`) and `pipe` (passes a value through a list of functions,
// first to last).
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
// From Effect UI: `UiSchema.TaggedEnum`, for the kinds of failure.
import { UiSchema } from 'effect/ui'

import { type Measurement, measure } from './pitch'

// CONSTANT

// How many samples one reading looks at. It is the analyser's `fftSize` (set
// in `connectAnalyser` below) and the length of the buffer the service
// creates for the readings. At the 48 kHz asked for below, 4096 samples is
// about 85 ms of sound. Pitch detection needs two full periods of the lowest
// note it looks for (see `detectPitch` in src/pitch.ts): at 48 kHz one
// period of 40 Hz is 1200 samples, so 4096 leaves room. The value is the
// original tuner's (the tuner design, "Microphone: a managed resource"). The
// Web Audio API accepts only a power of two for `fftSize`.
export const WINDOW = 4096

// The sentences shown to the person when the microphone cannot be opened.
// REFUSED and UNSUPPORTED keep the wording of the Stem Shovel tuner this app
// is a port of, and are exported because the tests assert on them.
export const REFUSED =
  'Microphone access was refused. Allow it in the browser to tune.'
export const UNSUPPORTED = 'This browser cannot open the microphone.'
// The sentences for the three failures that are about the microphone itself
// and not about the app. Each says what to do next.
export const NOT_FOUND =
  'No microphone was found. Connect one, then switch the tuner on again.'
export const BUSY =
  'The microphone could not be started. It may be in use by another app. Close that app, then switch the tuner on again.'
export const LOST =
  'The microphone was disconnected. Reconnect it, then switch the tuner on again.'
// The fallback for an error that arrives with no message, or with one that
// is only white space.
const UNEXPLAINED = 'The microphone could not be opened.'

// `NotAllowedError` is the `name` of the error `getUserMedia` rejects with
// when permission for the microphone is denied. A refusal is the person's
// own choice and not a fault, so it gets a kind of its own, as do the two
// errors named below it.
const REFUSED_ERROR_NAME = 'NotAllowedError'
// The names the browser gives two more errors that are no fault of the
// app: there is no microphone at all, and there is one that could not be
// started, which most often means another program is using it.
const NOT_FOUND_ERROR_NAME = 'NotFoundError'
const BUSY_ERROR_NAME = 'NotReadableError'
// Stands in when a thrown value has no usable `name`.
const UNKNOWN_ERROR_NAME = 'Unknown'

// What is asked of `getUserMedia`.
//   - The browser's three processing steps (echo cancellation, noise
//     suppression, automatic gain) are switched off, so the analyser gets
//     the sound without them.
//   - `ideal` marks a preference, not a requirement: the browser comes as
//     close as it can and the request still succeeds if it cannot match.
//     That is why the real sample rate is read from the audio context in
//     `readMeasurement`, never assumed to be 48000.
//   - One channel is enough: the analyser's samples are a single stream of
//     numbers.
// The values are the original tuner's (the tuner design, "Microphone: a
// managed resource").
const AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    sampleRate: { ideal: 48000 },
    channelCount: { ideal: 1 },
  },
}

// THE OPEN MICROPHONE

// What is held while the microphone is open: what `acquireMicrophone`
// produces and what `releaseMicrophone` receives.
//   - `stream`: the live microphone input. The microphone stays on until
//     every track of the stream is stopped.
//   - `context`: the Web Audio graph the stream is connected into. Its
//     `sampleRate` is the rate the samples are processed at.
//   - `analyser`: a node in that graph that holds the most recent samples
//     for `readMeasurement` to copy out.
// A plain TypeScript type, not a Schema: these are live browser objects, and
// they never enter the Model. They never leave this file either: the tuner
// is given `OpenMicrophone`, at the foot of the file, and not this.
export type MicrophoneHandle = Readonly<{
  stream: MediaStream
  context: AudioContext
  analyser: AnalyserNode
}>

// FAILURE

// The kinds of failure, as a tagged union. `UiSchema.TaggedEnum` (explained
// at `TunerState` in src/tuner.ts) takes one object: each key is a variant's
// name, each value lists that variant's fields as Effect Schemas. What comes
// back is a Schema for the whole union, which is what lets it be a field of
// the tuner's Model and of a Message, with a constructor for each variant
// (`MicrophoneFailure.Refused()` builds `{ _tag: 'Refused' }`) and an
// exhaustive `match` (used in `failureSentence` below).
//
// Why kinds, and not simply the sentence to show: `update` has to tell a
// person's own situation from a fault, because only a fault is reported to
// Sentry. See FINDINGS.md, "A caught failure is reported by a Command, not
// where it is caught".
//   - `Refused`: permission for the microphone was denied.
//   - `Unsupported`: this browser has no `getUserMedia`.
//   - `NotFound`: there is no microphone to open.
//   - `Busy`: the microphone could not be started, usually because another
//     program has it.
//   - `Lost`: the microphone was open and then went away: it was unplugged,
//     or the permission was taken back. This one does not come from opening
//     the microphone. `update` sets it when a reading reports the loss
//     (`hasEnded` below, and LostMicrophone in src/tuner.ts).
//   - `Unexpected`: anything else. `name` and `detail` are the thrown
//     error's `name` and `message`, kept as text.
export const MicrophoneFailure = UiSchema.TaggedEnum({
  Refused: {},
  Unsupported: {},
  NotFound: {},
  Busy: {},
  Lost: {},
  Unexpected: { name: Schema.String, detail: Schema.String },
})
// The same name is declared twice on purpose. The `const` above is the
// runtime value (the Schema and its constructors). This `type` is the
// TypeScript type of a value of the union, read off the Schema with `.Type`.
export type MicrophoneFailure = typeof MicrophoneFailure.Type

// The error `open` fails with. `Data.TaggedError('X')` (Effect) makes a base
// class for an `Error` that also carries `_tag: 'X'`. The object type in
// angle brackets is its payload: it is passed to the constructor and read
// back as `error.failure`. The tag is what `Effect.catchTag` picks the error
// out by, in the tuner's Subscription.
//
// Why a typed error at all: an Effect's failure type is part of its
// signature, and this project's lint refuses an Effect whose failure type is
// `unknown`. A browser API can throw anything, so the raw value is sorted
// into a `MicrophoneFailure` at the edge (`toMicrophoneError` below) and
// wrapped in this class. See FINDINGS.md, "The Effect lint refuses `unknown`
// in an error channel".
export class MicrophoneError extends Data.TaggedError('MicrophoneError')<{
  failure: MicrophoneFailure
}> {}

// Reads one string property off a value of unknown type, as an `Option`:
// `Option.some(text)` when the value has that property and it is a string,
// `Option.none()` otherwise. `Predicate.hasProperty` and `Predicate.isString`
// are type guards, so TypeScript follows the checks and no cast is needed.
//
// The error is read by property, not with `instanceof Error`. An error-like
// object that is not an `Error` therefore still gives its name and message.
// src/microphone.test.ts pins that.
const textProperty =
  (property: string) =>
  (error: unknown): Option.Option<string> =>
    Predicate.hasProperty(error, property) &&
    Predicate.isString(error[property])
      ? Option.some(error[property])
      : Option.none()

// The error's `name`, or 'Unknown' when it has none or an empty one.
// `pipe(value, f, g)` means `g(f(value))`, written in the order it happens.
// `Option.filter` turns a `Some` whose value fails the test into `None`.
// `Option.getOrElse` unwraps the Option, giving the fallback for `None`.
const nameOf = (error: unknown): string =>
  pipe(
    textProperty('name')(error),
    Option.filter(String.isNonEmpty),
    Option.getOrElse(() => UNKNOWN_ERROR_NAME),
  )

// The error's `message`, or an empty string when it has none.
const detailOf = (error: unknown): string =>
  Option.getOrElse(textProperty('message')(error), () => '')

// Sorts a thrown value into a kind. The parameter is `unknown` because a
// browser API can throw anything. A `MicrophoneError` is already sorted, so
// the first branch returns the kind it carries. The next three know the
// browser's names for a refusal, a missing microphone and a busy one, and
// everything else is `Unexpected`, with the error's own name and message.
//
// An `if` chain and not a `match`, because what is being sorted is not yet a
// union: making it one is this function's job.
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

// The sentence for each kind. `MicrophoneFailure.match(value, handlers)` is
// the union's own exhaustive matcher: one handler per variant, each given
// that variant's fields. It is what this project uses where plain
// TypeScript would use `switch` (EFFECT-UI.md, "Code style"). src/view.ts
// calls this function to fill the alert. An `Unexpected` failure shows the
// browser's own message when there is one. A message of nothing but white
// space counts as none: shown as it came, it made an alert with no words in
// it. `String.trim` is Effect's, and takes the string as its argument. Only
// the test trims. A message that says something is shown as it came.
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

// ACQUIRE

// Acquiring happens in three steps, each its own Effect: open the stream
// (`openStream`), create and wake the audio context, and connect an analyser
// (`listenTo`, which uses `resumeIfSuspended` and `connectAnalyser`).
// `acquireMicrophone` at the end of the section joins them. Each step that
// opens something is paired with the clean-up to run if a later step fails.

// Wraps any thrown value in the typed error. The steps below pass it as the
// `catch` handler of `Effect.try` and `Effect.tryPromise`.
const toMicrophoneError = (error: unknown): MicrophoneError =>
  new MicrophoneError({ failure: microphoneFailure(error) })

// Step 1: ask the browser for the microphone.
//
// `Effect.suspend(() => effect)` puts off building the Effect until it is
// run. The body reads `navigator.mediaDevices`, and that must be read when
// the tuner is switched on, not when this module is first imported: the
// build imports it too, in Node, where there is no `navigator`.
//
// `Effect.fail(error)` is an Effect that fails at once with a typed error.
//
// `Effect.tryPromise({ try, catch })` wraps a function that returns a
// Promise. If the Promise resolves, the Effect succeeds with its value. If
// it rejects, `catch` turns the reason into the typed error. `getUserMedia`
// is the call that makes the browser ask for permission, and it rejects with
// a `NotAllowedError` when permission is denied.
//
// The DOM types say `navigator.mediaDevices` always exists. The annotation on
// the local widens it to `| undefined`, because the check below is for
// browsers and pages where it does not.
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

// Turns the microphone off, by stopping every track of the stream. Both
// ways a stream ends come through here: a release, and a start that failed
// after the stream had opened. `Effect.sync(() => ...)` wraps synchronous
// code that is not expected to throw. Its failure type is `never`, hence
// the return type `Effect.Effect<void>` with no error named.
const stopTracks = (stream: MediaStream): Effect.Effect<void> =>
  Effect.sync(() => {
    stream.getTracks().forEach(track => track.stop())
  })

// Closes the audio context. `context.close()` returns a Promise, so it is
// wrapped with `Effect.tryPromise`. With no `catch` given, a rejection
// becomes Effect's generic `UnknownError`. `Effect.ignore` then discards
// both the result and that failure, leaving an Effect that cannot fail.
// Nothing useful can be done if closing fails, and a step that runs when a
// Scope closes should not fail.
const closeContext = (context: AudioContext): Effect.Effect<void> =>
  Effect.ignore(Effect.tryPromise(() => context.close()))

// The second half of step 2: make sure the audio context is running before
// anything is connected to it. `Effect.void` is an Effect that succeeds with
// nothing, for the case where there is nothing to do. As in `closeContext`,
// `Effect.ignore` makes a failed `resume()` harmless.
//
// NOTE: iOS can hand back a suspended context, which would read as on but
// silent. A resume that fails is left alone: the context may still start.
//
// NOTE: `Effect.interruptible` is there for a `resume()` that never
// settles. The whole start runs as the first half of an
// `Effect.acquireRelease` (the foot of this file), and that half is
// uninterruptible: a request to stop waits until it has finished. Waiting
// for the browser's permission prompt that way is right, because a stream
// that arrives late must still be caught and stopped. Waiting for a
// Promise that may never settle is not: the stream is already open by
// then, and leaving the page could not close it. `Effect.interruptible`
// lets a request to stop land on this one step. The start then ends as a
// failure, and the two `Effect.onError` steps round it (`listenTo`,
// `acquireMicrophone`) close the context and stop the stream, as they do
// for any other failure.
const resumeIfSuspended = (context: AudioContext): Effect.Effect<void> =>
  context.state === 'running'
    ? Effect.void
    : Effect.interruptible(
        Effect.ignore(Effect.tryPromise(() => context.resume())),
      )

// Step 3: build the part of the audio graph the tuner reads from, and plug
// the microphone into it.
//   - `fftSize = WINDOW`: the analyser holds the last 4096 samples, which is
//     how many `getFloatTimeDomainData` copies out for each reading.
//   - `smoothingTimeConstant = 0`: the analyser's own smoothing over time is
//     switched off, as the tuner design asks ("no smoothing").
//   - `createMediaStreamSource(stream).connect(analyser)`: the stream becomes
//     a source node that feeds the analyser. The analyser is connected to
//     nothing further, so the input is never played through the speakers.
//
// `Effect.try({ try, catch })` is the synchronous twin of `tryPromise`: it
// runs `try`, and if that throws, `catch` maps the thrown value to the typed
// error.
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

// Steps 2 and 3 together: given an open stream, create the audio context,
// wake it if needed, connect the analyser, and return the finished handle.
//
// `Effect.gen(function* () { ... })` lets a sequence of Effects be written
// like async/await. `yield*` on an Effect waits for it and gives its success
// value, as `await` does for a Promise. If a yielded Effect fails, the
// generator stops at that line and the whole `Effect.gen` fails with the
// same error, so the body needs no try/catch.
//
// The second `yield*` is a pipeline over one Effect:
//   - `Effect.andThen(next)`: when the first Effect succeeds, run `next` and
//     keep its result (here, the analyser).
//   - `Effect.onError(cleanup)`: if what came before ends in failure, run
//     `cleanup`, then fail as before. Here it closes the context that was
//     just created, so a failed start leaves no audio context behind. On
//     success the context is not closed: it belongs to the handle, and
//     `releaseMicrophone` closes it later.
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

// Opens the microphone: the three steps, joined. It is the first half of
// the pair the service hands to `Effect.acquireRelease` at the foot of the
// file. A failure here is a typed one, a `MicrophoneError` carrying the
// kind, which the tuner's Subscription turns into a Message. It does not
// take the tuner down.
//
// `Effect.flatMap(first, f)` runs `first`, then the Effect that `f` returns
// for its value. The `Effect.onError` here is the outer safety net, one
// level out from the one in `listenTo`: that one closes the audio context,
// this one stops the stream's tracks.
export const acquireMicrophone: Effect.Effect<
  MicrophoneHandle,
  MicrophoneError
> = Effect.flatMap(openStream, stream =>
  Effect.onError(listenTo(stream), () => stopTracks(stream)),
)

// RELEASE

// Closes the microphone: the second half of the pair. `Effect.andThen` runs
// the two steps in order: the tracks are stopped first, so the microphone is
// off before the context is closed. It cannot fail, as its type says.
export const releaseMicrophone = ({
  stream,
  context,
}: MicrophoneHandle): Effect.Effect<void> =>
  Effect.andThen(stopTracks(stream), closeContext(context))

// READ

// Whether an open microphone has stopped delivering sound. A track's
// `readyState` turns to `'ended'` when its device is unplugged, and when the
// person takes the microphone permission back in the browser. Nothing else
// in the handle changes: the analyser goes on answering, with silence, so
// without this check the tuner would sit switched on and deaf.
//
// The tuner's Subscription asks this before every reading, twenty times a
// second, which is prompt enough and needs no event listener to add and
// remove (FINDINGS.md, "A lost microphone is noticed by the readings, not
// by an event"). A stream with no tracks at all counts as ended too.
export const hasEnded = ({ stream }: MicrophoneHandle): boolean =>
  stream.getTracks().every(track => track.readyState === 'ended')

// One reading. `getFloatTimeDomainData` copies the analyser's latest
// samples into the buffer (the raw waveform, as floating point numbers), and
// `measure` in src/pitch.ts turns them into a level and, when there is one,
// a pitch. The result is the payload of the `MeasuredInput` Message.
//
// This is a plain function, not an Effect, and it is not pure: it reads from
// the browser and writes into `buffer`. That is acceptable because it is
// only ever called from inside the Subscription's Stream, which is where an
// Effect UI app takes in what happens outside it, and never from `update`
// or the view.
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

// The microphone as a service. `Context.Service<Self, Shape>()(key)` makes a
// class that is used as a name: an Effect asks for the service with
// `yield* Microphone` and gets whatever was provided under that name. That
// is Effect's dependency injection, and it is why the tuner can be tested
// with no audio: src/tuner.ts asks for "the microphone", and a Layer
// decides which one. src/platform.ts provides the real one to the browser
// and a stand-in to the build, and a test provides a fake.
//
// The service has one member. Look at the type of `open`: its third
// argument is `Scope.Scope`. That is how an Effect says "I open something
// that must be closed": it can only be run where there is a Scope, and
// whatever it opened is closed when that Scope closes. The tuner runs it
// inside its `microphone` Subscription, whose Scope the runtime owns.
export class Microphone extends Context.Service<
  Microphone,
  Readonly<{
    open: Effect.Effect<OpenMicrophone, MicrophoneError, Scope.Scope>
  }>
>()('Microphone') {
  // The real one, over `getUserMedia` and the Web Audio API.
  //
  // `Effect.acquireRelease(acquire, release)` is where the Scope comes in.
  // It runs `acquire`, and if that succeeds it registers `release`, with
  // the value acquired, to run when the Scope closes, however it closes.
  // If `acquire` fails there is nothing to release, and the failure passes
  // through.
  //
  // `Effect.map` then turns the handle into what the tuner is given. The
  // buffer for the readings is created here, once for each opening, and
  // reused for every reading.
  //
  // `Layer.succeed(key, value)` is the simplest Layer: the service is this
  // value, with nothing to build.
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
