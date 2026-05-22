const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const rendererPath = path.join(__dirname, "renderer.js");
const logFile = path.join(__dirname, "..", "debug.log");

fs.writeFileSync(logFile, "");

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(logFile, line);
}

log("Injector loaded.");

// ── Popout window management ─────────────────────────────────────────

const popoutWindows = new Map();

function createPopout(data) {
  const { channelId, channelName, guildName, html } = data;
  log(`Popout requested: #${channelName} (${channelId})`);

  if (popoutWindows.has(channelId)) {
    const existing = popoutWindows.get(channelId);
    if (!existing.isDestroyed()) {
      existing.focus();
      return;
    }
    popoutWindows.delete(channelId);
  }

  const popout = new BrowserWindow({
    width: 480,
    height: 700,
    title: `#${channelName} - ${guildName}`,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: false,
    },
  });

  popoutWindows.set(channelId, popout);
  popout.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  // Listen for send-message requests from the popout window
  popout.webContents.on("console-message", (_event, _level, message) => {
    if (!message.startsWith("__KTGCORD_SEND__:")) return;
    try {
      const { content } = JSON.parse(message.slice("__KTGCORD_SEND__:".length));
      log(`Popout send: #${channelName} -> ${content.substring(0, 50)}`);
      // Relay to the main renderer to send via API
      BrowserWindow.getAllWindows().forEach((w) => {
        if (!w.isDestroyed() && !Array.from(popoutWindows.values()).includes(w)) {
          w.webContents
            .executeJavaScript(
              `window.KTGCord?._sendMessage?.(${JSON.stringify(channelId)}, ${JSON.stringify(content)})`
            )
            .catch(() => {});
        }
      });
    } catch (e) {
      log(`Popout send parse error: ${e.message}`);
    }
  });

  popout.on("closed", () => {
    popoutWindows.delete(channelId);
    // Notify renderer that popout closed
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed() && !Array.from(popoutWindows.values()).includes(w)) {
        w.webContents
          .executeJavaScript(
            `window.KTGCord?._onPopoutClosed?.(${JSON.stringify(channelId)})`
          )
          .catch(() => {});
      }
    });
  });

  log(`Popout window created for #${channelName}`);
}

function replacePopoutMessages(channelId, html) {
  const popout = popoutWindows.get(channelId);
  if (popout && !popout.isDestroyed()) {
    popout.webContents
      .executeJavaScript(
        `(function(){
          var c = document.getElementById("messages");
          if(c){
            c.innerHTML = ${JSON.stringify(html)};
            c.scrollTop = c.scrollHeight;
          }
        })()`
      )
      .catch(() => {});
  }
}

function forwardMessageToPopout(channelId, msgHtml) {
  const popout = popoutWindows.get(channelId);
  if (popout && !popout.isDestroyed()) {
    popout.webContents
      .executeJavaScript(
        `(function(){
          var c = document.getElementById("messages");
          if(c){
            c.insertAdjacentHTML("beforeend", ${JSON.stringify(msgHtml)});
            if(c.scrollHeight - c.scrollTop - c.clientHeight < 100)
              c.scrollTop = c.scrollHeight;
          }
        })()`
      )
      .catch(() => {});
  }
}

function deleteMessageInPopout(channelId, messageId) {
  const popout = popoutWindows.get(channelId);
  if (popout && !popout.isDestroyed()) {
    popout.webContents
      .executeJavaScript(
        `(function(){
          var el = document.querySelector('[data-msg-id="${messageId}"]');
          if(el) el.remove();
        })()`
      )
      .catch(() => {});
  }
}

function sendFromPopout(channelId, content) {
  log(`Popout send: ${channelId} -> ${content.substring(0, 50)}`);
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed() && !Array.from(popoutWindows.values()).includes(w)) {
      w.webContents
        .executeJavaScript(
          `window.KTGCord?._sendFromPopout?.(${JSON.stringify(channelId)}, ${JSON.stringify(content)})`
        )
        .catch(() => {});
    }
  });
}

// ── Console message bridge (renderer → main) ────────────────────────

function setupConsoleBridge(win) {
  win.webContents.on("console-message", (_event, _level, message) => {
    if (!message.startsWith("__KTGCORD__:")) return;

    try {
      const payload = JSON.parse(message.slice("__KTGCORD__:".length));

      switch (payload.type) {
        case "popout":
          createPopout(payload.data);
          break;
        case "popout-message":
          forwardMessageToPopout(payload.data.channelId, payload.data.html);
          break;
        case "popout-replace-messages":
          replacePopoutMessages(payload.data.channelId, payload.data.html);
          break;
        case "popout-delete-message":
          deleteMessageInPopout(payload.data.channelId, payload.data.messageId);
          break;
        case "popout-send":
          sendFromPopout(payload.data.channelId, payload.data.content);
          break;
        default:
          log(`Unknown bridge message type: ${payload.type}`);
      }
    } catch (err) {
      log(`Bridge parse error: ${err.message}`);
    }
  });
}

// ── Window injection ─────────────────────────────────────────────────

let injectedWindows = new Set();

function injectIntoWindow(win) {
  setupConsoleBridge(win);

  win.webContents.on("dom-ready", () => {
    const url = win.webContents.getURL();
    log(`dom-ready on window ${win.id}, URL: ${url}`);
    if (url.includes("discord.com")) {
      executeRenderer(win);
    }
  });
}

function executeRenderer(win) {
  if (injectedWindows.has(win.id)) return;
  injectedWindows.add(win.id);

  try {
    const code = fs.readFileSync(rendererPath, "utf-8");
    win.webContents
      .executeJavaScript(code)
      .then(() => log(`Renderer executed in window ${win.id}`))
      .catch((err) => log(`executeJavaScript error: ${err.message}`));
  } catch (err) {
    log(`Failed to read renderer: ${err.message}`);
  }
}

app.on("browser-window-created", (_, win) => {
  log(`Window created: ${win.id}`);
  injectIntoWindow(win);
});

app.whenReady().then(() => {
  log("App ready.");
  BrowserWindow.getAllWindows().forEach((win) => injectIntoWindow(win));
});
