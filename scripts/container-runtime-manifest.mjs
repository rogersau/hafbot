import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Direct dependencies imported by the bundled Node entrypoints
// (dist-node/*.mjs, built with --packages=external). dist/server is fully
// bundled, so only Node built-ins are external there. The container image
// installs exactly this subset, with specifiers copied from the root
// manifest so production versions always come from the root lockfile.
export const runtimeDependencies = [
  "@aws-sdk/client-s3",
  "@azure/identity",
  "@azure/storage-blob",
  "@resvg/resvg-js",
  "@sentry/node",
  "@tanstack/ai",
  "@tanstack/ai-openai",
  "@typesafe-ai/sdk",
  "better-auth",
  "drizzle-orm",
  "pg",
  "ws",
  "zod",
];

export function createRuntimeManifest(manifest) {
  const dependencies = {};
  for (const dependency of runtimeDependencies) {
    const specifier = manifest.dependencies?.[dependency];
    if (!specifier) {
      throw new Error(`Root package.json is missing runtime dependency ${dependency}.`);
    }
    dependencies[dependency] = specifier;
  }
  return {
    name: manifest.name,
    version: manifest.version,
    license: manifest.license,
    private: true,
    // dist/server/server.js is ESM in a .js file; the runtime manifest must
    // opt the whole image into module semantics.
    type: "module",
    main: "dist-node/main.mjs",
    ...(manifest.packageManager ? { packageManager: manifest.packageManager } : {}),
    ...(manifest.engines ? { engines: manifest.engines } : {}),
    dependencies,
  };
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  const manifestPath = process.argv[2] ?? "package.json";
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const runtimeManifest = createRuntimeManifest(manifest);
  await writeFile(manifestPath, `${JSON.stringify(runtimeManifest, null, 2)}\n`);
}
