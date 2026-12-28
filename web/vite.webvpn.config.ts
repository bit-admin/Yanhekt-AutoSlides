import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { boot, untouched } from "./frontend/src/lib/webvpn/boot";
import { buildPlacement, checkSpecialMode, featureFlags } from "./vite.shared";

// The edition for the school WebVPN: the same Vue app, published under /webvpn/,
// where index.html sends a visitor who is inside WebVPN. `__WEBVPN__` is true:
// recordings play from aita through WebVPN (lib/webvpn/), and Notes is left out.
//
// WebVPN wraps every script it serves in a function and rewrites it, which breaks
// `import`, `let` and more. Text it passes through untouched. So the app is one
// script with no imports, shipped as .txt, which the page fetches and runs.
//
// Output goes to dist/webvpn, so this runs AFTER the main build, which empties dist/.

/**
 * A worker with its own script file does not run inside WebVPN; one made from a
 * Blob does. These two are small, so the edition carries them in its one script.
 */
function inlineWorkers(): Plugin {
  return {
    name: "autoslides-webvpn-inline-workers",
    enforce: "pre",
    resolveId(source, importer) {
      if (!/\/(slideProcessor|postProcessor)\.worker\?worker$/.test(source)) return null;
      return this.resolve(`${source}&inline`, importer, { skipSelf: true });
    },
  };
}

function shipAsText(): Plugin {
  return {
    name: "autoslides-webvpn-text",
    enforce: "post",
    generateBundle(_options, bundle) {
      const app = Object.values(bundle).find((file) => file.type === "chunk" && file.isEntry);
      const page = bundle["index.html"];
      if (app?.type !== "chunk" || page?.type !== "asset") throw new Error("The WebVPN edition's page or script is missing");
      // Auto Crop's worker is a file of its own, fetched as text too (lib/webvpn/cropWorker.ts).
      let code = app.code;
      for (const name of Object.keys(bundle)) {
        if (!/\.worker-[\w-]+\.js$/.test(name)) continue;
        const worker = bundle[name];
        if (!/autoCrop\.worker-/.test(name) || worker.type !== "asset" || !code.includes(name)) {
          throw new Error(`${name} is a worker file, which WebVPN does not run`);
        }
        const text = name.replace(/\.js$/, ".txt");
        this.emitFile({ type: "asset", fileName: text, source: worker.source });
        delete bundle[name];
        code = code.replaceAll(name, text);
      }
      const file = app.fileName.replace(/\.js$/, ".txt");
      this.emitFile({ type: "asset", fileName: file, source: code });
      delete bundle[app.fileName];
      const html = String(page.source);
      const theme = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((found) => found[1]).filter((script) => script.includes("autoslides.config"));
      if (theme.length !== 1) throw new Error("The WebVPN edition's page has no theme script");
      const withBoot = html
        .replace(theme[0], () => untouched(theme[0]))
        .replace(/\s*<script type="module"[^>]*><\/script>/, "")
        .replace("</body>", () => `  <script>${boot(file)}</script>\n  </body>`);
      if (withBoot.includes('type="module"')) throw new Error("A module script is left in the WebVPN edition's page");
      page.source = withBoot;
    },
  };
}

export default defineConfig({
  root: "frontend",
  // Relative: inside WebVPN the path has a prefix.
  base: "./",
  experimental: {
    // The script is run as text, so it has no address of its own and Vite would
    // look for images beside the page. The page's folder is the one fixed point.
    renderBuiltUrl: (file, { hostType }) =>
      hostType === "js" ? { runtime: `new URL(${JSON.stringify(file)}, document.baseURI).href` } : { relative: true },
  },
  define: { __DEMO__: "false", __WEBVPN__: "true", ...featureFlags, ...buildPlacement() },
  plugins: [
    vue(),
    checkSpecialMode(),
    inlineWorkers(),
    shipAsText(),
    {
      // The 32 MB of public/fonts/ serve Notes and PDF export, which are left out.
      name: "autoslides-webvpn-drop-fonts",
      closeBundle() {
        rmSync(fileURLToPath(new URL("./dist/webvpn/fonts", import.meta.url)), { recursive: true, force: true });
      },
    },
  ],
  build: {
    outDir: "../dist/webvpn",
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    // One script on purpose.
    chunkSizeWarningLimit: 6000,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
