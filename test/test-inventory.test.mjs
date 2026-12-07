import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertTestInventory,
  getTestInventory,
  listNodeTestPaths,
  listPostgresTestPaths,
} from "../scripts/test-inventory.mjs";

const BROWSER_TESTS = [
  join("test", "admin-api-browser-smoke.test.mjs"),
  join("test", "admin-emoji-picker-browser.test.mjs"),
];
const BUILT_LANDING_TEST = join("test", "landing-mobile-browser.test.mjs");

test("PostgreSQL contracts build the Start server before running tests", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));

  assert.match(
    manifest.scripts["test:postgres"],
    /^pnpm run build:web && pnpm run build:test:types && /,
  );
});

test("repeated tests build the Start server before running tests", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));

  assert.match(manifest.scripts["test:repeat"], /^pnpm run build:web && /);
});

test("every tracked test belongs to exactly one executable suite", () => {
  const inventory = assertTestInventory();

  assert.ok(inventory.node.length > 0, "expected Node tests in the inventory");
  assert.deepEqual(inventory.browser, BROWSER_TESTS);
  assert.ok(inventory.unit.length > 0, "expected unit tests in the inventory");
  assert.ok(inventory.integration.length > 0, "expected integration tests in the inventory");
  assert.ok(inventory.build.includes(BUILT_LANDING_TEST));
  assert.ok(!inventory.node.includes(BUILT_LANDING_TEST));
  assert.ok(inventory.architecture.length > 0, "expected architecture tests in the inventory");
  assert.ok(
    inventory.architecture.includes(join("test", "commerce-architecture.test.ts")),
    "commerce architecture test must run in the architecture tier",
  );
  assert.ok(
    inventory.architecture.includes(join("test", "member-verification-architecture.test.ts")),
    "member verification architecture test must run in the architecture tier",
  );
  assert.ok(inventory.postgres.length > 0, "expected PostgreSQL tests in the inventory");
  assert.deepEqual(inventory.unassigned, []);
  assert.deepEqual(inventory.duplicateAssignments, []);
});

test("architecture tests are discovered from their filename", () => {
  const directory = mkdtempSync(join(tmpdir(), "haf-test-inventory-"));
  try {
    mkdirSync(join(directory, "test"));
    writeFileSync(join(directory, "test", "example-architecture.test.ts"), "");
    writeFileSync(join(directory, "test", "example.test.ts"), "");

    const inventory = getTestInventory(directory);

    assert.ok(
      inventory.architecture.includes(join("test", "example-architecture.test.ts")),
      "a new *-architecture.test.ts file must join the architecture tier",
    );
    assert.ok(
      inventory.unit.includes(join("test", "example.test.ts")),
      "an ordinary test must stay in the unit tier",
    );
    assert.ok(
      !inventory.unit.includes(join("test", "example-architecture.test.ts")),
      "architecture tests must not also run in the unit tier",
    );
    assert.deepEqual(inventory.unassigned, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("PostgreSQL contracts run only in their own tier", () => {
  const inventory = getTestInventory();

  assert.ok(
    inventory.postgres.every((file) => /^test[/\\]postgres-.*\.test\.ts$/.test(file)),
    `unexpected PostgreSQL test path: ${inventory.postgres.join(", ")}`,
  );
  for (const file of inventory.postgres) {
    assert.ok(!inventory.node.includes(file), `${file} must not run as a Node test`);
    assert.ok(!inventory.unit.includes(file), `${file} must not run as a unit test`);
    assert.ok(!inventory.integration.includes(file), `${file} must not run as an integration test`);
    assert.ok(
      !inventory.architecture.includes(file),
      `${file} must not run as an architecture test`,
    );
  }

  const compiled = listPostgresTestPaths({ compiledRoot: "dist-tests" });
  assert.deepEqual(
    compiled,
    inventory.postgres.map((file) => join("dist-tests", file.replace(/\.ts$/, ".js"))).sort(),
  );
});

test("browser tests are discovered from Playwright imports rather than filenames", () => {
  const directory = mkdtempSync(join(tmpdir(), "haf-test-inventory-"));
  try {
    mkdirSync(join(directory, "test"));
    writeFileSync(
      join(directory, "test", "interaction.test.mjs"),
      'import { chromium } from "@playwright/test";\nvoid chromium;\n',
    );
    writeFileSync(join(directory, "test", "ordinary.test.mjs"), 'import test from "node:test";\n');

    assert.deepEqual(getTestInventory(directory).browser, [join("test", "interaction.test.mjs")]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("browser checks can be omitted from the executable Node test list", () => {
  const previous = process.env.TEST_SKIP_BROWSER_CHECKS;
  try {
    delete process.env.TEST_SKIP_BROWSER_CHECKS;
    for (const browserTest of BROWSER_TESTS) {
      assert.ok(listNodeTestPaths({ compiled: false }).includes(browserTest));
    }

    process.env.TEST_SKIP_BROWSER_CHECKS = "true";
    for (const browserTest of BROWSER_TESTS) {
      assert.equal(listNodeTestPaths({ compiled: false }).includes(browserTest), false);
    }
  } finally {
    if (previous === undefined) delete process.env.TEST_SKIP_BROWSER_CHECKS;
    else process.env.TEST_SKIP_BROWSER_CHECKS = previous;
  }
});
