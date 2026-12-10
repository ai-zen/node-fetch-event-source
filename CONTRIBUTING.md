# Contributing to @ai-zen/node-fetch-event-source

Please take a moment to review this document in order to make the contribution process easy and effective for everyone involved.

This repository is a fork of [Azure/fetch-event-source](https://github.com/Azure/fetch-event-source), and it is where
the published package `@ai-zen/node-fetch-event-source` is maintained. The upstream code has been dormant since early
2023, so reports and patches that would once have gone upstream no longer move: send them here instead.

## Using the issue tracker

[Our issue tracker](https://github.com/ai-zen/node-fetch-event-source/issues) is the channel for
[bug reports](#bugs), [feature requests](#features) and questions. There is no maintainer on call: issues are
handled on a best-effort basis and carry no response-time promise. Please use the issue form, which asks for the
package version, the runtime and a minimal reproduction.

Behaviour inherited from upstream belongs in the same place. If it reproduces with `@microsoft/fetch-event-source`
as well, say so in the report; a cross-link on the
[upstream tracker](https://github.com/Azure/fetch-event-source/issues) is welcome for the record, but the fix will
land in this repository.

<a name="bugs"></a>
## Bug reports

A bug is a _demonstrable problem_ that is caused by the code in the repository.
Good bug reports are extremely helpful - thank you!

Guidelines for bug reports:

1. **Use the GitHub issue search** &mdash; check if the issue has already been
   reported.

2. **Check if the issue has been fixed** &mdash; try to reproduce it using the
   latest `main` branch of this repository.

3. **Isolate the problem** &mdash; ideally create a [reduced test
   case](https://css-tricks.com/reduced-test-cases/) and a live example. Saying whether the same thing happens with
   `@microsoft/fetch-event-source` is the single most useful hint for us.

A good bug report shouldn't leave others needing to chase you up for more
information. Please try to be as detailed as possible in your report. What is
your environment (Node.js version, bundler, browser)? What steps will reproduce
the issue? What would you expect to be the outcome?

Example:

> Short and descriptive example bug report title
>
> A summary of the issue and the Node.js/browser environment in which it occurs.
> If suitable, include the steps required to reproduce the bug.
>
> 1. This is the first step
> 2. This is the second step
> 3. Further steps, etc.
>
> `<url>` - a link to the reduced test case
>
> Any other information you want to share that is relevant to the issue being
> reported. This might include the lines of code that you have identified as
> causing the bug, and potential solutions (and your opinions on their
> merits).

<a name="features"></a>
## Feature requests

Feature requests are welcome. But take a moment to find out whether your idea
fits with the scope and aims of the project. It's up to *you* to make a strong
case to convince the project's developers of the merits of this feature. Please
provide as much detail and context as possible.

<a name="pull-requests"></a>
## Pull requests

Good pull requests - patches, improvements, new features - are a fantastic
help. They should remain focused in scope and avoid containing unrelated
commits.

**Please ask first** before embarking on any significant pull request (e.g.
implementing features, refactoring code), otherwise you risk spending a lot of
time working on something that the project's developers might not want to merge.

Please adhere to the coding conventions used throughout the project (indentation,
accurate comments, etc.) and any other requirements (such as test coverage).

### Development setup

The published package runs on Node.js >= 18, but the toolchain needs Node.js >= 22.12 (vitest 5):

```bash
npm install         # NODE_ENV must not be "production", or devDependencies are skipped
npm run typecheck   # sources and specs
npm test            # vitest
npm run build       # lib/cjs + lib/esm
npm run verify:dist # smoke-loads both builds
npm run coverage
```

Please add tests for behaviour you change: `src/parse.spec.ts` covers the byte/line/message pipeline, and
`src/fetch.spec.ts` drives a real local HTTP server through the reconnection, abort and visibility paths.

### Submitting a patch

1. [Fork](https://help.github.com/articles/fork-a-repo/) this repository, clone your fork, and keep the original
   as `upstream`:

   ```bash
   git clone https://github.com/<your-username>/node-fetch-event-source.git
   cd node-fetch-event-source
   git remote add upstream https://github.com/ai-zen/node-fetch-event-source.git
   ```

2. Create a topic branch off `main`:

   ```bash
   git checkout -b <topic-branch-name>
   ```

3. Make your change. Update [CHANGELOG.md](CHANGELOG.md) under an "Unreleased" heading if the change is
   user-visible. Do not bump the version in `package.json` - that happens when a release is cut.

4. Push the branch and [open a pull request](https://help.github.com/articles/using-pull-requests/) against `main`
   with a clear title and description. CI runs typecheck, build, `verify:dist` and the tests on Node.js 22 and 24.

### Cutting a release

1. Update the version in `package.json` and `docs/manifest.json`, and turn the "Unreleased" changelog section into
   a versioned one.

2. Tag the merge commit and push the tag:

   ```bash
   git checkout main && git pull origin main
   git tag v<packageVersion>   # e.g. git tag v2.2.0
   git push origin v<packageVersion>
   ```

3. [Create a GitHub release](https://github.com/ai-zen/node-fetch-event-source/releases/new) on the new tag, using
   the tag name as the title and the changelog section as the description.

4. `npm publish` (the `prepublishOnly` script typechecks, builds, verifies both builds and runs the tests).

**IMPORTANT**: By submitting a patch, you agree to allow the project
owners to license your work under the terms of the [MIT License](LICENSE).
