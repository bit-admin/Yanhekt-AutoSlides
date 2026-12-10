import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The share-host redirect is an inline script in the shell's <head>, so it runs
// before the site's bundle; run that exact script against a fake location.
const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const script = /<script id="share-host-redirect">([\s\S]*?)<\/script>/.exec(html)?.[1];

function visit(href: string): string | null {
  const url = new URL(href);
  let target: string | null = null;
  const location = {
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    replace: (to: string) => {
      target = to;
    },
  };
  new Function('location', script!)(location);
  return target;
}

describe('share-host redirect', () => {
  it('is in the shell', () => {
    expect(script).toBeTruthy();
  });

  it('sends the share hostname to search, keeping path, query and hash', () => {
    expect(visit('https://share.example.com/')).toBe('https://search.example.com/');
    expect(visit('https://share.example.com/search?q=abc&term=2026-2027-1')).toBe(
      'https://search.example.com/search?q=abc&term=2026-2027-1',
    );
    expect(visit('https://SHARE.example.com/course/42#top')).toBe('https://search.example.com/course/42#top');
    expect(visit('http://share.example.test:8787/')).toBe('http://search.example.test:8787/');
  });

  it('leaves search, local dev and previews alone', () => {
    for (const href of [
      'https://search.example.com/',
      'http://localhost:5174/',
      'http://127.0.0.1:8787/',
      'https://autoslides-share.example.workers.dev/',
      'https://share-preview.example.com/',
      'http://share/',
    ]) {
      expect(visit(href), href).toBeNull();
    }
  });
});
