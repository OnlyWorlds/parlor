/**
 * A world's text drawn as Markdown by the SDK's `markdownToHtml`, the renderer the other OnlyWorlds readers draw with,
 * so a line reads the same here as in the editor: headings, emphasis and strong, strike, lists, quotes, code, rules,
 * tables, and links on http and https. Never raw HTML: the package escapes every character of the text but the marks,
 * so the only markup parsed here is its own, in an inert template. An image is its alt text with its link; an
 * `ow://` address is its label, as written. A line break inside a paragraph is kept.
 *
 * Every node goes in by a loop of appends, never a spread of arguments: a long paragraph holds as many nodes as it has
 * marks, and a spread past about 124k throws in Chromium.
 */

import { markdownToHtml } from '@onlyworlds/sdk';

/** The text drawn into a fresh div with the classes `md` and `cls`, and `attrs`. */
export function markdown(text: string, cls: string, attrs: Record<string, string> = {}): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = markdownToHtml(text, { breaks: true });
  // A link says on hover where it goes, whatever its words claim.
  for (const a of t.content.querySelectorAll('a')) a.setAttribute('title', a.getAttribute('href') ?? '');
  const out = document.createElement('div');
  out.className = `md ${cls}`.trim();
  for (const [k, v] of Object.entries(attrs)) out.setAttribute(k, v);
  while (t.content.firstChild) out.appendChild(t.content.firstChild);
  return out;
}
