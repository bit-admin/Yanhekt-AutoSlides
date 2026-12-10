// GitHub-rendered Markdown, reshaped into the body of a Documentation page.
//
// The HTML is GitHub's own render (sanitised server-side; see lib/github.ts).
// Two kinds of page use it:
//   - an app's User Guide: the repository README;
//   - a Developer Docs page: a file under this repository's docs/, listed by
//     docs/README.md (its tables are the catalogue: group, link, summary).
//
// Reshaping, for our page rather than GitHub's:
//   - a README's centred title block is dropped, a developer doc's H1 becomes
//     the page title (the page has its own header);
//   - each heading takes the id its `a.anchor` pointed at, and the anchor icon
//     goes, so in-page links (`#-快速开始`) land and the TOC can list them;
//   - relative links resolve against the file's own folder: another docs/ page
//     becomes an in-app /docs/dev/ link, anything else opens on GitHub;
//   - links leaving the page open in a new tab, images load lazily, and wide
//     tables scroll inside a wrapper instead of widening the column.
// Browser-only (DOMParser).

import { fetchReadmeHtml, fetchRepoFileHtml, repoFileUrls, type RepoRef } from "./github";

export interface DocHeading {
  id: string;
  text: string;
}

export interface ShapedDoc {
  html: string;
  /** Second-level headings, for "In this article". */
  headings: DocHeading[];
  /** The file's H1, when `takeTitle` was asked for. */
  title: string;
}

interface ShapeOptions {
  /** Drop a leading `<div align="center">` that carries the README's H1. */
  dropTitleBlock?: boolean;
  /** Remove the first H1 and return its text as `title`. */
  takeTitle?: boolean;
  /** Rewrites a relative link; return null to leave it as GitHub wrote it. */
  resolveLink?: (href: string, kind: "href" | "src") => string | null;
}

/** The repository whose docs/ folder is Developer Docs. */
export const DEV_REPO: RepoRef = { owner: "bit-admin", repo: "Yanhekt-AutoSlides" };
const DEV_ROOT = "docs/";
const DEV_INDEX = `${DEV_ROOT}README.md`;

const isAbsolute = (value: string) => /^(https?:)?\/\/|^data:|^#|^mailto:/i.test(value);

export function shapeDoc(source: string, options: ShapeOptions = {}): ShapedDoc {
  const doc = new DOMParser().parseFromString(`<div id="doc-root">${source}</div>`, "text/html");
  const root = doc.getElementById("doc-root")!;
  const body = root.querySelector("article") ?? root;

  if (options.dropTitleBlock) {
    const first = body.firstElementChild;
    if (first?.matches('div[align="center"]') && first.querySelector("h1")) first.remove();
  }

  let title = "";
  if (options.takeTitle) {
    const h1 = body.querySelector("h1");
    if (h1) {
      h1.querySelector("a.anchor")?.remove();
      title = h1.textContent?.trim() ?? "";
      (h1.closest(".markdown-heading") ?? h1).remove();
    }
  }

  const headings: DocHeading[] = [];
  const used = new Set<string>();
  body.querySelectorAll<HTMLElement>("h1, h2, h3, h4").forEach((heading) => {
    const wrapper = heading.closest(".markdown-heading");
    const anchor = (wrapper ?? heading).querySelector<HTMLAnchorElement>("a.anchor");
    const raw = anchor?.getAttribute("href")?.replace(/^#/, "") ?? anchor?.id.replace(/^user-content-/, "") ?? "";
    anchor?.remove();
    const id = safeDecode(raw);
    if (!id || used.has(id)) return;
    used.add(id);
    heading.id = id;
    if (heading.tagName === "H2") headings.push({ id, text: heading.textContent?.trim() ?? "" });
  });

  if (options.resolveLink) {
    const resolve = options.resolveLink;
    body.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
      const href = a.getAttribute("href")!;
      if (isAbsolute(href)) return;
      const next = resolve(href, "href");
      if (next !== null) a.setAttribute("href", next);
    });
    body.querySelectorAll<HTMLImageElement>("img[src]").forEach((img) => {
      const src = img.getAttribute("src")!;
      if (isAbsolute(src)) return;
      const next = resolve(src, "src");
      if (next !== null) img.setAttribute("src", next);
    });
  }

  body.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    if (/^https?:/i.test(a.getAttribute("href") ?? "")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  });
  body.querySelectorAll("img").forEach((img) => img.setAttribute("loading", "lazy"));
  body.querySelectorAll("table").forEach((table) => {
    const wrap = doc.createElement("div");
    wrap.className = "doc-table";
    table.replaceWith(wrap);
    wrap.appendChild(table);
  });

  return { html: body.innerHTML, headings, title };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/* ---------- Developer Docs paths ---------- */

/** A Developer Docs page id: its path under docs/ without `.md`, e.g. `yanhekt/api`. */
const PAGE_ID = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/i;

export const isDevPageId = (page: string): boolean => PAGE_ID.test(page);

export const devPagePath = (page: string): string => `${DEV_ROOT}${page}.md`;

/**
 * Resolves a link written in the repo file at `fromPath` to a repo path plus
 * hash, or null when it climbs out of the repository.
 */
export function resolveRepoPath(href: string, fromPath: string): { path: string; hash: string } | null {
  const base = new URL(`https://repo.invalid/${fromPath}`);
  const url = new URL(href, base);
  if (url.host !== base.host) return null;
  const path = safeDecode(url.pathname.replace(/^\//, ""));
  return path ? { path, hash: url.hash } : null;
}

/** The in-app page id for a repo path under docs/, or null. `docs/README.md` is the catalogue itself. */
export function devPageIdFor(path: string): string | null {
  if (!path.startsWith(DEV_ROOT) || !path.toLowerCase().endsWith(".md") || path === DEV_INDEX) return null;
  const page = path.slice(DEV_ROOT.length, -3);
  return isDevPageId(page) ? page : null;
}

/** Link resolver for a file of the docs repository: docs pages stay in-app, the rest go to GitHub. */
export function devLinkResolver(fromPath: string): ShapeOptions["resolveLink"] {
  return (href, kind) => {
    const target = resolveRepoPath(href, fromPath);
    if (!target) return null;
    const urls = repoFileUrls(DEV_REPO, target.path);
    if (kind === "src") return urls.raw;
    if (target.path === DEV_INDEX) return `/docs${target.hash}`;
    const page = devPageIdFor(target.path);
    if (page) return `/docs/dev/${page}${target.hash}`;
    return urls.blob + target.hash;
  };
}

/* ---------- Developer Docs catalogue ---------- */

export interface DevDocEntry {
  /** In-app page id, or null for a file outside docs/ (opened on GitHub). */
  page: string | null;
  /** Repo path, e.g. `docs/yanhekt/api.md`. */
  path: string;
  /** Shown name: the link text without `.md`. */
  title: string;
  summary: string;
  /** github.com address of the file. */
  href: string;
}

export interface DevDocGroup {
  title: string;
  entries: DevDocEntry[];
}

/**
 * Reads docs/README.md's tables: under each H2, a row whose first cell links
 * to a Markdown file is one entry (the second cell is its summary). Rows that
 * link to code, lists, and the PDF are not docs pages and are skipped.
 */
export function parseDevIndex(source: string): DevDocGroup[] {
  const doc = new DOMParser().parseFromString(`<div id="doc-root">${source}</div>`, "text/html");
  const root = doc.getElementById("doc-root")!;
  const groups: DevDocGroup[] = [];
  let current: DevDocGroup | null = null;

  root.querySelectorAll("h2, table").forEach((el) => {
    if (el.tagName === "H2") {
      el.querySelector("a.anchor")?.remove();
      current = { title: el.textContent?.trim() ?? "", entries: [] };
      groups.push(current);
      return;
    }
    if (!current) return;
    el.querySelectorAll("tbody tr").forEach((row) => {
      const cells = row.querySelectorAll("td");
      const link = cells[0]?.querySelector<HTMLAnchorElement>("a[href]");
      const href = link?.getAttribute("href");
      if (!link || !href || isAbsolute(href)) return;
      const target = resolveRepoPath(href, DEV_INDEX);
      if (!target || !target.path.toLowerCase().endsWith(".md")) return;
      current!.entries.push({
        page: devPageIdFor(target.path),
        path: target.path,
        title: (link.textContent ?? "").trim().replace(/\.md$/i, ""),
        summary: cells[1]?.textContent?.trim() ?? "",
        href: repoFileUrls(DEV_REPO, target.path).blob,
      });
    });
  });

  return groups.filter((g) => g.entries.length > 0);
}

/* ---------- loading ---------- */

// One fetch per file per page load: moving between the docs and back should
// not spend the 60-an-hour GitHub allowance again. A failure is not kept, so
// Try Again really tries again.
const cache = new Map<string, Promise<unknown>>();

function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let pending = cache.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = load();
    pending.catch(() => cache.delete(key));
    cache.set(key, pending);
  }
  return pending;
}

export function loadReadme(repo: RepoRef): Promise<ShapedDoc> {
  return once(`readme:${repo.owner}/${repo.repo}`, () =>
    fetchReadmeHtml(repo).then((html) => shapeDoc(html, { dropTitleBlock: true })),
  );
}

export function loadDevIndex(): Promise<DevDocGroup[]> {
  return once("dev-index", () => fetchRepoFileHtml(DEV_REPO, DEV_INDEX).then(parseDevIndex));
}

export function loadDevDoc(page: string): Promise<ShapedDoc> {
  if (!isDevPageId(page)) return Promise.reject(new Error("not a docs page"));
  const path = devPagePath(page);
  return once(`dev:${path}`, () =>
    fetchRepoFileHtml(DEV_REPO, path).then((html) =>
      shapeDoc(html, { takeTitle: true, resolveLink: devLinkResolver(path) }),
    ),
  );
}
