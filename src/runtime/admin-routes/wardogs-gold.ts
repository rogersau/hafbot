import { z } from "zod";
import {
  CommunityToolsError,
  goldPostFormatSchema,
  goldVoiceFormatSchema,
  snowflake,
} from "../../community-tools/config";
import type { WardogsGoldStatus } from "../../wardogs/gold-data";
import type { GoldPostFormat } from "../../wardogs/gold-status";
import { DiscordApiError } from "../../discord/client";
import { defineRoute, type Route } from "../admin-route-registry";
import { bodyGuildScopedAccess, guildScopedAccess } from "../admin-route-guards";
import type { AdminRoutesOptions } from "./index";

export interface WardogsGoldDashboard {
  enabled: boolean;
  canWrite: boolean;
  goldAvailable: boolean;
  gold: WardogsGoldStatus | null;
  goldChannelId: string | null;
  goldVoiceChannelId: string | null;
  goldVoiceFormat: string;
  goldPostFormat: GoldPostFormat;
}

const scope = z.object({ guildId: snowflake });
const path = "/admin/api/wardogs/gold";

export function createWardogsGoldAdminRoutes(
  options: Pick<AdminRoutesOptions, "adminAccess" | "features" | "wardogsGold" | "communityTools">,
): Route<any, any, Response>[] {
  const { communityTools } = options;
  if (!communityTools) return [];
  const runtime = options.features?.wardogsGold === false ? undefined : options.wardogsGold;
  return [
    defineRoute({
      method: "GET",
      path,
      query: scope,
      access: guildScopedAccess("read"),
      handler: async ({ query, request }) => {
        const [settings, gold, writeAccess] = await Promise.all([
          communityTools.readWardogsGoldSettings(query.guildId),
          runtime?.readGoldStatus().catch(() => null) ?? null,
          options.adminAccess.authorize(request, {
            guildId: query.guildId,
            mode: "write",
          }),
        ]);
        return Response.json({
          enabled: Boolean(runtime),
          canWrite: writeAccess.ok,
          goldAvailable: runtime?.goldAvailable ?? false,
          gold,
          goldChannelId: settings.goldChannelId,
          goldVoiceChannelId: settings.goldVoiceChannelId,
          goldVoiceFormat: settings.goldVoiceFormat,
          goldPostFormat: settings.goldPostFormat,
        } satisfies WardogsGoldDashboard);
      },
    }),
    defineRoute({
      method: "POST",
      path,
      access: bodyGuildScopedAccess("write"),
      maxBodyBytes: 4096,
      body: scope
        .extend({
          channelId: snowflake.nullable().optional(),
          voiceChannelId: snowflake.nullable().optional(),
          voiceFormat: goldVoiceFormatSchema.optional(),
          postFormat: goldPostFormatSchema.optional(),
        })
        .strict()
        .refine(({ channelId, voiceChannelId, voiceFormat, postFormat }) =>
          [channelId, voiceChannelId, voiceFormat, postFormat].some((value) => value !== undefined),
        ),
      handler: async ({ body }) => {
        if (!runtime) {
          return Response.json({ error: "WARDOGS gold updates are unavailable." }, { status: 503 });
        }
        try {
          await communityTools.configureWardogsGold(
            body.guildId,
            body.channelId,
            body.voiceChannelId,
            { voiceFormat: body.voiceFormat, postFormat: body.postFormat },
          );
          return Response.json(await communityTools.readWardogsGoldSettings(body.guildId));
        } catch (error) {
          if (error instanceof CommunityToolsError) {
            return Response.json({ error: error.message }, { status: error.status });
          }
          if (error instanceof DiscordApiError && [403, 404].includes(error.status)) {
            return Response.json(
              {
                error: body.voiceChannelId
                  ? "Check that HAF Bot can access the selected Discord channels."
                  : "HAF Bot needs access to view and post in the selected channel.",
              },
              { status: 409 },
            );
          }
          throw error;
        }
      },
    }),
  ];
}
