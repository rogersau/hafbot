import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "@playwright/test";
import react from "@vitejs/plugin-react";
import { createServer as createViteServer } from "vite";

test("Admin Guild Settings reads and saves through the real Admin API dispatcher", async () => {
  const vite = await createAdminApiSmokeServer();
  let browser;
  const originalFetch = globalThis.fetch;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    const apiRequests = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/admin/api/")) {
        apiRequests.push(`${request.method()} ${url.pathname}`);
      }
    });

    await page.goto(smokeTestUrl(vite));
    const roleSelect = page.locator("#guild-admin-role-id");
    await roleSelect.waitFor();
    await roleSelect.filter({ hasText: "Select a role" }).waitFor();

    await roleSelect.click();
    await page.getByRole("option", { name: "@Support" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Access updated." }).waitFor();

    assert.ok(
      apiRequests.includes("GET /admin/api/tickets/resources"),
      `expected a UI read through the Admin API, got ${apiRequests.join(", ")}`,
    );
    assert.ok(
      apiRequests.includes("POST /admin/api/guild-rbac/admin-role"),
      `expected a UI save through the Admin API, got ${apiRequests.join(", ")}`,
    );

    await page.reload();
    const reloadedSelect = page.locator("#guild-admin-role-id");
    await reloadedSelect.filter({ hasText: "@Support" }).waitFor();
    assert.ok(
      apiRequests.filter((request) => request === "GET /admin/api/guild-rbac/admin-role").length >=
        2,
      "expected the reload to read the saved role back through the Admin API",
    );
  } finally {
    globalThis.fetch = originalFetch;
    await browser?.close();
    await vite.close();
  }
});

async function createAdminApiSmokeServer() {
  const vite = await createViteServer({
    root: process.cwd(),
    configFile: false,
    cacheDir: "node_modules/.vite-admin-api-smoke-test",
    logLevel: "error",
    plugins: [react({ fastRefresh: false }), adminApiSmokePage()],
    server: { host: "127.0.0.1", port: 0 },
  });
  await vite.listen();
  return vite;
}

function adminApiSmokePage() {
  const virtualId = "\0admin-api-smoke-entry.tsx";
  let handlerPromise;
  let discordFetchInstalled = false;

  function installDiscordFetch() {
    if (discordFetchInstalled) return;
    discordFetchInstalled = true;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://discord.com/api/v10/guilds/guild-1/roles")) {
        return Response.json([
          { id: "123456789012345678", name: "Support", permissions: "0", position: 0 },
        ]);
      }
      if (url.startsWith("https://discord.com/api/v10/guilds/guild-1/channels")) {
        return Response.json([]);
      }
      if (url.startsWith("https://discord.com/api/v10/guilds/guild-1/emojis")) {
        return Response.json([]);
      }
      return originalFetch(input, init);
    };
  }

  return {
    name: "admin-api-smoke-test-page",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith("/admin/api/")) return next();
        void handleApiRequest(server, request, response);
      });
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== "/__admin-api-smoke-test") return next();
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(
          `<!doctype html><html class="light"><head><link rel="icon" href="data:,"></head><body><div id="admin-root"></div>
          <script type="module">
            import RefreshRuntime from "/@react-refresh";
            RefreshRuntime.injectIntoGlobalHook(window);
            window.$RefreshReg$ = () => {};
            window.$RefreshSig$ = () => (type) => type;
            window.__vite_plugin_react_preamble_installed__ = true;
          </script>
          <script type="module" src="/@admin-api-smoke-entry"></script></body></html>`,
        );
      });
    },
    resolveId(id) {
      return id === "/@admin-api-smoke-entry" ? virtualId : null;
    },
    load(id) {
      if (id !== virtualId) return null;
      return `
        import React, { createElement } from "react";
        import { createRoot } from "react-dom/client";
        import "/src/admin/styles.css";
        import { AdminGuildSettingsPage } from "/src/admin/components/admin-guild-settings-page.tsx";
        import { ToastProvider } from "/src/admin/components/toast.tsx";
        import { loadGuildSettingsRoute } from "/src/admin/lib/admin-route-loaders.ts";

        const guildId = "guild-1";
        const workspaceId = "workspace-1";
        const container = document.getElementById("admin-root");
        const root = createRoot(container);

        async function render() {
          try {
            const loaded = await loadGuildSettingsRoute({
              params: { guildId },
              location: { searchStr: "?workspaceId=" + workspaceId },
            });
            root.render(
              createElement(
                ToastProvider,
                null,
                createElement(AdminGuildSettingsPage, {
                  selectedWorkspaceId: workspaceId,
                  selectedGuildId: guildId,
                  initialData: loaded.data,
                }),
              ),
            );
          } catch (error) {
            container.textContent =
              "Admin page failed to load: " + (error instanceof Error ? error.message : String(error));
          }
        }

        void render();
      `;
    },
  };

  async function handleApiRequest(server, request, response) {
    try {
      installDiscordFetch();
      handlerPromise ??= createAdminApiHandler(server);
      const handler = await handlerPromise;
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const url = new URL(request.url, "http://127.0.0.1");
      const headers = {};
      if (request.headers["content-type"]) {
        headers["content-type"] = request.headers["content-type"];
      }
      const apiRequest = new Request(url, {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : body,
      });
      const apiResponse = await handler(apiRequest, url);
      response.statusCode = apiResponse.status;
      for (const [name, value] of apiResponse.headers) {
        response.setHeader(name, value);
      }
      response.end(Buffer.from(await apiResponse.arrayBuffer()));
    } catch (error) {
      response.statusCode = 500;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  async function createAdminApiHandler(server) {
    const { allowAllAdminAccess, createAdminApiHandler } = await server.ssrLoadModule(
      "/test/helpers/admin-api.ts",
    );
    const { createStaticGuildResourceValidator, testRole } = await server.ssrLoadModule(
      "/test/helpers/guild-resource-validator.ts",
    );
    return createAdminApiHandler({
      stores: {},
      adminAccess: allowAllAdminAccess,
      discordBotToken: "token",
      guildResources: createStaticGuildResourceValidator({
        guilds: { "guild-1": { channels: [], roles: [testRole("123456789012345678")] } },
      }),
    });
  }
}

function smokeTestUrl(vite) {
  const address = vite.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("Vite test server has no TCP port");
  return `http://127.0.0.1:${address.port}/__admin-api-smoke-test`;
}
