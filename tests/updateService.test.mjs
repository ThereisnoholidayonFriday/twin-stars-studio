import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { ciVersion } from "../scripts/set-ci-version.mjs";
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
});
