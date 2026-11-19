# Startup measurements and release safeguards

Use `nvm use` before installing or running checks. `.nvmrc` pins Node 22.23.3 for local work and Cloudflare Builds. The install, check, build and release entry points reject unsupported Node versions with an actionable error. No dependencies were upgraded.

## Release workflow

`npm run cloud:deploy:production` runs the complete check/build/Worker packaging workflow, then publishes through the guarded release command. Existing Cloudflare Builds settings remain `npm ci && npm run cloud:build` followed by `npm run cloud:publish`.

Immediately before publishing, `cloud:preflight` reads the production migration names from `d1_migrations` through `DB` and `auth_migrations` through `AUTH_DB`. It compares them with the corresponding SQL files in this checkout. Missing migrations, missing migration tables, failed requests and malformed responses stop publication. This checks migration registration, not arbitrary schema drift or modified contents of previously applied migrations. Keep applied migration files immutable.

Migrations remain deliberate operations: verify an export and restore, rehearse on that copy, then apply forward-compatible migrations before publishing dependent code. The guard never applies migrations or writes production data. An independently scheduled off-device backup remains deferred as documented in operations.md.

After publishing, `cloud:smoke` verifies the canonical production origin serves the exact entry script in this checkout's `dist/index.html`, that the entry asset is JavaScript, that anonymous session discovery reports configured cloud auth, and that anonymous snapshot access returns 401. A failed smoke check exits nonzero; the deployment has already occurred and is not automatically rolled back. Investigate and correct or deliberately roll back the Worker. This public smoke check cannot establish authenticated owner/client behavior; the real App startup regression test covers the owner path with synthetic data and mocked session/network responses.

Run `npm run cloud:preflight` or `npm run cloud:smoke` independently for read-only diagnostics. Smoke requires the build output matching the intended deployment.

## Browser timings

The browser records fixed-name User Timing measurements. Nothing is sent to a server, persisted, or tagged with URLs, account identifiers or financial data.

| Entry                               | Interval                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `money-manager:session`             | Session request, JSON decoding and validation                                          |
| `money-manager:route`               | Owner code imports and initial router preparation                                      |
| `money-manager:snapshot-download`   | Snapshot request through JSON decoding                                                 |
| `money-manager:snapshot-validation` | Response schema validation                                                             |
| `money-manager:ledger-ready`        | Navigation start until the owner shell has committed and received two animation frames |

Ledger readiness is a paint-opportunity approximation, not LCP or proof that every background request is finished. It is recorded once per document, only when the owner shell mounts; sign-in, client portal and agent-consent pages do not produce it. Phase entries can repeat on retries, development StrictMode checks, or later snapshot loads. Failed attempts also record elapsed time. Do not sum overlapping phases or describe them as successful-load percentiles without filtering successful visits.

In the browser console after a successful owner visit:

```js
console.table(
  performance
    .getEntriesByType("measure")
    .filter(({ name }) => name.startsWith("money-manager:"))
    .map(({ name, startTime, duration }) => ({
      phase: name,
      startMs: Math.round(startTime),
      durationMs: Math.round(duration),
    })),
);
```

For a baseline, collect at least 20 successful cold-cache visits and 20 repeat visits on the same desktop/network, recording the two cohorts separately. Use the browser's cache-disabled setting for cold visits; restore normal caching for repeat visits. Compare the median and p95 ledger-ready times, phase timings and snapshot Resource Timing sizes. Record browser, machine, connection and dataset size with the results. Do not infer production timings from jsdom tests or local component benchmarks. No authenticated production baseline has been collected by this change.
