/**
 * The page's theme script, run out of WebVPN's reach like the app: a rewritten
 * script reads WebVPN's own copy of `localStorage`, where the app saves nothing.
 */
export const untouched = (code: string): string => `(0, window["ev" + "al"])(${JSON.stringify(code)});`;

/**
 * The edition page's own script, as text (`vite.webvpn.config.ts` puts it in the
 * page): fetch the app and run it. Two things make it ask again:
 * - WebVPN may leave a request unanswered.
 * - Just after a deploy, a server without the new file answers with the site's
 *   HTML page, status 200 and cacheable for a year. The second try replaces that
 *   answer in the browser's cache; later ones use an address no cache has seen.
 */
export const boot = (file: string): string => `
      (function () {
        var tries = 0;
        function load() {
          var control = new AbortController();
          var timer = setTimeout(function () { control.abort(); }, 10000);
          tries++;
          var address = "${file}" + (tries > 2 ? "?again=" + Date.now() : "");
          return fetch(address, { signal: control.signal, cache: tries > 1 ? "reload" : "default" }).then(function (response) {
            clearTimeout(timer);
            if (!response.ok) throw new Error("HTTP " + response.status);
            return response.text();
          }).then(function (code) {
            if (/^\\s*</.test(code)) throw new Error("A page came instead of the app");
            return code;
          }).catch(function (error) {
            clearTimeout(timer);
            if (tries >= 4) throw error;
            return new Promise(function (resolve) { setTimeout(resolve, 1000); }).then(load);
          });
        }
        if (typeof window.vpn_eval === "function") {
          load().then(function (code) {
            // Exactly this form: WebVPN's own eval, which a plain or a method call reaches,
            // rewrites every a[b] in the app and makes work on pixels far slower.
            (0, window["ev" + "al"])(code);
          });
        }
      })();
    `;
