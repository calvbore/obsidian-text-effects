import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

const rawCssPlugin = {
  name: "raw-css",
  enforce: "pre" as const,
  resolveId(source: string, importer: string | undefined) {
    if (!source.endsWith("?raw")) return null;
    const clean = source.slice(0, -4);
    return `${path.resolve(importer ? path.dirname(importer) : process.cwd(), clean)}?raw`;
  },
  load(id: string) {
    if (!id.endsWith("?raw")) return null;
    return `export default ${JSON.stringify(fs.readFileSync(id.slice(0, -4), "utf8"))};`;
  },
};

export default defineConfig({
  plugins: [rawCssPlugin],
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
    css: true,
  },
});
