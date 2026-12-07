import { spawnSync } from "node:child_process";
import { listBuildTestPaths } from "./test-inventory.mjs";

const tests = listBuildTestPaths();
if (tests.length === 0) throw new Error("No build tests were discovered.");

const result = spawnSync(process.execPath, ["--test", "--test-timeout=120000", ...tests], {
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
