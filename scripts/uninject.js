const fs = require("fs");
const path = require("path");

const DISCORD_PATHS = [
  path.join(process.env.LOCALAPPDATA, "Discord"),
  path.join(process.env.LOCALAPPDATA, "DiscordPTB"),
  path.join(process.env.LOCALAPPDATA, "DiscordCanary"),
];

function uninject() {
  let removed = false;

  for (const base of DISCORD_PATHS) {
    if (!fs.existsSync(base)) continue;

    const appDir = fs
      .readdirSync(base)
      .filter((d) => d.startsWith("app-"))
      .sort()
      .pop();
    if (!appDir) continue;

    // Restore core index.js from backup
    const coreDir = path.join(
      base,
      appDir,
      "modules",
      "discord_desktop_core-1",
      "discord_desktop_core"
    );
    const indexFile = path.join(coreDir, "index.js");
    const backupFile = indexFile + ".bak";

    if (fs.existsSync(backupFile)) {
      fs.copyFileSync(backupFile, indexFile);
      fs.unlinkSync(backupFile);
      console.log(`Restored original index.js for ${path.basename(base)}`);
      removed = true;
    }

    // Also clean up old resources/app injection
    const oldAppDir = path.join(base, appDir, "resources", "app");
    if (fs.existsSync(oldAppDir)) {
      fs.rmSync(oldAppDir, { recursive: true, force: true });
      removed = true;
    }
  }

  if (!removed) {
    console.log("No injection found to remove.");
  } else {
    console.log("KTGCord uninjected. Restart Discord to restore default client.");
  }
}

uninject();
