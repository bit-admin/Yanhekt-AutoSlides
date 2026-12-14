/**
 * The visitor's country as Cloudflare's edge sees it (`loc` in
 * `/cdn-cgi/trace`), for the small region marker beside the logo. The edge
 * answers the trace itself, so it costs no Worker request. Read once per
 * page load; a failed read leaves the marker empty.
 */
import { ref, type Ref } from 'vue'
import { parseTrace } from '../lib/connection/connectionReport'

/**
 * Mainland visitors are marked HK: the Worker is pinned to Hong Kong and
 * Cloudflare has no data centre in mainland China, so that is where their
 * requests are served.
 */
const SHOWN_AS: Record<string, string> = { CN: 'HK' }

const code = ref('')
let started = false

/** Two-letter region code to show beside the logo, or '' for none. */
export function useEdgeCountry(): Ref<string> {
  if (!started) {
    started = true
    void fetch('/cdn-cgi/trace', { cache: 'no-store' })
      .then((res) => (res.ok ? res.text() : ''))
      .then((raw) => {
        const loc = (parseTrace(raw).loc || '').toUpperCase()
        // `XX` / `T1` are Cloudflare's unknown / Tor markers, not countries.
        if (!/^[A-Z]{2}$/.test(loc) || loc === 'XX' || loc === 'T1') return
        code.value = SHOWN_AS[loc] ?? loc
      })
      .catch(() => {})
  }
  return code
}
