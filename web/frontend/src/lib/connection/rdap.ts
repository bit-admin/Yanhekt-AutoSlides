/**
 * The registry (RDAP) record for the viewer's IP address, read straight from
 * APNIC (falling back to rdap.org's bootstrap redirect) by the browser, and
 * flattened into rows for the Connection page. Labels are i18n keys under
 * `connection.rdap.`; values are plain text, optionally linked.
 */

export interface RdapValue {
  text: string;
  href?: string;
}

export interface RdapRow {
  /** i18n key under `connection.rdap.`. */
  label: string;
  values: RdapValue[];
  /** Monospace (addresses, handles) rather than prose. */
  code?: boolean;
}

export interface RdapRecord {
  rir: string;
  rows: RdapRow[];
  contacts: RdapRow[][];
  raw: string;
}

type Json = Record<string, any>;

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = v.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function remarkLines(j: Json | undefined, title: string | null): string[] {
  const out: string[] = [];
  for (const r of (j?.remarks as Json[] | undefined) ?? []) {
    if (title && r.title && r.title !== title) continue;
    if (!title && r.title === "description") continue;
    for (const d of (r.description as unknown[] | undefined) ?? []) {
      const s = String(d ?? "").trim();
      if (s) out.push(s);
    }
  }
  return out;
}

function cidrs(j: Json): string[] {
  return ((j.cidr0_cidrs as Json[] | undefined) ?? [])
    .map((c) => (c.v4prefix ? `${c.v4prefix}/${c.length}` : c.v6prefix ? `${c.v6prefix}/${c.length}` : ""))
    .filter(Boolean);
}

const compact = (s: string): string => s.replace(/\s+/g, "").replace(/–/g, "-");

const RIRS = ["APNIC", "ARIN", "RIPE", "LACNIC", "AFRINIC"];

export function rirLabel(j: Json): string {
  const port = String(j.port43 ?? "").toLowerCase();
  for (const rir of RIRS) if (port.includes(rir.toLowerCase())) return rir;
  for (const notice of (j.notices as Json[] | undefined) ?? []) {
    if (String(notice.title ?? "").toLowerCase() !== "source") continue;
    for (const d of (notice.description as unknown[] | undefined) ?? []) {
      const s = String(d ?? "").trim().toUpperCase();
      if (RIRS.includes(s)) return s;
    }
  }
  return "APNIC";
}

function prettyWords(s: unknown): string {
  const t = String(s ?? "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

function eventDate(j: Json, action: string): string {
  for (const e of (j.events as Json[] | undefined) ?? []) {
    if (e.eventAction === action && e.eventDate) return String(e.eventDate);
  }
  return "";
}

function prettyDate(iso: string, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return d.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

function vcardItems(ent: Json): unknown[][] {
  return (ent.vcardArray?.[1] as unknown[][] | undefined) ?? [];
}

function vcardText(ent: Json, name: string): string[] {
  const out: string[] = [];
  for (const item of vcardItems(ent)) {
    if (!item || item[0] !== name) continue;
    const raw = item[3];
    const text = String((Array.isArray(raw) ? raw.filter(Boolean).join(", ") : raw) ?? "").trim();
    if (text) out.push(text);
  }
  return unique(out);
}

function vcardAdr(ent: Json): string[] {
  const out: string[] = [];
  for (const item of vcardItems(ent)) {
    if (!item || item[0] !== "adr") continue;
    const params = (item[1] ?? {}) as Json;
    if (params.label) {
      out.push(String(params.label).trim());
      continue;
    }
    const raw = item[3];
    const text = String((Array.isArray(raw) ? raw.filter(Boolean).join(", ") : raw) ?? "").trim();
    if (text) out.push(text);
  }
  return unique(out);
}

function telKind(params: Json): string {
  const type = String((Array.isArray(params?.type) ? params.type.join(" ") : params?.type) ?? "").toLowerCase();
  if (type.includes("fax")) return "fax";
  if (type.includes("cell") || type.includes("mobile")) return "mobile";
  return "phone";
}

const ROLE_RANK: Record<string, number> = { abuse: 0, administrative: 1, technical: 2 };
const KNOWN_ROLES = new Set(["abuse", "administrative", "technical", "registrant", "billing", "noc"]);

function roleRank(ent: Json): number {
  let best = 9;
  for (const r of (ent.roles as unknown[] | undefined) ?? []) {
    const n = ROLE_RANK[String(r).toLowerCase()];
    if (n !== undefined && n < best) best = n;
  }
  return best;
}

const plain = (text: string): RdapValue => ({ text });

function contactRows(ent: Json, roleName: (role: string) => string): RdapRow[] {
  const rows: RdapRow[] = [];
  const roles = ((ent.roles as unknown[] | undefined) ?? []).map((r) => {
    const k = String(r).toLowerCase();
    return KNOWN_ROLES.has(k) ? roleName(k) : String(r);
  });
  if (roles.length) rows.push({ label: "roles", values: [plain(roles.join(" · "))] });
  const fn = vcardText(ent, "fn")[0];
  if (fn) rows.push({ label: "name", values: [plain(fn)] });
  if (ent.handle) rows.push({ label: "handle", values: [plain(String(ent.handle))], code: true });
  const adrs = vcardAdr(ent);
  if (adrs.length) rows.push({ label: "address", values: adrs.flatMap((a) => a.split("\n")).map(plain) });
  for (const item of vcardItems(ent)) {
    if (!item || item[0] !== "tel") continue;
    const text = String(item[3] ?? "").trim();
    if (text) rows.push({ label: telKind((item[1] ?? {}) as Json), values: [{ text, href: `tel:${text.replace(/[^\d+]/g, "")}` }] });
  }
  const emails = vcardText(ent, "email");
  if (emails.length) rows.push({ label: "email", values: emails.map((e) => ({ text: e, href: `mailto:${e}` })) });
  const remarks = remarkLines(ent, null);
  if (remarks.length) rows.push({ label: "remarks", values: remarks.map(plain) });
  return rows;
}

/** Flatten an RDAP IP network object. `roleName` names a known role in the page's language. */
export function readRdap(j: Json, locale: string, roleName: (role: string) => string, countryName: (code: string) => string): RdapRecord {
  const rows: RdapRow[] = [];
  const country = String(j.country ?? "").toUpperCase();
  const prefix = cidrs(j).join(", ");
  const handle = String(j.handle ?? "");
  const addr = j.startAddress && j.endAddress ? `${j.startAddress} – ${j.endAddress}` : "";
  const status = ((j.status as unknown[] | undefined) ?? []).map(prettyWords).filter(Boolean).join(", ");
  const desc = remarkLines(j, "description");
  const extra = remarkLines(j, null);

  if (j.name) rows.push({ label: "name", values: [plain(String(j.name))], code: true });
  if (desc.length) rows.push({ label: "network", values: desc.map(plain) });
  if (extra.length) rows.push({ label: "remarks", values: extra.map(plain) });
  if (country) {
    const name = countryName(country);
    rows.push({ label: "country", values: [plain(name && name !== country ? `${name} (${country})` : country)] });
  }
  if (prefix) rows.push({ label: "range", values: [plain(prefix)], code: true });
  if (addr && compact(addr) !== compact(prefix) && compact(addr) !== compact(handle)) {
    rows.push({ label: "addresses", values: [plain(addr)], code: true });
  }
  if (handle && compact(handle) !== compact(prefix) && compact(handle) !== compact(addr)) {
    rows.push({ label: "handle", values: [plain(handle)], code: true });
  }
  const type = prettyWords(j.type);
  if (type) rows.push({ label: "type", values: [plain(type)] });
  if (status) rows.push({ label: "status", values: [plain(status)] });
  const registered = prettyDate(eventDate(j, "registration"), locale);
  if (registered) rows.push({ label: "registered", values: [plain(registered)] });
  const changed = prettyDate(eventDate(j, "last changed"), locale);
  if (changed) rows.push({ label: "changed", values: [plain(changed)] });

  const contacts = [...((j.entities as Json[] | undefined) ?? [])]
    .sort((a, b) => roleRank(a) - roleRank(b))
    .map((ent) => contactRows(ent, roleName))
    .filter((r) => r.length > 0);

  return { rir: rirLabel(j), rows, contacts, raw: JSON.stringify(j, null, 2) };
}

async function fetchRdap(url: string): Promise<Json | null> {
  try {
    const res = await fetch(url, { cache: "no-store", headers: { Accept: "application/rdap+json, application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as Json;
  } catch {
    return null;
  }
}

/** The raw RDAP object for an IP, or null when neither registry answered. */
export async function loadRdap(ip: string): Promise<Json | null> {
  if (!ip) return null;
  const path = `/ip/${encodeURIComponent(ip)}`;
  return (await fetchRdap(`https://rdap.apnic.net${path}`)) ?? (await fetchRdap(`https://rdap.org${path}`));
}
