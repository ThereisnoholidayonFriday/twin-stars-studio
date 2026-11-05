import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { ciVersion } from "../scripts/set-ci-version.mjs";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const { UpdateService } = createRequire(import.meta.url)(
  "../desktop/update-service.cjs",
);
function fixture(enabled = true) {
  const updater = new EventEmitter();
  updater.checkForUpdates = vi.fn(async () => {});
  updater.downloadUpdate = vi.fn(async () => {});
  updater.quitAndInstall = vi.fn();
  const savePreferences = vi.fn(async () => {});
  const service = new UpdateService(updater, {
    version: "0.1.1",
    enabled,
    savePreferences,
  });
  return { service, updater, savePreferences };
}
describe("desktop update lifecycle", () => {
  it("keeps release notes readable for GitHub HTML and full changelog responses", () => {
    const { service, updater } = fixture();
    updater.emit('update-available', { version: '0.1.2', releaseNotes: [
      { version: '0.1.2', note: '<p>新增画布 &amp; 更新弹窗</p><ul><li>修复保存</li></ul>' },
    ] });
    expect(service.snapshot().releaseNotes).toBe('0.1.2\n新增画布 & 更新弹窗\n• 修复保存');
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updater.emit('update-not-available');
    expect(service.snapshot().releaseNotes).toBe('');
  });
  it("checks once at a time and never silently downloads or installs on quit", async () => {
    const { service, updater } = fixture();
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.allowDowngrade).toBe(false);
    await service.check();
    await service.check();
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    updater.emit("update-not-available");
    expect(service.snapshot().status).toBe("up-to-date");
  });
  it("requires an available version before download and a verified completed download before install", async () => {
    const { service, updater } = fixture();
    await service.download();
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(service.install()).toBe(false);
    updater.emit("update-available", {
      version: "0.1.2",
      releaseNotes: "New canvas features",
    });
    await service.download();
    expect(updater.downloadUpdate).toHaveBeenCalledOnce();
    updater.emit("download-progress", { percent: 51.8 });
    expect(service.snapshot().progress).toBe(52);
    expect(service.install()).toBe(false);
    updater.emit("update-downloaded", { version: "0.1.2" });
    expect(service.install()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
  });
  it("sanitizes failures and permits download retries", async () => {
    const { service, updater } = fixture();
    updater.emit("update-available", { version: "0.1.2" });
    updater.downloadUpdate.mockRejectedValueOnce(
      new Error("token=private-credential"),
    );
    await service.download();
    expect(service.snapshot().status).toBe("error");
    expect(JSON.stringify(service.snapshot())).not.toContain(
      "private-credential",
    );
    await service.download();
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
  });
  it("keeps update preferences in the main process and does not update browser/development windows", async () => {
    const { service, updater, savePreferences } = fixture(false);
    await service.check();
    await service.download();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    await service.preferences({ autoCheck: false, token: "ignored" });
    expect(savePreferences).toHaveBeenCalledWith({ autoCheck: false });
    expect(service.snapshot().autoCheck).toBe(false);
    await expect(service.preferences({ autoCheck: "yes" })).rejects.toThrow();
  });
  it("produces increasing versions across workflow runs and rejects invalid metadata", () => {
    expect(ciVersion("0.1.1", "1")).toBe("0.1.2");
    expect(ciVersion("0.1.1", "25")).toBe("0.1.26");
    expect(() => ciVersion("wrong", "1")).toThrow();
    expect(() => ciVersion("0.1.1", "0")).toThrow();
  });
  it("does not assign a release version when imported by tests under GitHub Actions", () => {
    const root = mkdtempSync(path.join(tmpdir(), "studio-version-test-"));
    const packageFile = path.join(root, "package.json");
    const script = new URL("../scripts/set-ci-version.mjs", import.meta.url);
    const env = {
      ...process.env,
      GITHUB_ACTIONS: "true",
      GITHUB_RUN_NUMBER: "2",
    };
    try {
      writeFileSync(packageFile, JSON.stringify({ version: "0.1.1" }));
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `await import(${JSON.stringify(script.href)})`,
        ],
        { cwd: root, env },
      );
      expect(JSON.parse(readFileSync(packageFile, "utf8")).version).toBe(
        "0.1.1",
      );
      execFileSync(process.execPath, [fileURLToPath(script)], {
        cwd: root,
        env,
      });
      expect(JSON.parse(readFileSync(packageFile, "utf8")).version).toBe(
        "0.1.3",
      );
    } finally {
      unlinkSync(packageFile);
      rmdirSync(root);
    }
  });
});
