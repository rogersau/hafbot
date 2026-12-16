import { createFileRoute } from "@tanstack/react-router";
import { handleAdminApiRequest } from "../../../admin-api";

export const Route = createFileRoute("/admin/api/$")({
  server: {
    handlers: {
      ANY: handleAdminApiRequest,
    },
  },
});
