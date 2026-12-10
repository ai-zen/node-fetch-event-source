# CHANGELOG

## Unreleased

### Added
- `headers` may now also be a **function** (`() => HeadersInit | Promise<HeadersInit>`),
  called before *every* attempt. This is what makes short-lived auth tokens work: the
  reconnect picks up the refreshed token instead of resending the one captured at the
  first request, which previously turned token expiry into a permanent 401 retry loop
  (upstream issue #33).
- `last-event-id` is now tracked separately from the caller's headers and merged into
  whatever the factory returns, so a factory that produces a fresh object on every
  attempt no longer drops it. A caller-supplied `last-event-id` still applies until the
  server sends an id of its own.
- `FetchEventSourceInit` extends `Omit<RequestInit, 'headers'>`, so the widened `headers`
  type stays compatible with `RequestInit`.

### Docs
- Added the backoff recipe on top of `onerror`'s return value (upstream #57) and spelled
  out that cancelling through `signal` fires neither `onclose` nor `onerror`, with the
  two-line way to observe cancellation (upstream #100).

## 2.2.1

### Fixed
- An `AbortSignal` that was **already aborted** before the call was silently ignored: the
  request was still opened, messages were delivered, and the returned promise never settled,
  because only the future `abort` event was listened for. Such a call now resolves immediately
  without opening a connection (upstream issue #98).
- `headers` now accepts every shape `fetch` does: a plain object, a `Headers` instance, or an
  array of `[name, value]` pairs. Previously a `Headers` instance was spread into an empty
  object, so **all custom headers were dropped without any error** (upstream issue #37).
- Source maps now embed their sources (`inlineSources`). `src/` is not part of the published
  package, so the previous maps pointed at files that do not exist and `source-map-loader`
  (create-react-app, webpack) warned about every file it touched (upstream issue #18).

### Changed
- `npm run verify:dist` also asserts that every shipped source map embeds its sources, so the
  packaging regression above cannot come back unnoticed.

## 2.2.0

Tooling and correctness release. The public API is unchanged, but note the `onmessage` dispatch
behaviour described under "Changed".

### Fixed
- **The ESM build could not be loaded by native Node ESM.** `lib/esm` was emitted with
  extensionless relative imports (`import ... from './parse'`), which Node's ESM resolver rejects
  with `ERR_MODULE_NOT_FOUND`; the `module` field only ever worked for bundlers. Relative imports
  now carry explicit `.js` extensions and the package ships an `exports` map plus per-directory
  `package.json` type stamps, so `import` and `require` both resolve to a working build.
- An error raised by an attempt that had already been aborted internally could schedule a spurious
  retry, because the retry decision inspected the mutable "current" `AbortController` instead of the
  one belonging to the failed attempt. Reproduced when the page became visible again while the
  aborted read was still unwinding.
- Specification test files were compiled into `lib/cjs` and shipped in the published tarball.

### Changed
- **`onmessage` is no longer called for messages whose data buffer is empty.** Blocks consisting
  only of comments (e.g. `: keep-alive`) or only of `id`/`retry` fields used to surface as
  `{ id: '', event: '', data: '' }`, so consumers talking to a server with heartbeats had to filter
  them out themselves. Per the [Event Stream specification](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation)
  such a message is not dispatched at all. `id` and `retry` still take effect: `last-event-id` and
  the retry interval are updated as before. This refines the "callback is called for _all_ messages"
  behaviour introduced in 2.0.0.
- Test runner replaced: jasmine + nyc → **vitest** (with `@vitest/coverage-v8`). `npm test` did not
  exist before, the jasmine runner was never installed and CI could not pass; the suite now covers
  `fetch.ts` (message delivery, request pass-through, `last-event-id` resumption, retry intervals,
  `AbortSignal`, Page Visibility, custom `fetch` injection, `cross-fetch` fallback) as well as
  `parse.ts`, at 100% statement/branch/function/line coverage.
- Build toolchain upgraded to TypeScript 5.9: `module`/`moduleResolution` are `Node16` for the CJS
  build and `ES2022`/`Bundler` for the ESM build.
- Added `npm run typecheck`, `npm run coverage` and `npm run verify:dist`; the latter smoke-tests both
  builds and runs as part of `prepublishOnly`.
- CI matrix moved from Node 12/14 (both end-of-life, neither able to run the code) to Node 22/24, and
  now runs typecheck, build, `verify:dist` and the tests.
- Declared `engines: node >= 18`, the actual runtime floor (`AbortController` and a global `fetch`
  are used). The test toolchain needs Node >= 22.12.
- Repository metadata: `repository` and `bugs` now both point at this fork, and its issue tracker became the
  place to report problems - the `bugs` field had been sending the package's npm "report a bug" link to the
  upstream tracker, which has not received a code commit since early 2023. Added issue forms
  (`.github/ISSUE_TEMPLATE`).
- Line endings normalised to LF with a `.gitattributes`; `.nycrc`, `jasmine.json` and `.npmignore`
  removed (the last is superseded by the `files` field).
- Bilingual (zh/en) documentation under `docs/`.

## 2.1.4
Published without a changelog entry; no functional changes are recorded between 2.1.3 and 2.1.4.

## 2.1.3
Supports browsers and nodejs.

## 2.1.0
Only support nodejs.

## 2.0.1
This release adds support for esmodule imports (see #4).

## 2.0.0
This release improves the performance of parsing the response stream and fixes some corner cases to better match [the spec](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation).

### Changed
- The `id`, `event`, and `data` fields are now initialized to empty strings, per the spec (they were previously `undefined`)
- The `onmessage` callback is now called for _all_ messages (it was previously triggered only for messages with a `data` field)
- If a message contains multiple `data` fields, they will be concatenated together into a single string. For example, the following message:
    ````
    data: Foo
    data:Bar
    data
    data: Baz
    ````
    will result in `{ data: 'Foo\nBar\n\nBaz' }`

- If the server sends an `id` field with an empty value, the last-event-id header will no longer be sent on the next reconnect.

### Removed
- The internal `parseStream` function has been removed. The parse implementation was previously based on async generators, which required a lot of supporting code in both the typescript-generated polyfill as well as the javascript engine. The new implementation is based on simple callbacks, which should be much faster.

## 1.0.2
### Changed
- Updated examples in readme to fix typos, added more comments.
- Changed `if` statements in parse.ts to test for specific values instead of truthy/falsy values.

## 1.0.1
### Changed
- Changed the default onOpen validator to allow charset and boundary directives in the content-type
