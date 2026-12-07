/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile via tsconfig.tests.json.
import test from "node:test";
import { act, type ReactNode } from "react";

import { AdminBanCasesPage } from "../src/admin/components/admin-ban-cases-page";
import { AdminErrorNotice } from "../src/admin/components/admin-error-notice";
import { AdminShellHeader } from "../src/admin/components/admin-shell-header";
import { AdminWebhooksPage } from "../src/admin/components/admin-webhooks-page";
import { ToastProvider } from "../src/admin/components/toast";
import { AdminApiError } from "../src/admin/lib/api";
import type { BanCasesLoaderData, WebhooksLoaderData } from "../src/admin/lib/admin-route-loaders";
import { withAdminDom } from "./support/admin-dom";

type ClipboardWrite = (value: string) => Promise<void>;

function installClipboard(writeText: ClipboardWrite): () => void {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const previousNavigator = (globalThis as typeof globalThis & { navigator?: Navigator }).navigator;
  const nextNavigator = previousNavigator
    ? (Object.create(previousNavigator) as Navigator)
    : ({} as Navigator);

  Object.defineProperty(nextNavigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: nextNavigator,
  });

  return () => {
    if (previousDescriptor) {
      Object.defineProperty(globalThis, "navigator", previousDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }
  };
}

async function withClipboard(writeText: ClipboardWrite, run: () => Promise<void>): Promise<void> {
  const restore = installClipboard(writeText);
  try {
    await run();
  } finally {
    restore();
  }
}

async function renderPage(render: (element: ReactNode) => Promise<void>, page: ReactNode) {
  await render(<ToastProvider>{page}</ToastProvider>);
}

async function clickButton(button: HTMLButtonElement) {
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

function findButton(root: Pick<ParentNode, "querySelectorAll">, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  assert.ok(button, `Expected ${label} button`);
  return button;
}

function pageLinkButton(container: Element): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>('button[aria-label="Copy page link"]');
  assert.ok(button);
  return button;
}

function banCasesData(): BanCasesLoaderData {
  return {
    guildId: "guild-1",
    config: null,
    sources: [
      {
        guildId: "guild-1",
        sourceId: "source-1",
        publicId: "source-alpha",
        name: "Matchmaker",
        enabled: true,
        platform: "steam",
        pattern: "(?<steamId>\\d+)",
        flags: "",
        subjectIdGroup: "steamId",
        nameGroup: "name",
        reasonGroup: "reason",
        createdAtMs: 1,
        updatedAtMs: 2,
      },
    ],
  };
}

function webhookData(credentialConfigured = false): WebhooksLoaderData {
  return {
    guildId: "guild-1",
    configs: [
      {
        guildId: "guild-1",
        publicId: "hook-abc",
        name: "Primary webhook",
        enabled: true,
        banLookupEnabled: false,
        banLookupCredentialId: null,
        banLookupAppIds: [],
        destinations: [
          {
            id: "main",
            label: "Main",
            ...(credentialConfigured
              ? {
                  credential: {
                    configured: true,
                    credentialId: "cred-1",
                    provider: "discord",
                    fingerprint: "fingerprint-1",
                    maskedDisplay: "•••",
                  },
                }
              : { url: "https://discord.com/api/webhooks/original" }),
          },
        ],
        defaultDestinationIds: ["main"],
        routingRules: [],
        contentReplacements: [],
        createdAtMs: 0,
        updatedAtMs: 0,
      },
    ],
  } as unknown as WebhooksLoaderData;
}

function credentialCopyButton(root: Element): HTMLButtonElement {
  const input = root.querySelector<HTMLInputElement>('input[aria-label="Discord webhook URL"]');
  assert.ok(input);

  let current: Element | null = input.parentElement;
  while (current) {
    const buttons = [...current.querySelectorAll<HTMLButtonElement>("button")];
    if (buttons.some((button) => button.textContent?.trim() === "Reveal URL")) {
      const copyButton = buttons.find((button) => button.textContent?.trim() === "Copy URL");
      assert.ok(copyButton);
      return copyButton;
    }
    current = current.parentElement;
  }

  assert.fail("Expected credential Copy URL button");
}

test("Copy page link copies the exact current deep link and reports success", async () => {
  const deepLink = "https://hafbot.xyz/admin/workspace-1/guild-1/lfg?tab=setup#notice";
  let copied = "";
  await withAdminDom(
    async ({ container, render }) => {
      await withClipboard(
        async (value) => {
          copied = value;
        },
        async () => {
          await renderPage(
            render,
            <AdminShellHeader
              currentPath="/admin/workspace-1/guild-1/lfg"
              pageMetadata={{ title: "LFG", description: "Find a group", icon: <span /> }}
              onOpenMobileNavigation={() => {}}
            >
              <span />
            </AdminShellHeader>,
          );
          await clickButton(pageLinkButton(container));
        },
      );
      assert.equal(copied, deepLink);
      assert.match(container.textContent ?? "", /Page link copied\./);
    },
    { url: deepLink },
  );
});

test("Copy page link reports clipboard failure without claiming success", async () => {
  await withAdminDom(
    async ({ container, render }) => {
      await withClipboard(
        async () => {
          throw new Error("permission denied");
        },
        async () => {
          await renderPage(
            render,
            <AdminShellHeader
              currentPath="/admin/workspace-1/guild-1/lfg"
              pageMetadata={{ title: "LFG", description: "Find a group", icon: <span /> }}
              onOpenMobileNavigation={() => {}}
            >
              <span />
            </AdminShellHeader>,
          );
          await clickButton(pageLinkButton(container));
        },
      );
      assert.match(container.textContent ?? "", /Could not copy the page link\./);
      assert.doesNotMatch(container.textContent ?? "", /Page link copied\./);
    },
    { url: "https://hafbot.xyz/admin/workspace-1/guild-1/lfg" },
  );
});

test("AdminErrorNotice copies only the correlation ID and confirms it", async () => {
  let copied = "";
  await withAdminDom(async ({ container, render }) => {
    await withClipboard(
      async (value) => {
        copied = value;
      },
      async () => {
        await renderPage(
          render,
          <AdminErrorNotice
            error={new AdminApiError("Request failed", 500, "internal_error", "abc-123", false)}
          />,
        );
        await clickButton(findButton(container, "Copy reference"));
      },
    );
    assert.equal(copied, "abc-123");
    assert.match(container.textContent ?? "", /Reference copied\./);
  });
});

test("AdminErrorNotice reports clipboard failure without claiming success", async () => {
  await withAdminDom(async ({ container, render }) => {
    await withClipboard(
      async () => {
        throw new Error("permission denied");
      },
      async () => {
        await renderPage(
          render,
          <AdminErrorNotice
            error={new AdminApiError("Request failed", 500, "internal_error", "abc-123", false)}
          />,
        );
        await clickButton(findButton(container, "Copy reference"));
      },
    );
    assert.match(container.textContent ?? "", /Could not copy the reference\./);
    assert.doesNotMatch(container.textContent ?? "", /Reference copied\./);
  });
});

test("AdminErrorNotice omits the copy action without a valid correlation ID", async () => {
  await withAdminDom(async ({ container, render }) => {
    for (const error of [
      new AdminApiError("Request failed", 500, "internal_error", "unknown", false),
      new Error("Request failed"),
    ]) {
      await renderPage(render, <AdminErrorNotice error={error} />);
      assert.doesNotMatch(container.textContent ?? "", /Copy reference/);
    }
  });
});

test("Ban Cases copies the exact public webhook URL and reports success", async () => {
  let copied = "";
  await withAdminDom(async ({ container, render }) => {
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("/admin/api/tickets/resources")) {
        return Response.json({
          guildId: "guild-1",
          roles: [],
          categories: [],
          textChannels: [],
          voiceChannels: [],
          forumChannels: [],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    await withClipboard(
      async (value) => {
        copied = value;
      },
      async () => {
        await renderPage(
          render,
          <AdminBanCasesPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={banCasesData()}
          />,
        );
        await clickButton(findButton(container, "Copy"));
      },
    );
    assert.equal(copied, "https://example.com/ban-cases/source-alpha");
    assert.match(container.textContent ?? "", /Webhook URL copied\./);
  });
});

test("Ban Cases reports clipboard failure without claiming success", async () => {
  await withAdminDom(async ({ container, render }) => {
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("/admin/api/tickets/resources")) {
        return Response.json({
          guildId: "guild-1",
          roles: [],
          categories: [],
          textChannels: [],
          voiceChannels: [],
          forumChannels: [],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    await withClipboard(
      async () => {
        throw new Error("permission denied");
      },
      async () => {
        await renderPage(
          render,
          <AdminBanCasesPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={banCasesData()}
          />,
        );
        await clickButton(findButton(container, "Copy"));
      },
    );
    assert.match(container.textContent ?? "", /Failed to copy to clipboard\./);
    assert.doesNotMatch(container.textContent ?? "", /Webhook URL copied\./);
  });
});

test("Webhook card copies the exact public URL and updates its label", async () => {
  let copied = "";
  await withAdminDom(async ({ container, render }) => {
    await withClipboard(
      async (value) => {
        copied = value;
      },
      async () => {
        await renderPage(
          render,
          <AdminWebhooksPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={webhookData()}
          />,
        );
        const details = container.querySelector("details");
        assert.ok(details);
        const copyButton = findButton(details, "Copy URL");
        await clickButton(copyButton);
        assert.equal(copied, "https://example.com/webhooks/hook-abc");
        assert.equal(copyButton.textContent?.trim(), "Copied");
      },
    );
  });
});

test("Webhook card reports clipboard failure without claiming success", async () => {
  await withAdminDom(async ({ container, render }) => {
    await withClipboard(
      async () => {
        throw new Error("clipboard blocked");
      },
      async () => {
        await renderPage(
          render,
          <AdminWebhooksPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={webhookData()}
          />,
        );
        const details = container.querySelector("details");
        assert.ok(details);
        const copyButton = findButton(details, "Copy URL");
        await clickButton(copyButton);
        assert.equal(copyButton.textContent?.trim(), "Copy URL");
        assert.match(container.textContent ?? "", /Failed to copy to clipboard\./);
      },
    );
  });
});

test("Credential Copy URL copies the exact revealed value", async () => {
  let copied = "";
  await withAdminDom(async ({ container, render }) => {
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "/admin/api/webhook-proxy/credential/reveal");
      assert.equal(init?.method, "POST");
      return Response.json({
        url: "https://discord.com/api/webhooks/revealed-destination",
        fingerprint: "fingerprint-1",
        expiresAtMs: 123,
      });
    };

    await withClipboard(
      async (value) => {
        copied = value;
      },
      async () => {
        await renderPage(
          render,
          <AdminWebhooksPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={webhookData(true)}
          />,
        );
        await clickButton(findButton(container, "Edit"));
        await clickButton(credentialCopyButton(container));
      },
    );
    assert.equal(copied, "https://discord.com/api/webhooks/revealed-destination");
  });
});

test("Credential Copy URL reports clipboard failure and clears plaintext", async () => {
  await withAdminDom(async ({ container, render }) => {
    globalThis.fetch = async () =>
      Response.json({
        url: "https://discord.com/api/webhooks/revealed-destination",
        fingerprint: "fingerprint-1",
        expiresAtMs: 123,
      });

    await withClipboard(
      async () => {
        throw new Error("clipboard blocked");
      },
      async () => {
        await renderPage(
          render,
          <AdminWebhooksPage
            selectedWorkspaceId="workspace-1"
            selectedGuildId="guild-1"
            initialData={webhookData(true)}
          />,
        );
        await clickButton(findButton(container, "Edit"));
        await clickButton(credentialCopyButton(container));
      },
    );
    assert.match(container.textContent ?? "", /Failed to copy to clipboard\./);
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Discord webhook URL"]',
    );
    assert.ok(input);
    assert.notEqual(input.value, "https://discord.com/api/webhooks/revealed-destination");
  });
});
