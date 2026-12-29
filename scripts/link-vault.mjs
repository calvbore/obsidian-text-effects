import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env.local");

function readVaultPath() {
  if (process.env.OBSIDIAN_VAULT) return process.env.OBSIDIAN_VAULT;
  if (!fs.existsSync(envFile)) return null;
  const line = fs
    .readFileSync(envFile, "utf8")
    .split(/\r?\n/)
    .find((entry) => entry.trim().startsWith("OBSIDIAN_VAULT="));
  return line ? line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : null;
}

const vault = readVaultPath();
if (!vault) {
  console.error("Set OBSIDIAN_VAULT in .env.local or the environment, for example:\nOBSIDIAN_VAULT=/path/to/test-vault");
  process.exit(1);
}
const pluginsDir = path.join(vault, ".obsidian", "plugins");
if (!fs.existsSync(pluginsDir)) {
  console.error(`No Obsidian plugins directory at ${pluginsDir}`);
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const target = path.join(root, "dist");
fs.mkdirSync(target, { recursive: true });
const link = path.join(pluginsDir, manifest.id);

let current = null;
try {
  current = fs.lstatSync(link);
} catch {
  // Link does not exist yet.
}
if (current) {
  if (current.isSymbolicLink() && fs.realpathSync(link) === fs.realpathSync(target)) {
    console.log(`[link] ${link} already points to ${target}`);
    process.exit(0);
  }
  console.error(`${link} already exists and is not the expected symlink. Move it aside before linking.`);
  process.exit(1);
}
fs.symlinkSync(target, link, "dir");
console.log(`[link] ${link} -> ${target}`);
console.log("Enable Hot Reload and Text Effects once in Obsidian. Development builds auto-enable the plugin via .hotreload.");
