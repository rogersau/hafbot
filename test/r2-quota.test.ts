/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Test compiled via tsconfig.tests.json.
import test from "node:test";

import type { GuildR2QuotaStore } from "../src/runtime/contracts";
import { resolveObjectBodySize, type ObjectStore } from "../src/runtime/object-store";
import { putManagedGuildObject } from "../src/runtime/portable-managed-object";
import { InMemoryObjectStore } from "./support/in-memory-object-store";
import {
  createProductionRuntimeStores,
  withStoreOverrides,
} from "./support/production-runtime-stores";

test("managed object writes persist the uploaded object size and release the reservation", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  const objects = new InMemoryObjectStore();

  const result = await putManagedGuildObject({
    key: "guild-1/channel-1.html",
    body: "abc",
    objects,
    guildEntitlements: fixture.stores.guildEntitlements,
    guildObjects: quotaStore,
    operationKey: "upload-1",
    now: () => 1_000,
  });

  assert.equal(result.sizeBytes, 3);
  assert.equal((await objects.head("guild-1/channel-1.html"))?.sizeBytes, 3);
  assert.deepEqual(await quotaStore.getGuildUsage("guild-1"), {
    usedBytes: 3,
    reservedBytes: 0,
    lastReconciledAtMs: null,
  });
});

test("managed object writes reject quota exhaustion before upload", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  await quotaStore.upsertObject({
    guildId: "guild-1",
    key: "guild-1/existing.bin",
    sizeBytes: 100 * 1024 * 1024,
    createdAtMs: 1,
  });
  const objects = new InMemoryObjectStore();

  await assert.rejects(
    putManagedGuildObject({
      key: "guild-1/channel-1.html",
      body: "abc",
      objects,
      guildEntitlements: fixture.stores.guildEntitlements,
      guildObjects: quotaStore,
      operationKey: "upload-1",
      now: () => 1_000,
    }),
    /Object storage quota exceeded/,
  );
  assert.equal(objects.objects.size, 0);
});

test("stream uploads require a trusted declared size without consuming the stream", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]));
      controller.close();
    },
  });

  await assert.rejects(
    putManagedGuildObject({
      key: "guild-1/proof.bin",
      body,
      objects: new InMemoryObjectStore(),
      guildEntitlements: fixture.stores.guildEntitlements,
      guildObjects: quotaStore,
    }),
    /trusted size/,
  );
  assert.equal(body.locked, false);
});

test("failed uploads release their production reservation", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  const objects = withStoreOverrides<ObjectStore>(new InMemoryObjectStore(), {
    async put() {
      throw new Error("object storage unavailable");
    },
  });

  await assert.rejects(
    putManagedGuildObject({
      key: "guild-1/proof.bin",
      body: "abc",
      objects,
      guildEntitlements: fixture.stores.guildEntitlements,
      guildObjects: quotaStore,
      operationKey: "upload-1",
      now: () => 1_000,
    }),
    /object storage unavailable/,
  );
  assert.deepEqual(await quotaStore.getGuildUsage("guild-1"), {
    usedBytes: 0,
    reservedBytes: 0,
    lastReconciledAtMs: null,
  });
});

test("size mismatch retains the upload reservation for reconciliation", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  const objects = withStoreOverrides<ObjectStore>(new InMemoryObjectStore(), {
    async put(key) {
      return {
        key,
        sizeBytes: 2,
        contentType: null,
        metadata: {},
        etag: null,
        uploadedAt: null,
      };
    },
  });

  await assert.rejects(
    putManagedGuildObject({
      key: "guild-1/proof.bin",
      body: "abc",
      objects,
      guildEntitlements: fixture.stores.guildEntitlements,
      guildObjects: quotaStore,
      operationKey: "upload-1",
      now: () => 1_000,
    }),
    /size mismatch/,
  );
  assert.deepEqual(await quotaStore.getGuildUsage("guild-1"), {
    usedBytes: 0,
    reservedBytes: 3,
    lastReconciledAtMs: null,
  });
});

test("commit failures retain the uploaded object and reservation for reconciliation", async () => {
  const fixture = createProductionRuntimeStores();
  const quotaStore = fixture.stores.guildR2Objects as GuildR2QuotaStore;
  const store = withStoreOverrides<GuildR2QuotaStore>(quotaStore, {
    async commitObject() {
      throw new Error("D1 unavailable");
    },
  });

  await assert.rejects(
    putManagedGuildObject({
      key: "guild-1/proof.bin",
      body: "abc",
      objects: new InMemoryObjectStore(),
      guildEntitlements: fixture.stores.guildEntitlements,
      guildObjects: store,
      operationKey: "upload-1",
      now: () => 1_000,
    }),
    /D1 unavailable/,
  );
  assert.deepEqual(await quotaStore.getGuildUsage("guild-1"), {
    usedBytes: 0,
    reservedBytes: 3,
    lastReconciledAtMs: null,
  });
});

test("object body sizes come from known bodies or an explicit trusted declaration", () => {
  assert.equal(resolveObjectBodySize("é"), 2);
  assert.equal(resolveObjectBodySize(new Uint8Array([1, 2, 3])), 3);
  assert.equal(resolveObjectBodySize(new ReadableStream<Uint8Array>(), 12), 12);
  assert.equal(resolveObjectBodySize(new ReadableStream<Uint8Array>()), null);
  assert.throws(() => resolveObjectBodySize("abc", 2), /size mismatch/);
});
