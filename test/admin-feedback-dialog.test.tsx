/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
import { act } from "react";
// @ts-ignore -- Runtime tests compile via tsconfig.tests.json.
import test from "node:test";

import { buildFeedbackReportInput } from "../src/admin/components/admin-error-notice";
import {
  AdminFeedbackProvider,
  resolveFeedbackReturnFocus,
  resolveFeedbackScope,
  useAdminFeedback,
} from "../src/admin/components/admin-feedback-dialog";
import { AdminApiError } from "../src/admin/lib/api";
import { withAdminDom } from "./support/admin-dom";
import { changeValue } from "./support/admin-dom-events";

const snapshot = {
  route: "/admin/tickets",
  pageLabel: "Tickets",
  guildId: "123",
  workspaceId: "workspace-1",
  correlationId: "corr-123",
  errorCode: "discord_rate_limited",
  workerVersion: "worker-1",
};

// The dialog view imports Radix, which captures the DOM at module load. Load it
// only after the first rendered test has installed browser globals.
async function loadView() {
  return import("../src/admin/components/admin-feedback-dialog-view");
}

test("feedback dialog submits from the rendered UI, shows the receipt, and restores focus", async () => {
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/admin/api/feedback" && init?.method === "POST") {
      requests.push({ url, method: init.method, body: JSON.parse(String(init.body)) });
      return Response.json(
        { ok: true, reference: "FB-123", receivedAtMs: 1 },
        { status: 201, headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
  };

  try {
    await withAdminDom(async ({ render, click }) => {
      function Harness() {
        const openFeedback = useAdminFeedback();
        assert.ok(openFeedback);
        return (
          <button type="button" onClick={() => openFeedback()}>
            Open feedback
          </button>
        );
      }

      await render(
        <AdminFeedbackProvider context={snapshot}>
          <Harness />
        </AdminFeedbackProvider>,
      );
      const trigger = document.querySelector("button") as HTMLButtonElement;
      assert.equal(trigger.textContent, "Open feedback");
      trigger.focus();
      await click("Open feedback");
      await waitFor(() => document.querySelector('[role="alertdialog"]') !== null);

      const dialog = document.querySelector('[role="alertdialog"]') as HTMLElement;
      await act(async () => {
        changeValue(dialog.querySelector("input")!, "Broken tickets");
        changeValue(dialog.querySelector("textarea")!, "The tickets page fails to load.");
      });
      await click("Send feedback");
      await waitFor(() => document.body.textContent?.includes("Feedback received") ?? false);

      assert.deepEqual(requests, [
        {
          url: "/admin/api/feedback",
          method: "POST",
          body: {
            version: 1,
            category: "other",
            summary: "Broken tickets",
            description: "The tickets page fails to load.",
            route: "/admin/tickets",
            pageLabel: "Tickets",
            guildId: "123",
            workspaceId: "workspace-1",
            correlationId: "corr-123",
            errorCode: "discord_rate_limited",
            workerVersion: "worker-1",
          },
        },
      ]);
      assert.match(document.body.textContent ?? "", /FB-123/);

      await click("Close");
      await waitFor(() => document.activeElement === trigger);
      assert.equal(document.activeElement, trigger);
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("feedback payload covers every category and exact opt-in/opt-out diagnostics", async () => {
  const { createFeedbackPayload } = await loadView();
  for (const category of ["problem", "suggestion", "other"] as const) {
    const withoutDiagnostics = createFeedbackPayload(
      snapshot,
      category,
      " Summary ",
      " Description ",
      null,
    );
    assert.equal(withoutDiagnostics.category, category);
    assert.equal(withoutDiagnostics.summary, "Summary");
    assert.equal(withoutDiagnostics.description, "Description");
    assert.equal(withoutDiagnostics.diagnostics, undefined);
    assert.deepEqual(
      createFeedbackPayload(snapshot, category, "s", "d", { browser: "Chrome", os: "macOS" })
        .diagnostics,
      {
        included: true,
        browser: "Chrome",
        os: "macOS",
      },
    );
  }
});

test("Guild-scoped feedback omits an independently selected workspace", () => {
  assert.deepEqual(resolveFeedbackScope("guild-b", "workspace-a"), { guildId: "guild-b" });
  assert.deepEqual(resolveFeedbackScope("", "workspace-a"), { workspaceId: "workspace-a" });
});

test("feedback diagnostics detect Android before its Linux compatibility token", async () => {
  const { parseFeedbackUserAgent } = await loadView();
  assert.deepEqual(
    parseFeedbackUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36",
    ),
    { browser: "Chrome", os: "Android" },
  );
});

test("feedback context is immutable, bounded, and error reports prefill safe fields", async () => {
  const { createFeedbackPayload, copyFeedbackReceipt, formatFeedbackFailure, validateFeedback } =
    await loadView();
  const payload = createFeedbackPayload(snapshot, "problem", "s", "d", null);
  assert.deepEqual(payload, {
    version: 1,
    category: "problem",
    summary: "s",
    description: "d",
    route: "/admin/tickets",
    pageLabel: "Tickets",
    guildId: "123",
    workspaceId: "workspace-1",
    correlationId: "corr-123",
    errorCode: "discord_rate_limited",
    workerVersion: "worker-1",
    diagnostics: undefined,
  });
  assert.equal(validateFeedback("", "description")?.includes("summary"), true);
  assert.equal(validateFeedback("summary", "")?.includes("description"), true);
  assert.equal(
    validateFeedback("a".repeat(201), "description"),
    "Enter a summary (1–200 characters) and description (1–4,000 characters).",
  );
  const input = buildFeedbackReportInput(
    new AdminApiError("Rate limited", 429, "discord_rate_limited", "corr-123", true, 30),
    "Rate limited",
    "corr-123",
  );
  assert.deepEqual(input, {
    category: "problem",
    summary: "Error discord_rate_limited: Rate limited",
    correlationId: "corr-123",
    errorCode: "discord_rate_limited",
  });
  assert.equal(
    formatFeedbackFailure(
      new AdminApiError("Rate limited", 429, "discord_rate_limited", "corr-123", true, 30),
    ),
    "Rate limited Try again in 30 seconds.",
  );
  assert.equal(
    formatFeedbackFailure(new Error("raw response body")),
    "Feedback could not be sent. Please try again.",
  );
  let copied = "";
  await copyFeedbackReceipt(async (value) => {
    copied = value;
  }, "FB-123");
  assert.equal(copied, "FB-123");
});

test("feedback submission guard suppresses synchronous duplicate clicks", async () => {
  const { createFeedbackSubmitGuard } = await loadView();
  const guard = createFeedbackSubmitGuard();
  assert.equal(guard.tryStart(), true);
  assert.equal(guard.tryStart(), false);
  guard.finish();
  assert.equal(guard.tryStart(), true);
});

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  assert.fail("Timed out waiting for the rendered feedback dialog");
}

test("feedback focus restoration prefers an explicit visible trigger", () => {
  const hiddenMenuItem = { focus() {} } as HTMLElement;
  const accountTrigger = { focus() {} } as HTMLElement;
  assert.equal(resolveFeedbackReturnFocus(accountTrigger, hiddenMenuItem), accountTrigger);
  assert.equal(resolveFeedbackReturnFocus(undefined, hiddenMenuItem), hiddenMenuItem);
});
