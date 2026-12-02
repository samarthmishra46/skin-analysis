import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

/** Where the built widget.js is copied so each surface serves the same file. */
const COPY_TARGETS = [
  { app: "../../apps/web", file: "public/widget/widget.js" },
  { app: "../../apps/shopify", file: "extensions/skin-scan/assets/skin-scan-widget.js" },
];

function copyToSurfaces(): Plugin {
  return {
    name: "copy-widget-to-surfaces",
    closeBundle() {
      const src = path.resolve(import.meta.dirname, "dist/widget.js");
      if (!existsSync(src)) return;
      for (const target of COPY_TARGETS) {
        const appDir = path.resolve(import.meta.dirname, target.app);
        if (!existsSync(appDir)) continue; // surface not scaffolded yet
        const dest = path.join(appDir, target.file);
        mkdirSync(path.dirname(dest), { recursive: true });
        copyFileSync(src, dest);
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  build: {
    lib: {
      entry: path.resolve(import.meta.dirname, "src/index.ts"),
      formats: ["iife"],
      name: "SkinScan",
      fileName: () => "widget.js",
    },
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
    minify: mode !== "development",
    sourcemap: mode === "development",
  },
  plugins: [copyToSurfaces()],
  test: {
    environment: "happy-dom",
    include: ["test/**/*.test.ts"],
  },
}));
