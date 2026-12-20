import { z } from "zod";
import { GOLD_POST_FORMATS, isGoldVoiceFormat } from "../wardogs/gold-status";

export const snowflake = z.string().regex(/^\d{1,20}$/);
const ids = z.array(snowflake).max(25).default([]);
const text = z.string().trim().min(1).max(1800);
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);

export const customReplySchema = z.object({
  id,
  enabled: z.boolean().default(false),
  trigger: z.string().trim().min(1).max(100),
  match: z.enum(["exact", "prefix", "contains"]).default("exact"),
  response: text,
  channelIds: ids,
  requiredRoleIds: ids,
  cooldownSeconds: z.number().int().min(5).max(86400).default(30),
});
export const recurringMessageSchema = z.object({
  id,
  enabled: z.boolean().default(false),
  channelId: snowflake,
  content: text,
  intervalMinutes: z.number().int().min(15).max(43200),
  startsAtMs: z.number().int().positive().max(8_640_000_000_000_000),
  notifyRoleIds: ids,
});

export const goldVoiceFormatSchema = z
  .string()
  .trim()
  .refine(
    isGoldVoiceFormat,
    "Enter a single-line name of up to 100 characters. You can use {price}, {change}, or {date}.",
  );
export const goldPostFormatSchema = z.enum(GOLD_POST_FORMATS);

export const automationConfigSchema = z.object({
  enabled: z.boolean().default(false),
  commands: z.array(customReplySchema).max(50).default([]),
  schedules: z.array(recurringMessageSchema).max(10).default([]),
  wardogsGoldChannelId: snowflake.nullable().optional(),
  wardogsGoldVoiceChannelId: snowflake.nullable().optional(),
  wardogsGoldVoiceFormat: goldVoiceFormatSchema.optional(),
  wardogsGoldPostFormat: goldPostFormatSchema.optional(),
});
export const communityConfigSchemas = {
  automation: automationConfigSchema,
};
export type CommunityFeature = keyof typeof communityConfigSchemas;
export type AutomationConfig = z.infer<typeof automationConfigSchema>;
export type CommunityConfig = AutomationConfig;
export interface ConfigSnapshot {
  config: AutomationConfig;
  revision: number;
}
export interface CommunityMessage {
  guildId: string;
  channelId: string;
  messageId: string;
  userId: string;
  content: string;
  eventKey: string;
  receivedAtMs: number;
}
export class CommunityToolsError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function parseCommunityConfig(feature: CommunityFeature, value: unknown): CommunityConfig {
  const result = communityConfigSchemas[feature].safeParse(value);
  if (!result.success)
    throw new CommunityToolsError(
      "Check the settings, text lengths, IDs and limits before saving.",
    );
  const config = result.data;
  const entries = [...config.commands, ...config.schedules];
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length)
    throw new CommunityToolsError("Each item needs a different ID.");
  return config;
}

export function matchesReply(
  content: string,
  trigger: string,
  mode: "exact" | "prefix" | "contains",
): boolean {
  const normalized = content.normalize("NFKC").trim().toLocaleLowerCase("en-US");
  const match = trigger.normalize("NFKC").trim().toLocaleLowerCase("en-US");
  return mode === "exact"
    ? normalized === match
    : mode === "prefix"
      ? normalized.startsWith(match)
      : normalized.includes(match);
}

export function recurringOccurrence(
  nowMs: number,
  startsAtMs: number,
  intervalMinutes: number,
): number | null {
  if (nowMs < startsAtMs) return null;
  const intervalMs = intervalMinutes * 60000;
  const occurrence = startsAtMs + Math.floor((nowMs - startsAtMs) / intervalMs) * intervalMs;
  return nowMs - occurrence <= 5 * 60000 ? occurrence : null;
}
