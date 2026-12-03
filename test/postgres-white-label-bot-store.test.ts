import assert from "node:assert/strict";
import test from "node:test";

import { createGuildBrandingResolver } from "../src/runtime/guild-branding";
import { createPostgresWhiteLabelBotStore } from "../src/runtime/postgres/postgres-white-label-bot-store";
import type { WhiteLabelBot } from "../src/types";
import { withFreshPostgres } from "./support/postgres";

test(
  "PostgreSQL White-Label identity stays active during replacement staging and follows explicit retirement",
  { skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured" },
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresWhiteLabelBotStore(database);
      const branding = createGuildBrandingResolver(store);
      const active: WhiteLabelBot = {
        guildId: "guild-1",
        applicationId: "app-old",
        botUserId: "bot-old",
        displayName: "Current Helper",
        brandFooterText: "Current brand",
        status: "active",
        tokenSecretRef: "CURRENT_BOT_TOKEN",
        createdAtMs: 100,
        updatedAtMs: 100,
      };
      const pending: WhiteLabelBot = {
        ...active,
        applicationId: "app-new",
        botUserId: "bot-new",
        displayName: "Replacement Helper",
        brandFooterText: "Replacement brand",
        status: "pending_install",
        tokenSecretRef: "REPLACEMENT_BOT_TOKEN",
        createdAtMs: 200,
        updatedAtMs: 200,
      };
      await store.upsertWhiteLabelBot(active);
      await store.upsertWhiteLabelBot(pending);

      assert.deepEqual(await store.readWhiteLabelBot(active.guildId), active);
      assert.equal(await branding.resolveBotDisplayName(active.guildId), active.displayName);
      assert.equal(await branding.resolveFooterText(active.guildId), active.brandFooterText);

      // A later failed replacement or cleanup update also cannot change the serving identity.
      for (const status of ["suspended", "decommissioning", "decommissioned"] as const) {
        await store.upsertWhiteLabelBot({ ...pending, status, updatedAtMs: 300 });
        assert.deepEqual(await store.readWhiteLabelBot(active.guildId), active);
      }

      await store.upsertWhiteLabelBot(pending);
      const retired = { ...active, status: "decommissioned" as const, updatedAtMs: 400 };
      await store.upsertWhiteLabelBot(retired);
      assert.deepEqual(await store.readWhiteLabelBot(active.guildId), pending);
      assert.equal(await branding.resolveBotDisplayName(active.guildId), "HAF Bot");

      const replacement = { ...pending, status: "active" as const, updatedAtMs: 500 };
      await store.upsertWhiteLabelBot(replacement);
      await store.upsertWhiteLabelBot({ ...retired, updatedAtMs: 600 });
      assert.deepEqual(await store.readWhiteLabelBot(active.guildId), replacement);
      assert.equal(await branding.resolveFooterText(active.guildId), replacement.brandFooterText);
      const rows = await database.query(
        "SELECT bot_user_id FROM white_label_bots ORDER BY bot_user_id",
      );
      assert.deepEqual(rows, [{ bot_user_id: "bot-new" }, { bot_user_id: "bot-old" }]);
      assert.equal(await store.readWhiteLabelBot("other-guild"), null);
    });
  },
);
