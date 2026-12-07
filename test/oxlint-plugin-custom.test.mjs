import assert from "node:assert/strict";
import test from "node:test";
import { RuleTester } from "oxlint/plugins-dev";
import plugin from "../oxlint-plugin-custom.mjs";

const ruleTester = new RuleTester();
const TEST_FILENAME = "test/example.test.ts";
const TSX_FILENAME = "test/example.test.tsx";

function assertRuleCases(ruleName, tests) {
  assert.doesNotThrow(() => {
    ruleTester.run(ruleName, plugin.rules[ruleName], tests);
  });
}

test("no-assertionless-test requires every test to assert", () => {
  assertRuleCases("no-assertionless-test", {
    valid: [
      {
        filename: TEST_FILENAME,
        code: 'import test from "node:test";\ntest("adds", () => { assert.equal(1 + 1, 2); });',
      },
      {
        filename: TEST_FILENAME,
        code: 'test("uses a named helper", () => { assertTabIsSelected(container, "First"); });',
      },
      {
        filename: TEST_FILENAME,
        code: 'test("uses expect", () => { expect(value).toBe(1); });',
      },
      {
        filename: TEST_FILENAME,
        code: 'test("uses a verify helper", () => { verifyTicketClaimDelivery(store); });',
      },
      {
        filename: TEST_FILENAME,
        code: 'test("is expression-bodied", () => assert.ok(value));',
      },
      {
        filename: TEST_FILENAME,
        code: 'test("has a subtest", async (t) => { await t.test("inner", () => { assert.ok(1); }); });',
      },
      {
        filename: TEST_FILENAME,
        code: 'describe("group", () => { setup(); });',
      },
      {
        filename: "src/example.ts",
        code: 'test("not a test file", () => { setup(); });',
      },
    ],
    invalid: [
      {
        filename: TEST_FILENAME,
        code: 'test("does nothing", () => { setup(); });',
        errors: [{ messageId: "missing" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'it("does nothing", async () => { await setup(); });',
        errors: [{ messageId: "missing" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'test("checks with an unnamed helper", () => { checkThatItWorks(); });',
        errors: [{ messageId: "missing" }],
      },
      {
        filename: "test/example.test.mjs",
        code: 'test("does nothing", () => { setup(); });',
        errors: [{ messageId: "missing" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'test.only("does nothing", () => { setup(); });',
        errors: [{ messageId: "missing" }],
      },
    ],
  });
});

test("no-source-read-in-tests blocks reading src files outside architecture tests", () => {
  assertRuleCases("no-source-read-in-tests", {
    valid: [
      {
        filename: TEST_FILENAME,
        code: 'readFileSync("package.json", "utf8");',
      },
      {
        filename: TEST_FILENAME,
        code: 'readFile("test/fixtures/wardogs/reads.json", "utf8");',
      },
      {
        filename: TEST_FILENAME,
        code: 'readFileSync(sourcePath, "utf8");',
      },
      {
        filename: "test/html-response-architecture.test.ts",
        code: 'readFile("src/web/start.ts", "utf8");',
      },
      {
        filename: "test/admin-design-system-contract.test.ts",
        code: 'readFileSync("src/admin/styles.css", "utf8");',
      },
      {
        filename: "src/example.ts",
        code: 'readFileSync("src/web/start.ts", "utf8");',
      },
    ],
    invalid: [
      {
        filename: TEST_FILENAME,
        code: 'readFileSync("src/admin/components/admin-shell.tsx", "utf8");',
        errors: [{ messageId: "sourceRead" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'readFile(`src/server-levels/${name}.ts`, "utf8");',
        errors: [{ messageId: "sourceRead" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'readFileSync(join("src", "web", file), "utf8");',
        errors: [{ messageId: "sourceRead" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'fs.readFileSync("./src/unknown-parse.ts", "utf8");',
        errors: [{ messageId: "sourceRead" }],
      },
      {
        filename: "test/admin-design-system-contract-extra.test.ts",
        code: 'readFileSync("src/admin/styles.css", "utf8");',
        errors: [{ messageId: "sourceRead" }],
      },
    ],
  });
});

test("no-tailwind-class-assertions rejects utility class assertions in tsx tests", () => {
  assertRuleCases("no-tailwind-class-assertions", {
    valid: [
      {
        filename: TSX_FILENAME,
        code: 'assert.match(html, /data-section="all-features"/);',
      },
      {
        filename: TSX_FILENAME,
        code: "assert.match(html, /Everything configured is operating normally/);",
      },
      {
        filename: TSX_FILENAME,
        code: 'assert.ok(html.includes("saved changes"));',
      },
      {
        filename: TEST_FILENAME,
        code: 'assert.match(html, /class="grid grid-cols-2"/);',
      },
      {
        filename: "src/admin/example.tsx",
        code: "assert.match(html, /bg-red-500/);",
      },
    ],
    invalid: [
      {
        filename: TSX_FILENAME,
        code: 'assert.match(html, /class="grid grid-cols-2 md:grid-cols-3"/);',
        errors: [{ messageId: "tailwind" }],
      },
      {
        filename: TSX_FILENAME,
        code: 'assert.ok(html.includes("bg-red-500"));',
        errors: [{ messageId: "tailwind" }],
      },
      {
        filename: TSX_FILENAME,
        code: "assert.match(html, /rounded-lg/);",
        errors: [{ messageId: "tailwind" }],
      },
      {
        filename: TSX_FILENAME,
        code: "assert.doesNotMatch(html, /text-sm/);",
        errors: [{ messageId: "tailwind" }],
      },
      {
        filename: TSX_FILENAME,
        code: 'assert.ok(html.includes("w-" + "[10px]"));',
        errors: [{ messageId: "tailwind" }],
      },
    ],
  });
});

test("no-tautological-assert rejects assertions that cannot fail", () => {
  assertRuleCases("no-tautological-assert", {
    valid: [
      {
        filename: TEST_FILENAME,
        code: 'assert.equal(typeof value, "object");',
      },
      {
        filename: TEST_FILENAME,
        code: "assert.equal(actual, expected);",
      },
      {
        filename: TEST_FILENAME,
        code: "assert.equal(1, 2);",
      },
      {
        filename: TEST_FILENAME,
        code: 'assert.equal("a", "b");',
      },
      {
        filename: TEST_FILENAME,
        code: "assert.ok(value);",
      },
      {
        filename: "src/example.ts",
        code: 'assert.equal(typeof helper, "function");',
      },
    ],
    invalid: [
      {
        filename: TEST_FILENAME,
        code: 'assert.equal(typeof helper, "function");',
        errors: [{ messageId: "typeofFunction" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'assert.strictEqual(typeof helper, "function");',
        errors: [{ messageId: "typeofFunction" }],
      },
      {
        filename: TEST_FILENAME,
        code: "assert.ok(true);",
        errors: [{ messageId: "truthy" }],
      },
      {
        filename: TEST_FILENAME,
        code: "assert.equal(value, value);",
        errors: [{ messageId: "sameOperand" }],
      },
      {
        filename: TEST_FILENAME,
        code: "assert.deepEqual(1, 1);",
        errors: [{ messageId: "sameLiteral" }],
      },
      {
        filename: TEST_FILENAME,
        code: 'assert.equal("same", "same");',
        errors: [{ messageId: "sameLiteral" }],
      },
    ],
  });
});

test("no-console-log-in-tests rejects console.log in test files", () => {
  assertRuleCases("no-console-log-in-tests", {
    valid: [
      {
        filename: TEST_FILENAME,
        code: 'console.warn("careful");',
      },
      {
        filename: TEST_FILENAME,
        code: 'console.error("failed");',
      },
      {
        filename: "src/example.ts",
        code: 'console.log("allowed in source");',
      },
      {
        filename: "test/support/logger.ts",
        code: 'console.log("not a test file");',
      },
    ],
    invalid: [
      {
        filename: TEST_FILENAME,
        code: 'console.log("debug");',
        errors: [{ messageId: "consoleLog" }],
      },
      {
        filename: "test/example.test.mjs",
        code: 'console.log("debug");',
        errors: [{ messageId: "consoleLog" }],
      },
      {
        filename: TSX_FILENAME,
        code: 'console.log("debug");',
        errors: [{ messageId: "consoleLog" }],
      },
    ],
  });
});
