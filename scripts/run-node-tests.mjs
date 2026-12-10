import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { listNodeTestPaths } from "./test-inventory.mjs";

const suiteArgument = process.argv.find((argument) => argument.startsWith("--suite="));
const suite = suiteArgument ? suiteArgument.slice("--suite=".length) : "all";
if (!["all", "unit", "integration"].includes(suite)) {
  throw new Error(`Unknown Node test suite: ${suite}`);
}
const discovered = listNodeTestPaths({
  compiledRoot: process.env.TEST_DIST_DIR ?? "dist-tests",
  suite,
});
if (discovered.length === 0) {
  throw new Error(`No ${suite} Node tests were discovered.`);
}

// Schedule slow browser and large compiled test files first so they run in
// parallel with fast unit tests instead of creating a straggler tail.
const tests = [...discovered].sort((left, right) => {
  const leftBrowser = left.endsWith(".mjs") && left.includes("browser");
  const rightBrowser = right.endsWith(".mjs") && right.includes("browser");
  if (leftBrowser !== rightBrowser) return leftBrowser ? -1 : 1;
  const leftSize = fileSize(left);
  const rightSize = fileSize(right);
  return rightSize - leftSize || left.localeCompare(right);
});

const concurrency = Math.max(1, availableParallelism());
const result = spawnSync(
  process.execPath,
  [
    "--require",
    "./test/support/dom-globals.cjs",
    "--test",
    `--test-concurrency=${concurrency}`,
    "--test-timeout=120000",
    ...tests,
  ],
  { stdio: "inherit" },
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

function fileSize(path) {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
