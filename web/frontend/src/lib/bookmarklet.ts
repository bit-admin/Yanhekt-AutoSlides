/**
 * The sign-in bookmarklet: dragged to the bookmarks bar and clicked on
 * www.yanhekt.cn, it reads both sign-ins this browser holds and opens the
 * login page with them (`?v=2&…`, parsed by `bookmarkletReturn.ts`), where
 * the user reviews them and presses Verify. It first asks: OK returns to
 * AutoSlides, Cancel shows each value in a prompt to copy by hand (no
 * clipboard API).
 *
 * - Yanhekt (required): the `auth` entry in www's localStorage.
 * - Yanhe 2.0 (optional): aita's `_token` cookie, scoped to `.yanhekt.cn` and
 *   so readable on www too. It wraps the JWT in a signed Yii envelope. When it
 *   is absent or expired, the Yanhekt token still comes back, with
 *   `yanhe2_error` so the page can say how to add Yanhe 2.0; otherwise the
 *   JWT goes back as `jwt`.
 *
 * Nothing is checked here: aita refuses a cross-origin infosimple from www,
 * so the JWT's expiry is the only test before the login page.
 */

interface BookmarkletMessages {
  /** Clicked on aita: Yanhekt's token lives only in www's localStorage. */
  onAita: string;
  offSite: string;
  noYanhekt: string;
  /** Opening line of the return-or-copy choice, by what was found on aita. */
  foundBoth: string;
  foundMissing: string;
  foundExpired: string;
  /** OK returns to AutoSlides; Cancel shows the values to copy by hand. */
  choice: string;
  copyYanhekt: string;
  copyYanhe2: string;
}

const MESSAGES: Record<"en" | "zh", BookmarkletMessages> = {
  en: {
    onAita:
      "This is Yanhe 2.0. Keep this sign-in, then sign in on www.yanhekt.cn and click the bookmark there: it brings both sign-ins back.\n\nOpen www.yanhekt.cn now?",
    offSite: "This bookmark works on www.yanhekt.cn. Open it now?\n\nSign in there, then click the bookmark again.",
    noYanhekt: "No Yanhekt sign-in found. Sign in on www.yanhekt.cn, then click the bookmark again.",
    foundBoth: "Found your Yanhekt and Yanhe 2.0 sign-ins.",
    foundMissing: "Found your Yanhekt sign-in. No Yanhe 2.0 sign-in was found: to bring it too, sign in on aita.yanhekt.cn first.",
    foundExpired: "Found your Yanhekt sign-in. Your Yanhe 2.0 sign-in has expired: sign in on aita.yanhekt.cn again to bring it too.",
    choice: "OK: return to AutoSlides and fill them in.\nCancel: show them so you can copy them by hand.",
    copyYanhekt: "Yanhekt token:",
    copyYanhe2: "Yanhe 2.0 session:",
  },
  zh: {
    onAita:
      "当前是延河 2.0。请先在这里登录，再到 www.yanhekt.cn 登录并在那里点击书签，即可同时连接两个平台。\n\n现在打开 www.yanhekt.cn 吗？",
    offSite: "此书签需要在 www.yanhekt.cn 上使用。现在打开吗？\n\n登录后请再次点击书签。",
    noYanhekt: "未找到延河课堂登录信息。请先在 www.yanhekt.cn 登录，然后再次点击书签。",
    foundBoth: "已找到延河课堂和延河 2.0 的登录信息。",
    foundMissing: "已找到延河课堂登录信息。未找到延河 2.0 登录：如需一并连接，请先登录 aita.yanhekt.cn。",
    foundExpired: "已找到延河课堂登录信息。延河 2.0 登录已过期：请重新登录 aita.yanhekt.cn 后再一并连接。",
    choice: "确定：返回 AutoSlides 并自动填入。\n取消：显示登录信息以便手动复制。",
    copyYanhekt: "延河课堂 Token:",
    copyYanhe2: "延河 2.0 登录凭据：",
  },
};

/**
 * Runs on the Yanhekt page, not here: it is stringified into the bookmark, so
 * it must stay self-contained (no imports, no outer variables, ES5-safe).
 */
function bookmarkletMain(returnUrl: string, M: BookmarkletMessages): void {
  var WWW = "https://www.yanhekt.cn/";
  var host = location.hostname;
  if (host === "aita.yanhekt.cn") {
    if (confirm(M.onAita)) window.open(WWW, "_blank");
    return;
  }
  if (!/(^|\.)yanhekt\.cn$/.test(host)) {
    if (confirm(M.offSite)) window.open(WWW, "_blank");
    return;
  }

  var token = "";
  try {
    token = JSON.parse(localStorage.getItem("auth") || "{}").token || "";
  } catch (e) {
    token = "";
  }
  if (!token) {
    alert(M.noYanhekt);
    return;
  }

  var query = "?v=2&token=" + encodeURIComponent(token);
  var cookie = /(?:^|;\s*)_token=([^;]*)/.exec(document.cookie);
  var raw = "";
  if (cookie) {
    try {
      raw = decodeURIComponent(cookie[1]);
    } catch (e) {
      raw = cookie[1];
    }
  }
  var jwt = /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(raw);
  var state = "missing";
  if (jwt) {
    state = "expired";
    try {
      var claims = JSON.parse(atob(jwt[0].split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (typeof claims.exp === "number" && claims.exp * 1000 > Date.now()) state = "found";
    } catch (e) {
      state = "expired";
    }
  }
  var found = jwt && state === "found" ? jwt[0] : "";
  query += found ? "&jwt=" + encodeURIComponent(found) : "&yanhe2_error=" + state;
  var lead = found ? M.foundBoth : state === "expired" ? M.foundExpired : M.foundMissing;
  if (confirm(lead + "\n\n" + M.choice)) {
    window.open(returnUrl + query, "_blank");
    return;
  }
  /* Manual copy: prompt() shows each value selected, ready to copy. */
  prompt(M.copyYanhekt, token);
  if (found) prompt(M.copyYanhe2, found);
}

export function generateBookmarklet(language: "en" | "zh", returnUrl = window.location.origin + window.location.pathname): string {
  const source = `(${bookmarkletMain.toString()})(${JSON.stringify(returnUrl)},${JSON.stringify(MESSAGES[language])});`;
  // A javascript: URL is percent-decoded before it runs, so encode all of it.
  return "javascript:" + encodeURIComponent(source);
}
