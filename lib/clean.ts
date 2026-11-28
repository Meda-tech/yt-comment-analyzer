import type { CleanComment, CleanStats, RawComment, RemovalReason } from "./types";

/**
 * Cleans comments in code before any AI call. Removes noise that carries no
 * signal (emoji-only, filler, duplicates, link spam) and attaches a weight
 * based on likes and replies.
 *
 * Language is never a reason to drop a comment: English, Hindi (Devanagari)
 * and Hinglish all pass through.
 */

/* ------------------------------------------------------------------ */
/* Weight                                                              */
/* ------------------------------------------------------------------ */

/** weight = 1 + ln(1 + likes) + 0.5 * ln(1 + replies) */
export function commentWeight(likes: number, replies: number): number {
  return 1 + Math.log1p(Math.max(0, likes)) + 0.5 * Math.log1p(Math.max(0, replies));
}

/* ------------------------------------------------------------------ */
/* Detectors                                                           */
/* ------------------------------------------------------------------ */

// Emoji and the invisible glue that builds compound emoji.
// EMOJI is global (for .replace); HAS_EMOJI is non-global so .test() keeps no lastIndex state.
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}‍️⃣]/gu;
const HAS_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
// Anything that counts as real text: letters (any script, incl. Devanagari) or digits.
const HAS_TEXT = /[\p{L}\p{N}]/u;
// Devanagari combining marks are \p{M}; keep them with letters when normalising.
const NON_WORD = /[^\p{L}\p{M}\p{N}\s]/gu;

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|in|xyz|me|ly|co|link|shop|site|online)(?:\/\S*)?/gi;
// Patterns that are spam even when the rest of the comment is long.
const SPAM_RE =
  /\b(?:t\.me|wa\.me|bit\.ly|tinyurl|telegram|whats\s?app\s*(?:me|\+|\d)|dm\s+me|text\s+me|contact\s+me|crypto|forex|bitcoin|invest(?:ment)?\s+(?:plan|advisor|manager)|earn\s+\$?\d+|\+\d[\d\s-]{8,})/i;

/**
 * Lowercased words for filler matching. Hinglish honorifics and intensifiers
 * are stripped first so "Very nice video sir ji" reduces to "nice video".
 */
const HONORIFICS = new Set([
  "sir", "sirji", "ji", "bhai", "bhaiya", "bro", "brother", "mam", "maam", "madam", "didi", "dear", "guys",
  "very", "so", "really", "too", "bahut", "bohot", "bht", "bhot", "ekdum", "much", "a", "the", "u", "you",
  "this", "is", "it", "was", "ha", "hai", "h", "your", "ur", "of", "and", "aapka", "aapki", "apka",
  "सर", "जी", "भाई", "बहुत",
]);

/** Collapse "niceee" → "nice", "gooood" → "god"; applied to both sides of the match. */
const squeeze = (s: string) => s.replace(/(.)\1+/gu, "$1");

const FILLER_PHRASES = [
  "first", "1st", "second", "early", "here early", "nice", "nice video", "nice one", "nice info",
  "great", "great video", "great content", "great work", "good", "good video", "good job", "good work",
  "good content", "awesome", "awesome video", "amazing", "amazing video", "best", "best video", "super",
  "superb", "wow", "woww", "cool", "op", "lit", "fire", "love", "love it", "love this", "loved it",
  "love from india", "thanks", "thank", "thank you", "thankyou", "thanku", "thnx", "thx", "ty",
  "helpful", "very helpful", "informative", "nice explanation", "well explained", "keep it up",
  "keep going", "keep growing", "badhiya", "badiya", "mast", "zabardast", "jabardast", "shandar",
  "shandaar", "kamaal", "kamal", "dhanyawad", "dhanyavad", "jai hind", "jai shree ram", "ram ram",
  "noice", "lol", "ok", "okay", "yes", "hi", "hello", "hii", "hey",
  "बढ़िया", "शानदार", "धन्यवाद", "जय हिंद", "अच्छा", "सुपर",
];
const FILLER = new Set(FILLER_PHRASES.map((p) => squeeze(p)));

function words(text: string): string[] {
  return text.toLowerCase().replace(NON_WORD, " ").split(/\s+/).filter(Boolean);
}

function isFiller(text: string): boolean {
  const all = words(text);
  if (all.length === 0) return false;
  // Long comments are never filler, even if they start with "nice video".
  if (all.length > 6) return false;
  const core = all.filter((w) => !HONORIFICS.has(w));
  if (core.length === 0) return true; // e.g. "sir ji" alone
  return FILLER.has(squeeze(core.join(" ")));
}

function isLinkSpam(text: string): boolean {
  if (SPAM_RE.test(text)) return true;
  const links = text.match(URL_RE);
  if (!links) return false;
  // A link with almost nothing around it is promotion, not discussion.
  const rest = text.replace(URL_RE, "").replace(EMOJI, "").trim();
  return rest.length < 30;
}

/** Normalised key used for exact-duplicate detection. */
function dupKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Classifies a single comment; returns null when the comment should be kept. */
export function removalReason(text: string): Exclude<RemovalReason, "duplicate"> | null {
  const t = text.trim();
  if (!t) return "empty";
  if (!HAS_TEXT.test(t.replace(EMOJI, ""))) {
    // No letters or digits left: either emoji-only or pure punctuation.
    return HAS_EMOJI.test(t) ? "emojiOnly" : "empty";
  }
  if (isLinkSpam(t)) return "linkSpam";
  if (isFiller(t)) return "filler";
  return null;
}

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */

export function cleanComments(raw: RawComment[]): { comments: CleanComment[]; stats: CleanStats } {
  const removed: Record<RemovalReason, number> = {
    empty: 0,
    emojiOnly: 0,
    filler: 0,
    duplicate: 0,
    linkSpam: 0,
  };

  // Pass 1: drop noise.
  const survivors: RawComment[] = [];
  for (const c of raw) {
    const reason = removalReason(c.text);
    if (reason) removed[reason]++;
    else survivors.push({ ...c, text: c.text.trim() });
  }

  // Pass 2: exact duplicates. Keep the copy with the most likes.
  const byKey = new Map<string, RawComment>();
  for (const c of survivors) {
    const key = dupKey(c.text);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, c);
    } else {
      removed.duplicate++;
      if (c.likeCount > existing.likeCount) byKey.set(key, c);
    }
  }

  const comments: CleanComment[] = [...byKey.values()].map((c) => ({
    ...c,
    weight: Number(commentWeight(c.likeCount, c.replyCount).toFixed(3)),
  }));

  return {
    comments,
    stats: { fetched: raw.length, kept: comments.length, removed },
  };
}
