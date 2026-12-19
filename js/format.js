/** A time in seconds as "m:ss", or "h:mm:ss" from one hour. */
export function formatTime(seconds) {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** A speed in m/s as a pace per 500 m, such as "2:05", or "–:––" when not moving. */
export function paceText(metersPerSecond) {
  const seconds = metersPerSecond > 0 ? 500 / metersPerSecond : Infinity;
  if (!Number.isFinite(seconds) || seconds >= 600) return '–:––';
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export const escapeHtml = (text) => String(text)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
