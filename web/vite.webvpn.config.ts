import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildPlacement, checkSpecialMode, featureFlags } from "./vite.shared";

// The edition for the school WebVPN: the same Vue app, published under /webvpn/,
// where index.html sends a visitor who is inside WebVPN. `__WEBVPN__` is true:
// recordings play from aita through WebVPN (lib/webvpn/), and slide extraction
// and Notes are left out.
//
// WebVPN wraps every script it serves in a function and rewrites it, which breaks
// `import`, `let` and more. Text it passes through untouched. So the app is one
// script with no imports, shipped as .txt, which the page fetches and runs.
//
// Output goes to dist/webvpn, so this runs AFTER the main build, which empties dist/.

/** The page's own script: fetch the app and run it. WebVPN may leave a request unanswered, so it asks again. */
const boot = (file: string) => `
      (function () {
        var tries = 0;
        function load() {
          var control = new AbortController();
          var timer = setTimeout(function () { control.abort(); }, 10000);
          tries++;
          return fetch("${file}", { signal: control.signal }).then(function (response) {
            clearTimeout(timer);
            if (!response.ok) throw new Error("HTTP " + response.status);
            return response.text();
          }).catch(function (error) {
            clearTimeout(timer);
            if (tries < 3) return load();
            throw error;
          });
        }
        if (typeof window.vpn_eval === "function") {
          load().then(function (code) {
            // Named indirectly: WebVPN replaces a plain eval with its own rewriting one.
            window["ev" + "al"](code);
          });
        }
      })();
    `;

function shipAsText(): Plugin {
  return {
    name: "autoslides-webvpn-text",
    enforce: "post",
    generateBundle(_options, bundle) {
      const app = Object.values(bundle).find((file) => file.type === "chunk" && file.isEntry);
      const page = bundle["index.html"];
      if (app?.type !== "chunk" || page?.type !== "asset") throw new Error("The WebVPN edition's page or script is missing");
      const file = app.fileName.replace(/\.js$/, ".txt");
      this.emitFile({ type: "asset", fileName: file, source: app.code });
      delete bundle[app.fileName];
      const html = String(page.source);
      const withBoot = html
        .replace(/\s*<script type="module"[^>]*><\/script>/, "")
        .replace("</body>", () => `  <script>${boot(file)}</script>\n  </body>`);
      if (withBoot.includes('type="module"')) throw new Error("A module script is left in the WebVPN edition's page");
      page.source = withBoot;
      // Workers of what the edition leaves out; WebVPN would break them anyway.
      for (const name of Object.keys(bundle)) if (/\.worker-[\w-]+\.js$/.test(name)) delete bundle[name];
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
