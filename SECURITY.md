# Security Policy

This repository is a fork of [Azure/fetch-event-source](https://github.com/Azure/fetch-event-source)
and publishes `@ai-zen/node-fetch-event-source`.

**The security policy inherited from the original project no longer applies here.** The previous
`SECURITY.md` directed reports to the Microsoft Security Response Center and to
`secure@microsoft.com`; that process cannot handle problems in this fork, so a report sent there
is lost. The upstream policy is kept at
[Azure/fetch-event-source/SECURITY.md](https://github.com/Azure/fetch-event-source/blob/main/SECURITY.md)
for reference only.

## Scope

The code that matters for this package is `src/` - the fetch lifecycle (`fetch.ts`) and the
event-stream parser (`parse.ts`) - plus the packaging in `package.json` and `scripts/`.

Problems inherited from the upstream code are still in scope: they affect anyone installing this
package, and fixes land here regardless of where they originated.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Use GitHub's private reporting for this repository: **Security → Report a vulnerability**
(<https://github.com/ai-zen/node-fetch-event-source/security/advisories/new>). That opens a
private advisory only the maintainer can see.

If that page is not available, open a public issue saying only that you have a security report
and how you can be reached - no details - and a private channel will be arranged.

There is no bug bounty and no response-time guarantee: this fork is maintained on a best-effort
basis.

## Supported versions

Fixes go into the latest published minor line (`2.3.x` at the time of writing). Older lines are
not backpatched - upgrade to the latest release, which is the one the fix will be published in.
