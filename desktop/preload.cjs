const { contextBridge, ipcRenderer } = require("electron");
const invoke = async (channel, ...args) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    throw new Error(
      String(error.message || error).replace(
        /^Error invoking remote method '[^']+': (?:Error: )?/,
        "",
      ),
    );
  }
};
const subscribe = (channel, listener) => {
  const callback = (_event, value) => listener(value);
  ipcRenderer.on(channel, callback);
  return () => ipcRenderer.removeListener(channel, callback);
};
contextBridge.exposeInMainWorld("workflow", {
  copyText: (text) => invoke("workflow:copy", text),
  call: (action, input) => invoke("workflow:call", action, input),
  credentials: (action, input) =>
    invoke("workflow:credentials", action, input),
  updates: (action, input) =>
    invoke("workflow:updates", action, input),
  subscribe: (listener) => subscribe("workflow:changed", listener),
  onUpdate: (listener) => subscribe("workflow:updates", listener),
});
