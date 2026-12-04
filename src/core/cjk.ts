/**
 * Shared CJK (Chinese / Japanese / Korean) detection and handling primitives.
 *
 * Replaces the inline copy in `src/core/search/expansion.ts:58` and provides
 * a single source of truth for every downstream caller: slug grammar, chunker
 * word-counting, chunker delimiters, PGLite keyword fallback.
 *
 * Scope: BMP-only Unicode ranges that cover ~99% of real CJK content:
 *   - Han (CJK Unified Ideographs): U+4E00–U+9FFF
 *   - Hiragana: U+3040–U+309F
 *   - Katakana: U+30A0–U+30FF
 *   - Hangul Syllables: U+AC00–U+D7AF
 *
 * Out of scope (v0.32.7): Han extensions A/B/C, halfwidth katakana,
 * compatibility ideographs, compatibility Jamo, iteration marks (々/〇).
 * Filed as v0.33+ follow-up.
 */

export const CJK_SLUG_CHARS = '一-鿿぀-ゟ゠-ヿ가-힯';

export const CJK_RANGES_REGEX = new RegExp(`[${CJK_SLUG_CHARS}]`);

/**
 * Slug "word" character class (#3417): every script's letters, not just
 * Latin + CJK. Unicode property escapes — REQUIRES the `u` flag on any
 * regex composed from this string (without `u`, `\p{Ll}` silently matches
 * the literal chars `p`, `L`, `l`, `{`, `}`).
 *
 *   \p{Ll} lowercase letters (a-z, Cyrillic/Greek lowercase, đ, …)
 *   \p{Lm} modifier letters
 *   \p{Lo} caseless-script letters (Hebrew, Arabic, Thai, CJK, Devanagari, …)
 *   \p{M}  combining marks that survive the Latin accent-strip pass
 *          (Hebrew niqqud, Arabic harakat, Thai/Devanagari vowel signs)
 *   \p{N}  numbers (0-9, Arabic-Indic digits, …)
 *
 * Uppercase (\p{Lu}/\p{Lt}) is deliberately excluded: slugifySegment()
 * lowercases before filtering, so validators stay lowercase-canonical.
 *
 * Distinct from CJK_SLUG_CHARS above, which also drives the
 * countCJKAwareWords density heuristic — do NOT merge the two, or slug
 * grammar changes silently change chunking behavior.
 */
export const SLUG_WORD_CHARS = '\\p{Ll}\\p{Lm}\\p{Lo}\\p{M}\\p{N}';

/**
 * SLUG_WORD_CHARS plus uppercase and titlecase letters, for validators of
 * user input that keeps its case (upload filenames, `book-mirror --slug`).
 * Compose with the `u` flag.
 */
export const CASED_WORD_CHARS = `${SLUG_WORD_CHARS}\\p{Lu}\\p{Lt}`;

/**
 * Unicode variation selectors (emoji VS1–VS16 U+FE00–FE0F, ideographic IVS
 * U+E0100–E01EF): Mn-category invisibles that survive the \p{M} keep above.
 * Both slug grammars — `sync.ts:slugifySegment` and its #4855 twin
 * `link-extraction.ts:normalizeBasename` — strip them so an emoji folder name
 * written with VS16 lands on the clean slug and its `[[wikilink]]` resolves.
 */
export const SLUG_VARIATION_SELECTORS_RE = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;

/**
 * Combining-mark strip for slug grammars (ADR-0001).
 *
 * Strips every U+0300-U+036F combining mark so Latin accents fold to their
 * base letter, with ONE exception: U+0306 (breve) and U+0308 (diaeresis)
 * survive on a Cyrillic base, because there they are not accents but halves
 * of the letters й (и+U+0306) and ё (е+U+0308). A Cyrillic acute (U+0301,
 * the dictionary stress mark) still folds, so a stressed and a bare spelling
 * of one word keep landing on one slug.
 *
 * "On a Cyrillic base" means the nearest non-mark character before the mark,
 * not the character immediately before it: in и + U+0301 + U+0306 the breve
 * still belongs to и, so it survives and the result recomposes to й.
 *
 * Use it through foldSlugText below, which recomposes afterwards.
 */
export const SLUG_MARK_STRIP_RE =
  /(?<!\p{Script=Cyrillic}[\u0300-\u036F]*)[\u0300-\u036F]|(?<=\p{Script=Cyrillic}[\u0300-\u036F]*)[\u0300-\u0305\u0307\u0309-\u036F]/gu;

/**
 * Hebrew niqqud (vowel points) + cantillation, U+0591-U+05C7 (#3700). They are
 * optional diacritics — the same word appears pointed and bare across
 * filenames — so they fold like Latin accents. \p{M} stays in SLUG_WORD_CHARS,
 * so Devanagari matras, Thai vowels and Arabic harakat are unaffected.
 */
const SLUG_HEBREW_POINTS_RE = /[\u0591-\u05C7]/g;

/**
 * The letter fold every slug grammar shares: which letters survive, and in
 * which form. NFD, strip combining marks (SLUG_MARK_STRIP_RE) and Hebrew
 * points, recompose to NFC (Hangul syllables and й/ё come back as single code
 * points; NFD macOS filenames match NFC ones), drop variation selectors,
 * lowercase.
 *
 * Callers: sync.ts:slugifySegment, enrichment-service.ts:slugifyEntity, slugifyText,
 * entities/resolve.ts:slugify, link-extraction.ts:normalizeBasename. For one
 * input they keep the same letters. What each grammar then does with
 * NON-letters is its own contract and differs on purpose: slugifySegment
 * keeps `.` and `_` (file paths like notes/v1.0.0), slugifyEntity and slugify
 * turn every non-letter run into `-` (entity slugs must pass PAGE_SLUG_SEG),
 * normalizeBasename drops them. resolve.slugify and normalizeBasename also
 * fold stroke letters (latin-fold.ts, #4855); the page-minting grammars keep
 * them.
 */
export function foldSlugText(s: string): string {
  return s
    .normalize('NFD')
    .replace(SLUG_MARK_STRIP_RE, '')
    .replace(SLUG_HEBREW_POINTS_RE, '')
    .normalize('NFC')
    .replace(SLUG_VARIATION_SELECTORS_RE, '')
    .toLowerCase();
}

/**
 * Version of the slug grammar (foldSlugText + the grammars built on it). Bump
 * whenever an existing file could slug differently. Stamped into the import
 * checkpoint: a checkpoint from another grammar is discarded, because resuming
 * it would skip files whose pages must re-key. 2 = ADR-0001 (й/ё kept).
 */
export const SLUG_GRAMMAR_VERSION = 2;

/** A run of characters outside SLUG_WORD_CHARS: the hyphenating grammars' separator. */
export const SLUG_NON_WORD_RUN_RE = new RegExp(`[^${SLUG_WORD_CHARS}]+`, 'gu');

/**
 * One hyphenated slug segment minted from free text (a contact name, an email
 * subject, a question): the shared letter fold, every non-letter run → one
 * hyphen, trimmed. Letters of every script survive, so a Cyrillic-only name
 * no longer mints an empty slug (#12). `maxCodePoints` caps by code point, so
 * the cut never splits a surrogate pair. The result passes PAGE_SLUG_SEG and
 * is a fixed point of sync.ts:slugifySegment, so a file written at
 * `<result>.md` syncs back to the same slug.
 */
export function slugifyText(s: string, maxCodePoints: number): string {
  const slug = foldSlugText(s).replace(SLUG_NON_WORD_RUN_RE, '-').replace(/^-+|-+$/g, '');
  return Array.from(slug).slice(0, maxCodePoints).join('').replace(/-+$/, '');
}

/**
 * Page-slug segment grammar (no anchors): word-char lead, then word-char or
 * hyphen continuation. Shared by SlugRegistry (DIR_NAME_SLUG_RE), the link
 * validator's normalizeToSlug for non-.md hrefs, the subagent wikilink SLUG_RE
 * and the dream-cycle SUMMARY_SLUG_RE, so they accept one grammar (#738, #11).
 * Sites that name an existing page (validatePageSlug, entityLink, .md hrefs)
 * use STORED_PAGE_SLUG_SEG below. Compose with the `u` flag — see
 * SLUG_WORD_CHARS.
 */
export const PAGE_SLUG_SEG = `[${SLUG_WORD_CHARS}][${SLUG_WORD_CHARS}\\-]*`;

/**
 * Segment of any slug a stored page may have (#4665): PAGE_SLUG_SEG widened
 * with `.` and `_`, which the sync slugifier keeps (`notes/v1.0.0`,
 * `people/my_file_name`, Hugo's `_index`). `_` may lead a segment; `.` may
 * not, so `..` traversal stays impossible. validatePageSlug's op-boundary
 * grammar; use it only where the value names an existing page — sites that
 * mint slugs keep PAGE_SLUG_SEG. Compose with the `u` flag.
 */
export const STORED_PAGE_SLUG_SEG = `[${SLUG_WORD_CHARS}_][${SLUG_WORD_CHARS}._\\-]*`;

/** A minted `dir/name` slug (>= 2 PAGE_SLUG_SEG segments), e.g. SlugRegistry's. */
export const DIR_NAME_SLUG_RE = new RegExp(`^${PAGE_SLUG_SEG}(\\/${PAGE_SLUG_SEG})+$`, 'u');

/** A `dir/name` slug of an existing page (>= 2 STORED_PAGE_SLUG_SEG segments). */
export const STORED_DIR_NAME_SLUG_RE = new RegExp(`^${STORED_PAGE_SLUG_SEG}(\\/${STORED_PAGE_SLUG_SEG})+$`, 'u');

/**
 * Shape of a value that may already be a stored slug: SLUG_WORD_CHARS (every
 * script, ADR-0001) plus `/`, `_`, `-`, and the `.` sync keeps in path slugs
 * (`notes/v1.0.0`, `people/а.с.-example`). Every exact-slug step tests it
 * before any fuzzy match, so it must accept every slug a grammar mints. It only
 * gates an exact lookup: accepting too much costs a miss, never a wrong page.
 */
export const SLUG_PATH_SHAPE_RE = new RegExp(`^[${SLUG_WORD_CHARS}/._-]+$`, 'u');

export const CJK_SENTENCE_DELIMITERS = ['。', '！', '？']; // 。！？
export const CJK_CLAUSE_DELIMITERS = ['；', '：', '，', '、']; // ；：，、

/**
 * Density threshold for switching word-count strategy. Below this CJK char
 * density, a doc is treated as Latin-mostly and stays whitespace-tokenized
 * (so a 5000-word English doc with one Japanese term doesn't get char-counted
 * and over-split). At or above, it's CJK-mostly.
 */
export const CJK_DENSITY_THRESHOLD = 0.30;

export function hasCJK(s: string): boolean {
  return CJK_RANGES_REGEX.test(s);
}

/**
 * CJK-aware "word" count. CJK languages aren't whitespace-tokenized, so a
 * paragraph of Chinese collapses to 1 word under /\S+/g and downstream chunkers
 * never split it (the 8192-token OpenAI embedding limit then rejects the chunk).
 *
 * Heuristic (per codex outside-voice C13): switch on CJK character density,
 * not mere presence. Below CJK_DENSITY_THRESHOLD the doc is Latin-dominant
 * and whitespace tokens are the right unit; at or above it's CJK-dominant
 * and char count is the right unit.
 */
export function countCJKAwareWords(s: string): number {
  if (s.length === 0) return 0;
  return wordCountOf(wordStats(s));
}

/**
 * The ONE density test behind countCJKAwareWords: true when CJK chars make
 * up at least CJK_DENSITY_THRESHOLD of the non-whitespace chars. Callers
 * that need to branch on "would countCJKAwareWords count chars here?" (the
 * chunker's overlap extractor) route through this so the two cannot drift.
 */
export function isCJKDominant(s: string): boolean {
  return statsAreCJKDominant(wordStats(s));
}

/**
 * Everything countCJKAwareWords needs, gathered in one pass over UTF-16
 * code units: non-whitespace units, BMP CJK units (the CJK_SLUG_CHARS
 * ranges), and `/\S+/g` runs. The first/last flags let two adjacent
 * strings' stats combine in O(1) (concatWordStats), so a caller that grows
 * a string piece by piece never recounts it.
 */
export interface WordStats {
  length: number;
  nonWhitespace: number;
  cjk: number;
  runs: number;
  startsNonWhitespace: boolean;
  endsNonWhitespace: boolean;
}

const CJK_UNIT_RANGES: ReadonlyArray<readonly [number, number]> = Array.from(
  CJK_SLUG_CHARS.matchAll(/(.)-(.)/g),
  m => [m[1]!.charCodeAt(0), m[2]!.charCodeAt(0)] as const,
);

const CJK_UNIT_MIN = Math.min(...CJK_UNIT_RANGES.map(([lo]) => lo));

function isCJKUnit(c: number): boolean {
  if (c < CJK_UNIT_MIN) return false;
  for (const [lo, hi] of CJK_UNIT_RANGES) if (c >= lo && c <= hi) return true;
  return false;
}

/** Exactly the code units JavaScript's `\s` matches. */
function isWhitespaceUnit(c: number): boolean {
  if (c <= 0x20) return c === 0x20 || (c >= 0x09 && c <= 0x0d);
  if (c < 0xa0) return false;
  return c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a)
    || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f
    || c === 0x3000 || c === 0xfeff;
}

export function wordStats(s: string): WordStats {
  let nonWhitespace = 0;
  let cjk = 0;
  let runs = 0;
  let prevNonWhitespace = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (isWhitespaceUnit(c)) {
      prevNonWhitespace = false;
      continue;
    }
    nonWhitespace++;
    if (isCJKUnit(c)) cjk++;
    if (!prevNonWhitespace) runs++;
    prevNonWhitespace = true;
  }
  return {
    length: s.length,
    nonWhitespace,
    cjk,
    runs,
    startsNonWhitespace: s.length > 0 && !isWhitespaceUnit(s.charCodeAt(0)),
    endsNonWhitespace: prevNonWhitespace,
  };
}

/** Stats of `a + b` from the stats of `a` and `b`. */
export function concatWordStats(a: WordStats, b: WordStats): WordStats {
  return {
    length: a.length + b.length,
    nonWhitespace: a.nonWhitespace + b.nonWhitespace,
    cjk: a.cjk + b.cjk,
    runs: a.runs + b.runs - (a.endsNonWhitespace && b.startsNonWhitespace ? 1 : 0),
    startsNonWhitespace: a.length === 0 ? b.startsNonWhitespace : a.startsNonWhitespace,
    endsNonWhitespace: b.length === 0 ? a.endsNonWhitespace : b.endsNonWhitespace,
  };
}

export function statsAreCJKDominant(st: WordStats): boolean {
  if (st.nonWhitespace === 0) return false;
  return st.cjk / st.nonWhitespace >= CJK_DENSITY_THRESHOLD;
}

/** countCJKAwareWords of the string the stats describe. */
export function wordCountOf(st: WordStats): number {
  return statsAreCJKDominant(st) ? st.nonWhitespace : st.runs;
}

/**
 * LIKE-pattern escape for PGLite/Postgres `ILIKE ... ESCAPE '\'`.
 * Must escape backslash FIRST so the introduced backslashes aren't double-escaped.
 */
export function escapeLikePattern(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

/**
 * Splits a CJK query into distinct, non-empty whitespace-delimited terms.
 *
 * In Korean and Japanese, word order is flexible and particles attach to nouns,
 * so the same fact or search intent frequently appears in varying token sequences
 * (e.g. "김대리 미팅" vs "미팅 김대리"). Splitting into individual terms allows
 * multi-term conjunction (AND matching) across chunk text regardless of word order.
 *
 * Returns deduplicated terms preserving the original order of appearance.
 */
export function splitCJKQueryTerms(query: string): string[] {
  const terms = query.split(/\s+/).filter(t => t.length > 0);
  return Array.from(new Set(terms));
}


/**
 * Korean postpositions (조사), longest first so `endsWith` takes the longest
 * particle ("에서" before "에"/"서", "으로" before "로").
 */
const KO_PARTICLES: readonly string[] = [
  '에서는', '에게서', '으로는', '으로서',
  '에서', '에게', '한테', '까지', '부터', '보다', '처럼', '마다',
  '조차', '라도', '이나', '으로', '로서',
  '은', '는', '이', '가', '을', '를', '에', '의', '로', '와', '과', '도', '만',
];

/** One-syllable stems ("회의" → "회") match almost everything, so a stem keeps 2+ characters. */
const KO_MIN_STEM_LENGTH = 2;

/**
 * The noun stem of a Korean term with a trailing particle ("혈당에서" →
 * "혈당"), or the term unchanged. Korean attaches particles to the noun, so
 * the substring match would otherwise miss a page that says "혈당 수치". The
 * stem is a substring of the inflected form, so matching the stem alone
 * covers both spellings. Stripping is lexical (고양이 → 고양), which only
 * widens a fallback match.
 */
export function stripKoreanParticle(term: string): string {
  for (const p of KO_PARTICLES) {
    if (term.length - p.length >= KO_MIN_STEM_LENGTH && term.endsWith(p)) return term.slice(0, -p.length);
    if (term.endsWith(p)) return term;
  }
  return term;
}

/**
 * #10417: what a CJK keyword query requires, as OR-ed alternatives of AND-ed
 * substrings, with the operators and precedence the non-CJK branch's
 * websearch_to_tsquery honors (`a OR b c` is `a | (b & c)`). A double-quoted
 * phrase is one exact substring (particles kept; an unclosed quote runs to the
 * end of the query), `OR` in any case between two items starts the next
 * alternative, a dangling `OR` is dropped, and every other whitespace-split
 * word is one more required substring with its Korean particle stripped.
 * Quote characters never reach a pattern. The count, the keyword pages and the
 * chunk search all read this, so a count never disagrees with the rows.
 */
export function cjkMatchGroups(query: string): string[][] {
  const seen = new Set<string>();
  return cjkMatchAlternatives(query).map(alt => alt.terms).filter(terms => {
    const key = JSON.stringify([...terms].sort());
    return !seen.has(key) && !!seen.add(key);
  });
}

/**
 * cjkMatchGroups with the quoted phrases of each alternative (GST-4037): the any-term fallback relaxes only an
 * alternative's unquoted words, so a chunk it returns always holds every quoted phrase of the alternative it matched.
 * Alternatives with the same words but different quotes relax differently, so both are kept.
 */
export function cjkMatchAlternatives(query: string): Array<{ terms: string[]; phrases: string[] }> {
  const items: Array<{ term: string; quoted: boolean } | 'OR'> = [];
  for (const [, quoted, word] of query.matchAll(/"([^"]*)(?:"|$)|([^\s"]+)/g)) {
    if (quoted !== undefined) { const phrase = quoted.trim(); if (phrase) items.push({ term: phrase, quoted: true }); }
    else if (word!.toUpperCase() === 'OR') items.push('OR');
    else items.push({ term: stripKoreanParticle(word!), quoted: false });
  }
  const alternatives: Array<Array<{ term: string; quoted: boolean }>> = [[]];
  for (const item of items) {
    if (item !== 'OR') alternatives[alternatives.length - 1]!.push(item);
    else if (alternatives[alternatives.length - 1]!.length) alternatives.push([]);
  }
  const seen = new Set<string>();
  return alternatives.filter(group => group.length).map(group => ({
    terms: Array.from(new Set(group.map(item => item.term))),
    phrases: Array.from(new Set(group.filter(item => item.quoted).map(item => item.term))),
  })).filter(({ terms, phrases }) => {
    const key = JSON.stringify([[...terms].sort(), [...phrases].sort()]);
    return !seen.has(key) && !!seen.add(key);
  });
}

/** Every substring cjkMatchGroups names (one alternative is the old strict AND), deduplicated in order: ranking and the any-term fallback read it. */
export function cjkMatchTerms(query: string): string[] {
  return Array.from(new Set(cjkMatchGroups(query).flat()));
}
