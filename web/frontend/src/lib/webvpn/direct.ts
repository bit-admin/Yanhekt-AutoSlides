/**
 * Requests that leave WebVPN, for Yanhekt's live servers, which WebVPN refuses.
 * WebVPN's script rewrites `fetch`, XHR and the Workers a page makes from a Blob
 * or a file; a Worker made from a `data:` address keeps the browser's own fetch
 * (`directWorker` sees to it).
 * Its origin is "null", so this reaches only servers with CORS `*`, as those are.
 * On campus they have private addresses, and Chrome asks the visitor first.
 */
const SOURCE = `
var open = {};
onmessage = function (event) {
  var message = event.data;
  if (message.stop) { if (open[message.id]) open[message.id].abort(); return; }
  var control = open[message.id] = new AbortController();
  fetch(message.url, { signal: control.signal, credentials: "omit", cache: "no-store" })
    .then(function (response) {
      return response.arrayBuffer().then(function (body) {
        postMessage({ id: message.id, status: response.status, body: body }, [body]);
      });
    })
    .catch(function (error) { postMessage({ id: message.id, status: 0, error: String(error) }); })
    .then(function () { delete open[message.id]; });
};`;

interface Answer {
  id: number;
  status: number;
  body?: ArrayBuffer;
  error?: string;
}

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (answer: Answer) => void>();

function directWorker(): Worker {
  if (worker) return worker;
  const url = `data:text/javascript;base64,${btoa(SOURCE)}`;
  // WebVPN looks a Worker's address up here before it rewrites it. The school's
  // setting (`__vpn_worker_mode` 2) leaves `data:` alone; others would wrap it.
  const known = (globalThis as { vpnWorkerCache?: Record<string, string> }).vpnWorkerCache;
  if (known) known[url] = url;
  worker = new Worker(url);
  worker.onmessage = (event: MessageEvent<Answer>) => {
    waiting.get(event.data.id)?.(event.data);
    waiting.delete(event.data.id);
  };
  return worker;
}

/** GET `url` from the visitor's own network. Rejects like `fetch`. */
export function fetchDirect(url: string, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const target = directWorker();
    const id = nextId++;
    const onAbort = () => {
      waiting.delete(id);
      target.postMessage({ id, stop: true });
      reject(new DOMException("Aborted", "AbortError"));
    };
    waiting.set(id, (answer) => {
      signal.removeEventListener("abort", onAbort);
      if (answer.status) resolve(new Response(answer.body, { status: answer.status }));
      else reject(new TypeError(answer.error));
    });
    signal.addEventListener("abort", onAbort, { once: true });
    target.postMessage({ id, url });
  });
}
