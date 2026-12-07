// Re-bakes the shipped fallback list in index.html. Run by hand or CI: node scripts/snapshot.mjs (Node 22+).
// A new repository needs no run: the page lists it live. This only refreshes the no-JS / rate-limit fallback.
import { readFile, writeFile } from 'node:fs/promises';
import { fetchRepos } from '../js/repos-data.js';

const file = new URL('../index.html', import.meta.url);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const repos = await fetchRepos({ fetch });
const rows = repos.map((r) => `    <li><span class="rows__name"><a class="link" href="${esc(r.htmlUrl)}">${esc(r.name)}<span class="sr-only"> on GitHub</span></a></span>${r.featured ? '<span class="rows__value"><span class="chip">Featured</span></span>' : ''}<p>${esc(r.description || 'No description on GitHub.')}</p></li>`).join('\n');
const data = JSON.stringify(repos).replace(/</g, '\\u003c');

let html = await readFile(file, 'utf8');
const splice = (name, body) => {
  const re = new RegExp(`(<!-- repos:${name}:start -->)[\\s\\S]*?(<!-- repos:${name}:end -->)`);
  if (!re.test(html)) throw new Error(`marker repos:${name} missing`);
  html = html.replace(re, (_, a, b) => `${a}${body}${b}`);
};
splice('data', `<script type="application/json" id="repos-baked">${data}</script>`);
splice('rows', `\n${rows}\n  `);
await writeFile(file, html);
console.log(`baked ${repos.length} repositories`);
