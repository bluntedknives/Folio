import type { ImageHit } from "./types";
import { queryTerms } from "./passages";

/**
 * Images for a question, run on the server next to web search.
 *
 * Both sources are openly licensed and say who made the picture: Wikimedia
 * Commons, which is where encyclopedic images of places, people, plants and
 * diagrams live, and Openverse, which indexes CC-licensed photographs from
 * Flickr and similar sites. Neither needs a key, and neither sends the
 * student's question to an ad network.
 *
 * Credit travels with every hit, because a picture shown without its author
 * and licence is a picture the student cannot use in their own work.
 */

const COMMONS_ENDPOINT = "https://commons.wikimedia.org/w/api.php";
const OPENVERSE_ENDPOINT = "https://api.openverse.org/v1/images/";
const UA = "Folio/0.1 (homework helper; +https://github.com/bluntedknives/Folio)";
const TIMEOUT_MS = 6000;
const MAX_IMAGES = 6;

/**
 * A hit as found, with the original size the shape filter needs. The size is
 * dropped before the image reaches the client, which has no use for it and
 * would be carrying it in a response header.
 */
export interface FoundImage extends ImageHit {
  width: number;
  height: number;
}
/** The grid shows six; four look better on a phone, so both are tried. */
const PER_SOURCE = 6;

/**
 * True when the question is one a picture answers: something to look at, or a
 * concrete thing the open web has photographs of. A question about an idea
 * gets text only.
 */
export function wantsImages(query: string): boolean {
  const text = query.trim();
  if (!text) return false;
  return /\b(show me|picture|photo|image|images|diagram|drawing|illustration|map of|flag of|what does .{1,40} look like|screenshot|symbol of|anatomy of|structure of)\b/i.test(
    text,
  );
}

/**
 * Tells the model what is being shown beside its answer.
 *
 * It cannot see the pictures, so the titles are all it gets, and the prompt
 * says as much: a model told it has images will happily describe them, and a
 * description of a diagram it never saw is a wrong answer with a picture next
 * to it.
 */
export function formatImages(images: FoundImage[]): string {
  if (images.length === 0) return "";
  const titles = images.map((image) => `"${image.title}"`).join(", ");
  const plural = images.length > 1 ? "images" : "image";
  return `The app shows ${images.length} openly licensed ${plural} under your answer: ${titles}. You may point to one by name ("the diagram below"), but do not describe what it shows, because you cannot see it.`;
}

/** The form that goes over the wire: the size the client cannot use is gone. */
export function publicImages(images: FoundImage[]): ImageHit[] {
  return images.map((image) => ({
    title: image.title,
    thumb: image.thumb,
    url: image.url,
    page: image.page,
    credit: image.credit,
    license: image.license,
    site: image.site,
  }));
}

export async function searchImages(query: string): Promise<FoundImage[]> {
  const subject = pictureQuery(query);
  if (!subject) return [];

  const [lead, commons, openverse] = await Promise.all([
    wikipediaImages(subject).catch(() => []),
    commonsImages(subject).catch(() => []),
    openverseImages(subject).catch(() => []),
  ]);

  // The article's own picture leads: for "who won the 2024 election" that is
  // the winner's portrait, where a file search returns election maps.
  const seen = new Set<string>();
  const out: FoundImage[] = [];
  for (const hit of [...lead, ...commons, ...openverse]) {
    const key = hit.url.replace(/\?.*$/, "").toLowerCase();
    // A repeated uploader with a repeated title is the same series: five ward
    // maps of one city are one picture to a student, not five.
    const family = `${hit.credit.toLowerCase()}|${hit.title.toLowerCase().split(/\s+/).slice(0, 3).join(" ")}`;
    if (!key || seen.has(key) || seen.has(family) || unshaped(hit)) continue;
    seen.add(key);
    seen.add(family);
    out.push(hit);
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

/**
 * The picture at the top of the matching Wikipedia articles.
 *
 * This is the closest thing to an authoritative image for a thing: the article
 * on Tokyo leads with Tokyo, and the article on an election leads with the
 * winner. The filename comes from the first call and the credit from a second
 * one on Commons, because an image shown without its author and licence is one
 * the student cannot reuse.
 */
async function wikipediaImages(query: string): Promise<FoundImage[]> {
  const search = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "3",
    prop: "pageimages|info",
    piprop: "thumbnail|name",
    pithumbsize: "640",
    inprop: "url",
  });

  const found = await fetch(`https://en.wikipedia.org/w/api.php?${search}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!found.ok) return [];

  const data = (await found.json()) as {
    query?: {
      pages?: Record<
        string,
        { title?: string; fullurl?: string; pageimage?: string; thumbnail?: { source?: string } }
      >;
    };
  };

  const pages = Object.values(data.query?.pages ?? {}).filter(
    (page) => page.thumbnail?.source && page.pageimage && page.fullurl,
  );
  if (pages.length === 0) return [];

  const files = pages.map((page) => `File:${page.pageimage}`);
  const credits = new URLSearchParams({
    action: "query",
    format: "json",
    titles: files.join("|"),
    prop: "imageinfo",
    iiprop: "extmetadata",
  });

  const meta = await fetch(`https://commons.wikimedia.org/w/api.php?${credits}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);

  const byFile = new Map<string, { credit: string; license: string }>();
  const metaPages = (meta as { query?: { pages?: Record<string, unknown> } } | null)?.query?.pages;
  for (const page of Object.values(metaPages ?? {})) {
    const entry = page as {
      title?: string;
      imageinfo?: { extmetadata?: Record<string, { value?: unknown }> }[];
    };
    const fields = entry.imageinfo?.[0]?.extmetadata ?? {};
    const name = (entry.title ?? "").replace(/^File:/i, "").replace(/_/g, " ").toLowerCase();
    byFile.set(name, {
      credit: stripTags(text(fields.Artist) || "Wikimedia Commons").slice(0, 80),
      license: stripTags(text(fields.LicenseShortName) || "See file page").slice(0, 40),
    });
  }

  const out: FoundImage[] = [];
  for (const page of pages) {
    const thumb = page.thumbnail?.source ?? "";
    if (!thumb) continue;
    const name = (page.pageimage ?? "").replace(/_/g, " ").toLowerCase();
    const credit = byFile.get(name);
    out.push({
      title: page.title ?? "",
      thumb,
      url: thumb,
      page: page.fullurl ?? thumb,
      width: 640,
      height: 0,
      credit: credit?.credit ?? "Wikipedia",
      license: credit?.license ?? "See article",
      site: "Wikipedia",
    });
  }
  return out;
}

/**
 * True for pictures that will not survive being drawn in a 4:3 tile: too small
 * to see, or so tall or wide that the crop keeps a strip of nothing.
 */
function unshaped(hit: FoundImage): boolean {
  if (hit.width && hit.width < 400) return true;
  if (hit.width && hit.height) {
    const ratio = hit.width / hit.height;
    if (ratio < 0.55 || ratio > 3.2) return true;
  }
  return false;
}

/**
 * The question reduced to the thing to look at.
 *
 * Both image APIs match on filenames and captions, so "show me a diagram of
 * the water cycle" has to become "diagram of the water cycle" before either of
 * them returns a diagram rather than a page that mentions one. The words that
 * survive are the ones a caption would use.
 */
function pictureQuery(query: string): string {
  const text = query
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\?+$/, "")
    .replace(/^(please\s+)?(show|give|find|get|send)\s+me\s+(a|an|the|some)?\s*/i, "")
    .replace(/^(can|could|would)\s+you\s+(show|find|get)\s+(me\s+)?(a|an|the)?\s*/i, "")
    .replace(
      /^(a|an|the)?\s*(diagram|picture|photo|image|map|drawing|illustration|chart|screenshot)s?\s+(of|showing|for|that shows)\s+/i,
      "",
    )
    .replace(/^(who|what|when|where|why|how)\s+(is|are|was|were|do|does|did)\s+/i, "")
    .replace(/^(is|are|was|were|do|does|did)\s+/i, "")
    .replace(/^(the|a|an)\s+/i, "")
    .trim();
  return (text.length >= 3 ? text : query.trim()).slice(0, 120);
}

/**
 * Wikimedia Commons, searched as files rather than as pages.
 *
 * `gsrnamespace=6` restricts the search to the File namespace, which is what
 * turns a search for "Tokyo" into photographs of Tokyo instead of articles
 * that mention it. The thumbnail is requested at a width the grid can use, so
 * the browser is not asked to download a 40-megapixel original to draw a tile.
 */
async function commonsImages(query: string): Promise<FoundImage[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    // `drawing` covers SVG, and a diagram is almost always an SVG. The
    // thumbnail of one is a PNG, so the grid can draw it like any other.
    gsrsearch: `filetype:bitmap|drawing ${query}`,
    gsrnamespace: "6",
    gsrlimit: String(PER_SOURCE),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    iiurlwidth: "640",
  });

  const response = await fetch(`${COMMONS_ENDPOINT}?${params}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return [];

  const data = (await response.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          index?: number;
          imageinfo?: {
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            width?: number;
            height?: number;
            extmetadata?: Record<string, { value?: unknown }>;
          }[];
        }
      >;
    };
  };

  const pages = Object.values(data.query?.pages ?? {})
    // The API returns pages in whatever order the map iterates; `index` is the
    // search rank, and the first hit is the one that matches the question.
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const out: FoundImage[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.thumburl || !info.descriptionurl) continue;
    if (!(info.width && info.height)) continue;

    const meta = info.extmetadata ?? {};
    const title = clean(page.title ?? "").replace(/^File:/i, "").replace(/\.[a-z]+$/i, "");

    out.push({
      title: title.slice(0, 120),
      thumb: info.thumburl,
      url: info.url ?? info.thumburl,
      page: info.descriptionurl,
      width: info.width,
      height: info.height,
      credit: stripTags(text(meta.Artist) || text(meta.Credit) || "Wikimedia Commons").slice(0, 80),
      license: stripTags(text(meta.LicenseShortName) || "See file page").slice(0, 40),
      site: "Wikimedia Commons",
    });
  }
  return relevant(out, query);
}

/** Openverse, which indexes openly licensed photographs from many sites. */
async function openverseImages(query: string): Promise<FoundImage[]> {
  const params = new URLSearchParams({
    q: query,
    page_size: String(PER_SOURCE),
    license_type: "all-cc",
    mature: "false",
  });

  const response = await fetch(`${OPENVERSE_ENDPOINT}?${params}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return [];

  const data = (await response.json()) as {
    results?: {
      title?: string;
      url?: string;
      thumbnail?: string;
      foreign_landing_url?: string;
      creator?: string;
      license?: string;
      license_version?: string;
      provider?: string;
      width?: number;
      height?: number;
    }[];
  };

  const out: FoundImage[] = [];
  for (const item of data.results ?? []) {
    const image = item.thumbnail || item.url;
    if (!image) continue;
    // Commons is already searched directly, and Openverse's copy of it carries
    // less credit than the file page does.
    if ((item.provider ?? "").toLowerCase() === "wikimedia") continue;
    out.push({
      title: (item.title ?? "Untitled").slice(0, 120),
      thumb: image,
      url: item.url ?? image,
      page: item.foreign_landing_url ?? item.url ?? image,
      width: item.width ?? 0,
      height: item.height ?? 0,
      credit: (item.creator ?? "Unknown").slice(0, 80),
      license: `CC ${(item.license ?? "").toUpperCase()} ${item.license_version ?? ""}`.trim(),
      site: item.provider ?? "Openverse",
    });
  }
  return relevant(out, query);
}

/**
 * Drops images that share no word with the question. A file called
 * "Tokyo Skyline 2021.jpg" answers a question about Tokyo; one called
 * "DSC_0042.jpg" is a coin flip, and a wrong picture under an answer is worse
 * than no picture.
 */
function relevant(hits: FoundImage[], query: string): FoundImage[] {
  const terms = queryTerms(query);
  if (terms.length < 2) return hits;
  const wanted = Math.max(1, Math.ceil(terms.length * 0.34));
  return hits.filter((hit) => {
    const present = new Set(queryTerms(hit.title));
    let hits = 0;
    for (const term of terms) if (present.has(term)) hits++;
    return hits >= wanted;
  });
}

/** Reads an extmetadata field, which may be a string or `{ value }`. */
function text(field: { value?: unknown } | undefined): string {
  const value = field?.value;
  return typeof value === "string" ? value : "";
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clean(text: string): string {
  return text.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}
