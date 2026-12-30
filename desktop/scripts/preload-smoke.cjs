// Opens a sandboxed window on the built preload and checks the bridge.
// Run: xvfb-run -a npx electron scripts/preload-smoke.cjs
const { app, BrowserWindow } = require("electron");
const { join } = require("path");

const preload = join(__dirname, "..", "out", "preload", "index.js");

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadURL("data:text/html,<html><body>preload</body></html>");
  const kind = await win.webContents.executeJavaScript("typeof window.lokiDesktop");
  const alias = await win.webContents.executeJavaScript("typeof window.fleetRunner");
  if (kind !== "object" || alias !== "object") {
    console.error(`preload smoke: lokiDesktop=${kind} fleetRunner=${alias}`);
    app.exit(1);
    return;
  }
  console.log("preload smoke: window.lokiDesktop is an object");
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
