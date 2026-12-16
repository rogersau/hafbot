interface MentionProtectionBurstEntry {
  messageId: string;
  messageTimestampMs: number;
}

interface MentionProtectionBurstState {
  guildId: string;
  entries: MentionProtectionBurstEntry[];
}

export interface MentionProtectionBurstWindowOptions {
  maxKeys?: number;
  maxEntries?: number;
  maxEntriesPerKey?: number;
}

export interface MentionProtectionBurstWindow {
  recordBurstMessage(input: {
    guildId: string;
    userId: string;
    messageId: string;
    messageTimestampMs: number;
    windowMs: number;
  }): number;
  clearBurstWindow(guildId: string): void;
}

const DEFAULT_MAX_KEYS = 10_000;
const DEFAULT_MAX_ENTRIES = 50_000;
const DEFAULT_MAX_ENTRIES_PER_KEY = 1_000;

/**
 * Bounded in-memory sliding window for Mention Protection burst detection.
 *
 * Replaces the former persisted burst-events table: entries live
 * only for the current process and are pruned on every recording once they
 * fall behind that recording's window. Messages are deduplicated by message
 * id per member (a repeat recording keeps the original timestamp, matching
 * the former primary-key conflict behaviour). Total keys and entries are
 * capped (oldest members/entries evicted first) so memory stays tiny no
 * matter how many distinct members are tracked. All operations are
 * synchronous, so concurrent recordings for a member count sequentially.
 */
export function createMentionProtectionBurstWindow(
  options: MentionProtectionBurstWindowOptions = {},
): MentionProtectionBurstWindow {
  const maxKeys = readPositiveInteger(options.maxKeys, DEFAULT_MAX_KEYS, "maxKeys");
  const maxEntries = readPositiveInteger(options.maxEntries, DEFAULT_MAX_ENTRIES, "maxEntries");
  const maxEntriesPerKey = readPositiveInteger(
    options.maxEntriesPerKey,
    DEFAULT_MAX_ENTRIES_PER_KEY,
    "maxEntriesPerKey",
  );
  const states = new Map<string, MentionProtectionBurstState>();
  let totalEntries = 0;

  const touch = (key: string, state: MentionProtectionBurstState): void => {
    states.delete(key);
    states.set(key, state);
  };

  const dropKey = (key: string): void => {
    const state = states.get(key);
    if (!state) return;
    totalEntries -= state.entries.length;
    states.delete(key);
  };

  const dropOldestEntry = (key: string, state: MentionProtectionBurstState): void => {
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
    recordBurstMessage(input) {
      const key = `${input.guildId}:${input.userId}`;
      let state = states.get(key);
      if (!state) {
        state = { guildId: input.guildId, entries: [] };
        states.set(key, state);
      } else {
        touch(key, state);
      }
      const cutoffMs = input.messageTimestampMs - input.windowMs;
      const duplicate = state.entries.some((entry) => entry.messageId === input.messageId);
      if (!duplicate) {
        state.entries.push({
          messageId: input.messageId,
          messageTimestampMs: input.messageTimestampMs,
        });
        totalEntries += 1;
      }
      const kept = state.entries.filter((entry) => entry.messageTimestampMs >= cutoffMs);
      totalEntries -= state.entries.length - kept.length;
      state.entries = kept;
      if (kept.length === 0) {
        dropKey(key);
        return 0;
      }
      while (state.entries.length > maxEntriesPerKey) dropOldestEntry(key, state);
      if (!states.has(key)) return 0;
      enforceBounds(key);
      if (!states.has(key)) return 0;
      let count = 0;
      for (const entry of state.entries) {
        if (
          entry.messageTimestampMs >= cutoffMs &&
          entry.messageTimestampMs <= input.messageTimestampMs
        ) {
          count += 1;
        }
      }
      return count;
    },

    clearBurstWindow(guildId) {
      for (const [key, state] of states) {
        if (state.guildId === guildId) dropKey(key);
      }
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
