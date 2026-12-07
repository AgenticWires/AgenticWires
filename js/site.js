// AgenticWires page behaviour (module, after system.js): the color mode menu, the copy buttons, the repository index, the statement's dollar signs.
import { resolve } from './repos-data.js';

const MODE_KEY = 'agenticwires.mode.v1';
const root = document.documentElement;
const $ = (s) => document.querySelector(s);

// ---- color mode: system | dark | light, written on <html data-mode>. System is the default and keeps nothing.
const btn = $('#mode-btn'), menu = $('#mode-menu');
const LABEL = { system: 'System', dark: 'Dark', light: 'Light' };
const device = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const TURN = { system: '0deg', light: '90deg', dark: '180deg' }; // the half-filled icon turns to the mode
const inUse = (mode) => (mode === 'system' ? (device.matches ? 'dark' : 'light') : mode);

// html data-tone follows the mode in use: system.js reads it once from the light base
function paint(mode) {
  const dark = inUse(mode) === 'dark';
  root.dataset.tone = dark ? 'dark' : 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m, i) => { if (i) m.remove(); else { m.removeAttribute('media'); m.content = dark ? '#0d1117' : '#ffffff'; } });
}
let switching;
function applyMode(mode, save) {
  // colours cross-fade for 300ms while the mode changes (css/site.css, is-mode-switching)
  if (save && !calm.matches) { root.classList.add('is-mode-switching'); clearTimeout(switching); switching = setTimeout(() => root.classList.remove('is-mode-switching'), 300); }
  btn.style.setProperty('--mode-turn', TURN[mode]);
  root.dataset.mode = mode;
  if (save) try { mode === 'system' ? localStorage.removeItem(MODE_KEY) : localStorage.setItem(MODE_KEY, mode); } catch {}
  btn.setAttribute('aria-label', `Color mode: ${LABEL[mode]}`);
  menu.querySelector(`input[value="${mode}"]`).checked = true;
  paint(mode);
  // backgrounds.js re-reads the palette and would write light|dark in the attribute: keep this page's own value
  if (save && window.tasteBackgrounds) { window.tasteBackgrounds.detect(); root.dataset.mode = mode; }
}
const setOpen = (open) => { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
btn.addEventListener('click', () => setOpen(menu.hidden));
menu.addEventListener('change', (e) => { applyMode(e.target.value, true); setOpen(false); btn.focus(); });
document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.mode')) setOpen(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); } });
device.addEventListener('change', () => { if (root.dataset.mode === 'system') paint('system'); });
const start = LABEL[root.dataset.mode] ? root.dataset.mode : 'system';
applyMode(start, false);
addEventListener('load', () => paint(root.dataset.mode || 'system'), { once: true });

// ---- copy buttons: the glyph turns to a check for two seconds and the line under the blocks says what was copied
const note = $('#copy-status');
let noteTimer;
document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  const kind = b.dataset.copy; // skills | subagents | adapt
  const done = { skills: 'Skills command copied.', subagents: 'Subagents command copied.', adapt: 'Adaptation prompt copied.' }[kind];
  let ok = true;
  try { await navigator.clipboard.writeText(b.parentElement.querySelector('code').textContent); } catch { ok = false; }
  note.textContent = ok ? done : 'Copy failed. Select the command and copy it by hand.';
  b.classList.toggle('is-done', ok);
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { note.textContent = ''; document.querySelectorAll('[data-copy]').forEach((x) => x.classList.remove('is-done')); }, 2000);
}));

// ---- the statement: each character shows as a $ and resolves into its letter, left to right (30ms a character, set in css/site.css).
// The heading keeps its sentence in aria-label and the spans are hidden from screen readers; under reduced motion nothing is split.
const heading = $('#statement-h');
if (heading && !calm.matches) {
  const sentence = heading.textContent;
  let i = 0;
  heading.setAttribute('aria-label', sentence);
  heading.classList.add('dollars');
  heading.replaceChildren(...sentence.split(/(\s+)/).map((part) => {
    if (!part.trim()) return document.createTextNode(part);
    const word = document.createElement('span');
    word.className = 'sw';
    word.setAttribute('aria-hidden', 'true');
    for (const ch of part) {
      const c = document.createElement('span');
      c.className = 'sd';
      c.style.setProperty('--i', i++);
      c.textContent = ch;
      word.append(c);
    }
    return word;
  }));
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    heading.classList.add('is-resolved');
  }, { threshold: 0.6 });
  watch.observe(heading);
}

// ---- the plan pipeline: each step opens a short note. A mouse opens it on hover too; a tap or a key toggles it; Escape and a click outside close it.
const nodes = [...document.querySelectorAll('.pl-node')];
const popOf = (n) => document.getElementById(n.getAttribute('aria-controls'));
function plShow(n, open) {
  const pop = popOf(n);
  n.setAttribute('aria-expanded', String(open));
  pop.hidden = !open;
  if (!open) return;
  pop.style.setProperty('--sx', '0px');
  const r = pop.getBoundingClientRect(), m = 12;
  const dx = r.left < m ? m - r.left : r.right > innerWidth - m ? innerWidth - m - r.right : 0;
  pop.style.setProperty('--sx', `${dx}px`);
}
const plClose = (except) => nodes.forEach((n) => { if (n !== except && n.getAttribute('aria-expanded') === 'true') plShow(n, false); });
nodes.forEach((n) => {
  n.addEventListener('click', () => { const open = n.getAttribute('aria-expanded') !== 'true'; plClose(n); plShow(n, open); });
  n.parentElement.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { plClose(n); plShow(n, true); } });
  n.parentElement.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') plShow(n, false); });
});
document.addEventListener('click', (e) => { if (!e.target.closest('.pl-step')) plClose(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') plClose(); });

// ---- the comparison: its bars grow once, when it comes into view
const cmp = $('[data-cmp]');
if (cmp && !calm.matches) {
  cmp.classList.add('is-pending');
  new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); cmp.classList.remove('is-pending'); } }, { threshold: 0.35 }).observe(cmp);
}

// ---- the repository index, read live from GitHub (js/repos-data.js)
const list = $('#repos'), status = $('#repos-status');
const baked = JSON.parse($('#repos-baked').textContent);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// the same row shape scripts/snapshot.mjs bakes into the page
const row = (r) => `<li><span class="rows__name"><a class="link" href="${esc(r.htmlUrl)}">${esc(r.name)}<span class="sr-only"> on GitHub</span></a></span>${r.featured ? '<span class="rows__value"><span class="chip">Featured</span></span>' : ''}<p>${esc(r.description || 'No description on GitHub.')}</p></li>`;
const squash = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, '');

status.dataset.state = 'reading';
status.textContent = 'Reading the repository list from GitHub.';
const result = await resolve({ fetch: fetch.bind(window), storage: localStorage, fallback: baked });
const html = result.repos.map(row).join('\n');
if (squash(html) !== squash(list.innerHTML)) {
  // the rows swap with a quick crossfade
  if (calm.matches) list.innerHTML = html;
  else {
    await list.animate({ opacity: [1, 0] }, { duration: 120, easing: 'ease-out' }).finished;
    list.innerHTML = html;
    list.animate({ opacity: [0, 1] }, { duration: 180, easing: 'ease-out' });
  }
}
status.dataset.state = result.repos.length && result.source !== 'fallback' ? result.source : 'baked';
const at = (o) => new Date(result.fetchedAt).toLocaleString(undefined, o);
status.textContent = (!result.repos.length ? 'GitHub lists no public repository for AgenticWires.'
  : result.source === 'live' ? `Live from GitHub, checked at ${at({ timeStyle: 'short' })}.`
  : result.source === 'cache' ? `Saved in this browser on ${at({ dateStyle: 'long' })}, when GitHub last answered.`
  : 'GitHub did not answer. This list came with the page and may be out of date.').replace(/\.\.$/, '.'); // "p.m." + "." in some locales

$('#year').textContent = `© ${new Date().getFullYear()} AgenticWires`;


// ---- the ExpressiveCode card: the green lines write in once in view, and again each time the pointer enters the card
const code = $('.repo-cards .ui-code');
if (code && !calm.matches) {
  code.querySelectorAll('.is-add').forEach((l, k) => l.style.setProperty('--k', k));
  code.classList.add('is-armed');
  const play = () => { code.classList.remove('is-play'); void code.offsetWidth; code.classList.add('is-play'); };
  new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); play(); } }, { threshold: 0.6 }).observe(code);
  code.closest('.card').addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') play(); });
}

// ---- the skills file: each rule note sits beside its marked line, never closer than 20px to the box's top or bottom edge, 12px from the next note
const notes = $('.ui-doc__notes');
function lineUp() {
  if (!notes || !matchMedia('(min-width: 1024px)').matches) return notes?.querySelectorAll('.ui-doc__note').forEach((n) => n.style.removeProperty('--t'));
  const base = notes.getBoundingClientRect().top;
  let floor = 0;
  [...notes.children].forEach((n) => {
    const m = document.querySelector(`.ui-doc__mark[data-n="${n.dataset.for}"]`);
    const t = Math.max(floor, m.getBoundingClientRect().top - base);
    n.style.setProperty('--t', `${t}px`);
    floor = t + n.offsetHeight + 12;
  });
  // a note that would pass the bottom edge moves up, so the last one stays 20px inside it
  let ceil = notes.clientHeight;
  [...notes.children].reverse().forEach((n) => {
    const t = Math.min(parseFloat(n.style.getPropertyValue('--t')), ceil - n.offsetHeight);
    n.style.setProperty('--t', `${t}px`);
    ceil = t - 12;
  });
}
lineUp();
addEventListener('resize', lineUp);
addEventListener('load', lineUp);
document.fonts?.ready.then(lineUp);

