// Test helper: answer an ApiClient's cbiz requests by function, below the
// headers and Bearer policy (so tests see what CbizClient decided).
//
//   cbizStub(client).makeRequest = vi.fn(async (method, url, token, body) => answer);
//
// `url` is the full URL, `token` the Bearer that went out ('' = none), and
// `body` is passed only when the request had one.
import type { AxiosRequestConfig } from 'axios';
import type { ApiClient } from '../apiClient';

type Answer = (method: string, url: string, token: string, body?: unknown) => unknown;

export function cbizStub(client: ApiClient): { makeRequest: Answer } {
  return {
    set makeRequest(answer: Answer) {
      const send = async (config: AxiosRequestConfig) => {
        const auth = String((config.headers as Record<string, string> | undefined)?.Authorization ?? '');
        const token = auth.replace(/^Bearer /, '');
        const args: [string, string, string, ...unknown[]] = [String(config.method), String(config.url), token];
        if (config.data !== undefined) args.push(config.data);
        const data = await (answer as (...a: unknown[]) => unknown)(...args);
        return { status: 200, data, headers: {}, config };
      };
      (client as unknown as { cbiz: { transport: unknown } }).cbiz.transport = { send };
    },
    get makeRequest(): Answer {
      throw new Error('cbizStub: set only');
    },
  };
}
