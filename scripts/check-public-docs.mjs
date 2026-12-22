import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
test("public docs build exposes self-hosting and current Cloudflare boundaries", () => {
  for (const file of ["index.html", "self-hosting.html", "deploy-cloudflare.html"]) {
    const dom = new JSDOM(readFileSync(`docs-site/.vitepress/dist/${file}`, "utf8"));
    assert.ok(
      dom.window.document.querySelector('meta[name="description"]')?.getAttribute("content"),
    );
    assert.ok(dom.window.document.querySelector('link[rel="canonical"]')?.getAttribute("href"));
    assert.ok(dom.window.document.querySelector("footer.haf-footer a[href='/self-hosting']"));
    dom.window.close();
  }
  const selfHosting = readFileSync("docs-site/.vitepress/dist/self-hosting.html", "utf8");
  assert.match(selfHosting, /self-host:rehearsal/);
  const sitemap = readFileSync("docs-site/.vitepress/dist/sitemap.xml", "utf8");
  assert.match(sitemap, /self-hosting/);
  assert.match(sitemap, /deploy-cloudflare/);
});

test("Pages deployment guide documents the Git integration settings", () => {
  const dom = new JSDOM(readFileSync("docs-site/.vitepress/dist/deploy-cloudflare.html", "utf8"));
  const text = dom.window.document.body.textContent ?? "";
  assert.match(text, /pnpm docs:build/);
  assert.match(text, /git fetch --unshallow/);
  assert.match(text, /docs-site\/\.vitepress\/dist/);
  assert.match(text, /PNPM_VERSION/);
  assert.match(text, /11\.1\.3/);
  dom.window.close();
});

test("public docs build emits a noindex 404 page", () => {
  const dom = new JSDOM(readFileSync("docs-site/.vitepress/dist/404.html", "utf8"));
  assert.equal(
    dom.window.document.querySelector('meta[name="robots"]')?.getAttribute("content"),
    "noindex",
  );
  dom.window.close();
});
