# Reusable Admin QA

`pnpm qa:admin` builds the web app and drives the production Admin routes with Playwright against a
fictional, method-aware API on a loopback fixture server. It never logs in, contacts Discord, or
calls a payment provider.

## Run

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm qa:admin:unit
pnpm qa:admin
```

The run uses the Chromium version from the locked Playwright package. A diagnostic run may opt into
an existing browser with `--browser-executable=/absolute/path/to/chromium`; the report labels it as
non-pinned and records its actual version. There is no automatic browser fallback.

```sh
pnpm qa:admin --list
pnpm qa:admin --scenario=SCENARIO_ID
pnpm qa:admin --prebuilt --output=.artifacts/admin-qa-rerun
```

`--prebuilt` skips the build only when explicitly requested; the caller must ensure `dist-admin` and
`dist/server` match the source under test. Unknown scenario IDs and arguments fail.

## Evidence

Reports are written to `.artifacts/admin-qa/report.json`. Status is `pass`, `fail`, `blocked` (setup
prevented a selected scenario from running) or `not-run` (not selected). Exit code 0 means all
selected scenarios passed, 1 means a failure, and 2 means setup was blocked or no scenario passed.
A failing scenario also writes a screenshot and Playwright trace when possible; open one with
`pnpm exec playwright show-trace .artifacts/admin-qa/SCENARIO_ID.trace.zip`.

Use fictional data and credentials in fixtures. These scenarios exercise UI behaviour with fixture
roles; they do not verify backend authorization, Discord permissions or delivery, live billing,
OAuth, real storage, or concurrency across backend requests.
