import { useCallback } from "react";
import { describeError } from "../lib/api";
import { useAdminRead } from "./use-admin-read";

async function loadGuildDirectory(refresh = false) {
  const { crossCuttingClient } = await import("../generated/admin-client/cross-cutting");
  return crossCuttingClient.guildDirectory({
    refresh: refresh ? "1" : undefined,
  });
}

export function useGuildDirectory(enabled: boolean) {
  const { read, data, error } = useAdminRead(
    enabled ? JSON.stringify(["guild-directory"]) : null,
    () => loadGuildDirectory(),
    { shared: true, revalidate: true },
  );
  const refreshGuildDirectory = useCallback(async () => {
    await read?.refresh(() => loadGuildDirectory(true)).catch(() => undefined);
  }, [read]);

  return {
    guildDirectory: data?.guilds ?? null,
    guildLookupError: error ? describeError(error) : null,
    refreshGuildDirectory,
  };
}
