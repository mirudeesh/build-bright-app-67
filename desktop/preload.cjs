const { contextBridge, ipcRenderer } = require("electron");

let appVersion = "1.7.0";
try {
  const v = ipcRenderer.sendSync("liqueno:get-version");
  if (typeof v === "string" && v) appVersion = v;
} catch {
  // fallback
}

contextBridge.exposeInMainWorld("liquenoDesktop", {
  isDesktop: true,
  platform: process.platform,
  version: appVersion,
  checkForUpdates: () => ipcRenderer.invoke("liqueno:check-updates"),
  downloadUpdate: () => ipcRenderer.invoke("liqueno:download-update"),
  installUpdate: () => ipcRenderer.send("liqueno:install-update"),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("liqueno:update-status", handler);
    return () => ipcRenderer.removeListener("liqueno:update-status", handler);
  },
});
