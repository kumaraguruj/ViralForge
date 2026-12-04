/**
 * Fast pre-filter. English terms match on letter boundaries; Tamil terms match as substrings
 * (Tamil inflects by suffix, e.g. பலி → பலியான).
 */
export const SAFETY_KEYWORDS: Record<string, { en: string[]; ta: string[] }> = {
  religion: {
    en: ["temple", "mosque", "church", "god", "goddess", "religious", "blasphemy", "prophet", "hindu", "muslim", "christian"],
    ta: ["கோவில்", "கோயில்", "மசூதி", "தேவாலயம்", "கடவுள்", "சாமி", "மதம்"],
  },
  communal: {
    en: ["communal", "riot", "caste", "hate speech", "lynching"],
    ta: ["கலவரம்", "சாதி", "மதக்கலவரம்"],
  },
  politics: {
    en: ["election", "minister", "mla", "mp", "bjp", "congress", "dmk", "aiadmk", "parliament", "assembly", "campaign", "rally", "prime minister", "chief minister"],
    ta: ["தேர்தல்", "அமைச்சர்", "முதல்வர்", "பிரதமர்", "சட்டமன்ற", "நாடாளுமன்ற", "திமுக", "அதிமுக", "பாஜக", "காங்கிரஸ்"],
  },
  tragedy: {
    en: ["stampede", "crash", "collapse", "flood victims", "disaster", "accident", "fire kills", "tragedy", "missing"],
    ta: ["நெரிசல்", "விபத்து", "இடிந்து", "பேரிடர்", "சோகம்"],
  },
  death: {
    en: ["death", "deaths", "dead", "dies", "died", "killed", "murder", "suicide", "funeral", "rip", "passes away", "passed away"],
    ta: ["பலி", "மரணம்", "உயிரிழ", "இறந்த", "கொலை", "தற்கொலை", "இறுதிச்சடங்கு"],
  },
  minors: {
    en: ["child", "children", "kid", "kids", "minor", "schoolgirl", "schoolboy", "baby", "toddler", "student dies"],
    ta: ["குழந்தை", "சிறுமி", "சிறுவன்", "மாணவி", "மாணவன்"],
  },
  medical: {
    en: ["cure", "cancer", "vaccine", "diabetes", "covid", "treatment", "doctor says", "miracle drug", "weight loss pill"],
    ta: ["மருந்து", "புற்றுநோய்", "தடுப்பூசி", "சர்க்கரை நோய்", "சிகிச்சை"],
  },
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Categories (limited to `banned`) whose keywords appear in `text`. */
export function keywordFlags(text: string, banned: readonly string[]): string[] {
  const lower = text.toLowerCase();
  const flags: string[] = [];
  for (const category of banned) {
    const kw = SAFETY_KEYWORDS[category];
    if (!kw) continue;
    const enHit = kw.en.some((w) => new RegExp(`(?<!\\p{L})${escape(w)}(?!\\p{L})`, "u").test(lower));
    const taHit = kw.ta.some((w) => lower.includes(w));
    if (enHit || taHit) flags.push(category);
  }
  return flags;
}
