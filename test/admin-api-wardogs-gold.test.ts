import assert from "node:assert/strict";
import test from "node:test";
import type { CommunityToolsService } from "../src/community-tools/service";
import { createWardogsGoldData } from "../src/wardogs/gold-data";
import { DEFAULT_GOLD_VOICE_FORMAT, type GoldPostFormat } from "../src/wardogs/gold-status";
import { createAdminApiHandler } from "./helpers/admin-api";

test("WARDOGS gold admin API enforces guild read/write access and validates gold settings", async () => {
  const calls: unknown[] = [];
  let goldChannelId: string | null = null;
  let goldVoiceChannelId: string | null = null;
  let goldVoiceFormat = DEFAULT_GOLD_VOICE_FORMAT;
  let goldPostFormat: GoldPostFormat = "full";
  const communityTools = {
    async readWardogsGoldSettings(guildId: string) {
      calls.push(["read", guildId]);
      return { goldChannelId, goldVoiceChannelId, goldVoiceFormat, goldPostFormat };
    },
    async configureWardogsGold(
      guildId: string,
      channelId: string | null | undefined,
      voiceChannelId: string | null | undefined,
      formats: { voiceFormat?: string; postFormat?: GoldPostFormat },
    ) {
      calls.push(["gold", guildId, channelId, voiceChannelId, formats]);
      if (channelId !== undefined) goldChannelId = channelId;
      if (voiceChannelId !== undefined) goldVoiceChannelId = voiceChannelId;
      goldVoiceFormat = formats.voiceFormat ?? goldVoiceFormat;
      goldPostFormat = formats.postFormat ?? goldPostFormat;
    },
  } as unknown as CommunityToolsService;
  const handler = createAdminApiHandler({
    stores: {} as never,
    discordBotToken: "fixture-token",
    communityTools,
    wardogsGold: createWardogsGoldData(),
    adminAccess: {
      authorize: async (request, requirement) => {
        if (
          requirement.guildId === "100" &&
          (requirement.mode === "read" || request.headers.has("x-test-admin"))
        )
          return { ok: true };
        return { ok: false, error: { _tag: "Forbidden", message: "Forbidden" } };
      },
    },
  });
  const url = new URL("https://haf.example/admin/api/wardogs/gold");
  const read = async (guildId: string) => {
    const target = new URL(url);
    target.searchParams.set("guildId", guildId);
    return handler(new Request(target), target);
  };
  const post = (body: Record<string, unknown>, admin = false) =>
    handler(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(admin ? { "x-test-admin": "1" } : {}) },
        body: JSON.stringify({ guildId: "100", ...body }),
      }),
      url,
    );

  assert.equal((await read("200")).status, 403);
  assert.equal((await post({ channelId: "110" })).status, 403);
  assert.equal((await post({}, true)).status, 400);
  assert.equal((await post({ channelId: "110", extra: true }, true)).status, 400);
  assert.deepEqual(calls, []);

  const initial = await read("100");
  assert.equal(initial.status, 200);
  assert.deepEqual(await initial.json(), {
    enabled: true,
    canWrite: false,
    goldAvailable: false,
    gold: null,
    goldChannelId: null,
    goldVoiceChannelId: null,
    goldVoiceFormat: DEFAULT_GOLD_VOICE_FORMAT,
    goldPostFormat: "full",
  });

  assert.equal((await post({ channelId: "110" }, true)).status, 200);
  const voice = { voiceChannelId: "111" };
  assert.equal((await post(voice)).status, 403);
  assert.equal((await post({ voiceChannelId: "not-a-channel" }, true)).status, 400);
  const saved = await post(voice, true);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), {
    goldChannelId: "110",
    goldVoiceChannelId: "111",
    goldVoiceFormat: DEFAULT_GOLD_VOICE_FORMAT,
    goldPostFormat: "full",
  });

  const formats = { voiceFormat: "Gold {price} ({change})", postFormat: "chart" };
  assert.equal((await post(formats)).status, 403);
  assert.equal((await post({ voiceFormat: "{count}" }, true)).status, 400);
  assert.equal((await post({ postFormat: "unknown" }, true)).status, 400);
  const savedFormats = await post(formats, true);
  assert.equal(savedFormats.status, 200);
  assert.deepEqual(await savedFormats.json(), {
    goldChannelId: "110",
    goldVoiceChannelId: "111",
    goldVoiceFormat: formats.voiceFormat,
    goldPostFormat: formats.postFormat,
  });

  assert.deepEqual(calls, [
    ["read", "100"],
    ["gold", "100", "110", undefined, { voiceFormat: undefined, postFormat: undefined }],
    ["read", "100"],
    ["gold", "100", undefined, "111", { voiceFormat: undefined, postFormat: undefined }],
    ["read", "100"],
    ["gold", "100", undefined, undefined, formats],
    ["read", "100"],
  ]);
});
