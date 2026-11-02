const { ipcRenderer, contextBridge } = require("electron");
contextBridge.exposeInMainWorld(
  "studioDesktop",
  Object.freeze({
    credentials: Object.freeze({
      list: () => ipcRenderer.invoke("studio:credentials:list"),
      save: (value) =>
        ipcRenderer.invoke("studio:credentials:save", {
          id: value?.id,
          baseUrl: value?.baseUrl,
          key: value?.key,
        }),
      remove: (id) => ipcRenderer.invoke("studio:credentials:remove", id),
    }),
    images: Object.freeze({
      cache: (source) => ipcRenderer.invoke("studio:images:cache", source),
      save: (value) =>
        ipcRenderer.invoke("studio:images:save", {
          source: value?.source,
          name: value?.name,
        }),
    }),
    updates: Object.freeze({
      getState: () => ipcRenderer.invoke("studio:updates:state"),
      check: () => ipcRenderer.invoke("studio:updates:check"),
      download: () => ipcRenderer.invoke("studio:updates:download"),
      install: () => ipcRenderer.invoke("studio:updates:install"),
      preferences: (values) =>
        ipcRenderer.invoke("studio:updates:preferences", {
          autoCheck: values?.autoCheck,
        }),
      onState: (listener) => {
        const handler = (_event, value) => listener(value);
        ipcRenderer.on("studio:updates:changed", handler);
        return () =>
          ipcRenderer.removeListener("studio:updates:changed", handler);
      },
    }),
  }),
);

// The normal renderer receives no Node.js or Electron API. This diagnostic only
// observes an isolated smoke-test window and exposes nothing on window.
if (process.argv.includes("--studio-smoke")) {
  window.addEventListener("DOMContentLoaded", () => {
    const observer = new MutationObserver(check);
    async function check() {
      const root = document.getElementById("root");
      if (!root?.querySelector("button")) return;
      observer.disconnect();
      let hermesBridgeAvailable = false;
      let modelBridgeAvailable = false;
      let imageSaveBridgeAvailable = false;
      let imageCacheBridgeAvailable = false;
      let credentialBridgeAvailable = false;
      let credentialsRecoveredAfterRestart = false;
      try {
        const result = await fetch("/api/studio/hermes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Studio-Request": "hermes",
          },
          body: JSON.stringify({ action: "__desktop_contract_check__" }),
        });
        hermesBridgeAvailable = result.status === 400;
      } catch {
        /* Report a failed bridge without calling any external service. */
      }
      try {
        const result = await fetch("/api/studio/model", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Studio-Request": "model",
          },
          body: JSON.stringify({ action: "__desktop_contract_check__" }),
        });
        const payload = await result.json();
        modelBridgeAvailable =
          result.ok &&
          payload.data?.ok === false &&
          payload.data?.httpStatus === 400;
      } catch {}
      try {
        const result = await ipcRenderer.invoke("studio:images:save", {
          source: "",
        });
        imageSaveBridgeAvailable = result?.status === "error";
      } catch {}
      try {
        const source =
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
        const result = await ipcRenderer.invoke("studio:images:cache", source);
        imageCacheBridgeAvailable = result?.source === source;
      } catch {}
      try {
        const fixture = {
          id: "__smoke_persist__",
          baseUrl: "https://example.invalid/v1",
          key: "smoke-only-not-a-real-api-key",
        };
        const previous = await ipcRenderer.invoke("studio:credentials:list");
        credentialsRecoveredAfterRestart = !!previous.entries?.some(
          (item) => item.id === fixture.id && item.key === fixture.key,
        );
        const saved = await ipcRenderer.invoke(
          "studio:credentials:save",
          fixture,
        );
        await ipcRenderer.invoke("studio:credentials:save", {
          ...fixture,
          id: "__smoke_remove__",
        });
        const removed = await ipcRenderer.invoke(
          "studio:credentials:remove",
          "__smoke_remove__",
        );
        const loaded = await ipcRenderer.invoke("studio:credentials:list");
        credentialBridgeAvailable =
          saved.ok &&
          removed.ok &&
          loaded.ok &&
          loaded.entries.some(
            (item) => item.id === fixture.id && item.key === fixture.key,
          ) &&
          !loaded.entries.some((item) => item.id === "__smoke_remove__");
      } catch {}
      ipcRenderer.send("studio:smoke-ready", {
        title: document.title,
        buttons: root.querySelectorAll("button").length,
        hasWorkspace: root.textContent.includes("工作空间"),
        hasCanvas: root.textContent.includes("无限画布"),
        indexedDBAvailable: typeof indexedDB !== "undefined",
        hermesBridgeAvailable,
        modelBridgeAvailable,
        imageSaveBridgeAvailable,
        imageCacheBridgeAvailable,
        credentialBridgeAvailable,
        credentialsRecoveredAfterRestart,
      });
    }
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
    });
    check();
  });
}
