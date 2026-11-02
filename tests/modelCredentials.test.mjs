import { it, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { createCredentialStore } from "../desktop/model-credentials.cjs";
const key = randomBytes(32);
const crypto = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (value) => {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
  },
  decryptStringAsync: async (bytes) => {
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return {
      result: Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString("utf8"),
    };
  },
};
const fixture = {
  id: "model",
  baseUrl: "https://example.invalid/v1",
  key: "test-secret-not-real",
};
const directory = () => fs.mkdtemp(path.join(os.tmpdir(), "studio-key-test-"));
it("restores encrypted credentials in a fresh store and does not write plaintext", async () => {
  const dir = await directory();
  const store = createCredentialStore(dir, crypto);
  await store.save(fixture);
  const bytes = await fs.readFile(path.join(dir, "model-keys.enc"));
  expect(bytes.includes(Buffer.from(fixture.key))).toBe(false);
  expect(await createCredentialStore(dir, crypto).list()).toEqual([fixture]);
});
it("persists replacements and deletions, including after a restart", async () => {
  const dir = await directory(),
    store = createCredentialStore(dir, crypto);
  await store.save(fixture);
  await store.save({ ...fixture, key: "replacement" });
  expect(await createCredentialStore(dir, crypto).list()).toEqual([
    { ...fixture, key: "replacement" },
  ]);
  await store.remove(fixture.id);
  expect(await createCredentialStore(dir, crypto).list()).toEqual([]);
});
it("serializes simultaneous saves without losing another model", async () => {
  const store = createCredentialStore(await directory(), crypto);
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      store.save({ ...fixture, id: `m${i}` }),
    ),
  );
  expect(await store.list()).toHaveLength(10);
});
it("preserves the existing file when replacement fails", async () => {
  const dir = await directory();
  await createCredentialStore(dir, crypto).save(fixture);
  const broken = createCredentialStore(dir, crypto, {
    ...fs,
    rename: async () => {
      throw new Error("disk failure");
    },
  });
  await expect(broken.save({ ...fixture, key: "replacement" })).rejects.toThrow(
    "原密钥保持不变",
  );
  expect(await createCredentialStore(dir, crypto).list()).toEqual([fixture]);
});
it("does not overwrite corrupt data or fall back to plaintext encryption", async () => {
  const dir = await directory();
  await fs.writeFile(path.join(dir, "model-keys.enc"), "corrupt");
  await expect(
    createCredentialStore(dir, crypto).save(fixture),
  ).rejects.toThrow("原文件已保留");
  expect(await fs.readFile(path.join(dir, "model-keys.enc"), "utf8")).toBe(
    "corrupt",
  );
  const unavailable = createCredentialStore(await directory(), {
    ...crypto,
    isAsyncEncryptionAvailable: async () => false,
  });
  await expect(unavailable.save(fixture)).rejects.toThrow("未保存");
});
it.each([
  { ...fixture, key: "bad\nkey" },
  { ...fixture, baseUrl: "http://remote.invalid/v1" },
  { ...fixture, baseUrl: "https://user:pass@example.invalid" },
  { ...fixture, id: "" },
])("rejects invalid credentials without a file write", async (value) => {
  const dir = await directory();
  await expect(
    createCredentialStore(dir, crypto).save(value),
  ).rejects.toThrow();
  expect(await fs.readdir(dir)).toEqual([]);
});
