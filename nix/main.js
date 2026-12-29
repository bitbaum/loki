// Thin Electron shell used by the Nix package until a full desktop build is
// wired in. Opens Loki; the packaged AppImage/deb remains the full agent.
const { app, BrowserWindow } = require("electron");
const url = process.env.LOKI_WEB_URL || "https://loki.orangecat.ch";
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "Loki Desktop",
    autoHideMenuBar: true,
  });
  win.loadURL(url);
});
app.on("window-all-closed", () => app.quit());
