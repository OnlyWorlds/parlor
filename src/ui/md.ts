/**
 * A world's text drawn as Markdown by the SDK's `markdownToHtml`, the renderer Atlas and the other OnlyWorlds readers
 * draw with, so a line reads the same here as there: headings, emphasis and strong, strike, lists, quotes, code, rules,
 * tables, and links on http and https. Never raw HTML: the package escapes every character of the text but the marks,
 * so the only markup parsed here is its own, in an inert template. An image is its alt text with its link; an
 * `ow://` link is its words as written, or its address when it has no words. A line break inside a paragraph is kept.
 *
 * Every node goes in by a loop of appends, never a spread of arguments: a long paragraph holds as many nodes as it has
 * marks, and a spread past about 124k throws in Chromium.
 */

import { escapeHtmlText, markdownToHtml } from '@onlyworlds/sdk';

/**
 * The text drawn into a fresh div with the classes `md` and `cls`, and `attrs`. With `focus`, each link the text draws
 * carries `data-focus` = `md:<focus>:<address>#<its count among links to that address>`, so the room's rebuild puts a
 * focus on it back, never on another link that took its place.
 */
export function markdown(text: string, cls: string, attrs: Record<string, string> = {}, focus?: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = markdownToHtml(text, {
    breaks: true,
    // Words: the package draws them as text. None: the address, so the link never vanishes.
    owLink: (address, labelHtml) => (labelHtml.trim() ? null : escapeHtmlText(address)),
  });
  const seen = new Map<string, number>();
  for (const a of t.content.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? '';
    // A link says on hover where it goes, whatever its words claim; one with no words says its address.
    a.setAttribute('title', href);
    if (!a.textContent?.trim()) a.textContent = href;
    if (focus !== undefined) {
      const n = seen.get(href) ?? 0;
      seen.set(href, n + 1);
      a.setAttribute('data-focus', `md:${focus}:${href}#${n}`);
    }
  }
  const out = document.createElement('div');
  out.className = `md ${cls}`.trim();
  for (const [k, v] of Object.entries(attrs)) out.setAttribute(k, v);
  while (t.content.firstChild) out.appendChild(t.content.firstChild);
  return out;
}
