import { createFileRoute } from "@tanstack/react-router";
import { guildRouteOptions } from "../../../../../admin/routes/guild-route-options";
import { loadWardogsGoldRoute } from "../../../../../admin/lib/admin-route-loaders";

export const Route = createFileRoute("/admin/_dashboard/$guildId/wardogs-gold")(
  guildRouteOptions({
    path: "wardogs-gold",
    loader: loadWardogsGoldRoute,
    page: {
      load: () => import("../../../../../admin/components/admin-wardogs-gold-page"),
      exportName: "AdminWardogsGoldPage",
    },
  }),
);
