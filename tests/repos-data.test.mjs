import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  CACHE_KEY,
  CACHE_TTL_MS,
  FEATURED,
  ORG,
  fetchRepos,
  getCacheEntry,
  getRateLimitReset,
  isExpired,
  normalizeRepo,
  orderRepos,
  parseLinkHeader,
  resolve,
  saveCacheEntry,
  saveRateLimitReset,
} from '../js/repos-data.js';

const FIRST_PAGE_URL = 'https://api.github.com/orgs/AgenticWires/repos?per_page=100&type=public&sort=pushed';
const RATE_LIMIT_KEY = 'agenticwires.repos.ratelimit.v1';
const NOW = Date.parse('2026-01-01T00:00:00Z');
const FIELDS = ['description', 'featured', 'htmlUrl', 'name', 'pushedAt'];
const TIMER_APIS = ['setTimeout'];

const names = (repos) => repos.map((repo) => repo.name);
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Makes one item of the GitHub repository list, with the counts that GitHub adds. */
function githubItem(name, overrides = {}) {
  return {
    id: 1,
    name,
    full_name: `${ORG}/${name}`,
    private: false,
    html_url: `https://github.com/${ORG}/${name}`,
    description: null,
    pushed_at: '2026-01-01T00:00:00Z',
    stargazers_count: 12,
    watchers_count: 12,
    forks_count: 3,
    subscribers_count: 4,
    open_issues_count: 5,
    ...overrides,
  };
}

/** Makes one repository in the shape that `normalizeRepo` returns. */
function repo(name, pushedAt = '2026-01-01T00:00:00Z') {
  return {
    name,
    description: '',
    htmlUrl: `https://github.com/${ORG}/${name}`,
    pushedAt,
    featured: FEATURED.includes(name),
  };
}

/** Makes a cache entry that holds one repository for each name. */
function cachedEntry(fetchedAt, ...repoNames) {
  return { repos: repoNames.map((name) => repo(name)), fetchedAt };
}

/** Makes one response of the GitHub API. */
function httpResponse(items, { status = 200, headers = {} } = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(headers),
    json: async () => items,
  };
}

/** Makes a response that refuses the request because the rate limit is used. `resetAt` is in milliseconds. */
function rateLimitedResponse(resetAt, status = 403) {
  return httpResponse([], {
    status,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetAt / 1000) },
  });
}

/** Makes one page of a list that has a next page. */
function pageWithNext(name, nextPageUrl) {
  return httpResponse([githubItem(name)], { headers: { link: `<${nextPageUrl}>; rel="next"` } });
}

/** Gives a promise that stays pending until the signal aborts. The browser `fetch` does the same. */
function pendingUntilAborted({ signal }) {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')), {
      once: true,
    });
  });
}

/**
 * Makes a fake `fetch` that answers from a list, in order.
 * An `Error` item rejects the call. A function item gets the options of the call.
 */
function makeFetch(answers) {
  const calls = [];
  const fetch = async (url, options) => {
    const answer = answers[calls.length];
    calls.push({ url, options });
    if (answer === undefined) throw new Error(`The test prepared no answer for call ${calls.length}.`);
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer(options) : answer;
  };
  return { fetch, calls };
}

/** Makes a storage with the shape of `localStorage`. The stored values are in `values`. */
function makeStorage(values = {}) {
  const store = new Map(Object.entries(values));
  return {
    values: store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

/** Makes a storage that refuses each access, as a browser does when a site has no permission to store data. */
function blockedStorage() {
  const refuse = () => {
    throw new Error('The storage is blocked.');
  };
  return { getItem: refuse, setItem: refuse, removeItem: refuse };
}

/** Awaits a promise that must reject. Gives the error. */
async function errorOf(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return assert.fail('The promise did not reject.');
}

test('the constants have the values of the contract', () => {
  assert.equal(ORG, 'AgenticWires');
  assert.deepEqual(FEATURED, ['Orchestrate', 'SkillsReferences', 'ExpressiveCode']);
  assert.equal(CACHE_KEY, 'agenticwires.repos.v2');
  assert.equal(CACHE_TTL_MS, 600000);
});

test('the source of the module names no DOM object and no Node API', async () => {
  const source = await readFile(new URL('../js/repos-data.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  assert.doesNotMatch(code, /\b(window|document|localStorage|sessionStorage|globalThis|process|require|Buffer)\b/);
  assert.doesNotMatch(code, /node:/);
});

test('normalizeRepo makes a repository with the 5 fields of the contract', () => {
  const item = githubItem('Orchestrate', { description: 'Agent orchestration', pushed_at: '2026-05-04T03:02:01Z' });

  const repository = normalizeRepo(item);

  assert.deepEqual(repository, {
    name: 'Orchestrate',
    description: 'Agent orchestration',
    htmlUrl: 'https://github.com/AgenticWires/Orchestrate',
    pushedAt: '2026-05-04T03:02:01Z',
    featured: true,
  });
});

test('normalizeRepo returns no count', () => {
  const item = githubItem('Orchestrate', { size: 6, network_count: 7, stargazers_count: 999 });

  const repository = normalizeRepo(item);

  assert.deepEqual(Object.keys(repository).sort(), FIELDS);
  assert.doesNotMatch(JSON.stringify(repository), /count|stars|watchers|forks|subscribers/i);
});

test('normalizeRepo gives an empty description when GitHub gives no description', () => {
  for (const description of [null, undefined, 42, { text: 'text' }]) {
    const repository = normalizeRepo(githubItem('Orchestrate', { description }));
    assert.equal(repository.description, '', String(description));
  }
});

test('normalizeRepo collapses the whitespace of a description to single spaces', () => {
  const repository = normalizeRepo(githubItem('Orchestrate', { description: '  One\n\t two   three  ' }));

  assert.equal(repository.description, 'One two three');
});

test('normalizeRepo returns null for an item without a name or without a URL', () => {
  assert.equal(normalizeRepo(undefined), null);
  assert.equal(normalizeRepo(null), null);
  assert.equal(normalizeRepo('Orchestrate'), null);
  assert.equal(normalizeRepo({}), null);
  assert.equal(normalizeRepo({ name: '' }), null);
  assert.equal(normalizeRepo({ name: 42, html_url: 'https://github.com/AgenticWires/42' }), null);
  assert.equal(normalizeRepo({ name: 'Orchestrate' }), null);
  assert.equal(normalizeRepo({ html_url: 'https://github.com/AgenticWires/Orchestrate' }), null);
});

test('normalizeRepo returns null for the URL of another organization, host or name', () => {
  const foreignUrls = [
    'https://github.com/octocat/Orchestrate',
    'https://gitlab.com/AgenticWires/Orchestrate',
    'http://github.com/AgenticWires/Orchestrate',
    'https://github.com/AgenticWires/Other',
    'https://github.com/AgenticWires/Orchestrate/',
    'https://github.com/AgenticWires/Orchestrate/tree/main',
  ];

  for (const html_url of foreignUrls) {
    assert.equal(normalizeRepo(githubItem('Orchestrate', { html_url })), null, html_url);
  }
});

test('normalizeRepo sets featured from the name, without regard to the case of the letters', () => {
  assert.equal(normalizeRepo(githubItem('orchestrate')).featured, true);
  assert.equal(normalizeRepo(githubItem('SKILLSREFERENCES')).featured, true);
  assert.equal(normalizeRepo(githubItem('Expressivecode')).featured, true);
  assert.equal(normalizeRepo(githubItem('NewRepository')).featured, false);
});

test('normalizeRepo gives an empty push date when GitHub gives no date', () => {
  for (const pushed_at of [null, undefined, 1767225600]) {
    assert.equal(normalizeRepo(githubItem('Orchestrate', { pushed_at })).pushedAt, '', String(pushed_at));
  }
});

test('parseLinkHeader gives no link when the header is absent', () => {
  for (const header of [null, undefined, '']) {
    assert.deepEqual(parseLinkHeader(header), {}, String(header));
  }
});

test('parseLinkHeader reads the next link', () => {
  const header = '<https://api.github.com/organizations/1/repos?per_page=100&page=2>; rel="next"';

  const links = parseLinkHeader(header);

  assert.deepEqual(links, { next: 'https://api.github.com/organizations/1/repos?per_page=100&page=2' });
});

test('parseLinkHeader reads each link of a header with several links', () => {
  const url = (page) => `https://api.github.com/orgs/AgenticWires/repos?page=${page}`;
  const header = [
    `<${url(1)}>; rel="first"`,
    `<${url(1)}>; rel="prev"`,
    `<${url(3)}>; rel="next"`,
    `<${url(9)}>; rel="last"`,
  ].join(', ');

  const links = parseLinkHeader(header);

  assert.deepEqual(links, { first: url(1), prev: url(1), next: url(3), last: url(9) });
});

test('parseLinkHeader ignores a malformed link', () => {
  assert.deepEqual(parseLinkHeader('https://api.github.com/x?page=2; rel="next"'), {}, 'no angle brackets');
  assert.deepEqual(parseLinkHeader('<https://api.github.com/x?page=2>; rel='), {}, 'no rel value');
  assert.deepEqual(parseLinkHeader('<https://api.github.com/x?page=2>; title="page 2"'), {}, 'no rel');
  assert.deepEqual(parseLinkHeader('<https://api.github.com/x?page=2> rel="next"'), {}, 'no semicolon');
  assert.deepEqual(parseLinkHeader('<>; rel="next"'), {}, 'no URL');
});

test('parseLinkHeader keeps the valid links when another link is malformed', () => {
  const header = '<https://api.github.com/x?page=2>; rel="next", not a link, <https://api.github.com/x?page=9>';

  const links = parseLinkHeader(header);

  assert.deepEqual(links, { next: 'https://api.github.com/x?page=2' });
});

test('parseLinkHeader reads a rel value without quotes, and a URL with a comma', () => {
  const header = '<https://api.github.com/x?ids=1,2&page=2> ; REL=Next';

  const links = parseLinkHeader(header);

  assert.deepEqual(links, { next: 'https://api.github.com/x?ids=1,2&page=2' });
});

test('fetchRepos calls the GitHub API with the URL and the header of the contract', async () => {
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);

  const repos = await fetchRepos({ fetch });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, FIRST_PAGE_URL);
  assert.equal(calls[0].options.headers.Accept, 'application/vnd.github+json');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.deepEqual(repos, [repo('Orchestrate')]);
});

test('fetchRepos drops the items that are not usable', async () => {
  const foreign = githubItem('Foreign', { html_url: 'https://github.com/octocat/Foreign' });
  const { fetch } = makeFetch([httpResponse([githubItem('Orchestrate'), foreign, {}, null])]);

  const repos = await fetchRepos({ fetch });

  assert.deepEqual(names(repos), ['Orchestrate']);
});

test('fetchRepos follows the next link to a second page', async () => {
  const secondPageUrl = 'https://api.github.com/organizations/1/repos?per_page=100&page=2';
  const firstPage = httpResponse([githubItem('Orchestrate')], {
    headers: { link: `<${secondPageUrl}>; rel="next", <https://api.github.com/x?page=2>; rel="last"` },
  });
  const { fetch, calls } = makeFetch([firstPage, httpResponse([githubItem('SkillsReferences')])]);

  const repos = await fetchRepos({ fetch });

  assert.deepEqual(
    calls.map((call) => call.url),
    [FIRST_PAGE_URL, secondPageUrl],
  );
  assert.deepEqual(names(repos), ['Orchestrate', 'SkillsReferences']);
});

test('fetchRepos stops after 5 pages', async () => {
  const page = (number) => pageWithNext(`Repo${number}`, `https://api.github.com/x?page=${number + 1}`);
  const { fetch, calls } = makeFetch([1, 2, 3, 4, 5, 6].map(page));

  const repos = await fetchRepos({ fetch });

  assert.equal(calls.length, 5);
  assert.deepEqual(names(repos), ['Repo1', 'Repo2', 'Repo3', 'Repo4', 'Repo5']);
});

test('fetchRepos throws a rate-limit error that carries the reset time', async () => {
  const resetAt = NOW + 30 * 60 * 1000;

  for (const status of [403, 429]) {
    const { fetch } = makeFetch([rateLimitedResponse(resetAt, status)]);
    const error = await errorOf(fetchRepos({ fetch }));
    assert.equal(error.cause, 'rate-limit', String(status));
    assert.equal(error.resetAt, resetAt, String(status));
  }
});

test('fetchRepos throws a rate-limit error without a reset time when GitHub gives no reset header', async () => {
  const { fetch } = makeFetch([httpResponse([], { status: 429, headers: { 'x-ratelimit-remaining': '0' } })]);

  const error = await errorOf(fetchRepos({ fetch }));

  assert.equal(error.cause, 'rate-limit');
  assert.equal(error.resetAt, undefined);
});

test('fetchRepos throws an http error for a 403 that does not come from the rate limit', async () => {
  const headers = { 'x-ratelimit-remaining': '42', 'x-ratelimit-reset': String(NOW / 1000 + 600) };
  const { fetch } = makeFetch([httpResponse([], { status: 403, headers })]);

  const error = await errorOf(fetchRepos({ fetch }));

  assert.equal(error.cause, 'http');
  assert.equal(error.resetAt, undefined);
});

test('fetchRepos throws an http error for each status that comes without a rate-limit header', async () => {
  for (const status of [301, 403, 404, 429, 500, 503]) {
    const { fetch } = makeFetch([httpResponse([], { status })]);
    const error = await errorOf(fetchRepos({ fetch }));
    assert.equal(error.cause, 'http', String(status));
    assert.equal(error.resetAt, undefined, String(status));
  }
});

test('fetchRepos throws a network error when a request fails', async () => {
  const { fetch } = makeFetch([new TypeError('fetch failed')]);

  const error = await errorOf(fetchRepos({ fetch }));

  assert.equal(error.cause, 'network');
});

test('fetchRepos throws a network error when the response holds no list', async () => {
  const { fetch } = makeFetch([httpResponse({ message: 'Not found' })]);

  const error = await errorOf(fetchRepos({ fetch }));

  assert.equal(error.cause, 'network');
});

test('fetchRepos makes no request when the signal of the caller is already aborted', async () => {
  const { fetch, calls } = makeFetch([httpResponse([])]);
  const controller = new AbortController();
  controller.abort();

  const error = await errorOf(fetchRepos({ fetch, signal: controller.signal }));

  assert.equal(calls.length, 0);
  assert.equal(error.cause, 'aborted');
});

test('fetchRepos stops when the caller aborts the signal', async () => {
  const { fetch, calls } = makeFetch([pendingUntilAborted]);
  const controller = new AbortController();
  const request = fetchRepos({ fetch, signal: controller.signal });
  assert.equal(calls.length, 1);

  controller.abort();

  const error = await errorOf(request);
  assert.equal(error.cause, 'aborted');
});

test('fetchRepos aborts the request after 8 seconds', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: TIMER_APIS });
  const { fetch, calls } = makeFetch([pendingUntilAborted]);

  const request = fetchRepos({ fetch });
  t.mock.timers.tick(7999);
  assert.equal(calls[0].options.signal.aborted, false);

  t.mock.timers.tick(1);

  const error = await errorOf(request);
  assert.equal(error.cause, 'timeout');
  assert.equal(calls[0].options.signal.aborted, true);
});

test('fetchRepos ends after 8 seconds also when fetch ignores the signal', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: TIMER_APIS });
  const { fetch } = makeFetch([() => new Promise(() => {})]);

  const request = fetchRepos({ fetch });
  t.mock.timers.tick(8000);

  const error = await errorOf(request);
  assert.equal(error.cause, 'timeout');
});

test('the 8 seconds cover all the pages', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: TIMER_APIS });
  const { fetch, calls } = makeFetch([
    pageWithNext('Repo1', 'https://api.github.com/x?page=2'),
    pendingUntilAborted,
  ]);

  const request = fetchRepos({ fetch });
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.signal.aborted, false);

  t.mock.timers.tick(3000);

  const error = await errorOf(request);
  assert.equal(error.cause, 'timeout');
});

test('fetchRepos ends the abort watch after a success', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: TIMER_APIS });
  const controller = new AbortController();
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);
  await fetchRepos({ fetch, signal: controller.signal });

  controller.abort();
  t.mock.timers.tick(8000);

  assert.equal(calls[0].options.signal.aborted, false);
});

test('orderRepos puts the featured repositories first, in FEATURED order', () => {
  const repos = [
    repo('ExpressiveCode'),
    repo('Zeta', '2026-03-01T00:00:00Z'),
    repo('Orchestrate'),
    repo('SkillsReferences'),
  ];

  assert.deepEqual(names(orderRepos(repos)), ['Orchestrate', 'SkillsReferences', 'ExpressiveCode', 'Zeta']);
});

test('orderRepos orders the other repositories by push date, newest first', () => {
  const repos = [
    repo('Alpha', '2026-01-01T00:00:00Z'),
    repo('Beta', '2026-03-01T00:00:00Z'),
    repo('Gamma', '2026-02-01T00:00:00Z'),
  ];

  assert.deepEqual(names(orderRepos(repos)), ['Beta', 'Gamma', 'Alpha']);
});

test('orderRepos orders repositories with the same push date by name', () => {
  const repos = [repo('Beta'), repo('delta'), repo('Alpha'), repo('Gamma')];

  assert.deepEqual(names(orderRepos(repos)), ['Alpha', 'Beta', 'delta', 'Gamma']);
});

test('orderRepos puts a repository without a push date last', () => {
  const repos = [repo('Alpha', ''), repo('Beta'), repo('Gamma', '2020-01-01T00:00:00Z')];

  assert.deepEqual(names(orderRepos(repos)), ['Beta', 'Gamma', 'Alpha']);
});

test('orderRepos finds a featured repository without regard to the case of the name', () => {
  const repos = [repo('Alpha', '2026-03-01T00:00:00Z'), { ...repo('ORCHESTRATE'), featured: false }];

  assert.deepEqual(names(orderRepos(repos)), ['ORCHESTRATE', 'Alpha']);
});

test('orderRepos returns a new array and does not change the input', () => {
  const input = [repo('ExpressiveCode'), repo('Alpha', '2026-03-01T00:00:00Z')];
  const copy = structuredClone(input);

  const output = orderRepos(input);

  assert.notEqual(output, input);
  assert.deepEqual(input, copy);
  assert.deepEqual(names(output), ['ExpressiveCode', 'Alpha']);
});

test('getCacheEntry gives null when the storage holds no entry', () => {
  assert.equal(getCacheEntry(makeStorage()), null);
  assert.equal(getCacheEntry(undefined), null);
});

test('getCacheEntry gives null when the storage holds invalid JSON', () => {
  assert.equal(getCacheEntry(makeStorage({ [CACHE_KEY]: '{not json' })), null);
});

test('getCacheEntry gives null when the stored value has the wrong shape', () => {
  const wrongShapes = [
    'null',
    '[]',
    '"text"',
    '42',
    '{}',
    '{"repos":"x","fetchedAt":1}',
    '{"repos":[],"fetchedAt":"now"}',
    '{"repos":[]}',
    '{"fetchedAt":1}',
    '{"repos":[null],"fetchedAt":1}',
    '{"repos":[{"name":"Orchestrate"}],"fetchedAt":1}',
    `{"repos":[${JSON.stringify({ ...repo('Orchestrate'), featured: 'yes' })}],"fetchedAt":1}`,
  ];

  for (const value of wrongShapes) {
    assert.equal(getCacheEntry(makeStorage({ [CACHE_KEY]: value })), null, value);
  }
});

test('getCacheEntry reads the entry that saveCacheEntry stores', () => {
  const storage = makeStorage();
  const entry = cachedEntry(NOW, 'Orchestrate', 'SkillsReferences');

  saveCacheEntry(storage, entry);

  assert.deepEqual(getCacheEntry(storage), entry);
});

test('getCacheEntry gives null when the storage throws', () => {
  assert.equal(getCacheEntry(blockedStorage()), null);
});

test('saveCacheEntry does not throw when the storage throws or is absent', () => {
  const entry = cachedEntry(NOW, 'Orchestrate');

  assert.doesNotThrow(() => saveCacheEntry(blockedStorage(), entry));
  assert.doesNotThrow(() => saveCacheEntry(undefined, entry));
});

test('isExpired is true after CACHE_TTL_MS and false before', () => {
  const entry = cachedEntry(1000, 'Orchestrate');

  assert.equal(isExpired(entry, 1000), false);
  assert.equal(isExpired(entry, 1000 + CACHE_TTL_MS), false);
  assert.equal(isExpired(entry, 1000 + CACHE_TTL_MS + 1), true);
});

test('isExpired is true for an entry with a time in the future', () => {
  assert.equal(isExpired(cachedEntry(1000, 'Orchestrate'), 999), true);
});

test('resolve fetches again when the time of the cache entry is in the future', async () => {
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(cachedEntry(NOW + 5000, 'SkillsReferences')) });
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);

  const result = await resolve({ fetch, storage, now: NOW });

  assert.deepEqual(result, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
  assert.equal(calls.length, 1);
});

test('the rate-limit memory stores and reads the reset time', () => {
  const storage = makeStorage();
  assert.equal(getRateLimitReset(storage), null);

  saveRateLimitReset(storage, NOW + 1000);

  assert.equal(getRateLimitReset(storage), NOW + 1000);
});

test('the rate-limit memory does not replace the cache entry', () => {
  const storage = makeStorage();
  const entry = cachedEntry(NOW, 'Orchestrate');
  saveCacheEntry(storage, entry);

  saveRateLimitReset(storage, NOW + 1000);

  assert.deepEqual(getCacheEntry(storage), entry);
  assert.equal(getRateLimitReset(storage), NOW + 1000);
});

test('the rate-limit memory gives null for invalid data', () => {
  const stored = (value) => getRateLimitReset(makeStorage({ [RATE_LIMIT_KEY]: value }));

  assert.equal(stored('42'), null);
  assert.equal(stored('{not json'), null);
  assert.equal(stored('{"resetAt":"tomorrow"}'), null);
  assert.equal(stored('{"resetAt":null}'), null);
  assert.equal(getRateLimitReset(blockedStorage()), null);
  assert.equal(getRateLimitReset(undefined), null);
});

test('the rate-limit memory does not store a value that is not a finite number', () => {
  const storage = makeStorage();

  for (const resetAt of [undefined, null, NaN, 'tomorrow']) saveRateLimitReset(storage, resetAt);

  assert.equal(getRateLimitReset(storage), null);
  assert.equal(storage.values.size, 0);
});

test('saveRateLimitReset does not throw when the storage throws or is absent', () => {
  assert.doesNotThrow(() => saveRateLimitReset(blockedStorage(), NOW + 1000));
  assert.doesNotThrow(() => saveRateLimitReset(undefined, NOW + 1000));
});

test('resolve gives the live list and stores the cache entry', async () => {
  const storage = makeStorage();
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);
  const fallback = [repo('ExpressiveCode')];

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
  assert.deepEqual(getCacheEntry(storage), cachedEntry(NOW, 'Orchestrate'));
  assert.equal(calls.length, 1);
});

test('resolve orders the repositories of each source', async () => {
  const items = [
    githubItem('Zeta', { pushed_at: '2026-03-01T00:00:00Z' }),
    githubItem('ExpressiveCode'),
    githubItem('Orchestrate'),
  ];
  const { fetch } = makeFetch([httpResponse(items)]);
  const fallback = [repo('Zeta', '2026-03-01T00:00:00Z'), repo('ExpressiveCode'), repo('Orchestrate')];
  const expected = [repo('Orchestrate'), repo('ExpressiveCode'), repo('Zeta', '2026-03-01T00:00:00Z')];
  const stored = makeStorage({ [CACHE_KEY]: JSON.stringify({ repos: fallback, fetchedAt: NOW }) });
  const { fetch: failingFetch } = makeFetch([new TypeError('fetch failed')]);

  const live = await resolve({ fetch, storage: makeStorage(), fallback, now: NOW });
  const cache = await resolve({ fetch, storage: stored, fallback, now: NOW });
  const fromFallback = await resolve({ fetch: failingFetch, storage: makeStorage(), fallback, now: NOW });

  assert.deepEqual(live.repos, expected);
  assert.deepEqual(cache.repos, expected);
  assert.deepEqual(fromFallback.repos, expected);
});

test('resolve makes no network call while the cache entry is not expired', async () => {
  const entry = cachedEntry(NOW - CACHE_TTL_MS, 'Orchestrate');
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(entry) });
  const { fetch, calls } = makeFetch([httpResponse([])]);

  const result = await resolve({ fetch, storage, fallback: [repo('ExpressiveCode')], now: NOW });

  assert.deepEqual(result, { repos: entry.repos, source: 'cache', fetchedAt: entry.fetchedAt });
  assert.notEqual(result.repos, entry.repos);
  assert.equal(calls.length, 0);
});

test('resolve fetches again when the cache entry is expired', async () => {
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(cachedEntry(NOW - CACHE_TTL_MS - 1, 'SkillsReferences')) });
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);

  const result = await resolve({ fetch, storage, now: NOW });

  assert.deepEqual(result, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
  assert.deepEqual(getCacheEntry(storage), cachedEntry(NOW, 'Orchestrate'));
  assert.equal(calls.length, 1);
});

test('a rate-limited fetch stores the reset time, then makes no network call until the reset time', async () => {
  const resetAt = NOW + 60 * 60 * 1000;
  const storage = makeStorage();
  const fallback = [repo('Orchestrate')];
  const { fetch, calls } = makeFetch([rateLimitedResponse(resetAt), httpResponse([githubItem('SkillsReferences')])]);

  const limited = await resolve({ fetch, storage, fallback, now: NOW });
  const beforeReset = await resolve({ fetch, storage, fallback, now: resetAt - 1 });
  const atReset = await resolve({ fetch, storage, fallback, now: resetAt });

  assert.deepEqual(limited, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.deepEqual(beforeReset, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.equal(getRateLimitReset(storage), resetAt);
  assert.deepEqual(atReset, { repos: [repo('SkillsReferences')], source: 'live', fetchedAt: resetAt });
  assert.deepEqual(
    calls.map((call) => call.url),
    [FIRST_PAGE_URL, FIRST_PAGE_URL],
  );
});

test('a rate-limited fetch gives a cache entry of any age, and keeps the cache entry', async () => {
  const resetAt = NOW + 60 * 60 * 1000;
  const entry = cachedEntry(NOW - 2 * CACHE_TTL_MS, 'Orchestrate');
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(entry) });
  const { fetch, calls } = makeFetch([rateLimitedResponse(resetAt), rateLimitedResponse(resetAt)]);

  const first = await resolve({ fetch, storage, fallback: [repo('ExpressiveCode')], now: NOW });
  const second = await resolve({ fetch, storage, fallback: [repo('ExpressiveCode')], now: NOW + 1 });

  assert.deepEqual(first, { repos: entry.repos, source: 'cache', fetchedAt: entry.fetchedAt });
  assert.deepEqual(second, first);
  assert.deepEqual(getCacheEntry(storage), entry);
  assert.equal(getRateLimitReset(storage), resetAt);
  assert.equal(calls.length, 1);
});

test('a rate-limited fetch gives the fallback when the fallback is newer than the cache entry', async () => {
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(cachedEntry(NOW - 5000, 'Orchestrate')) });
  saveRateLimitReset(storage, NOW + 1000);
  const fallback = { repos: [repo('SkillsReferences')], fetchedAt: NOW - 1000 };
  const { fetch, calls } = makeFetch([]);

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback.repos, source: 'fallback', fetchedAt: fallback.fetchedAt });
  assert.equal(calls.length, 0);
});

test('a 403 that does not come from the rate limit stores no reset time', async () => {
  const storage = makeStorage();
  const headers = { 'x-ratelimit-remaining': '42', 'x-ratelimit-reset': String(NOW / 1000 + 600) };
  const { fetch } = makeFetch([httpResponse([], { status: 403, headers })]);
  const fallback = [repo('Orchestrate')];

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.equal(getRateLimitReset(storage), null);
});

test('a rate-limited fetch without a reset header gives the fallback and stores no reset time', async () => {
  const storage = makeStorage();
  const { fetch } = makeFetch([httpResponse([], { status: 403, headers: { 'x-ratelimit-remaining': '0' } })]);
  const fallback = [repo('Orchestrate')];

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.equal(getRateLimitReset(storage), null);
});

test('a failed network request gives the cache entry of any age', async () => {
  const entry = cachedEntry(NOW - 2 * CACHE_TTL_MS, 'Orchestrate');
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(entry) });
  const { fetch, calls } = makeFetch([new TypeError('fetch failed')]);
  const fallback = [repo('ExpressiveCode')];

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: entry.repos, source: 'cache', fetchedAt: entry.fetchedAt });
  assert.deepEqual(getCacheEntry(storage), entry);
  assert.equal(getRateLimitReset(storage), null);
  assert.equal(calls.length, 1);
});

test('a failed network request gives the fallback when there is no cache entry', async () => {
  const storage = makeStorage();
  const { fetch } = makeFetch([new TypeError('fetch failed')]);
  const fallback = [repo('Orchestrate'), repo('SkillsReferences')];

  const result = await resolve({ fetch, storage, fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.notEqual(result.repos, fallback);
  assert.equal(getCacheEntry(storage), null);
});

test('each other failed fetch gives the fallback when there is no cache entry', async () => {
  const fallback = [repo('Orchestrate')];
  const failures = [
    ['an error status', httpResponse([], { status: 500 })],
    ['a response without a list', httpResponse({ message: 'Not found' })],
  ];

  for (const [failure, answer] of failures) {
    const { fetch } = makeFetch([answer]);
    const result = await resolve({ fetch, storage: makeStorage(), fallback, now: NOW });
    assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null }, failure);
  }

  const withoutFetch = await resolve({ fetch: undefined, storage: makeStorage(), fallback, now: NOW });
  assert.deepEqual(withoutFetch, { repos: fallback, source: 'fallback', fetchedAt: null }, 'no fetch');
});

test('a timed-out fetch gives the fallback', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: TIMER_APIS });
  const { fetch } = makeFetch([pendingUntilAborted]);
  const fallback = [repo('Orchestrate')];

  const request = resolve({ fetch, storage: makeStorage(), fallback, now: NOW });
  t.mock.timers.tick(8000);

  const result = await request;
  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
});

test('resolve gives the fallback when the caller aborts the signal', async () => {
  const storage = makeStorage();
  const { fetch } = makeFetch([pendingUntilAborted]);
  const fallback = [repo('Orchestrate')];
  const controller = new AbortController();

  const request = resolve({ fetch, storage, fallback, now: NOW, signal: controller.signal });
  controller.abort();

  const result = await request;
  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.equal(getCacheEntry(storage), null);
});

test('a blocked storage does not stop the live list', async () => {
  const { fetch } = makeFetch([httpResponse([githubItem('Orchestrate')])]);

  const result = await resolve({ fetch, storage: blockedStorage(), now: NOW });

  assert.deepEqual(result, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
});

test('a blocked storage does not stop the fallback when the fetch is rate-limited', async () => {
  const { fetch } = makeFetch([rateLimitedResponse(NOW + 1000)]);
  const fallback = [repo('Orchestrate')];

  const result = await resolve({ fetch, storage: blockedStorage(), fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
});

test('resolve gives an empty list when the fetch fails and the fallback is absent', async () => {
  const { fetch } = makeFetch([new TypeError('fetch failed')]);

  const result = await resolve({ fetch, storage: makeStorage(), now: NOW });

  assert.deepEqual(result, { repos: [], source: 'fallback', fetchedAt: null });
});

test('resolve gives an empty list while the rate limit is used and no other source exists', async () => {
  const storage = makeStorage();
  saveRateLimitReset(storage, NOW + 1000);
  const { fetch, calls } = makeFetch([]);

  const result = await resolve({ fetch, storage, now: NOW });

  assert.deepEqual(result, { repos: [], source: 'fallback', fetchedAt: null });
  assert.equal(calls.length, 0);
});

test('resolve keeps the time of a fallback entry', async () => {
  const { fetch } = makeFetch([new TypeError('fetch failed')]);
  const fallback = { repos: [repo('Orchestrate')], fetchedAt: NOW - 1000 };

  const result = await resolve({ fetch, storage: makeStorage(), fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback.repos, source: 'fallback', fetchedAt: fallback.fetchedAt });
});

test('resolve gives the fallback as it is when the order of the fallback fails', async () => {
  const { fetch } = makeFetch([new TypeError('fetch failed')]);
  const fallback = [null, repo('Orchestrate')];

  const result = await resolve({ fetch, storage: makeStorage(), fallback, now: NOW });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
});

test('resolve gives the fallback when the clock of the caller throws', async () => {
  const { fetch, calls } = makeFetch([httpResponse([githubItem('Orchestrate')])]);
  const fallback = [repo('Orchestrate')];
  const storage = makeStorage({ [CACHE_KEY]: JSON.stringify(cachedEntry(NOW, 'SkillsReferences')) });
  const brokenClock = () => {
    throw new Error('The clock is broken.');
  };

  const result = await resolve({ fetch, storage, fallback, now: brokenClock });

  assert.deepEqual(result, { repos: fallback, source: 'fallback', fetchedAt: null });
  assert.equal(calls.length, 0);
});

test('resolve accepts a time or a clock function for now, and reads the system clock by default', async () => {
  const answer = () => makeFetch([httpResponse([githubItem('Orchestrate')])]).fetch;
  const expired = () => makeStorage({ [CACHE_KEY]: JSON.stringify(cachedEntry(NOW - CACHE_TTL_MS - 1, 'Zeta')) });
  const before = Date.now();

  const withTime = await resolve({ fetch: answer(), storage: expired(), now: NOW });
  const withClock = await resolve({ fetch: answer(), storage: expired(), now: () => NOW });
  const withSystemClock = await resolve({ fetch: answer(), storage: expired() });

  assert.deepEqual(withTime, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
  assert.deepEqual(withClock, { repos: [repo('Orchestrate')], source: 'live', fetchedAt: NOW });
  assert.equal(withSystemClock.source, 'live');
  assert.ok(withSystemClock.fetchedAt >= before);
  assert.ok(withSystemClock.fetchedAt <= Date.now());
});

test('the module reads no global fetch and no global storage', async (t) => {
  const globalsUsed = [];
  const originals = {};
  // `resolve` does not throw, so a count of the trap hits is the proof. The error itself is not the proof.
  const trap = (name) => ({
    get() {
      globalsUsed.push(name);
      throw new Error(`The module read the global ${name}.`);
    },
  });
  for (const name of ['fetch', 'localStorage']) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { ...trap(name), configurable: true });
  }
  t.after(() => {
    for (const name of ['fetch', 'localStorage']) {
      if (originals[name]) Object.defineProperty(globalThis, name, originals[name]);
      else delete globalThis[name];
    }
  });

  // A new URL makes Node run the code at the top level of the module again. The traps must not fire.
  await import(`../js/repos-data.js?import-time=${Math.random()}`);
  const { fetch } = makeFetch([httpResponse([githubItem('Orchestrate')])]);
  const live = await resolve({ fetch, storage: makeStorage(), now: NOW });
  const fromFallback = await resolve({ fallback: [repo('Orchestrate')], now: NOW });

  assert.equal(live.source, 'live');
  assert.equal(fromFallback.source, 'fallback');
  assert.deepEqual(globalsUsed, []);
});

test('normalizeRepo leaves out the website and the front-page repository', () => {
  assert.equal(normalizeRepo(githubItem('AgenticWires')), null);
  assert.equal(normalizeRepo(githubItem('agenticwires')), null);
  assert.equal(normalizeRepo(githubItem('.github')), null);
});
