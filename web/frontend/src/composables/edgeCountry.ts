/**
 * What Cloudflare's edge says about this visit, from `/cdn-cgi/trace`: the
 * visitor's country (`loc`), for the small region marker beside the logo, and
 * the country of the data centre that answered (`colo`), for the sidebar's
 * fine print. The edge answers the trace itself, so it costs no Worker
 * request. Read once per page load; a failed read leaves both empty.
 */
import { ref, type Ref } from 'vue'
import { parseTrace } from '../lib/connection/connectionReport'
import { COLO_COUNTRY } from '../lib/connection/colos'

/**
 * Mainland visitors are marked HK: the Worker is pinned to Hong Kong and
 * Cloudflare has no data centre in mainland China, so that is where their
 * requests are served.
 */
const SHOWN_AS: Record<string, string> = { CN: 'HK' }

const code = ref('')
const coloCountry = ref('')
let started = false

function readTrace(): void {
  if (started) return
  started = true
  void fetch('/cdn-cgi/trace', { cache: 'no-store' })
    .then((res) => (res.ok ? res.text() : ''))
    .then((raw) => {
      const trace = parseTrace(raw)
      const loc = (trace.loc || '').toUpperCase()
      // `XX` / `T1` are Cloudflare's unknown / Tor markers, not countries.
      if (/^[A-Z]{2}$/.test(loc) && loc !== 'XX' && loc !== 'T1') code.value = SHOWN_AS[loc] ?? loc
      coloCountry.value = COLO_COUNTRY[(trace.colo || '').toUpperCase()] ?? ''
    })
    .catch(() => {})
}

/** Two-letter region code to show beside the logo, or '' for none. */
export function useEdgeCountry(): Ref<string> {
  readTrace()
  return code
}

/** Two-letter country of the data centre that served this visit, or '' when unknown. */
export function useEdgeColoCountry(): Ref<string> {
  readTrace()
  return coloCountry
}
