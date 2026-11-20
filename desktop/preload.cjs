const { ipcRenderer, contextBridge } = require("electron");
contextBridge.exposeInMainWorld(
  "studioDesktop",
  Object.freeze({
    services: Object.freeze({
      call: (action, input) => ipcRenderer.invoke('studio:services:call', { action, input }),
      onEvent: (listener) => {
        const handler = (_event, value) => listener(value);
        ipcRenderer.on('studio:services:event', handler);
        return () => ipcRenderer.removeListener('studio:services:event', handler);
      },
    }),
    clipboard: Object.freeze({
      writeText: (text) =>
        ipcRenderer.invoke("studio:clipboard:write-text", text),
    }),
    web: Object.freeze({
      tool: (id, input) => ipcRenderer.invoke("studio:web:tool", { id, input }),
      cancel: (id) => ipcRenderer.invoke("studio:web:cancel", id),
    }),
    folder: Object.freeze({
      choose: (initialPath, scope) =>
        ipcRenderer.invoke("studio:folder:choose", { initialPath, scope }),
      manage: (folderId, input) =>
        ipcRenderer.invoke("studio:folder:manage", { folderId, input }),
      tool: (folderId, input, scope) =>
        ipcRenderer.invoke("studio:folder:tool", { folderId, input, scope }),
    }),
    materials: Object.freeze({
      choose: (initialPath) =>
        ipcRenderer.invoke("studio:materials:choose", initialPath),
      read: (session, id) =>
        ipcRenderer.invoke("studio:materials:read", { session, id }),
    }),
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
      persist: (source) => ipcRenderer.invoke("studio:images:persist", source),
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
      if (!root?.querySelector(".studio-shell .sidebar") ||
          !root.textContent.includes("工作空间")) return;
      observer.disconnect();
      let hermesBridgeAvailable = false;
      let modelBridgeAvailable = false;
      let imageSaveBridgeAvailable = false;
      let imageCacheBridgeAvailable = false;
      let credentialBridgeAvailable = false;
      let materialBridgeAvailable = false;
      let materialUiPassed = false;
      let folderReadBridgeAvailable = false;
      let documentReadBridgeAvailable = false;
      let semanticReadBridgeAvailable = false;
      let folderLinkUiPassed = false;
      let materialUiError = "";
      const initialWorkspace = root.textContent.includes("工作空间");
      let initialCanvas = false;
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
      try {
        const chosen = await ipcRenderer.invoke(
          "studio:materials:choose",
          "__smoke_fixture__",
        );
        const text = await ipcRenderer.invoke("studio:materials:read", {
          session: chosen.session,
          id: chosen.files.find((file) => file.name === "reading.txt").id,
        });
        const image = await ipcRenderer.invoke("studio:materials:read", {
          session: chosen.session,
          id: chosen.files.find((file) => file.name === "reading.png").id,
        });
        materialBridgeAvailable =
          chosen.ok &&
          text.content === "fixture material text" &&
          image.images?.[0]?.width === 30;
      } catch {}
      try {
        const choice = await ipcRenderer.invoke("studio:folder:choose");
        const listing = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "list_files" },
        });
        const read = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "read_file", path: "reading.txt" },
        });
        const outside = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "read_file", path: "../outside.txt" },
        });
        const search = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "search_content", query: "fixture material text" },
        });
        const pdf = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "read_file", path: "document.pdf", page: 1 },
        });
        const scan = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "read_file", path: "document.pdf", page: 2 },
        });
        const rendered = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "open_image", path: "document.pdf", page: 2 },
        });
        documentReadBridgeAvailable =
          pdf.ok &&
          pdf.ocr &&
          pdf.engine === "glm-ocr" &&
          pdf.text.includes("42") &&
          pdf.nativeText.includes("specification") &&
          scan.ok &&
          scan.ocr &&
          scan.engine === "glm-ocr" &&
          scan.text.includes("42") &&
          rendered.ok &&
          rendered.ocr &&
          rendered.engine === "glm-ocr" &&
          rendered.cached &&
          rendered.text === scan.text &&
          rendered.image.startsWith("data:image/png;");
        if (!documentReadBridgeAvailable)
          materialUiError = JSON.stringify({
            pdf: pdf.error,
            scan: scan.error,
            rendered: rendered.error,
            engines: [pdf.engine, scan.engine, rendered.engine],
            nativeTextPreserved: pdf.nativeText?.includes("specification"),
            ocrTextPresent: pdf.text?.includes("42") && scan.text?.includes("42"),
            previewCached: rendered.cached,
            previewMatches: rendered.text === scan.text,
          });
        await ipcRenderer.invoke("studio:folder:manage", {
          folderId: choice.folder.id,
          input: { action: "semantic_start" },
        });
        let semanticStatus;
        for (let i = 0; i < 100; i++) {
          semanticStatus = await ipcRenderer.invoke("studio:folder:manage", {
            folderId: choice.folder.id,
            input: { action: "status" },
          });
          if (["ready", "error"].includes(semanticStatus.semantic?.state))
            break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const semantic = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "search_semantic", query: "packaging measurements" },
        });
        semanticReadBridgeAvailable =
          semantic.ok &&
          semantic.mode === "hybrid" &&
          semantic.matches.some((item) => item.path === "document.pdf");
        if (!semanticReadBridgeAvailable)
          materialUiError += JSON.stringify({
            semanticError:
              semanticStatus?.semantic?.error ||
              semantic.error ||
              semantic.mode,
          });
        const revoked = await ipcRenderer.invoke("studio:folder:manage", {
          folderId: choice.folder.id,
          input: { action: "revoke" },
        });
        const denied = await ipcRenderer.invoke("studio:folder:tool", {
          folderId: choice.folder.id,
          input: { tool: "list_files" },
        });
        folderReadBridgeAvailable =
          choice.ok &&
          search.ok &&
          search.matches.some((item) => item.path === "reading.txt") &&
          revoked.ok &&
          !denied.ok &&
          listing.entries.length === 3 &&
          read.text === "fixture material text" &&
          outside.ok === false;
      } catch {}
      try {
        const waitFor = async (selector, timeout = 6000) => {
          const until = Date.now() + timeout;
          while (Date.now() < until) {
            const element = document.querySelector(selector);
            if (element) return element;
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          throw new Error(`UI fixture selector missing: ${selector}`);
        };
        const workbench = [...document.querySelectorAll("button")].find(
          (button) => button.textContent.trim() === "ChatStars",
        );
        workbench?.click();
        (await waitFor('button[title="新建项目"]')).click();
        const goal = await waitFor('.new-project-modal textarea[aria-label="描述任务目标"]');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(goal, '先讨论资料，不要生图');
        goal.dispatchEvent(new Event('input', { bubbles: true }));
        (await waitFor('.new-project-modal .task-entry-input button.primary:not(:disabled)')).click();
        (await waitFor(".wb-attachment-menu > summary")).click();
        initialCanvas = root.textContent.includes("无限画布");
        const folderButton = await waitFor(
          'button[aria-label="选用项目素材"]',
        );
        await new Promise((resolve) => setTimeout(resolve, 250));
        (
          document.querySelector('button[aria-label="选用项目素材"]') ||
          folderButton
        ).click();
        // Link through the material browser, then verify the same project link
        // from the management entry. Images are never auto-selected.
        (await waitFor('.project-materials-toolbar button[aria-label="关联文件夹"]')).click();
        await waitFor('.project-materials-meta details');
        // The materials browser now has an explicit return action. Its button
        // stays available during import, so wait for the import control first.
        await waitFor('.project-materials-toolbar button[aria-label="关联文件夹"]:not(:disabled)', 10000);
        (await waitFor('.project-materials-dialog button[aria-label="返回项目"]')).click();
        const closedUntil = Date.now() + 6000;
        while (document.querySelector('.project-materials-dialog') && Date.now() < closedUntil) await new Promise(resolve => setTimeout(resolve, 50));
        if (document.querySelector('.project-materials-dialog')) throw new Error('UI fixture: 返回项目 did not close the materials browser');
        // The unified composer owns the materials entry after the member-panel
        // cleanup. Reopen it to verify the persisted link through the real UI.
        (await waitFor(".wb-attachment-menu > summary")).click();
        (await waitFor('button[aria-label="选用项目素材"]')).click();
        // Every browse entry opens the unified material picker. Folder access
        // management is an explicit action inside its linked-folder section.
        const linkedDetails = await waitFor('.project-materials-meta details');
        linkedDetails.open = true;
        await waitFor('.project-materials-meta details button:not(:disabled)', 10000);
        const manageFolders = [...linkedDetails.querySelectorAll('button')]
          .find(button => button.textContent.trim() === '管理关联');
        if (!manageFolders || manageFolders.disabled) throw new Error('UI fixture: 管理关联 is unavailable');
        manageFolders.click();
        await waitFor(".resource-folder");
        folderLinkUiPassed =
          !document.querySelector(".material-dialog") &&
          !document.querySelector(".wb-composer .inline-image") &&
          document
            .querySelector(".resource-folder")
            .textContent.includes("material-fixture");
        (await waitFor('[aria-label="关闭项目资料"]')).click();
        (await waitFor(".wb-attachment-menu > summary")).click();
        [...document.querySelectorAll(".wb-attachment-options button")]
          .find((button) => button.textContent.trim() === "导入资料")
          .click();
        await waitFor(".material-dialog");
        [...document.querySelectorAll(".material-dialog button")]
          .find((button) => button.textContent === "导入并引用")
          .click();
        await waitFor(".wb-composer .inline-image");
        materialUiPassed =
          document.querySelectorAll('.wb-material-references .wb-reference-thumbnail').length === 3 &&
          root.textContent.includes("3 份原文件保存到本机") &&
          document.querySelectorAll(".wb-composer .inline-image").length === 3;
      } catch (error) {
        materialUiError = error.message;
      }
      ipcRenderer.send("studio:smoke-ready", {
        title: document.title,
        buttons: root.querySelectorAll("button").length,
        hasWorkspace: initialWorkspace,
        hasCanvas: initialCanvas,
        indexedDBAvailable: typeof indexedDB !== "undefined",
        hermesBridgeAvailable,
        modelBridgeAvailable,
        imageSaveBridgeAvailable,
        imageCacheBridgeAvailable,
        credentialBridgeAvailable,
        materialBridgeAvailable,
        materialUiPassed,
        folderReadBridgeAvailable,
        documentReadBridgeAvailable,
        semanticReadBridgeAvailable,
        folderLinkUiPassed,
        materialUiError,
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
