const { EventEmitter } = require("node:events");

function releaseNotesText(notes) {
  const text = Array.isArray(notes)
    ? notes.map(item => typeof item?.note === 'string' ? `${item.version || ''}\n${item.note}` : '').join('\n\n')
    : typeof notes === 'string' ? notes : '';
  return text.replace(/<\/(?:p|div|h[1-6]|li)>|<br\s*\/?\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .trim().slice(0, 12000);
}

class UpdateService extends EventEmitter {
  constructor(
    updater,
    {
      version,
      enabled = true,
      autoCheck = true,
      savePreferences = async () => {},
    },
  ) {
    super();
    this.updater = updater;
    this.enabled = enabled;
    this.savePreferences = savePreferences;
    this.state = {
      status: enabled ? "idle" : "unsupported",
      version,
      autoCheck,
      progress: 0,
      availableVersion: "",
      releaseNotes: "",
      lastChecked: "",
      error: "",
    };
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.on("checking-for-update", () =>
      this.patch({ status: "checking", error: "" }),
    );
    updater.on("update-available", (info) =>
      this.patch({
        status: "available",
        availableVersion: info.version,
        releaseNotes: releaseNotesText(info.releaseNotes),
        progress: 0,
        error: "",
        lastChecked: new Date().toISOString(),
      }),
    );
    updater.on("update-not-available", () =>
      this.patch({
        status: "up-to-date",
        availableVersion: "",
        releaseNotes: "",
        progress: 0,
        error: "",
        lastChecked: new Date().toISOString(),
      }),
    );
    updater.on("download-progress", (info) =>
      this.patch({
        status: "downloading",
        progress: Math.max(
          0,
          Math.min(100, Math.round(Number(info.percent) || 0)),
        ),
      }),
    );
    updater.on("update-downloaded", (info) =>
      this.patch({
        status: "downloaded",
        availableVersion: info.version,
        progress: 100,
        error: "",
      }),
    );
    updater.on("error", () => this.fail());
  }
  snapshot() {
    return { ...this.state };
  }
  patch(values) {
    this.state = { ...this.state, ...values };
    this.emit("state", this.snapshot());
    return this.snapshot();
  }
  fail() {
    return this.patch({
      status: "error",
      error: "暂时无法完成更新，请检查网络后重试，或前往版本页面下载安装。",
    });
  }
  async check() {
    if (
      !this.enabled ||
      ["checking", "downloading", "downloaded"].includes(this.state.status)
    )
      return this.snapshot();
    this.patch({ status: "checking", error: "" });
    try {
      await this.updater.checkForUpdates();
    } catch {
      this.fail();
    }
    return this.snapshot();
  }
  async download() {
    if (
      !this.enabled ||
      !["available", "error"].includes(this.state.status) ||
      !this.state.availableVersion
    )
      return this.snapshot();
    this.patch({ status: "downloading", progress: 0, error: "" });
    try {
      await this.updater.downloadUpdate();
    } catch {
      this.fail();
    }
    return this.snapshot();
  }
  async preferences(values) {
    if (!values || typeof values.autoCheck !== "boolean")
      throw new Error("更新偏好无效");
    await this.savePreferences({ autoCheck: values.autoCheck });
    return this.patch({ autoCheck: values.autoCheck });
  }
  install() {
    if (!this.enabled || this.state.status !== "downloaded") return false;
    this.updater.quitAndInstall(false, true);
    return true;
  }
}
module.exports = { UpdateService };
