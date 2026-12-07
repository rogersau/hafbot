/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Test compiled via tsconfig.tests.json.
import test from "node:test";
import { renderToString } from "react-dom/server";

import { CommandPalette, type CommandPaletteItem } from "../src/admin/components/command-palette";
import { resolveAdminCommandPaletteHref } from "../src/admin/components/admin-command-palette";

const items: CommandPaletteItem[] = [
  { id: "page:tickets", label: "Tickets", group: "pages", keywords: ["support"] },
  { id: "page:marketplace", label: "Marketplace", group: "pages" },
  { id: "resource:guild:2", label: "Alpha Server", group: "resources", keywords: ["alpha"] },
  { id: "recent:last-ticket", label: "Last closed ticket", group: "recent", hint: "↵" },
];

test("AdminCommandPalette resolves only pages, servers, and supplied recent actions", () => {
  const recentActions = [
    { id: "ticket-42", label: "Last ticket", href: "/admin/tickets?ticket=42" },
  ];

  assert.equal(
    resolveAdminCommandPaletteHref("page:/admin/tickets", "workspace-1", "guild-1"),
    "/admin/guild-1/tickets?workspaceId=workspace-1",
  );
  assert.equal(
    resolveAdminCommandPaletteHref("guild:guild-2", "workspace-1", "guild-1"),
    "/admin/guild-2?workspaceId=workspace-1",
  );
  assert.equal(
    resolveAdminCommandPaletteHref("recent:ticket-42", "workspace-1", "guild-1", recentActions),
    "/admin/tickets?ticket=42",
  );
  assert.equal(resolveAdminCommandPaletteHref("resource:channel:123", "w", "g"), null);
  assert.equal(resolveAdminCommandPaletteHref("resource:role:456", "w", "g"), null);
});

test("CommandPalette renders nothing when closed", () => {
  const html = renderToString(
    <CommandPalette
      open={false}
      items={items}
      onSelect={() => undefined}
      onDismiss={() => undefined}
    />,
  );

  assert.equal(html, "");
});
