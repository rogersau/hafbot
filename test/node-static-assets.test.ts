import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createAssetHandler } from "../src/node/static-assets";

test("static asset handler blocks traversal, dotfiles, and non-allowlisted root files while serving ETag/HEAD responses", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "haf-static-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  await mkdir(join(root, "admin", "assets"), { recursive: true });
  await mkdir(join(root, ".vite"), { recursive: true });
  await writeFile(join(root, "admin", "assets", "app.js"), "console.log('ok');");
  await writeFile(join(root, "admin", "assets", ".hidden"), "secret-dotfile");
  await writeFile(join(root, ".vite", "manifest.json"), '{"secret":true}');
  await writeFile(join(root, "favicon.ico"), "ico-bytes");
  await writeFile(join(root, "secret.txt"), "do-not-expose");

  let dynamicCalls = 0;
  const handler = createAssetHandler({
    staticRoot: root,
    dynamic: async () => {
      dynamicCalls += 1;
      return new Response("dynamic-fallback", { status: 404 });
    },
  });

  for (const path of [
    "/secret.txt",
    "/.vite/manifest.json",
    "/admin/assets/.hidden",
    "/admin/assets/../../secret.txt",
    "/admin/assets/%2e%2e/%2e%2e/secret.txt",
    "/admin/assets/%ZZinvalid",
  ]) {
    const response = await handler(new Request(`http://127.0.0.1${path}`));
    assert.equal(response.status, 404, `expected ${path} to fall through to dynamic handler`);
    assert.equal(await response.text(), "dynamic-fallback");
  }
  assert.equal(dynamicCalls, 6);

  // POST must not serve static files
  const postRes = await handler(
    new Request("http://127.0.0.1/admin/assets/app.js", { method: "POST" }),
  );
  assert.equal(postRes.status, 404);

  // Allowlisted root file and /admin/assets/* serve with nosniff + ETag + 304 + HEAD
  const iconRes = await handler(new Request("http://127.0.0.1/favicon.ico"));
  assert.equal(iconRes.status, 200);
  assert.equal(iconRes.headers.get("content-type"), "image/x-icon");
  assert.equal(iconRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await iconRes.text(), "ico-bytes");

  const jsRes = await handler(new Request("http://127.0.0.1/admin/assets/app.js"));
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers.get("content-type"), "text/javascript; charset=utf-8");
  const etag = jsRes.headers.get("etag");
  assert.ok(etag);
  assert.equal(await jsRes.text(), "console.log('ok');");

  const notModified = await handler(
    new Request("http://127.0.0.1/admin/assets/app.js", {
      headers: { "if-none-match": etag },
    }),
  );
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get("content-length"), null);
  assert.equal(await notModified.text(), "");

  const headRes = await handler(
    new Request("http://127.0.0.1/admin/assets/app.js", { method: "HEAD" }),
  );
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("etag"), etag);
  assert.equal(await headRes.text(), "");
});
