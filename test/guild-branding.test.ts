import assert from "node:assert/strict";
import { test } from "node:test";
import { createGuildBrandingResolver } from "../src/runtime/guild-branding";

test("createGuildBrandingResolver always returns default HAF branding", async () => {
  const resolver = createGuildBrandingResolver();
  assert.equal(await resolver.resolveFooterText("guild-1"), "hafbot.xyz");
  assert.equal(await resolver.resolveFooterText(undefined), "hafbot.xyz");
  assert.equal(await resolver.resolveBotDisplayName("guild-1"), "HAF Bot");
  assert.equal(await resolver.resolveBotDisplayName(undefined), "HAF Bot");
});
