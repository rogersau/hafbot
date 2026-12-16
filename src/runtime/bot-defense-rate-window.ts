interface BotDefenseRateEntry {
  channelId: string;
  messageFingerprint: string;
  messageTimestampMs: number;
}

interface BotDefenseRateState {
  guildId: string;
  entries: BotDefenseRateEntry[];
  windowMs: number | null;
}

export interface BotDefenseRateWindowOptions {
  maxKeys?: number;
  maxEntries?: number;
  maxEntriesPerKey?: number;
}

export interface BotDefenseRateWindow {
  recordRateMessage(
    guildId: string,
    userId: string,
    channelId: string,
    messageFingerprint: string,
    messageTimestampMs: number,
  ): void;
  listMatchingMessageChannelsInWindow(
    guildId: string,
    userId: string,
    messageFingerprint: string,
    windowMs: number,
    nowMs: number,
  ): string[];
}

const DEFAULT_MAX_KEYS = 10_000;
const DEFAULT_MAX_ENTRIES = 50_000;
const DEFAULT_MAX_ENTRIES_PER_KEY = 1_000;

/**
 * Bounded in-memory sliding window for Bot Defense rate detection.
 *
 * Replaces the former persisted rate-window table: entries live
 * only for the current process and are pruned on read/write once they fall
 * behind the window last queried for that member. Total keys and entries are
 * capped (oldest members/entries evicted first) so memory stays tiny no
 * matter how many distinct members are tracked. All operations are
 * synchronous, so a record followed by a list is atomic within the process.
 */
export function createBotDefenseRateWindow(
  options: BotDefenseRateWindowOptions = {},
): BotDefenseRateWindow {
  const maxKeys = readPositiveInteger(options.maxKeys, DEFAULT_MAX_KEYS, "maxKeys");
  const maxEntries = readPositiveInteger(options.maxEntries, DEFAULT_MAX_ENTRIES, "maxEntries");
  const maxEntriesPerKey = readPositiveInteger(
    options.maxEntriesPerKey,
    DEFAULT_MAX_ENTRIES_PER_KEY,
    "maxEntriesPerKey",
  );
  const states = new Map<string, BotDefenseRateState>();
  let totalEntries = 0;

  const touch = (key: string, state: BotDefenseRateState): void => {
    states.delete(key);
    states.set(key, state);
  };

  const dropKey = (key: string): void => {
    const state = states.get(key);
    if (!state) return;
    totalEntries -= state.entries.length;
    states.delete(key);
  };

  const prune = (key: string, state: BotDefenseRateState, cutoffMs: number): void => {
    const kept = state.entries.filter((entry) => entry.messageTimestampMs >= cutoffMs);
    totalEntries -= state.entries.length - kept.length;
    state.entries = kept;
    if (kept.length === 0) dropKey(key);
  };

  const dropOldestEntry = (key: string, state: BotDefenseRateState): void => {
    let oldestIndex = 0;
    for (let index = 1; index < state.entries.length; index += 1) {
      if (
        state.entries[index]!.messageTimestampMs < state.entries[oldestIndex]!.messageTimestampMs
      ) {
        oldestIndex = index;
      }
    }
    state.entries.splice(oldestIndex, 1);
    totalEntries -= 1;
    if (state.entries.length === 0) dropKey(key);
  };

  const enforceBounds = (currentKey: string): void => {
    while (states.size > maxKeys) {
      const oldestKey = states.keys().next().value as string | undefined;
      if (oldestKey === undefined || oldestKey === currentKey) break;
      dropKey(oldestKey);
    }
    while (totalEntries > maxEntries) {
      const oldestKey = states.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      if (oldestKey === currentKey) {
        const state = states.get(oldestKey);
        if (!state) break;
        dropOldestEntry(oldestKey, state);
      } else {
        dropKey(oldestKey);
      }
    }
  };

  return {
    recordRateMessage(guildId, userId, channelId, messageFingerprint, messageTimestampMs) {
      const key = `${guildId}:${userId}`;
      let state = states.get(key);
      if (!state) {
        state = { guildId, entries: [], windowMs: null };
        states.set(key, state);
      } else {
        touch(key, state);
      }
      if (state.windowMs !== null) {
        prune(key, state, messageTimestampMs - state.windowMs);
        if (!states.has(key)) {
          state = { guildId, entries: [], windowMs: state.windowMs };
          states.set(key, state);
        }
      }
      state.entries.push({ channelId, messageFingerprint, messageTimestampMs });
      totalEntries += 1;
      while (state.entries.length > maxEntriesPerKey) dropOldestEntry(key, state);
      enforceBounds(key);
    },

    listMatchingMessageChannelsInWindow(guildId, userId, messageFingerprint, windowMs, nowMs) {
      const key = `${guildId}:${userId}`;
      const state = states.get(key);
      if (!state) return [];
      touch(key, state);
      state.windowMs = windowMs;
      const cutoffMs = nowMs - windowMs;
      prune(key, state, cutoffMs);
      if (!states.has(key)) return [];
      const channels = new Set<string>();
      for (const entry of state.entries) {
        if (
          entry.messageFingerprint === messageFingerprint &&
          entry.messageTimestampMs >= cutoffMs &&
          entry.messageTimestampMs <= nowMs
        ) {
          channels.add(entry.channelId);
        }
      }
      return [...channels];
    },
  };
}

function readPositiveInteger(value: number | undefined, fallback: number, name: string): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return result;
}
