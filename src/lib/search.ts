import type { Source } from "./types";
import { capPerDomain, withDomain } from "./domain";
import { loadPage } from "./page-server";
import { queryTerms, selectPassages } from "./passages";

/**
 * Web search, run on the server so there is no CORS problem, the query never
 * touches the client, and repeats can be cached.
 *
 * A query is answered in two stages. First the results themselves, from three
 * engines, asked at the same time:
 *
 *   1. DuckDuckGo's no-JavaScript endpoints, the HTML one and then the lite
 *      one. They carry current results, but they are undocumented and sit
 *      behind bot detection, so from a datacenter address either can answer
 *      with a challenge page instead of results. The two are challenged
 *      independently, so the lite page is tried when the HTML one refuses.
 *   2. Bing's RSS output. RSS is the one result format a search engine
 *      publishes on purpose: stable XML, no tracking redirects, ten clean
 *      items, and it is not challenged the way the HTML pages are.
 *   3. Wikipedia's search API. Always available and never challenged, so it
 *      still gives the model real, citable context when both engines refuse.
 *
 * Then the pages those results point at are fetched and read, in parallel and
 * under one deadline, so the model gets the sentences that answer the question
 * rather than the search engine's teaser. `passages.ts` picks the paragraphs
 * worth the tokens; the rest of the page is dropped. A result whose page will
 * not load keeps its snippet and says so, so the model can tell the difference
 * between a page that was read and one that was only described.
 *
 * Everything here is best-effort. A failure yields fewer results, never an
 * error, so a question is always answered even when search is unavailable.
 *
 * Every result's `host` and `site` are derived from the result URL itself, in
 * `domain.ts`. The search engine's own display string is only used as a
 * cross-check: when the two disagree the URL wins, because the display string
 * is what a student reads and a label that disagrees with its link is worse
 * than no label.
 */

const DDG_ENDPOINT = "https://html.duckduckgo.com/html/";
const DDG_LITE_ENDPOINT = "https://lite.duckduckgo.com/lite/";
const BING_ENDPOINT = "https://www.bing.com/search";
const WIKI_ENDPOINT = "https://en.wikipedia.org/w/api.php";

const DDG_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/** Wikipedia asks for a descriptive agent with contact info. */
const WIKI_UA = "Folio/0.1 (homework helper; +https://github.com/bluntedknives/Folio)";

const MAX_RESULTS = 8;
/** At most this many results from one registrable domain, so no site dominates. */
const PER_DOMAIN = 2;
/** How many of the top results get their page fetched and read. */
const READ_PAGES = 5;
/** All page reads together get this long before the search is sent as it is. */
const READ_BUDGET_MS = 6000;
/** Characters of page text per result. Five of these is about 2k tokens. */
const PASSAGE_CHARS = 1600;
/** Less text than this from a page is not worth calling it read. */
const MIN_PASSAGE = 120;
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 100;

const cache = new Map<string, { at: number; results: Source[] }>();

/**
 * Looks up a query across both sources. Never throws: a failure yields an
 * empty or partial list so the caller can carry on without web context.
 */
export async function search(query: string): Promise<Source[]> {
  const trimmed = query.trim().slice(0, 400);
  if (!trimmed) return [];

  const key = trimmed.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.results;

  // All three are asked at once. Order decides ties, so the live engines lead
  // and Wikipedia, which always answers, fills in behind them.
  const plain = engineQuery(trimmed);
  const [ddg, bingResults, wiki] = await Promise.all([
    duckDuckGo(trimmed).catch(() => []),
    bing(plain).catch(() => []),
    // Full-text search reads the question as written, so it gets the original.
    wikipedia(trimmed).catch(() => []),
  ]);

  const merged = dedupe([...ddg, ...bingResults, ...wiki]);
  // An engine answering a question it did not understand is worse than one
  // answering nothing: Bing serves "WON Definition & Meaning" for "who won the
  // 2024 US presidential election". Drop results that cover less than half the
  // question, and fall back to the whole list when that leaves too few.
  const terms = queryTerms(trimmed);
  const relevant = gate(merged, terms);
  const usable = relevant.length >= 3 ? relevant : merged;
  // Cap per domain so one site cannot fill the list, but fall back to the
  // uncapped list when that leaves too little to be useful (e.g. a query whose
  // every hit is on one big site).
  const capped = capPerDomain(usable, PER_DOMAIN);
  const shortlist = (capped.length >= 4 ? capped : usable).slice(0, MAX_RESULTS);
  // The engines' own order is not a ranking this question can trust: one of
  // them weights the first word of the query so heavily that "2024 US
  // presidential election" returns pages about the year 2024. Score the
  // results against the question before deciding which pages to read.
  const ranked = rankByRelevance(shortlist, terms);
  const results = await readShortlist(ranked, trimmed);

  if (cache.size >= CACHE_MAX) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) cache.delete(oldest[0]);
  }
  cache.set(key, { at: Date.now(), results });
  return results;
}

/**
 * The question with its wrapping taken off.
 *
 * Both engines that get this are matching rather than reading: Wikipedia's
 * search matches titles, and Bing's RSS endpoint weights the first word of the
 * query so heavily that "who won the 2024 election" returns dictionaries
 * defining "won". Dropping the interrogative, the verb it governs, and the
 * article leaves "2024 United States presidential election", which is the
 * article the student meant.
 *
 * The shape they asked for is dropped too. "compare mitosis and meiosis in a
 * table" matched pages about comparison tools, because "compare" is the only
 * word Bing weighted; "mitosis vs meiosis" is the question underneath it.
 */
function engineQuery(query: string): string {
  const text = query
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(please\s+)?(can|could|would)\s+you\s+/i, "")
    .replace(/^(please\s+)?(tell|show|teach)\s+me\s+(about\s+)?/i, "")
    .replace(/^(who|what|when|where|why|how)\s+/i, "")
    .replace(/^(is|are|was|were|do|does|did|can|could|would|should|has|have|had|will)\s+/i, "")
    .replace(/^(won|wins|win|lost|loses|lose|happened|happens)\s+/i, "")
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s+(?:in|as|into|using)\s+(?:a\s+|an\s+)?(?:table|list|chart|diagram|graph|paragraph|sentence|bullet\s*points?|steps?|summary|way)\b.*$/i, "")
    .replace(/\s+for\s+me\b.*$/i, "")
    .replace(/\?+$/, "")
    .trim();

  // "compare A and B" is asked as "A vs B", which is how the pages are titled.
  const compared = /^(?:compare|contrast)\b(?:\s+and\s+contrast\b)?\s+(.+?)\s+(?:and|with|to|vs\.?|versus)\s+(.+)$/i.exec(text);
  if (compared) return `${compared[1]} vs ${compared[2]}`;

  return text.length >= 3 ? text : query.trim();
}

/** True when the prompt looks like it wants facts from the open web. */
export function shouldSearch(prompt: string): boolean {
  const text = prompt.trim();
  if (text.length < 3) return false;

  // "What is 2+2", "solve for x", "integrate x^2" are self-contained.
  if (/^(solve|simplify|factor|expand|differentiate|integrate|evaluate|compute|calculate|prove)\b/i.test(text)) {
    return false;
  }
  if (/^[\d\s+\-*/^().=]+$/.test(text)) return false;

  return SEARCH_CUES.test(text);
}

const SEARCH_CUES =
  /\b(who|whom|whose|when|where|which|what)\b|\b(latest|current|currently|today|tonight|yesterday|this (year|week|month)|news|recent|recently|up[- ]to[- ]date|20\d\d)\b|\b(history of|biography|born|died|population|capital of|president|prime minister|war of|treaty|discovered|invented|definition of|meaning of|difference between|compare|vs\.?)\b|\b(who won|release date|opening date|net worth|weather|forecast|exchange rate|stock price|how (tall|old|far|big|long) (is|are|was|were)|how (much|many) (does|do|people|students|countries))\b/i;

/**
 * Fetches the pages behind the top results and swaps their teaser for the
 * paragraphs that answer the question.
 *
 * All reads start together and share one deadline, so the turn waits for the
 * slowest page only as long as the budget allows. Results whose page could not
 * be read keep their snippet, keep their place, and are marked unread rather
 * than dropped: a teaser is still better than nothing, as long as the model is
 * told which is which.
 *
 * The ones that were read are ordered by how much of the question they cover,
 * because the engine's own ordering knows nothing about this student's words.
 */
async function readShortlist(results: Source[], query: string): Promise<Source[]> {
  if (results.length === 0) return [];

  const deadline = Date.now() + READ_BUDGET_MS;
  const terms = queryTerms(query);
  const head = results.slice(0, READ_PAGES);
  const tail = results.slice(READ_PAGES);

  const read = await Promise.all(
    head.map(async (source) => {
      const timeoutMs = Math.max(1500, deadline - Date.now());
      const page = await loadPage(source.url, { timeoutMs }).catch(() => null);
      if (!page) return { source, read: false, score: 0 };

      const passages = selectPassages(page.text, query, PASSAGE_CHARS);
      if (passages.length < MIN_PASSAGE) return { source, read: false, score: 0 };

      return {
        source: {
          ...source,
          title: source.title || page.title,
          site: source.site ?? page.site,
          published: page.published || undefined,
          passages,
          read: true,
        },
        read: true,
        score: coverage(`${source.title} ${passages}`, terms),
      };
    }),
  );

  const ranked = [...read].sort(
    (a, b) => Number(b.read) - Number(a.read) || b.score - a.score,
  );
  return [...ranked.map((entry) => entry.source), ...tail];
}

/**
 * Orders results by how much of the question their title and teaser cover.
 *
 * A title match is worth three times a teaser match: an engine that puts the
 * right page second usually says so in the title, and the teaser is often
 * boilerplate. Ties keep the engines' own order, which is where a result's
 * general quality lives.
 */
function rankByRelevance(results: Source[], terms: string[]): Source[] {
  if (terms.length === 0 || results.length < 2) return results;
  return results
    .map((source, index) => ({
      source,
      index,
      score: coverage(source.title, terms) * 3 + coverage(source.snippet, terms),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.source);
}

/**
 * The share of the question's words a text contains, 0 to 1. Both sides go
 * through the same stemmer, so "elections" in a title matches "election" in a
 * question.
 */
function coverage(text: string, terms: string[]): number {
  if (terms.length === 0) return 0;
  return matchedTerms(text, terms) / terms.length;
}

/** How many of the question's words appear in a text. */
function matchedTerms(text: string, terms: string[]): number {
  if (terms.length === 0) return 0;
  const present = new Set(queryTerms(text));
  let hits = 0;
  for (const term of terms) if (present.has(term)) hits++;
  return hits;
}

/**
 * Keeps results that cover at least half the question, which is what separates
 * the article about the election from a page about the year it happened in.
 */
function gate(results: Source[], terms: string[]): Source[] {
  if (terms.length < 3) return results;
  const needed = Math.ceil(terms.length * 0.5);
  return results.filter(
    (source) => matchedTerms(`${source.title} ${source.snippet}`, terms) >= needed,
  );
}

/**
 * DuckDuckGo, through the HTML endpoint first and the lite endpoint second.
 *
 * The two endpoints are challenged independently, so one being refused says
 * nothing about the other, and the lite page is the one that usually survives a
 * datacenter address.
 */
async function duckDuckGo(query: string): Promise<Source[]> {
  const fromHtml = await duckDuckGoHtml(query).catch(() => []);
  if (fromHtml.length > 0) return fromHtml;
  return duckDuckGoLite(query).catch(() => []);
}

/** DuckDuckGo's HTML results, unwrapped from their redirect links. */
async function duckDuckGoHtml(query: string): Promise<Source[]> {
  const response = await fetch(`${DDG_ENDPOINT}?q=${encodeURIComponent(query)}`, {
    headers: {
      "User-Agent": DDG_UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return [];

  const html = await response.text();
  // A 202 or a page carrying this marker is DuckDuckGo's bot challenge.
  if (html.includes("anomaly.js")) return [];

  const out: Source[] = [];
  const anchor = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = anchor.exec(html)) && out.length < MAX_RESULTS) {
    const url = unwrapRedirect(decodeEntities(match[1]).trim());
    const title = stripTags(match[2]).trim();
    if (!url || !title) continue;

    // A link that did not unwrap still points at the engine itself. Showing
    // "duckduckgo.com" as the domain of a result would be a plain lie, so a
    // result that resolves to the engine is dropped rather than mislabelled.
    const host = hostFromUrl(url);
    if (!host || isEngineHost(host)) continue;

    const after = html.slice(match.index + match[0].length);
    const snippetMatch = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(after);
    const snippet = snippetMatch ? stripTags(snippetMatch[1]).trim().slice(0, 320) : "";

    out.push(withDomain({ title: title.slice(0, 160), url, snippet, host }));
  }
  return out;
}

/** The same results from the lite page, whose markup is a bare table. */
async function duckDuckGoLite(query: string): Promise<Source[]> {
  const response = await fetch(`${DDG_LITE_ENDPOINT}?q=${encodeURIComponent(query)}`, {
    headers: {
      "User-Agent": DDG_UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return [];

  const html = await response.text();
  if (html.includes("anomaly.js")) return [];

  const out: Source[] = [];
  const anchor = /<a([^>]*class=['"]result-link['"][^>]*)>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = anchor.exec(html)) && out.length < MAX_RESULTS) {
    const href = /href=["']([^"']+)["']/.exec(match[1])?.[1] ?? "";
    const url = unwrapRedirect(decodeEntities(href).trim());
    const title = stripTags(match[2]).trim();
    if (!url || !title) continue;

    const host = hostFromUrl(url);
    if (!host || isEngineHost(host)) continue;

    const after = html.slice(match.index + match[0].length);
    const snippetMatch = /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/.exec(after);
    const snippet = snippetMatch ? stripTags(snippetMatch[1]).trim().slice(0, 320) : "";

    out.push(withDomain({ title: title.slice(0, 160), url, snippet, host }));
  }
  return out;
}

/**
 * Bing, through its RSS output.
 *
 * RSS is the one result format a search engine publishes on purpose: it is
 * stable, it is XML rather than a page of class names, and it does not carry
 * the tracking redirects the HTML results do. Ten clean items per query.
 */
async function bing(query: string): Promise<Source[]> {
  const params = new URLSearchParams({ q: query, format: "rss", count: "20" });
  const response = await fetch(`${BING_ENDPOINT}?${params}`, {
    headers: {
      "User-Agent": DDG_UA,
      Accept: "application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.5",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return [];

  const xml = await response.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];

  const out: Source[] = [];
  for (const item of items.slice(0, MAX_RESULTS)) {
    const url = decodeEntities(xmlTag(item, "link")).trim();
    const title = decodeEntities(xmlTag(item, "title")).trim();
    if (!url || !title) continue;

    const host = hostFromUrl(url);
    if (!host || isEngineHost(host)) continue;

    const snippet = stripTags(decodeEntities(xmlTag(item, "description")))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 320);

    out.push(withDomain({ title: title.slice(0, 160), url, snippet, host }));
  }
  return out;
}

/** The text of the first `<tag>` in an RSS item, CDATA unwrapped. */
function xmlTag(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(xml);
  if (!match) return "";
  return match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1");
}

/** Hosts that mean a result link failed to unwrap to its real destination. */
function isEngineHost(host: string): boolean {
  return /(^|\.)duckduckgo\.com$/i.test(host);
}

/** The `www.`-stripped host of a URL, or "" when it cannot be parsed. */
function hostFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Wikipedia, in two calls: full-text search, then the intro of what it found.
 *
 * `list=search` reads the whole article, not just the title, which is what
 * makes it survive a question asked in words ("who won the 2024 US presidential
 * election" lands on the article itself). The `generator=search` form used
 * before matched titles, and returned the election in Maine.
 *
 * The two calls are kept separate so the results stay in search order: the
 * extract endpoint returns pages in whatever order it likes, and the first hit
 * is the one that matters.
 */
async function wikipedia(query: string): Promise<Source[]> {
  const search = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "4",
    srprop: "snippet",
    format: "json",
    origin: "*",
  });

  const found = await fetch(`${WIKI_ENDPOINT}?${search}`, {
    headers: { "User-Agent": WIKI_UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!found.ok) return [];

  const data = (await found.json()) as { query?: { search?: { title?: string }[] } };
  const titles = (data.query?.search ?? [])
    .map((hit) => hit.title ?? "")
    .filter(Boolean)
    .slice(0, 4);
  if (titles.length === 0) return [];

  const details = new URLSearchParams({
    action: "query",
    titles: titles.join("|"),
    prop: "extracts|info",
    inprop: "url",
    exintro: "1",
    explaintext: "1",
    exsentences: "3",
    format: "json",
    origin: "*",
  });

  const info = await fetch(`${WIKI_ENDPOINT}?${details}`, {
    headers: { "User-Agent": WIKI_UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!info.ok) return [];

  const pages = (await info.json()) as {
    query?: { pages?: Record<string, { title?: string; fullurl?: string; extract?: string }> };
  };
  const byTitle = new Map(
    Object.values(pages.query?.pages ?? {}).map((page) => [page.title ?? "", page] as const),
  );

  const out: Source[] = [];
  for (const title of titles) {
    const page = byTitle.get(title);
    if (!page?.fullurl) continue;
    out.push(
      withDomain({
        title,
        url: page.fullurl,
        snippet: (page.extract ?? "").replace(/\s+/g, " ").trim().slice(0, 320),
      }),
    );
  }
  return out;
}

/**
 * Drops duplicate results, keeping the first occurrence. Two results count as
 * the same when their URLs match once tracking parameters, `www.`, and trailing
 * slashes are gone, or when one site gives the same title twice at different
 * addresses, which is how a story that was moved or reprinted shows up.
 */
function dedupe(sources: Source[]): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const source of sources) {
    const key = canonicalUrl(source.url);
    const title = `${source.host ?? ""}|${source.title.trim().toLowerCase()}`;
    if (!key || seen.has(key) || (source.title.trim() && seen.has(title))) continue;
    seen.add(key);
    if (source.title.trim()) seen.add(title);
    out.push(source);
  }
  return out;
}

/** A URL reduced to what identifies the page, for spotting duplicates. */
function canonicalUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|source$)/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    const path = url.pathname.replace(/\/+$/, "");
    const query = url.searchParams.toString();
    return `${host}${path}${query ? `?${query}` : ""}`.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function unwrapRedirect(url: string): string {
  try {
    const parsed = new URL(url, "https://duckduckgo.com");
    const target = parsed.searchParams.get("uddg");
    if (target) return decodeURIComponent(target);
    // Protocol-relative links like //duckduckgo.com/l/?uddg=... need the above.
    return parsed.toString();
  } catch {
    return url;
  }
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ""));
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}

/**
 * The part of each source the client needs to draw the panel. The passages are
 * for the model's prompt only: they are the bulk of a result, and the answer
 * travels back in a header.
 */
export function publicSources(results: Source[]): Source[] {
  return results.map((source) => ({ ...source, passages: undefined }));
}

/**
 * Renders results into the block that gets appended to the system prompt.
 *
 * Numbered so the model can cite them, with the site named and the exact URL
 * inline, so a citation names the site and links to the page it came from.
 * A result that was read carries its own passages; one that was not says so in
 * as many words, because a model that cannot tell a page from a teaser will
 * write a confident answer out of a one-line summary.
 */
export function formatSources(results: Source[]): string {
  if (results.length === 0) return "";

  const blocks = results.map((r, i) => {
    const meta = [
      r.site && r.site !== r.host ? r.site : "",
      r.host ? r.host : "",
      r.published ? `published ${r.published}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const body = r.passages
      ? r.passages
      : `${r.snippet || "No text could be read."}\n(search snippet only: the page itself could not be fetched)`;
    return `[${i + 1}] ${r.title}\n${meta}\n${r.url}\n${body}`;
  });

  return [
    "Web results for this question. Most carry passages read from the page itself; any that say \"search snippet only\" could not be fetched.",
    "Use them for facts, and cite as you go: put the result's number in brackets right after the sentence it supports, like [2]. The app turns that into a link to the source. Never cite a number that is not in this list.",
    "Prefer the passages: they are the page's own words, so they can be quoted directly. Do not add anything they do not say.",
    "If two results disagree, say so and give both. If none of them answers the question, say what is missing instead of filling the gap from memory.",
    "",
    ...blocks,
  ].join("\n\n");
}
