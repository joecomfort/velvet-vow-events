// Shared by the enquiry page, the client's event page, the event day page and the Manager.
const LIVE_URL = 'https://script.google.com/macros/s/AKfycbwaAmHgaN1Q2ykvf-Id6zKDdSv6lTZdZ9e5kNByavoMf3uZTeiAertvbt_06nCmb8oP/exec'; // The web app address from Apps Script. It ends in /exec
const API_URL = location.hostname === 'localhost' ? '/api' : LIVE_URL;
const $ = id => document.getElementById(id);
const naira = n => (n < 0 ? '-' : '') + '₦' + Math.abs(Math.round(Number(n || 0))).toLocaleString('en-NG');
const el = (tag, props = {}, ...kids) => {
  const { attrs, ...rest } = props, e = Object.assign(document.createElement(tag), rest);
  for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
  e.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== '' && k !== false));
  return e;
};
const p = (textContent, className = '') => el('p', { textContent, className });
const h = (tag, textContent) => el(tag, { textContent, tabIndex: -1 });
const button = (textContent, onclick, className = 'main') => el('button', { type: 'button', textContent, onclick, className });
const link = (textContent, href, className = 'main') => el('a', { textContent, href, className, ...(/^https:/.test(href) ? { target: '_blank', rel: 'noopener' } : {}) });
const tell = (kind, title, text) => el('div', { className: 'tell ' + kind }, title && el('strong', { textContent: title }), text);
const field = (label, input, hint) => el('label', {}, label, hint && el('span', { className: 'small', textContent: hint }), Object.assign(input, { className: 'field' }));
const tick = (text, checked = false, extra = {}) => { const box = el('input', { type: 'checkbox', checked, ...extra }); return { box, row: el('label', { className: 'tick' }, box, el('span', { textContent: text })) }; };
const sum = (...rows) => el('dl', { className: 'sum' }, rows.filter(Boolean).map(([k, v, c]) => el('div', { className: c || '' }, el('dt', { textContent: k }), el('dd', { textContent: v }))));
const choose = (options, value) => { const s = el('select'); s.append(...options.map(o => Array.isArray(o) ? new Option(o[1], o[0]) : new Option(o, o))); if (value !== undefined) s.value = value; return s; };
const sayDay = (day, o) => new Date(day * 864e5).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const yearOf = day => new Date(day * 864e5).getUTCFullYear();
const longDay = day => sayDay(day, { weekday: 'long', day: 'numeric', month: 'long' }) + (yearOf(day) === yearOf(today()) ? '' : ' ' + yearOf(day));
const shortDay = day => sayDay(day, { weekday: 'short', day: 'numeric', month: 'short' });
const sayTime = m => (Math.floor(m / 60) % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (m < 720 ? ' AM' : ' PM');
const isoDay = day => new Date(day * 864e5).toISOString().slice(0, 10);
const dayFrom = iso => iso ? Date.parse(iso) / 864e5 : NaN;
const clock = ms => sayTime(Math.floor(ms / 60000 + 60) % 1440);
const today = () => Math.floor((Date.now() + 3600000) / 864e5); // Lagos is always one hour ahead of GMT
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const wa = (number, text) => 'https://wa.me/' + number + (text ? '?text=' + encodeURIComponent(text) : '');
let noteTimer;
function note(text) { clearTimeout(noteTimer); $('note').textContent = text; $('note').hidden = false; noteTimer = setTimeout(() => { $('note').hidden = true; }, 6000); }

async function ask(action, args, pin) {
  let res;
  try {
    res = await fetch(API_URL, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, args, ...(pin ? { pin } : {}) }) });
    res = await res.json();
  } catch (e) { throw Object.assign(new Error('No answer. Check your network and try again.'), { lost: true }); }
  if (!res.ok) throw Object.assign(new Error(res.error), { refresh: res.refresh, sure: res.sure });
  return res.result;
}
/** Runs a job from a button: shows that it is working, stops double taps, and shows any error beside it. */
async function working(btn, error, words, job) {
  const old = btn.textContent;
  error.textContent = ''; btn.disabled = true; btn.textContent = words;
  try { return await job(); } catch (e) { error.textContent = e.message; error.scrollIntoView({ block: 'nearest' }); if (e.refresh || e.sure) return e; } finally { btn.disabled = false; btn.textContent = old; }
}
const errorLine = () => el('p', { className: 'err', attrs: { role: 'alert' } });
/** Makes a picture small enough to send on a weak network. Returns base64 JPEG. */
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('That file is not a picture. Send a screenshot or photo.'); }
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .75).split(',')[1];
}
const newKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
/** "14:30" to "2:30 PM" */
const say24 = t => /^\d\d:\d\d$/.test(t) ? sayTime(Number(t.slice(0, 2)) * 60 + Number(t.slice(3))) : t;
/** One woven strip for each thing in the list, between plum edges. The same list always gives the same cloth. */
const THREADS = ['#B5176B', '#F2B01E', '#0B7A75', '#E9DCEB', '#7A3B8F', '#D9480F', '#12355B', '#8FB339'];
function cloth(box, list) {
  const strips = list.map(x => { let n = 7; for (const c of String(x)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return { c: THREADS[n % 8], k: THREADS[(n >>> 5) % 8], knot: n % 3 === 0, w: 1 + n % 3 }; });
  const all = [{ c: '#4A1942', w: 3 }, ...strips.flatMap(s => [s, { c: '#4A1942', w: 1 }]), { c: '#4A1942', w: 2 }];
  while (box.children.length > all.length) box.lastChild.remove();
  while (box.children.length < all.length) { const i = el('i'); i.style.setProperty('--w', 0); box.append(i); }
  requestAnimationFrame(() => all.forEach((s, n) => { const i = box.children[n]; i.className = s.knot && s.k !== s.c ? 'knot' : ''; i.style.setProperty('--c', s.c); i.style.setProperty('--k', s.k || s.c); i.style.setProperty('--w', s.w); }));
  return box;
}
const clothBox = list => cloth(el('div', { className: 'cloth', attrs: { 'aria-hidden': 'true' } }), list);
const bankBox = (bank, amount) => bank ? el('div', {}, sum(['Bank', bank.bank], ['Account number', bank.number], ['Account name', bank.name], ['Amount', naira(amount), 'all']), button('Copy account number', async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(bank.number); b.textContent = 'Copied'; } catch (x) { b.textContent = bank.number; } }, 'other')) : tell('warn', 'Message us for the bank details', 'They are not on this page yet.');
