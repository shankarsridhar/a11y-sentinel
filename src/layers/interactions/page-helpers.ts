/**
 * Helpers that run inside the audited page. Playwright serializes
 * `installPageHelpers` and runs it in the browser, so it must not use
 * anything from its surrounding module.
 */

export interface PageStop {
  id: number;
  selector: string;
  tagName: string;
  name: string;
  isFrame: boolean;
  box: { width: number; height: number } | null;
  inlineInText: boolean;
  /** Editors and text areas may use Tab themselves (allowed when another key gets out). */
  capturesTab: boolean;
  focusStyles: Record<string, string>;
  blurStyles: Record<string, string>;
}

export interface UnreachableElement {
  selector: string;
  name: string;
}

export const CANDIDATE_SELECTOR = [
  'a[href]', 'area[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  'summary', 'iframe', '[tabindex]', '[contenteditable=""]', '[contenteditable="true"]',
].join(', ');

export function installPageHelpers(candidateSelector: string): void {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const w = window as any;
  if (w.__a11ySentinel) return;

  const ids = new WeakMap<Element, number>();
  let nextId = 1;
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (!id) {
      id = nextId++;
      ids.set(el, id);
    }
    return id;
  };

  // document.activeElement stops at a shadow host or an iframe; follow shadow roots down.
  const deepActive = (): Element | null => {
    let el: Element | null = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };

  const uniqueSelector = (el: Element): string => {
    const root = el.getRootNode() as Document | ShadowRoot;
    // Inside a web component, prefix the host so the path names one element on the page.
    const prefix = root instanceof ShadowRoot ? `${uniqueSelector(root.host)} >>> ` : '';
    return prefix + selectorWithin(el, root);
  };

  const selectorWithin = (el: Element, root: Document | ShadowRoot): string => {
    const isUnique = (sel: string): boolean => {
      try {
        return root.querySelectorAll(sel).length === 1;
      } catch {
        return false;
      }
    };
    if (el.id && isUnique(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && parts.length < 6) {
      if (cur !== el && cur.id && isUnique(`#${CSS.escape(cur.id)}`)) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      let part = cur.tagName.toLowerCase();
      const classes = typeof cur.className === 'string'
        ? cur.className.trim().split(/\s+/).filter(Boolean).slice(0, 2)
        : [];
      if (classes.length > 0) part += '.' + classes.map((c) => CSS.escape(c)).join('.');
      const parent: Element | null = cur.parentElement;
      if (parent) {
        const tag = cur.tagName;
        const siblings = Array.from(parent.children).filter((c) => c.tagName === tag);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      const sel = parts.join(' > ');
      if (isUnique(sel)) return sel;
      cur = parent;
    }
    return parts.join(' > ');
  };

  const accessibleName = (el: Element): string => {
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return label.trim().slice(0, 80);
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy.split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
        .join(' ').trim();
      if (text) return text.slice(0, 80);
    }
    const text = (el as HTMLElement).innerText?.trim() || el.textContent?.trim() || '';
    if (text) return text.replace(/\s+/g, ' ').slice(0, 80);
    const img = el.querySelector('img[alt]');
    if (img?.getAttribute('alt')) return img.getAttribute('alt')!.trim().slice(0, 80);
    return (el.getAttribute('title') ?? '').trim().slice(0, 80);
  };

  const focusStyleOf = (el: Element): Record<string, string> => {
    const cs = getComputedStyle(el);
    return {
      outline: cs.outline,
      outlineColor: cs.outlineColor,
      outlineWidth: cs.outlineWidth,
      boxShadow: cs.boxShadow,
      border: cs.border,
      borderColor: cs.borderColor,
      backgroundColor: cs.backgroundColor,
      textDecoration: cs.textDecorationLine,
    };
  };

  /** Could a keyboard user be expected to reach this element with Tab? */
  const isExpectedReachable = (el: Element): boolean => {
    const html = el as HTMLElement;
    if (html.tabIndex < 0) return false;
    if (el.matches(':disabled')) return false;
    if (el.closest('[inert], [aria-hidden="true"]')) return false;
    if (typeof html.checkVisibility === 'function'
      && !html.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const rect = el.getBoundingClientRect();
    // "Visually hidden" helpers shrink elements to 1px; they are not meant to be seen.
    if (rect.width <= 2 || rect.height <= 2) return false;
    const docEl = document.documentElement;
    const left = rect.left + window.scrollX;
    const top = rect.top + window.scrollY;
    if (left + rect.width <= 0 || top + rect.height <= 0) return false;
    if (left >= docEl.scrollWidth || top >= docEl.scrollHeight) return false;
    // Hidden by an ancestor that clips its overflow (carousel slides, closed drawers).
    for (let a = el.parentElement; a && a !== docEl; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (!/(hidden|clip)/.test(`${cs.overflowX} ${cs.overflowY}`)) continue;
      const box = a.getBoundingClientRect();
      if (rect.right <= box.left || rect.left >= box.right
        || rect.bottom <= box.top || rect.top >= box.bottom) return false;
    }
    return true;
  };

  /** Reads the focused element, then blurs and re-focuses that same element to compare styles. */
  const readStop = (): unknown => {
    const el = deepActive();
    if (!el || el === document.body || el === document.documentElement) return null;
    const tagName = el.tagName.toLowerCase();
    const isFrame = tagName === 'iframe' || tagName === 'frame';
    const html = el as HTMLElement;
    // Turn transitions off while reading, or an animated focus ring reads as "no change".
    const savedTransition = html.style?.transition ?? '';
    if (html.style) html.style.transition = 'none';
    const focusStyles = focusStyleOf(el);
    let blurStyles = focusStyles;
    if (!isFrame) {
      html.blur();
      blurStyles = focusStyleOf(el);
      html.focus({ preventScroll: true });
    }
    if (html.style) html.style.transition = savedTransition;
    const rect = el.getBoundingClientRect();
    const parentText = el.parentElement?.textContent?.trim().length ?? 0;
    const ownText = el.textContent?.trim().length ?? 0;
    return {
      id: idOf(el),
      selector: uniqueSelector(el),
      tagName,
      name: accessibleName(el),
      isFrame,
      box: rect.width > 0 ? { width: rect.width, height: rect.height } : null,
      inlineInText: tagName === 'a' && getComputedStyle(el).display === 'inline' && parentText > ownText + 1,
      capturesTab: tagName === 'textarea' || (el as HTMLElement).isContentEditable || el.getAttribute('role') === 'textbox',
      focusStyles,
      blurStyles,
    };
  };

  const expectedCount = (): number =>
    Array.from(document.querySelectorAll(candidateSelector)).filter(isExpectedReachable).length;

  // Tab stops on one radio button per group; the arrow keys move between the rest.
  const radioGroup = (el: Element): string | null => {
    if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return null;
    return `${el.form ? idOf(el.form) : 0}|${el.name}`;
  };

  const unreachable = (visitedIds: number[]): unknown => {
    const visited = new Set(visitedIds);
    const candidates = Array.from(document.querySelectorAll(candidateSelector));
    const reachedGroups = new Set(candidates
      .filter((el) => visited.has(idOf(el)))
      .map(radioGroup)
      .filter((g): g is string => g !== null));
    return candidates
      .filter((el) => isExpectedReachable(el) && !visited.has(idOf(el)))
      .filter((el) => {
        const group = radioGroup(el);
        return group === null || !reachedGroups.has(group);
      })
      .map((el) => ({ selector: uniqueSelector(el), name: accessibleName(el) }));
  };

  // Focus a throwaway element at the top of the page so the first Tab starts
  // from the beginning, even if something (like autofocus) moved focus.
  const resetStart = (): void => {
    (document.activeElement as HTMLElement | null)?.blur();
    const marker = document.createElement('span');
    marker.tabIndex = -1;
    marker.setAttribute('data-a11y-sentinel-start', '');
    document.body.prepend(marker);
    marker.focus({ preventScroll: true });
  };
  const removeStart = (): void => {
    document.querySelector('[data-a11y-sentinel-start]')?.remove();
  };

  w.__a11ySentinel = {
    idOf, uniqueSelector, accessibleName, readStop, expectedCount, unreachable, resetStart, removeStart,
  };
}
