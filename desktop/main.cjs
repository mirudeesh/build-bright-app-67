const { app, BrowserWindow, ipcMain, session, shell } = require("electron");
const path = require("path");
const { autoUpdater } = require("electron-updater");

const APP_URL = "https://liqueno.cloud.run";
let mainWindow = null;

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("liqueno:update-status", payload);
  }
}

function setupPermissions() {
  const ses = session.defaultSession;
  const allowed = new Set(["media", "microphone", "audioCapture", "notifications", "clipboard-read", "clipboard-sanitized-write"]);
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    try {
      const origin = new URL(details.requestingUrl || webContents.getURL()).origin;
      if (origin === APP_URL && allowed.has(permission)) {
        return callback(true);
      }
    } catch {
      // ignore invalid URL
    }
    return callback(false);
  });
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    return requestingOrigin === APP_URL && allowed.has(permission);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 420,
    minHeight: 600,
    title: "Liqueno",
    backgroundColor: "#1d2021",
    icon: path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin !== APP_URL && parsed.hostname !== "accounts.google.com" && !parsed.hostname.endsWith("firebaseapp.com")) {
        shell.openExternal(url);
        return { action: "deny" };
      }
    } catch {
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  mainWindow.loadURL(APP_URL);
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => sendUpdateStatus({ state: "checking" }));
  autoUpdater.on("update-available", (info) =>
    sendUpdateStatus({ state: "available", version: info.version })
  );
  autoUpdater.on("update-not-available", (info) =>
    sendUpdateStatus({ state: "not-available", version: info?.version })
  );
  autoUpdater.on("download-progress", (progress) =>
    sendUpdateStatus({ state: "downloading", percent: progress.percent })
  );
  autoUpdater.on("update-downloaded", (info) =>
    sendUpdateStatus({ state: "downloaded", version: info.version })
  );
  autoUpdater.on("error", (err) =>
    sendUpdateStatus({ state: "error", message: err?.message || "Update check failed" })
  );

  ipcMain.handle("liqueno:check-updates", async () => {
    try {
      const res = await autoUpdater.checkForUpdates();
      return { ok: true, version: res?.updateInfo?.version };
    } catch (err) {
      return { ok: false, error: err?.message || "Unable to check for updates" };
    }
  });

  ipcMain.handle("liqueno:download-update", async () => {
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || "Unable to download update" };
    }
  });

  ipcMain.on("liqueno:get-version", (event) => {
    event.returnValue = app.getVersion();
  });

  ipcMain.on("liqueno:install-update", () => {
    autoUpdater.quitAndInstall(false, true);
  });
}

app.whenReady().then(() => {
  setupPermissions();
  createWindow();
  setupAutoUpdater();

  // Check for desktop app updates automatically shortly after startup
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 6000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
