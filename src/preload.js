// Load Discord's original preload first
const originalPreload = process.env.KTGCORD_ORIGINAL_PRELOAD;
if (originalPreload) {
  require(originalPreload);
}

const fs = require("fs");
const path = require("path");
const { webFrame } = require("electron");

// Read the renderer script as a string and inject it directly
// (CSP blocks file:// script tags, so we use executeJavaScript instead)
const rendererPath = path.join(__dirname, "renderer.js");

process.once("loaded", () => {
  try {
    const rendererCode = fs.readFileSync(rendererPath, "utf-8");
    webFrame.executeJavaScript(rendererCode);
    console.log("[KTGCord] Renderer injected.");
  } catch (err) {
    console.error("[KTGCord] Failed to inject renderer:", err);
  }
});

console.log("[KTGCord] Preload loaded.");
