/**
 * Supplies the public repositories of the AgenticWires organization from the GitHub API.
 *
 * The module keeps a copy of the last answer in a storage of the caller.
 * When the API is not available, the module returns the copy, or the fallback of the caller.
 * The caller injects `fetch`, the storage and the clock. The module reads no global at import time.
 */

/** The GitHub organization that owns the listed repositories. */
export const ORG = 'AgenticWires';

/** The repositories that the site shows first, in this order. */
export const FEATURED = ['Orchestrate', 'SkillsReferences', 'ExpressiveCode'];

/** The repositories that the list leaves out: the website and the organization's front page. */
export const EXCLUDED = [ORG, '.github'];

/** The storage key of the cache entry. Change the suffix when the shape of the entry changes. */
export const CACHE_KEY = 'agenticwires.repos.v2';

/** The age in milliseconds that makes a cache entry expired. */
export const CACHE_TTL_MS = 600000;

const API_URL = `https://api.github.com/orgs/${ORG}/repos?per_page=100&type=public&sort=pushed`;
const RATE_LIMIT_KEY = 'agenticwires.repos.ratelimit.v1';
const MAX_PAGES = 5;
const FETCH_TIMEOUT_MS = 8000;

/**
 * The error that a failed fetch of the repository list throws.
 *
 * `cause` names the failure: 'rate-limit', 'http', 'network', 'timeout' or 'aborted'.
 * A rate-limit error also carries `resetAt`. `resetAt` is the time at which GitHub accepts requests again, in milliseconds.
 */
class ReposFetchError extends Error {
  constructor(message, { cause, resetAt } = {}) {
    super(message, { cause });
    this.resetAt = resetAt;
  }
}

/**
 * Makes one repository from one item of the GitHub response.
 *
 * The result holds no count: stars, watchers, forks and subscribers stay out.
 * `description` is an empty string when GitHub gives no description. `pushedAt` is an empty string when GitHub gives no push date.
 *
 * @param {object} item One item of the GitHub repository list.
 * @returns {{ name: string, description: string, htmlUrl: string, pushedAt: string, featured: boolean } | null}
 *   The repository. Returns `null` when the item has no name. Returns `null` when `html_url` is not the URL of that name in the organization. Returns `null` for a name in EXCLUDED.
 */
export function normalizeRepo(item) {
  const name = item?.name;
  if (typeof name !== 'string' || name === '') return null;
  if (item.html_url !== `https://github.com/${ORG}/${name}`) return null;
  if (EXCLUDED.some((x) => x.toLowerCase() === name.toLowerCase())) return null;

  return {
    name,
    description: collapseSpaces(item.description),
    htmlUrl: item.html_url,
    pushedAt: typeof item.pushed_at === 'string' ? item.pushed_at : '',
    featured: featuredPosition(name) < FEATURED.length,
  };
}

function collapseSpaces(text) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

/**
 * Returns the position of a name in FEATURED. The comparison ignores the case of the letters.
 * A name that is not featured gets the position after the last featured name.
 */
function featuredPosition(name) {
  const index = FEATURED.findIndex((featured) => featured.toLowerCase() === name.toLowerCase());
  return index === -1 ? FEATURED.length : index;
}

/**
 * Parses the `Link` header of a GitHub response.
 *
 * The result has one property for each link that has a `rel` parameter. The property name is the `rel` value in lowercase letters.
 * The parser ignores a malformed link.
 *
 * @param {string | null | undefined} header The value of the `Link` header. The value is `null` when the response has no `Link` header.
 * @returns {Record<string, string>} The URL of each link, by `rel` value. Returns an empty object when the header holds no link.
 */
export function parseLinkHeader(header) {
  const links = {};
  // Input: `<url>; param=value, <url>; rel="next"`. The text up to the next link holds the parameters of a link.
  // Group 1: the URL. Group 2: the parameters.
  for (const [, url, params] of String(header ?? '').matchAll(/<([^>]*)>([^<]*)/g)) {
    // Group 1: the `rel` value, with quotes or without quotes. The pattern ignores the case of `rel`.
    const rel = params.match(/;\s*rel\s*=\s*"?([^";,]+)"?/i);
    if (url && rel) links[rel[1].trim().toLowerCase()] = url;
  }
  return links;
}

/**
 * Fetches the public repositories of the organization from the GitHub API.
 *
 * The fetch starts at the first page. The fetch follows the `Link` header `rel="next"` up to 5 pages.
 * The fetch stops after 8 seconds. The fetch also stops when the caller aborts `signal`.
 *
 * @param {object} [options]
 * @param {Function} [options.fetch] The `fetch` function of the caller.
 * @param {AbortSignal} [options.signal] The signal that stops the fetch when the caller aborts it.
 * @returns {Promise<object[]>} The repositories, in the order of GitHub.
 * @throws {ReposFetchError} When the fetch fails. `cause` names the failure:
 *   'rate-limit': GitHub has no request left. The error carries `resetAt`.
 *   'http': GitHub answers with an error status.
 *   'network': a request fails, or the response holds no list.
 *   'timeout': the fetch does not end in 8 seconds.
 *   'aborted': the caller aborts the signal.
 */
export async function fetchRepos({ fetch, signal } = {}) {
  if (signal?.aborted) throw makeAbortedError();

  const watch = startAbortWatch(FETCH_TIMEOUT_MS, signal);
  try {
    return await Promise.race([readPages(fetch, watch.signal), watch.stopped]);
  } catch (error) {
    if (error instanceof ReposFetchError) throw error;
    throw new ReposFetchError('The request to GitHub failed.', { cause: watch.failureCause });
  } finally {
    watch.close();
  }
}

function makeAbortedError() {
  return new ReposFetchError('The caller aborted the signal.', { cause: 'aborted' });
}

/**
 * Starts the watch that stops a fetch. The fetch stops when the time ends, or when the caller aborts the signal.
 *
 * Returns the signal for the requests, and the promise `stopped` that rejects at an abort.
 * Returns `failureCause` for the error that the abort gives. Returns `close` to end the watch.
 */
function startAbortWatch(timeoutMs, signal) {
  const controller = new AbortController();
  let abortError = null;
  const abort = (error) => {
    abortError ??= error;
    controller.abort();
  };
  const stopped = new Promise((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(abortError), { once: true });
  });
  const timer = setTimeout(
    () => abort(new ReposFetchError(`GitHub did not answer in ${timeoutMs / 1000} seconds.`, { cause: 'timeout' })),
    timeoutMs,
  );
  const onAbort = () => abort(makeAbortedError());
  signal?.addEventListener('abort', onAbort);

  return {
    signal: controller.signal,
    stopped,
    get failureCause() {
      return abortError?.cause ?? 'network';
    },
    close() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Reads the pages of the repository list. A page without a `next` link ends the read.
 */
async function readPages(fetch, signal) {
  const repos = [];
  let url = API_URL;
  for (let page = 1; url && page <= MAX_PAGES; page++) {
    const { items, nextUrl } = await readPage(fetch, url, signal);
    repos.push(...items.map(normalizeRepo).filter(Boolean));
    url = nextUrl;
  }
  return repos;
}

async function readPage(fetch, url, signal) {
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal });
  if (response.status < 200 || response.status > 299) throw makeResponseError(response);
  const items = await response.json();
  return { items, nextUrl: parseLinkHeader(response.headers.get('link')).next };
}

/**
 * Makes the error for a response with an error status.
 * GitHub uses the statuses 403 and 429 for the rate limit, and for other refusals.
 * The rate limit is the cause when `x-ratelimit-remaining` is 0.
 */
function makeResponseError(response) {
  const remaining = response.headers.get('x-ratelimit-remaining');
  const resetSeconds = Number(response.headers.get('x-ratelimit-reset'));
  const isRateLimit =
    (response.status === 403 || response.status === 429) && remaining !== null && Number(remaining) === 0;

  if (!isRateLimit) {
    return new ReposFetchError(`GitHub answered with status ${response.status}.`, { cause: 'http' });
  }
  return new ReposFetchError('GitHub has no request left in the current hour.', {
    cause: 'rate-limit',
    resetAt: resetSeconds > 0 ? resetSeconds * 1000 : undefined,
  });
}

/**
 * Orders repositories for the site.
 *
 * The featured repositories come first, in FEATURED order. The other repositories follow by push date, newest first.
 * Repositories with the same push date follow by name, from A to Z. The comparison ignores the case of the letters.
 * A repository without a push date comes last. The input array does not change.
 *
 * @param {object[]} repos Repositories with a `name` and a `pushedAt` date.
 * @returns {object[]} A new array with the same repositories.
 */
export function orderRepos(repos) {
  const pushedTime = (repo) => Date.parse(repo.pushedAt) || 0;
  return [...repos].sort(
    (a, b) =>
      featuredPosition(a.name) - featuredPosition(b.name) ||
      pushedTime(b) - pushedTime(a) ||
      compareText(a.name, b.name),
  );
}

function compareText(a, b) {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Reads the cache entry from the storage.
 *
 * The function returns the entry of any age. `isExpired` tells whether the entry is expired.
 * A blocked storage and invalid data give `null`. The function does not throw.
 *
 * @param {Storage} storage A storage with the shape of `localStorage`: `getItem`, `setItem` and `removeItem`.
 * @returns {{ repos: object[], fetchedAt: number } | null} The entry, or `null` when the storage holds no valid entry.
 */
export function getCacheEntry(storage) {
  const value = readStoredJson(storage, CACHE_KEY);
  return isCacheEntry(value) ? value : null;
}

/**
 * Stores a cache entry in the storage. `fetchedAt` is the time of the fetch, in milliseconds.
 *
 * A blocked storage does not throw. The storage then keeps its old content.
 *
 * @param {Storage} storage A storage with the shape of `localStorage`.
 * @param {{ repos: object[], fetchedAt: number }} entry The entry to store.
 */
export function saveCacheEntry(storage, entry) {
  writeStoredJson(storage, CACHE_KEY, entry);
}

/**
 * Reports whether a cache entry is expired.
 * An entry is expired when the entry is older than CACHE_TTL_MS. An entry with a time in the future is also expired.
 * A time in the future comes from a clock that moved back. The next fetch then replaces the entry.
 *
 * @param {{ repos: object[], fetchedAt: number }} entry A cache entry.
 * @param {number} now The current time, in milliseconds.
 * @returns {boolean} `true` when the entry is too old or has a time in the future.
 */
export function isExpired(entry, now) {
  return now - entry.fetchedAt > CACHE_TTL_MS || entry.fetchedAt > now;
}

/**
 * Reads the time at which GitHub accepts requests again.
 *
 * A blocked storage and invalid data give `null`. The function does not throw.
 *
 * @param {Storage} storage A storage with the shape of `localStorage`.
 * @returns {number | null} The time in milliseconds, or `null` when the storage holds no valid time.
 */
export function getRateLimitReset(storage) {
  const value = readStoredJson(storage, RATE_LIMIT_KEY);
  return Number.isFinite(value?.resetAt) ? value.resetAt : null;
}

/**
 * Stores the time at which GitHub accepts requests again, in milliseconds.
 *
 * A value that is not a finite number is not stored. A blocked storage does not throw.
 *
 * @param {Storage} storage A storage with the shape of `localStorage`.
 * @param {number} resetAt The time in milliseconds.
 */
export function saveRateLimitReset(storage, resetAt) {
  if (Number.isFinite(resetAt)) writeStoredJson(storage, RATE_LIMIT_KEY, { resetAt });
}

/**
 * Reports whether a value from the storage is a cache entry: an array of repositories and a finite time.
 */
function isCacheEntry(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray(value.repos) &&
    value.repos.every(isRepository) &&
    Number.isFinite(value.fetchedAt)
  );
}

/**
 * Reports whether a value has the 5 fields of a repository, each with the type that `normalizeRepo` gives.
 */
function isRepository(value) {
  return (
    typeof value?.name === 'string' &&
    typeof value?.description === 'string' &&
    typeof value?.htmlUrl === 'string' &&
    typeof value?.pushedAt === 'string' &&
    typeof value?.featured === 'boolean'
  );
}

/**
 * Reads a JSON value from the storage. A missing key, a blocked storage and invalid JSON give `null`.
 */
function readStoredJson(storage, key) {
  try {
    const text = storage.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Stores a value as JSON in the storage. A blocked storage does not throw.
 */
function writeStoredJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // A blocked storage gives no cache. The data is still returned to the caller.
  }
}

/**
 * Gets the repositories from the source that is available now.
 *
 * The function makes no network call when GitHub has no request left, or when the cache entry is not expired.
 * A failed fetch gives the cache entry of any age. A failed fetch gives the fallback when there is no cache entry.
 * When GitHub has no request left, the function gives a cache entry that is newer than the fallback. The function gives the fallback when no cache entry is newer.
 * The function does not throw and does not reject.
 *
 * @param {object} [options]
 * @param {Function} [options.fetch] The `fetch` function of the caller.
 * @param {Storage} [options.storage] A storage with the shape of `localStorage`. The cache entry and the rate limit are stored here.
 * @param {object[] | { repos: object[], fetchedAt: number }} [options.fallback]
 *   The repositories for a visit without cache and without network.
 *   The value is an array of repositories, or an entry with the time of the fallback.
 * @param {AbortSignal} [options.signal] The signal that stops the fetch when the caller aborts it.
 * @param {number | Function} [options.now] The current time in milliseconds, or a function that returns the time.
 *   The default is the system clock.
 * @returns {Promise<{ repos: object[], source: 'live' | 'cache' | 'fallback', fetchedAt: number | null }>}
 *   `source` is 'live' after a successful fetch, 'cache' for a cache entry, and 'fallback' for the fallback.
 *   `fetchedAt` is the time of the fetch in milliseconds. `fetchedAt` is `null` when the fallback has no time.
 */
export async function resolve(options) {
  try {
    return await resolveFromSources(options);
  } catch {
    // The fallback is the last source. The fallback goes out without order.
    const { repos } = entryFromFallback(options?.fallback);
    return { repos, source: 'fallback', fetchedAt: null };
  }
}

async function resolveFromSources({ fetch, storage, fallback, signal, now } = {}) {
  const clock = toClock(now);
  const cacheEntry = getCacheEntry(storage);
  const resetAt = getRateLimitReset(storage);

  if (resetAt !== null && clock() < resetAt) {
    const fallbackEntry = entryFromFallback(fallback);
    return isNewerThan(cacheEntry, fallbackEntry)
      ? toResult(cacheEntry, 'cache')
      : toResult(fallbackEntry, 'fallback');
  }
  if (cacheEntry !== null && !isExpired(cacheEntry, clock())) return toResult(cacheEntry, 'cache');

  try {
    const entry = { repos: await fetchRepos({ fetch, signal }), fetchedAt: clock() };
    saveCacheEntry(storage, entry);
    return toResult(entry, 'live');
  } catch (error) {
    if (error.cause === 'rate-limit') saveRateLimitReset(storage, error.resetAt);
    return cacheEntry !== null
      ? toResult(cacheEntry, 'cache')
      : toResult(entryFromFallback(fallback), 'fallback');
  }
}

/**
 * Returns the clock function for the `now` option. The option is a function or a time in milliseconds.
 * An absent option gives the system clock.
 */
function toClock(now) {
  if (typeof now === 'function') return now;
  if (Number.isFinite(now)) return () => now;
  return Date.now;
}

/**
 * Makes an entry from the fallback of the caller.
 * An array gives an entry without time. An entry of the caller keeps the time of the fallback.
 * A fallback of a different shape gives an entry without repositories.
 */
function entryFromFallback(fallback) {
  if (Array.isArray(fallback)) return { repos: fallback, fetchedAt: null };
  if (Array.isArray(fallback?.repos)) {
    return { repos: fallback.repos, fetchedAt: Number.isFinite(fallback.fetchedAt) ? fallback.fetchedAt : null };
  }
  return { repos: [], fetchedAt: null };
}

/**
 * Reports whether a cache entry is newer than the other entry.
 * The other entry is older when the other entry has no time.
 */
function isNewerThan(entry, other) {
  return entry !== null && (other.fetchedAt === null || entry.fetchedAt > other.fetchedAt);
}

/**
 * Makes the result of `resolve` with the repositories in the order of the site.
 */
function toResult(entry, source) {
  return { repos: orderRepos(entry.repos), source, fetchedAt: entry.fetchedAt };
}
