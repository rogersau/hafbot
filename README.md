<p align="center">
  <img src="assets/discordbanner.png" alt="HAF Bot" width="100%" />
</p>

<h1 align="center">HAF Bot</h1>

<p align="center">
  <strong>Open-source, self-hostable Discord bot &amp; web admin dashboard for gaming communities.</strong><br />
  Tickets, Steam/Xbox/PlayStation player links, LFG, clans, events, moderation, and game-server integrations. Built with Node.js, TypeScript, and PostgreSQL.
</p>

<p align="center">
  <a href="https://docs.hafbot.xyz">Documentation</a> &middot;
  <a href="docs-site/self-hosting.md">Self-Host Guide</a> &middot;
  <a href="https://github.com/rogersau/hafbot/releases">Releases</a> &middot;
  <a href="https://hafbot.xyz">Hosted Service</a>
</p>

---

## Features

- **Tickets &amp; Moderation:** Multi-panel support tickets with intake forms, staff claiming, transcripts, private Evidence Vault, and Ban Cases for appeals and game-server ban feeds.
- **Player Identity &amp; Verification:** Link Discord members to Steam, Xbox, or PlayStation accounts, and gate servers with Discord-button, Turnstile, or Steam-link verification.
- **Community Workflows:** LFG (Looking for Group) posts, persistent Clans, Marketplace listings, scheduled Events, Suggestions, and Reaction Roles.
- **Anti-Spam &amp; Automation:** Bot Defense (honeypot &amp; rate detection), reaction limits &amp; emoji blocklists, mention protection, image rules, timed roles, managed bot panels, and private guild audit logs.
- **Game Server Integrations:** Live player counts, DayZ / CFTools server levels, and external webhook routing into Discord.
- **Web Admin Dashboard:** Configure everything from a browser with save/publish workflows, setup checks, and built-in troubleshooting.

<p align="center">
  <img src="docs-site/public/images/generated/admin-overview.png" alt="HAF Bot Admin Dashboard" width="100%" />
</p>

---

## Self-Host with Docker

Set `HAF_DEPLOYMENT_MODE=self-hosted` to enable all core features on your own infrastructure with no hosted subscription required. You only need your own Discord application, PostgreSQL, and S3-compatible object storage (such as Cloudflare R2).

```sh
git clone https://github.com/rogersau/hafbot.git
cd hafbot/infra/self-host
cp .env.example .env
chmod 600 .env
# Fill in your Discord, auth/signing, PostgreSQL, and S3/R2 credentials
docker compose -f compose.yaml -f compose.source.yaml build app
docker compose -f compose.yaml -f compose.source.yaml up -d --wait
```

Startup automatically initializes an empty PostgreSQL database from [`schema/postgres.sql`](schema/postgres.sql). Pre-built Linux `amd64` container archives are also published on [GitHub Releases](https://github.com/rogersau/hafbot/releases).

- Full walkthrough (Discord command registration, Cloudflare Tunnel, R2 storage, backups, updates): [Self-host with Docker](docs-site/self-hosting.md)
- Using Cloudflare Tunnel, R2, and Pages: [Deploy with Cloudflare](docs-site/deploy-cloudflare.md)
- Don't want to run your own server? A separately operated hosted version is available at [hafbot.xyz](https://hafbot.xyz).

---

## Tech Stack

- **Runtime:** Node.js 22, TypeScript, Discord Gateway &amp; Interactions
- **Database &amp; Storage:** PostgreSQL (`schema/postgres.sql`), S3 / Cloudflare R2 / Azure Blob
- **Admin UI:** React, TanStack Start / Router, Tailwind CSS
- **Docs:** VitePress ([docs.hafbot.xyz](https://docs.hafbot.xyz))

---

## Local Development

Uses the Node and pnpm versions pinned in [`.node-version`](.node-version) and [`package.json`](package.json).

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm exec playwright install chromium

pnpm build
pnpm typecheck
pnpm test
pnpm docs:build
```

To run the PostgreSQL contract suite against a disposable local `*_test` database:

```sh
TEST_POSTGRES_URL=postgresql://user:pass@127.0.0.1:5432/haf_test pnpm test:postgres
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [docs/architecture-audit.md](docs/architecture-audit.md) for architecture details and contribution guidelines.

---

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
