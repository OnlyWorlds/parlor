/**
 * A world's text drawn as Markdown by the SDK's `markdownToHtml`, the renderer Atlas and the other OnlyWorlds readers
 * draw with, so a line reads the same here as there: headings, emphasis and strong, strike, lists, quotes, code, rules,
 * tables, and links on http and https. Never raw HTML: the package escapes every character of the text but the marks,
 * so the only markup parsed here is its own, in an inert template. An image is its alt text with its link. An
 * `ow://` link to an element the reader has a card for is a press that opens it, its words as written, or the
 * element's name when it has none; to anything else it is its words as text, or its address when it has none. A line
 * break inside a paragraph is kept.
 *
 * Every node goes in by a loop of appends, never a spread of arguments: a long paragraph holds as many nodes as it has
 * marks, and a spread past about 124k throws in Chromium.
 */

import { escapeHtmlText, markdownToHtml } from '@onlyworlds/sdk';

/**
 * Whether a drawn text holds more than its first words, and with `fold` the rest taken out of it. The first words are
 * its first block (a heading or a rule brings the block under it), and of a paragraph its first line. The cut is made in what is
 * drawn, between blocks or at a paragraph's own line break, so a list, a table, a code block or a bold phrase is never
 * cut in half and never shows its marks.
 */
export function firstWords(drawn: HTMLElement, fold: boolean): boolean {
  let block = drawn.firstElementChild;
  while (block && /^H[1-6R]$/.test(block.tagName) && block.nextElementSibling) block = block.nextElementSibling;
  if (!block) return false;
  let more = false;
  const dropAfter = (n: Node): void => {
    if (!n.nextSibling) return;
    more = true;
    if (fold) while (n.nextSibling) n.nextSibling.remove();
  };
  if (block.tagName === 'P') {
    for (const n of block.childNodes) {
      const at = n.nodeType === Node.TEXT_NODE ? (n.nodeValue ?? '').indexOf('\n') : -1;
      if (at < 0 && n.nodeName !== 'BR') continue;
      more = true;
      if (!fold) break;
      dropAfter(n);
      if (at < 0) n.remove(); else n.nodeValue = (n.nodeValue ?? '').slice(0, at);
      break;
    }
  }
  dropAfter(block);
  return more;
}

/** The elements a text's `ow://` links may open: `held` answers the one an address names, when the reader has a card for it. */
export interface MdDoor { held(address: string): { id: string; name: string } | null; open(id: string): void }

/** The attribute of a named element's slot: the package escapes every `"` and `<` of the text, so only this module writes it. */
const SLOT = 'data-md-slot';

/**
 * The package's HTML for a text, or the text as typed where the package cannot draw it (marks nested thousands deep
 * exhaust its stack): one line must never take the whole room's drawing with it.
 */
function htmlOf(text: string, door: MdDoor | undefined, named: Array<{ id: string; name: string }>): string {
  try {
    return markdownToHtml(text, {
      breaks: true,
      owLink: (address, labelHtml) => {
        const to = door?.held(address);
        // A label that draws a link of its own stays text: never a press inside a press.
        if (to && !/<a[ >]/.test(labelHtml)) return `<span ${SLOT}="${named.push(to) - 1}">${labelHtml.trim() ? labelHtml : escapeHtmlText(to.name)}</span>`;
        // Words: the package draws them as text. None: the address, so the link never vanishes.
        return labelHtml.trim() ? null : escapeHtmlText(address);
      },
    });
  } catch (err) {
    console.warn('[parlor:md] a text shown as typed', err);
    named.length = 0;
    return `<p>${escapeHtmlText(text)}</p>`;
  }
}

/**
 * The text drawn into a fresh div with the classes `md` and `cls`, and `attrs`. With `focus`, each link the text draws
 * carries `data-focus` = `md:<focus>:<address>#<its count among links to that address>`, so the room's rebuild puts a
 * focus on it back, never on another link that took its place. With `door`, an element a text names opens there.
 */
export function markdown(text: string, cls: string, attrs: Record<string, string> = {}, focus?: string, door?: MdDoor): HTMLElement {
  const t = document.createElement('template');
  const named: Array<{ id: string; name: string }> = [];
  t.innerHTML = htmlOf(text, door, named);
  const seen = new Map<string, number>();
  for (const el of t.content.querySelectorAll<HTMLElement>(`[${SLOT}]`)) {
    const to = named[Number(el.getAttribute(SLOT))];
    el.removeAttribute(SLOT);
    // A span, not a button: it wraps inside its sentence as a word does. Enter and Space press it as they would a button.
    el.className = 'md-el';
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.setAttribute('data-el', to.id);
    // Which element it opens, whatever its words claim.
    el.title = to.name;
    if (focus !== undefined) {
      const n = seen.get(to.id) ?? 0;
      seen.set(to.id, n + 1);
      el.setAttribute('data-focus', `md:${focus}:${to.id}#${n}`);
    }
    el.addEventListener('click', () => door?.open(to.id));
    el.addEventListener('keydown', e => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
      e.preventDefault();
      door?.open(to.id);
    });
  }
  for (const a of t.content.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? '';
    // A link says on hover where it goes, whatever its words claim (one with no words already shows its address: the
    // SDK's rule since 4.264.0).
    a.setAttribute('title', href);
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
