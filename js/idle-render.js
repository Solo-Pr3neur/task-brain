/**
 * Background work (a sync merge, new assistant results) redraws whole screens. A redraw while someone
 * types would drop the text that isn't saved yet, so it waits until they leave the field.
 */
const waiting = new Map();
let hooked = false;

export function isTyping(doc = globalThis.document) {
  const el = doc && doc.activeElement;
  return !!(el && el.closest && el.closest('.phase')
    && el.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="file"])'));
}

function flush() {
  if (isTyping()) return;
  const jobs = [...waiting.values()];
  waiting.clear();
  jobs.forEach(fn => { try { fn(); } catch (e) { console.warn('late render', e); } });
}

/** Run fn now, or once the text field is left. The same key waits only once. */
export function renderWhenIdle(key, fn) {
  if (!isTyping()) { fn(); return; }
  waiting.set(key, fn);
  if (hooked) return;
  hooked = true;
  // The delay lets the click that took the focus land on its button before the redraw replaces it.
  document.addEventListener('focusout', () => { if (waiting.size) setTimeout(flush, 400); });
}
