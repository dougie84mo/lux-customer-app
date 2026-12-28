// A business's website, as its owner typed it in the business app
// (businesses.website, 0316): "myshop.com", "www.myshop.com",
// "instagram.com/myshop" or a full http(s):// link. It is shown as typed and
// opened in the phone's browser.

/**
 * The link to open for a stored website, or null when it must not be opened.
 * https:// is added when no scheme was typed. Only http and https ever come
 * back: the value is someone else's text, so a `javascript:` or `data:` link,
 * a host with no dot, or anything with a space in it is refused.
 */
export function websiteHref(website: string | null | undefined): string | null {
  const v = (website ?? '').trim();
  if (!v || /\s/.test(v)) return null;
  const rest = v.replace(/^https?:\/\//i, '');
  // "name:" at the start is another scheme, unless digits follow (host:port).
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(rest)) return null;
  const host = rest.split(/[/?#]/)[0];
  if (
    !host.includes('.') ||
    host.startsWith('.') ||
    host.endsWith('.') ||
    host.includes('..') ||
    host.includes('@')
  ) {
    return null;
  }
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}
