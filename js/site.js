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

