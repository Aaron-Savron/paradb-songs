export const $ = (selector, root = document) => root.querySelector(selector);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const whole = new Intl.NumberFormat();
const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const count = (n) => whole.format(n);
export const compact = (n) => short.format(n || 0);
export const plural = (n, one, many = `${one}s`) => `${whole.format(n)} ${n === 1 ? one : many}`;

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function bytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function date(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : day.format(d);
}

// Folder names and titles differ only by punctuation and accents
// ("Say It Ain't So" lands on disk as "Say It Ain_t So"), so compare letters.
export function songKey(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

let toastTimer = 0;
export function toast(message, { tone, action } = {}) {
  const box = $('#toast');
  box.replaceChildren(el('span', { text: message }));
  if (action) {
    box.append(
      el('button', {
        type: 'button',
        class: 'toast-action',
        text: action.label,
        onclick: () => {
          box.hidden = true;
          action.run();
        },
      })
    );
  }
  box.dataset.tone = tone || '';
  box.hidden = false;
  // Restart the entrance animation when one toast replaces another.
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), action ? 8000 : 4500);
}

const DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Expert'];

// Four segments, lit for each difficulty the chart ships with.
export function difficultyMeter(list) {
  const have = new Set((list || []).map((d) => String(d).toLowerCase()));
  const label = list?.length ? list.join(', ') : 'Unknown difficulties';
  return el(
    'span',
    { class: 'meter', title: label, 'aria-label': label, role: 'img' },
    DIFFICULTIES.map((name) =>
      el('i', { class: have.has(name.toLowerCase()) ? 'on' : '', dataset: { level: name[0] } })
    )
  );
}

export function cover(url, { size = 'small', playable = false } = {}) {
  const box = el('span', { class: `cover cover-${size}`, 'aria-hidden': 'true' });
  if (url) {
    const img = el('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
    img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    box.append(img);
  }
  if (playable) box.classList.add('playable');
  return box;
}
