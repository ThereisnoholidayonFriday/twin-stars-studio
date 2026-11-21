const { contextBridge, ipcRenderer } = require("electron");
const subscribe = (channel, listener) => {
  const callback = (_event, value) => listener(value);
  ipcRenderer.on(channel, callback);
  return () => ipcRenderer.removeListener(channel, callback);
};
contextBridge.exposeInMainWorld("workflow", {
  call: (action, input) => ipcRenderer.invoke("workflow:call", action, input),
  credentials: (action, input) =>
    ipcRenderer.invoke("workflow:credentials", action, input),
  updates: (action, input) =>
    ipcRenderer.invoke("workflow:updates", action, input),
  subscribe: (listener) => subscribe("workflow:changed", listener),
  onUpdate: (listener) => subscribe("workflow:updates", listener),
});
