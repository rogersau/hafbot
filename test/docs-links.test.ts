import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const MARKDOWN_LINK = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
const EXTERNAL_TARGET = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const FENCED_CODE = /```[\s\S]*?```/g;
const INLINE_CODE = /`[^`\n]*`/g;

/** Root-level Markdown plus the repository's internal docs directory. */
function proseFiles(): string[] {
  const rootFiles = readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name);
  const docsDir = join(ROOT, "docs");
  const docsFiles = existsSync(docsDir)
    ? readdirSync(docsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
        .map((entry) => join("docs", entry.name))
    : [];
  return [...rootFiles, ...docsFiles].sort();
}

function stripCode(source: string): string {
  return source.replace(FENCED_CODE, "").replace(INLINE_CODE, "");
}

function linkTargets(source: string): string[] {
  return [...stripCode(source).matchAll(MARKDOWN_LINK)]
    .map((match) => match[1])
    .filter((target) => !EXTERNAL_TARGET.test(target));
}

test("every relative Markdown link in root and docs prose resolves", () => {
  const broken: string[] = [];
  for (const file of proseFiles()) {
    for (const rawTarget of linkTargets(readFileSync(join(ROOT, file), "utf8"))) {
      const target = rawTarget.startsWith("<") ? rawTarget.slice(1, -1) : rawTarget;
      const path = decodeURIComponent(target.split("#")[0].split("?")[0]);
      if (!path) continue;
      const resolved = resolve(ROOT, dirname(file), path);
      if (!existsSync(resolved)) broken.push(`${file}: ${target}`);
    }
  }
  assert.deepEqual(broken, [], "relative Markdown links must point at tracked files");
});

test("the link check covers root and docs prose", () => {
  const files = proseFiles();

  assert.ok(files.includes("README.md"), "README.md must be scanned");
  assert.ok(files.includes("AGENTS.md"), "AGENTS.md must be scanned");
  assert.ok(
    linkTargets("[guide](docs-site/self-hosting.md)").includes("docs-site/self-hosting.md"),
  );
  assert.deepEqual(linkTargets("[site](https://example.com) and [top](#top)"), []);
});
