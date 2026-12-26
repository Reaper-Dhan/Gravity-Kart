// Moving focus by direction, for arrow keys and d-pads.
const SELECTOR = 'button:not([disabled]), input:not([disabled]), [tabindex="0"]';

export const focusables = (root) => [...root.querySelectorAll(SELECTOR)].filter((el) => el.getClientRects().length);

export function moveFocus(root, dir) {
  const current = document.activeElement;
  if (current instanceof HTMLInputElement && current.type === 'range' && (dir === 'left' || dir === 'right')) {
    if (dir === 'left') current.stepDown(); else current.stepUp();
    current.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  const list = focusables(root);
  if (!list.length) return false;
  if (!list.includes(current)) { list[0].focus(); return true; }
  const a = current.getBoundingClientRect();
  const horizontal = dir === 'left' || dir === 'right', sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === current) continue;
    const b = el.getBoundingClientRect();
    const ahead = horizontal ? sign * (b.left + b.width / 2 - a.left - a.width / 2) : sign * (b.top + b.height / 2 - a.top - a.height / 2);
    if (ahead < 2) continue;
    const gap = horizontal ? Math.max(0, sign > 0 ? b.left - a.right : a.left - b.right) : Math.max(0, sign > 0 ? b.top - a.bottom : a.top - b.bottom);
    const aside = horizontal ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    const offset = horizontal ? Math.abs(b.top - a.top) : Math.abs(b.left - a.left);
    const score = gap + aside * 4 + offset * 0.15 + ahead * 0.05;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  if (!best) return false;
  best.focus();
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}
