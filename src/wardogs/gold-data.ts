import { z } from "zod";
import { GOLD_DAY_MS, WARDOGS_SERVER_LIST_URL } from "./gold-status";

const GOLD_CACHE_MS = 5 * 60 * 1000;
const count = z.int().nonnegative();
const goldDay = count.max(8_640_000_000_000_000).refine((value) => value % GOLD_DAY_MS === 0);
const goldPrice = z.int().positive();
const goldStatusSchema = z.object({
  latest: z.object({ ts: goldDay, price: goldPrice }),
  points: z
    .array(z.tuple([goldDay, goldPrice]))
    .optional()
    .catch(undefined),
});

type WardogsGoldPrice = z.infer<typeof goldStatusSchema>["latest"];
export interface WardogsGoldStatus {
  latest: WardogsGoldPrice;
  history: WardogsGoldPrice[];
}

export async function fetchWardogsGold(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("User-Agent", "HAF Bot (https://github.com/rogersau/hafbot)");
  return fetcher(url, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(5_000) });
}

export function createWardogsGoldData(
  options: {
    goldApiKey?: string;
    fetcher?: typeof fetch;
    now?: () => number;
  } = {},
) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const goldApiKey = options.goldApiKey?.trim();
  let goldCache: { status: WardogsGoldStatus; expiresAtMs: number } | undefined;
  let pendingGold: Promise<WardogsGoldStatus> | undefined;

  async function fetchGoldStatus(key: string): Promise<WardogsGoldStatus> {
    const response = await fetchWardogsGold(fetcher, `${WARDOGS_SERVER_LIST_URL}/api/gold-bars`, {
      headers: { Accept: "application/json", "X-API-Key": key },
    });
    if (!response.ok) throw new Error("WARDOGS Server List request failed");
    const { latest, points } = goldStatusSchema.parse(await response.json());
    const checkedAtMs = now();
    const nextUtcDay = (Math.floor(checkedAtMs / GOLD_DAY_MS) + 1) * GOLD_DAY_MS;
    if (latest.ts >= nextUtcDay) throw new Error("WARDOGS Server List returned a future price");
    const history = new Map(
      (points ?? []).filter(([ts]) => ts >= latest.ts - 6 * GOLD_DAY_MS && ts < latest.ts),
    );
    history.set(latest.ts, latest.price);
    const status = {
      latest,
      history: [...history]
        .sort(([left], [right]) => left - right)
        .map(([ts, price]) => ({ ts, price })),
    };
    goldCache = { status, expiresAtMs: Math.min(checkedAtMs + GOLD_CACHE_MS, nextUtcDay) };
    return status;
  }

  return {
    goldAvailable: Boolean(goldApiKey),
    async readGoldStatus(): Promise<WardogsGoldStatus | null> {
      if (!goldApiKey) return null;
      if (goldCache && now() < goldCache.expiresAtMs) return goldCache.status;
      pendingGold ??= fetchGoldStatus(goldApiKey).finally(() => {
        pendingGold = undefined;
      });
      return pendingGold;
    },
  };
}

export type WardogsGoldData = ReturnType<typeof createWardogsGoldData>;
