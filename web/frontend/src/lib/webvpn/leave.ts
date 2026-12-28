/**
 * Open an address outside WebVPN, in a new tab, from a click. WebVPN's script
 * rewrites `href`, `window.open` and `location`; an attribute node set on the
 * element is the one way it leaves alone.
 */
export function openOutsideWebvpn(url: string): void {
  const link = document.createElement("a");
  const href = document.createAttribute("href");
  href.value = url;
  link.attributes.setNamedItem(href);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
