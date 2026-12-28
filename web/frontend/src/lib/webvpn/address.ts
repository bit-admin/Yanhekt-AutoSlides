/**
 * Addresses inside the school WebVPN (`webvpn.bit.edu.cn`), a web proxy:
 * `/<scheme>/<hex>/<path>`, where `<hex>` is the IV and the AES-128-CFB of the
 * host name. Key and IV are the same constant, printed in every WebVPN page.
 *
 * Every site opened there has the one origin `WEBVPN`, which is why the edition
 * can read aita without CORS and name it as referrer (see `media.ts`).
 */
export const WEBVPN = "https://webvpn.bit.edu.cn";

/** aita.yanhekt.cn inside WebVPN, without a trailing slash (`webvpn.test.ts` checks it). */
export const AITA = `${WEBVPN}/https/77726476706e69737468656265737421f1fe559d6929695e760d82b8d6562d`;

const KEY = new TextEncoder().encode("wrdvpnisthebest!");
const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** AES-128-CFB. Browsers have none, but CTR over one block of zeros gives the AES block it is made of. */
async function cfb(input: Uint8Array, decrypt: boolean): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", KEY, "AES-CTR", false, ["encrypt"]);
  const output = new Uint8Array(input.length);
  let previous: Uint8Array<ArrayBuffer> = KEY.slice();
  for (let at = 0; at < input.length; at += 16) {
    const pad = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CTR", counter: previous, length: 64 }, key, new Uint8Array(16)));
    const block = Uint8Array.from(input.slice(at, at + 16));
    const mixed = block.map((byte, i) => byte ^ pad[i]);
    output.set(mixed, at);
    previous = decrypt ? block : mixed;
  }
  return output;
}

/** The address of `url` inside WebVPN. Rejects where WebCrypto is missing (an insecure page). */
export async function webvpnAddress(url: string): Promise<string> {
  const { protocol, hostname, port, pathname, search, hash } = new URL(url);
  const host = toHex(KEY) + toHex(await cfb(new TextEncoder().encode(hostname), false));
  return `${WEBVPN}/${protocol.slice(0, -1)}${port ? `-${port}` : ""}/${host}${pathname}${search}${hash}`;
}

/** This site's root inside WebVPN, from what WebVPN prints in the page. Only inside WebVPN. */
export function ownRoot(): string {
  const { hex, scheme, port } = printed();
  return `${WEBVPN}/${scheme}${port ? `-${port}` : ""}/${hex}`;
}

/** The page resolves `/hls/…` against the bare WebVPN origin; the request needs this site's prefix there. */
export function relayUrl(url: string): string {
  const { pathname, search } = new URL(url, WEBVPN);
  return pathname.startsWith("/hls/") ? `${ownRoot()}${pathname}${search}` : url;
}

/** This site's real origin, from the same. Only inside WebVPN. */
export async function ownOrigin(): Promise<string> {
  const { hex, scheme, port } = printed();
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  const host = new TextDecoder().decode(await cfb(bytes.slice(KEY.length), true));
  return new URL(`${scheme}://${host}${port ? `:${port}` : ""}`).origin;
}

function printed(): { hex: string; scheme: string; port: string } {
  const page = globalThis as { __vpn_app_hostname_data?: string; __vpn_app_protocol_data?: string; __vpn_app_port_data?: string };
  return { hex: page.__vpn_app_hostname_data ?? "", scheme: page.__vpn_app_protocol_data || "https", port: page.__vpn_app_port_data ?? "" };
}
