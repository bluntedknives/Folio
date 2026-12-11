/**
 * Choosing the part of a page worth showing the model.
 *
 * The first few thousand characters of a page are usually navigation, a cookie
 * banner, and a lede. Scoring paragraphs against the words of the question puts
 * the sentences that actually answer it in front of the model for the same
 * token cost, and leaves the rest of the page out.
 *
 * The matching is deliberately simple and offline: normalise, drop stopwords,
 * stem the endings that matter, then weight paragraphs by how many rare
 * question words they contain. A real ranker would need a model; this needs to
 * be right about "which paragraph mentions the thing being asked about".
 */

const STOPWORDS = new Set(
  (
    "a an the of to in on for and or but is are was were be been being it its this that these those " +
    "with without from by as at into about over under than then so such not no nor do does did doing " +
    "have has had having i you he she we they me him her them my your his their our " +
    "what which who whom whose when where why how can could should would may might must will shall " +
    "there here also more most some any all one two each other into out up down off again further " +
    "according according-to"
  ).split(" "),
);

const MAX_TERMS = 20;
/** A paragraph shorter than this is a label, a byline or a menu item. */
const MIN_BLOCK = 45;
/** Blocks longer than this are split at sentence boundaries before scoring. */
const MAX_BLOCK = 1200;

/** Lowercase, unaccented, punctuation-free words. */
function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/**
 * Cuts the endings that turn one word into another, so "elected" matches
 * "election" and "cities" matches "city". Applied to both sides of every
 * comparison, so an over-eager cut costs nothing as long as it is consistent.
 */
function stem(word: string): string {
  if (/ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(sses|shes|ches|xes)$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  if (/ing$/.test(word) && word.length > 5) return word.slice(0, -3);
  if (/ed$/.test(word) && word.length > 4) return word.slice(0, -2);
  return word;
}

/** The question's own words, stemmed and de-duplicated, rarest-looking first. */
export function queryTerms(query: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words(query)) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    const root = stem(word);
    if (seen.has(root)) continue;
    seen.add(root);
    out.push(root);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

/**
 * Markup, JSON and tables survive extraction as runs of punctuation, and a
 * passage of infobox data scores well against a question about the subject it
 * describes. None of it is worth the tokens, so it is dropped.
 */
function looksLikeProse(block: string): boolean {
  if (/\{["\s]|"\s*:|[[\]]{2}|\{\{|\}\}/.test(block)) return false;
  if ((block.match(/\|/g) ?? []).length >= 2) return false;
  const letters = block.replace(/[^A-Za-z]/g, "").length;
  if (letters < block.length * 0.6) return false;
  return block.split(/\s+/).length >= 6;
}

/**
 * Splits a page into paragraphs, breaking very long ones at sentence ends so a
 * single wall of text cannot win on length alone.
 */
function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    if (trimmed.length <= MAX_BLOCK) {
      blocks.push(trimmed);
      continue;
    }
    let buffer = "";
    for (const sentence of trimmed.match(/[^.!?]+[.!?]*\s*/g) ?? [trimmed]) {
      if (buffer && buffer.length + sentence.length > MAX_BLOCK) {
        blocks.push(buffer.trim());
        buffer = "";
      }
      buffer += `${sentence} `;
    }
    if (buffer.trim()) blocks.push(buffer.trim());
  }
  return blocks;
}

/**
 * The best paragraphs of `text` for `query`, in page order, up to `budget`
 * characters. Returns the whole text when it already fits, and the opening
 * paragraphs when nothing matches, so the caller always gets something usable.
 */
export function selectPassages(text: string, query: string, budget = 1600): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (trimmed.length <= budget) return trimmed;

  const terms = queryTerms(query);
  const allBlocks = splitBlocks(trimmed);
  const prose = allBlocks.filter(looksLikeProse);
  // Keep the unfiltered blocks when the filter was wrong about the page, so a
  // terse but real page still produces an answer.
  const blocks = prose.length >= 2 ? prose : allBlocks;
  if (blocks.length === 0) return trimmed.slice(0, budget);

  const tokenised = blocks.map((block) => words(block).map(stem));

  // How many paragraphs each question word appears in. A word in one paragraph
  // says much more about the answer than a word in every paragraph.
  const spread = new Map<string, number>();
  for (const tokens of tokenised) {
    for (const term of new Set(tokens)) {
      if (terms.includes(term)) spread.set(term, (spread.get(term) ?? 0) + 1);
    }
  }

  const scored = blocks.map((block, index) => {
    const tokens = tokenised[index];
    let score = 0;
    for (const term of terms) {
      let hits = 0;
      for (const token of tokens) if (token === term) hits++;
      if (hits === 0) continue;
      const rarity = Math.log(1 + blocks.length / (1 + (spread.get(term) ?? 1)));
      score += Math.min(hits, 5) * (0.5 + rarity);
    }
    if (score === 0) return { block, index, score: 0 };
    // The opening paragraphs of a page are the ones written to answer the
    // question; a match there is worth more than the same match in a footer.
    const position = 1 + 0.35 / (1 + index);
    const length = block.length < MIN_BLOCK ? 0.5 : 1;
    // Density, so a caption and a paragraph that mention the same words are
    // not equal: the paragraph is the one that says something about them.
    const density = 1 / (1 + Math.log(1 + block.length / 400));
    return { block, index, score: score * position * length * density };
  });

  const ranked = scored.filter((b) => b.score > 0).sort((a, b) => b.score - a.score);
  const picked: { block: string; index: number }[] = [];
  let used = 0;
  for (const candidate of ranked) {
    if (used + candidate.block.length > budget) continue;
    picked.push(candidate);
    used += candidate.block.length;
    if (used >= budget * 0.9) break;
  }

  if (picked.length === 0) {
    // Nothing matched, so fall back to the opening of the page.
    let head = "";
    for (const block of blocks) {
      if (head.length + block.length > budget) break;
      head += `${head ? "\n\n" : ""}${block}`;
    }
    return head || trimmed.slice(0, budget);
  }

  picked.sort((a, b) => a.index - b.index);
  return picked.map((p) => p.block).join("\n…\n");
}
