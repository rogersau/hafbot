# Independent Docker installation

Follow [the self-hosting guide](../../docs-site/self-hosting.md). Build from source with
`compose.yaml` plus `compose.source.yaml`, or run a tested release image with `compose.yaml`
alone. Add `compose.tunnel.yaml` only for a containerized Tunnel connector. Private credentials
stay in the ignored `.env` and `tunnel-token`.

Managed PostgreSQL must use `sslmode=verify-full`; disable the Docker-only TLS exception.

To validate these Compose overlays and rehearse the self-hosted bring-up and activation flow without
live secrets, run `pnpm run self-host:rehearsal` (or `node scripts/self-host-rehearsal.mjs --docker haf-bot:self-host`
against a built image).
