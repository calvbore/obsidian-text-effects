import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");
const release = process.argv.includes("--release");
const dist = path.join(root, "dist");
const webDist = path.join(root, "web-dist");

const rawCssPlugin = {
  name: "raw-css",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /\?raw$/ }, (args) => {
      const clean = args.path.slice(0, -4);
      return { path: path.resolve(args.resolveDir, clean), namespace: "raw-css" };
    });
    pluginBuild.onLoad({ filter: /.*/, namespace: "raw-css" }, async (args) => ({
      contents: await fs.promises.readFile(args.path, "utf8"),
      loader: "text",
    }));
  },
};

const BUILTIN_PACKS = ["big", "small", "shake", "nod", "explode", "ripple", "bloom", "jitter"];

async function effectCss() {
  const contract = await fs.promises.readFile(path.join(root, "src/styles/contract.css"), "utf8");
  const packs = [];
  for (const id of BUILTIN_PACKS) {
    const css = await fs.promises.readFile(path.join(root, `src/effects/packs/${id}.css`), "utf8");
    packs.push(`/* Built-in effect: ${id} */\n${css}`);
  }
  return { contract, effects: `${contract}\n\n${packs.join("\n\n")}\n` };
}

async function pluginCss() {
  const { effects } = await effectCss();
  const plugin = await fs.promises.readFile(path.join(root, "src/styles/plugin.css"), "utf8");
  return `${effects}\n/* Obsidian plugin UI */\n${plugin}\n`;
}

async function buildAll() {
  await fs.promises.mkdir(dist, { recursive: true });
  await fs.promises.mkdir(webDist, { recursive: true });

  const common = {
    bundle: true,
    target: "es2021",
    plugins: [rawCssPlugin],
    logLevel: "silent",
    sourcemap: watch ? "inline" : false,
  };

  await build({
    ...common,
    entryPoints: [path.join(root, "src/obsidian/main.ts")],
    outfile: path.join(dist, "main.js"),
    format: "cjs",
    platform: "browser",
    external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  });

  await fs.promises.copyFile(path.join(root, "manifest.json"), path.join(dist, "manifest.json"));
  await fs.promises.writeFile(path.join(dist, "styles.css"), await pluginCss(), "utf8");

  if (watch) {
    await fs.promises.writeFile(path.join(dist, ".hotreload"), "", "utf8");
  } else if (release) {
    await fs.promises.rm(path.join(dist, ".hotreload"), { force: true });
  }

  await build({
    ...common,
    entryPoints: [path.join(root, "web/main.ts")],
    outfile: path.join(webDist, "demo.js"),
    format: "esm",
    platform: "browser",
  });
  await fs.promises.writeFile(path.join(webDist, "text-effects.css"), (await effectCss()).effects, "utf8");
  await fs.promises.copyFile(path.join(root, "web/index.html"), path.join(webDist, "index.html"));
  await fs.promises.copyFile(path.join(root, "web/demo.css"), path.join(webDist, "demo.css"));
}

await buildAll();
console.log(watch ? "[build] initial build complete; watching…" : "[build] complete");

if (watch) {
  let timer = null;
  let building = false;
  let queued = false;
  const rebuild = async () => {
    if (building) {
      queued = true;
      return;
    }
    building = true;
    try {
      await buildAll();
      console.log(`[build] ${new Date().toLocaleTimeString()} rebuilt`);
    } catch (error) {
      console.error("[build] failed:", error instanceof Error ? error.message : error);
    } finally {
      building = false;
      if (queued) {
        queued = false;
        void rebuild();
      }
    }
  };
  const trigger = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void rebuild();
    }, 80);
  };
  fs.watch(path.join(root, "src"), { recursive: true }, trigger);
  fs.watch(path.join(root, "web"), { recursive: true }, trigger);
  fs.watch(path.join(root, "manifest.json"), trigger);
}
