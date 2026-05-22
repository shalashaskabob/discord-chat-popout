const fs = require("fs");
const path = require("path");

const DISCORD_PATHS = [
  path.join(process.env.LOCALAPPDATA, "Discord"),
  path.join(process.env.LOCALAPPDATA, "DiscordPTB"),
  path.join(process.env.LOCALAPPDATA, "DiscordCanary"),
];

function findDiscordCore() {
  for (const base of DISCORD_PATHS) {
    if (!fs.existsSync(base)) continue;

    const appDir = fs
      .readdirSync(base)
      .filter((d) => d.startsWith("app-"))
      .sort()
      .pop();
    if (!appDir) continue;

    const coreDir = path.join(
      base,
      appDir,
      "modules",
      "discord_desktop_core-1",
      "discord_desktop_core"
    );
    const indexFile = path.join(coreDir, "index.js");

    if (fs.existsSync(indexFile)) {
      return { coreDir, indexFile, name: path.basename(base) };
    }
  }
  return null;
}

function inject() {
  const discord = findDiscordCore();
  if (!discord) {
    console.error("Could not find Discord installation.");
    process.exit(1);
  }

  console.log(`Found ${discord.name} at ${discord.coreDir}`);

  const indexContent = fs.readFileSync(discord.indexFile, "utf-8");

  // Check if already injected
  if (indexContent.includes("KTGCORD")) {
    console.log("KTGCord is already injected.");
    return;
  }

  // Back up original
  const backupFile = discord.indexFile + ".bak";
  if (!fs.existsSync(backupFile)) {
    fs.writeFileSync(backupFile, indexContent);
    console.log("Backed up original index.js");
  }

  const ktgcordInjector = path
    .resolve(__dirname, "..", "src", "injector.js")
    .replace(/\\/g, "/");

  // Prepend our injector before Discord's core loads
  const patchedContent = `// KTGCORD INJECTION START
require("${ktgcordInjector}");
// KTGCORD INJECTION END
${indexContent}`;

  fs.writeFileSync(discord.indexFile, patchedContent);

  // Clean up old resources/app injection if it exists
  const oldAppDir = path.join(discord.coreDir, "..", "..", "..", "resources", "app");
  if (fs.existsSync(oldAppDir)) {
    fs.rmSync(oldAppDir, { recursive: true, force: true });
    console.log("Cleaned up old resources/app injection.");
  }

  console.log("KTGCord injected successfully! Restart Discord to apply.");
}

inject();
