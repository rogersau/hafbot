/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";
import { act, type ReactNode } from "react";

import {
  AdminTroubleshootingPage,
  countDiagnosticChecks,
  formatDiagnosticsSummary,
} from "../src/admin/components/admin-troubleshooting-page";
import { ToastProvider } from "../src/admin/components/toast";
import type { AdminPermissionDiagnosticsResponse } from "../src/runtime/admin-types";
import { withAdminDom } from "./support/admin-dom";

const CHECKED_AT_MS = Date.UTC(2026, 11, 7, 1, 2, 3);

function mixedDiagnostics(): AdminPermissionDiagnosticsResponse["checksByFeature"] {
  return {
    tickets: [
      {
        id: "panel-access",
        label: "Panel access",
        status: "ok",
        detail: "The panel channel is accessible.",
      },
      {
        id: "support-role",
        label: "Support role",
        status: "warning",
        detail: "The support role is missing.",
      },
      {
        id: "transcript-channel",
        label: "Transcript channel",
        status: "error",
        detail: "The transcript channel is not configured.",
      },
    ],
    lfg: [
      {
        id: "notice-channel",
        label: "Notice channel",
        status: "ok",
        detail: "The notice channel is accessible.",
      },
    ],
  };
}

function healthyDiagnostics(): AdminPermissionDiagnosticsResponse["checksByFeature"] {
  return {
    tickets: [
      {
        id: "support-role",
        label: "Support role",
        status: "ok",
        detail: "The support role is accessible.",
      },
    ],
  };
}

async function renderPage(
  render: (element: ReactNode) => Promise<void>,
  checksByFeature: AdminPermissionDiagnosticsResponse["checksByFeature"] = mixedDiagnostics(),
) {
  await render(
    <ToastProvider>
      <AdminTroubleshootingPage
        selectedWorkspaceId="workspace-1"
        selectedGuildId="guild-1"
        initialData={{
          data: { guildId: "guild-1", checksByFeature },
          loadedAt: CHECKED_AT_MS,
        }}
      />
    </ToastProvider>,
  );
}

function findButton(container: Element, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  assert.ok(button, `Expected ${label} button`);
  return button;
}

async function clickButton(button: HTMLButtonElement) {
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
}

function installClipboard(writeText: (value: string) => Promise<void>): () => void {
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

test("status filters show live counts and narrow the displayed checks", async () => {
  await withAdminDom(async ({ container, render }) => {
    await renderPage(render);
    const text = () => container.textContent ?? "";

    assert.match(text(), /All \(4\)/);
    assert.match(text(), /Failures only \(1\)/);
    assert.match(text(), /Warnings & failures \(2\)/);
    assert.equal(findButton(container, "All (4)").getAttribute("aria-pressed"), "true");
    assert.equal(findButton(container, "Failures only (1)").getAttribute("aria-pressed"), "false");

    assert.match(text(), /Panel access/);
    assert.match(text(), /Support role/);
    assert.match(text(), /Transcript channel/);
    assert.doesNotMatch(text(), /Notice channel/);

    await clickButton(findButton(container, "Failures only (1)"));

    assert.equal(findButton(container, "Failures only (1)").getAttribute("aria-pressed"), "true");
    assert.equal(findButton(container, "All (4)").getAttribute("aria-pressed"), "false");
    assert.match(text(), /Transcript channel/);
    assert.doesNotMatch(text(), /Panel access/);
    assert.doesNotMatch(text(), /Support role/);
    assert.doesNotMatch(text(), /Notice channel/);

    await clickButton(findButton(container, "Warnings & failures (2)"));

    assert.match(text(), /Support role/);
    assert.match(text(), /Transcript channel/);
    assert.doesNotMatch(text(), /Panel access/);
    assert.doesNotMatch(text(), /Notice channel/);

    await clickButton(findButton(container, "All features"));
    await clickButton(findButton(container, "All (4)"));

    assert.match(text(), /Panel access/);
    assert.match(text(), /Support role/);
    assert.match(text(), /Transcript channel/);
    assert.match(text(), /Notice channel/);
  });
});

test("an empty status filter result renders an accessible empty state", async () => {
  await withAdminDom(async ({ container, render }) => {
    await renderPage(render, healthyDiagnostics());
    const text = () => container.textContent ?? "";

    assert.match(text(), /Failures only \(0\)/);
    await clickButton(findButton(container, "All features"));
    assert.match(text(), /Support role/);
    assert.equal(container.querySelector('[role="status"]'), null);

    await clickButton(findButton(container, "Failures only (0)"));

    assert.doesNotMatch(text(), /Support role/);
    const emptyState = container.querySelector('[role="status"]');
    assert.ok(emptyState);
    assert.equal(emptyState.getAttribute("aria-live"), "polite");
    assert.equal(emptyState.textContent?.trim(), "No diagnostic checks match the current filters.");
    assert.match(text(), /Choose another status or feature filter to see the checks\./);

    await clickButton(findButton(container, "All (1)"));

    assert.match(text(), /Support role/);
    assert.equal(container.querySelector('[role="status"]'), null);
  });
});

test("diagnostic counts distinguish passes, warnings, and failures", () => {
  assert.deepEqual(countDiagnosticChecks(mixedDiagnostics()), {
    total: 4,
    passed: 2,
    warnings: 1,
    failures: 1,
  });
});

test("diagnostics summary includes safe counts and issue details without secrets", () => {
  const checksByFeature = mixedDiagnostics();
  const diagnostics = {
    guildId: "guild-1",
    botToken: "super-secret-token",
    checksByFeature: {
      ...checksByFeature,
      tickets: (checksByFeature.tickets ?? []).map((check) => ({
        ...check,
        accessToken: "super-secret-token",
        webhookUrl: "https://discord.com/api/webhooks/123/super-secret-token",
      })),
    },
  } as unknown as AdminPermissionDiagnosticsResponse;

  const summary = formatDiagnosticsSummary(diagnostics, CHECKED_AT_MS);

  assert.equal(
    summary,
    [
      "HAF Bot troubleshooting diagnostics",
      "Guild ID: guild-1",
      "Checked: 2026-12-07T01:02:03.000Z",
      "Passed: 2",
      "Warnings: 1",
      "Failures: 1",
      "",
      "Warnings and failures:",
      "- [warning] Tickets (tickets) · Support role: The support role is missing.",
      "- [error] Tickets (tickets) · Transcript channel: The transcript channel is not configured.",
    ].join("\n"),
  );
  assert.doesNotMatch(summary, /super-secret-token/);
  assert.doesNotMatch(summary, /Panel access|Notice channel/);
});

test("diagnostics summary redacts secret values embedded in check text", () => {
  const summary = formatDiagnosticsSummary(
    {
      guildId: "guild-1",
      checksByFeature: {
        webhooks: [
          {
            id: "webhook-url",
            label: "Webhook URL",
            status: "error",
            detail:
              "https://discord.com/api/webhooks/123/super-secret-token failed with token=super-secret-token",
          },
        ],
      },
    },
    CHECKED_AT_MS,
  );

  assert.match(summary, /\[redacted webhook URL\]/);
  assert.match(summary, /token=\[redacted\]/);
  assert.doesNotMatch(summary, /super-secret-token/);
});

test("diagnostics summary reports a clean state when every check passes", () => {
  const summary = formatDiagnosticsSummary(
    { guildId: "guild-1", checksByFeature: healthyDiagnostics() },
    CHECKED_AT_MS,
  );

  assert.match(summary, /^Passed: 1$/m);
  assert.match(summary, /^Warnings: 0$/m);
  assert.match(summary, /^Failures: 0$/m);
  assert.match(summary, /^Warnings and failures: None$/m);
});

test("Copy diagnostics summary copies the formatted summary and announces success", async () => {
  let copied = "";
  await withAdminDom(async ({ container, render }) => {
    const restoreClipboard = installClipboard(async (value) => {
      copied = value;
    });
    try {
      await renderPage(render);
      await clickButton(findButton(container, "Copy diagnostics summary"));
    } finally {
      restoreClipboard();
    }

    assert.equal(
      copied,
      formatDiagnosticsSummary(
        { guildId: "guild-1", checksByFeature: mixedDiagnostics() },
        CHECKED_AT_MS,
      ),
    );
    assert.match(container.textContent ?? "", /Diagnostics summary copied\./);
    const toast = container.querySelector('[data-toast-id][role="status"]');
    assert.ok(toast);
    assert.equal(toast.textContent?.trim(), "Diagnostics summary copied.");
  });
});

test("Copy diagnostics summary reports clipboard failure without claiming success", async () => {
  await withAdminDom(async ({ container, render }) => {
    const restoreClipboard = installClipboard(async () => {
      throw new Error("clipboard blocked");
    });
    try {
      await renderPage(render);
      await clickButton(findButton(container, "Copy diagnostics summary"));
    } finally {
      restoreClipboard();
    }

    assert.match(container.textContent ?? "", /Could not copy diagnostics summary\./);
    assert.doesNotMatch(container.textContent ?? "", /Diagnostics summary copied\./);
    const toast = container.querySelector('[data-toast-id][role="alert"]');
    assert.ok(toast);
    assert.equal(toast.getAttribute("aria-live"), "assertive");
    assert.equal(toast.textContent?.trim(), "Could not copy diagnostics summary.");
  });
});
