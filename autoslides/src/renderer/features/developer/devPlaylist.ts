/**
 * Developer → Playback shows the HLS playlists hls.js loaded. hls.js reads
 * them through the local video proxy, which points every segment back at
 * itself: those links carry the proxy port, the Yanhe 2.0 account and the
 * Yanhekt login token. The viewer shows each link as the upstream reference it
 * stands for instead, so the text matches what the server sent and holds no
 * credential (it may be copied into an issue).
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * The upstream reference behind one local proxy URL, or null when `raw` is not
 * a proxy URL. Yanhekt segments come back as written in the playlist (usually a
 * bare file name); Yanhe 2.0 references come back absolute, as the proxy holds
 * them. An unknown local route keeps its path with the credentials dropped.
 */
export function upstreamOfProxyUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' || !LOCAL_HOSTS.has(url.hostname)) return null

  const query = url.searchParams
  const path = url.pathname
  if (path === '/yanhe2' && query.get('u')) return query.get('u')
  if (/^\/(recorded|live|audio)$/.test(path) && query.get('originalUrl')) return query.get('originalUrl')
  const segment = /^\/(?:recorded|live)\/(.+)$/.exec(path)
  if (segment) return safeDecode(segment[1])

  for (const key of ['loginToken', 'account']) query.delete(key)
  const rest = query.toString()
  return `${path}${rest ? `?${rest}` : ''}`
}

/** Every proxy link in a playlist (media lines and `URI="…"` attributes) shown as its upstream reference. */
export function restoreProxiedPlaylist(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return line
      if (!trimmed.startsWith('#')) return upstreamOfProxyUrl(trimmed) ?? line
      return line.replace(/URI="([^"]+)"/g, (whole, reference: string) => {
        const upstream = upstreamOfProxyUrl(reference)
        return upstream === null ? whole : `URI="${upstream}"`
      })
    })
    .join('\n')
}

export type DevPlaylistKind = 'multivariant' | 'media'

export const playlistKindOf = (text: string): DevPlaylistKind =>
  /^#EXT-X-STREAM-INF/m.test(text) ? 'multivariant' : 'media'

/** A short name for a playlist tab: its upstream file name. */
export function playlistLabel(proxyUrl: string): string {
  const upstream = upstreamOfProxyUrl(proxyUrl) ?? proxyUrl
  try {
    const name = new URL(upstream).pathname.split('/').pop()
    return name ? safeDecode(name) : upstream
  } catch {
    return upstream.split(/[?#]/)[0].split('/').pop() || upstream
  }
}
