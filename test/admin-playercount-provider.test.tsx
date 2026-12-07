import assert from "node:assert/strict";
import test from "node:test";
import { withAdminDom } from "./support/admin-dom";

test("Player Count exposes the Steam query fields for a new server", async () => {
  await withAdminDom(async ({ render, click, container }) => {
    globalThis.fetch = async () =>
      Response.json({
        checksByFeature: {},
        voiceChannels: [],
        textChannels: [],
        channels: [],
        roles: [],
      });
    const { AdminPlayerCountPage } = await import("../src/admin/components/admin-playercount-page");
    await render(
      <AdminPlayerCountPage
        selectedGuildId="guild-1"
        selectedWorkspaceId="workspace-1"
        initialData={{ guildId: "guild-1", servers: [] }}
      />,
    );
    await click("Add server");
    assert.ok(container.querySelector("#pc-steam-host"));
    assert.ok(container.querySelector("#pc-steam-port"));
    assert.equal(container.querySelector("#pc-wardogs-target"), null);
    assert.equal(container.querySelector("#pc-provider"), null);
  });
});
