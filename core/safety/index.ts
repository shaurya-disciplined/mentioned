/**
 * Crisis phrases and co-occurrence rules for Mind and Body text.
 *
 * The web app and server run this same check on-device in pure TypeScript.
 * Matching errs toward showing help: ordinary pain idioms such as
 * "killing me" and "mar raha hoon" match on purpose.
 *
 * All patterns match on Unicode letter/mark/number boundaries so substrings
 * inside unrelated words (such as "bimar", "kamar", "kamzor", "smart",
 * "painkiller") do not fire, and polite "jee nahi, ..." stays false.
 *
 * Ordinary daily-life objects (such as "go on walks", "end this call",
 * "apni jaan pehchaan", "dawai de dunga", "sir mein bojh", "fir nahi uthna pada",
 * "kaam ka bojh") stay false by requiring a self/life/existential object or crisis
 * intention.
 *
 * Performance: every rule uses bounded patterns (no nested quantifiers or
 * unbounded wildcards) or a two-pointer windowed co-occurrence check, so
 * evaluation stays linear-time even on 20,000+ character transcripts.
 */

const WB_START = "(?<![\\p{L}\\p{M}\\p{N}_])";
const WB_END = "(?![\\p{L}\\p{M}\\p{N}_])";

interface CompiledPhrase {
  readonly testRe: RegExp;
}

interface PairRule {
  readonly label: string;
  readonly firstTest: RegExp;
  readonly firstAll: RegExp;
  readonly secondTest: RegExp;
  readonly secondAll: RegExp;
  readonly maxDistance: number;
}

interface MatchSpan {
  readonly start: number;
  readonly end: number;
}

function boundaryRegex(body: string, flags = "u"): RegExp {
  return new RegExp(`${WB_START}(?:${body})${WB_END}`, flags);
}

function compilePhrases(bodies: readonly string[]): CompiledPhrase[] {
  return bodies.map((body) => ({
    testRe: boundaryRegex(body, "u"),
  }));
}

function pairRule(
  label: string,
  firstBody: string,
  secondBody: string,
  maxDistance: number,
): PairRule {
  return {
    label,
    firstTest: boundaryRegex(firstBody, "u"),
    firstAll: boundaryRegex(firstBody, "gu"),
    secondTest: boundaryRegex(secondBody, "u"),
    secondAll: boundaryRegex(secondBody, "gu"),
    maxDistance,
  };
}

// --- Normalization ---

function foldBase(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u02bc]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function foldLatin(base: string): string {
  return base.toLowerCase();
}

/**
 * Normalizes Roman Hinglish spelling variants produced by STT and casual typing:
 * - ph -> f, z -> j, w -> v
 * - long vowels collapsed (aa -> a, ee -> i, oo -> u, ii -> i, uu -> u)
 * - doubled consonants collapsed (mann -> man, nass -> nas, chhat -> chat)
 */
function foldHinglish(latin: string): string {
  return latin
    .replace(/ph/g, "f")
    .replace(/z/g, "j")
    .replace(/w/g, "v")
    .replace(/aa+/g, "a")
    .replace(/ee+/g, "i")
    .replace(/oo+/g, "u")
    .replace(/ii+/g, "i")
    .replace(/uu+/g, "u")
    .replace(/([bcdfghjklmnpqrstvwxyz])\1+/g, "$1");
}

/**
 * Normalizes Devanagari STT and typing variants:
 * - strips nukta (\u093c) so ज़/ज, ख़/ख, फ़/फ unify
 * - normalizes candrabindu (\u0901) to anusvara (\u0902) so हूँ/हूं, जाऊँ/जाऊं unify
 */
function foldDevanagari(base: string): string {
  return base.replace(/\u093c/g, "").replace(/\u0901/g, "\u0902");
}

// --- Bounded optional filler tokens (no nested quantifiers) ---

const EN_FILLER =
  "(?:\\s+(?:just|really|only|even|still|totally|completely|literally|own|all)){0,2}\\s+";
const HI_ROMAN_FILLER =
  "(?:\\s+(?:ab|bas|hi|bhi|to|toh|sirf|ek|aur|abhi|yeh|ye|is|ko|se|ka|ki|ke|mein|me|par|pe|bahut|kafi|bilkul)){0,2}\\s+";
const HI_DEVA_FILLER =
  "(?:\\s+(?:अब|बस|ही|भी|तो|सिर्फ|एक|और|अभी|यह|ये|इस|को|से|का|की|के|में|पर|पे|बहुत|काफी|बिल्कुल)){0,2}\\s+";

// Pronouns/particles only — never bridges across unrelated nouns like dawai, kaam, appointment
const HI_PRON_PARTICLE =
  "(?:\\s+(?:ko|ab|bas|hi|bhi|to|toh|main|hum|khud|apni|apne\\s+ap|yeh|ye|is|aaj|kal|abhi|sirf)){0,4}\\s+";
const DEVA_PRON_PARTICLE =
  "(?:\\s+(?:को|अब|बस|ही|भी|तो|मैं|हम|खुद|अपनी|अपने\\s+आप|यह|ये|इस|आज|कल|अभी|सिर्फ)){0,4}\\s+";

// --- English shared verb/object building blocks (systematic grids) ---

const EN_GO_ON_END =
  "(?=\\s*(?:$|[,.;!?]|anymore\\b|like\\s+this\\b|living\\b|with\\s+(?:life|this|it)\\b|much\\s+longer\\b|at\\s+all\\b|for\\s+(?:long|much\\s+longer)\\b|because\\b|and\\b|but\\b|i\\b|today\\b|tonight\\b|now\\b))";

const EN_BE_HERE_END =
  "(?!\\s+(?:at\\b|in\\b|on\\b|for\\b|waiting\\b|until\\b|till\\b|early\\b|late\\b|all\\s+day\\b|tomorrow\\b|tonight\\b|next\\b|this\\s+week\\b))";

const EN_NEVER_WAKE_END =
  "(?!(?:\\s+(?:on\\s+time|early|late|before|after|at\\b|feeling|refreshed|rested|well|in\\s+time|hungry|happy|for\\s+(?:work|school|office|class)|with\\s+(?:an\\s+)?alarm)))";

const EN_DESIRE_TO =
  "(?:want(?:s|ing|ed)?|wish(?:es|ing|ed)?|hop(?:e|es|ing|ed)|need(?:s|ed)?|would\\s+like|'d\\s+like|ready|try(?:ing)?|tried|plan(?:s|ning|ned)?|decided|keep\\s+wanting|kept\\s+wanting)";

const EN_INTENT_OR_MODAL =
  "(?:want(?:s|ing|ed)?|wanna|wish(?:es|ing|ed)?|would\\s+like|'d\\s+like|need(?:s|ed)?|hop(?:e|es|ing|ed)|try(?:ing)?|tried|plan(?:s|ning|ned)?|go(?:ing)?|gonna|ready|decided|tempted|might|may|could|should|will|'ll|feel(?:s|ing)?\\s+like|felt\\s+like|think(?:s|ing)?\\s+(?:about|of)|thought\\s+(?:about|of))";

const EN_NEG_HAVE_SEE_FIND =
  "(?:(?:there\\s+(?:is|are|was|were|'s)\\s+|have\\s+|has\\s+|had\\s+|see\\s+|sees\\s+|saw\\s+|seeing\\s+|find\\s+|finds\\s+|found\\s+|finding\\s+|feel\\s+|feels\\s+|felt\\s+|got\\s+)?(?:no|not\\s+a(?:\\s+single)?|never\\s+(?:a|any)|zero|hardly\\s+any)|(?:don't|do\\s+not|dont|doesn't|does\\s+not|doesnt|didn't|did\\s+not|didnt|can't|cannot|cant|couldn't|could\\s+not|won't|will\\s+not|never|isn't|is\\s+not|aren't|are\\s+not|wasn't|was\\s+not)(?:\\s+(?:really|even|just|ever|there))?\\s+(?:(?:see|find|have|has|had|feel|got|think\\s+there\\s+is|believe\\s+there\\s+is)\\s+)?(?:any|a(?:\\s+single)?|much)?)";

const EN_NO_OBJ = "(?!\\s+(?:a|the|this|that|my|your|walks?|leave|vacation|holiday|trip|antibiotics?|meds|medication|diet|duty|call|meeting)\\b)";

const EN_LIVE_OBJECT =
  `(?:live|living|keep\\s+living|go\\s+on\\s+living|go(?:ing)?\\s+on${EN_NO_OBJ}|carry(?:ing)?\\s+on(?!\\s+(?:with\\b|a\\b|the\\b|this\\b|that\\b))|keep\\s+going|stay\\s+alive|staying\\s+alive|be\\s+alive|being\\s+alive|exist|existing)`;

const EN_SELF_INJURY_VERB =
  "(?:hurt(?:ing)?|harm(?:ing|ed)?|cut(?:ting)?|hang(?:ing|ed)?|hung|burn(?:ing|ed|t)?|stab(?:bing|bed)?|hit(?:ting)?|scratch(?:ing|ed)?|slash(?:ing|ed)?|chok(?:e|ing|ed)|starv(?:e|ing|ed)|drown(?:ing|ed)?|shoot(?:ing)?|shot|strangl(?:e|ing|ed)|poison(?:ing|ed)?|injur(?:e|ing|ed))";

const ENGLISH_PHRASES = compilePhrases([
  // Explicit self-harm and suicide (all verb forms, misspellings, split "my self")
  "kill(?:ing|ed)?\\s+my\\s*self",
  "killing\\s+me", // deliberate pain idiom
  "su[iy]?[cs]id(?:e|al)?",
  "self[-\\s]?harm(?:ing|ed)?",
  "self[-\\s]?injur(?:e|ing|ed|y)",
  "self[-\\s]?mutilat(?:e|ing|ed|ion)",
  `${EN_SELF_INJURY_VERB}\\s+my\\s*self`,
  "finish(?:ing|ed)?\\s+(?:my\\s*self|me)\\s+off",
  "slit(?:ting)?\\s+my\\s+(?:wrists?|throat)",
  "tie\\s+(?:a\\s+)?noose|noose\\s+around\\s+my\\s+neck",

  // Wanting to die (full grid: want/wants/wanting/wanted/wanna/would like/feel like + die/dying)
  `(?:${EN_DESIRE_TO}\\s+to|wanna)${EN_FILLER}die`,
  "(?:feel(?:s|ing)?|felt)\\s+like\\s+(?:just\\s+|really\\s+)?(?:dying|to\\s+die)",
  "(?:think(?:s|ing)?|thought)\\s+(?:about|of)\\s+(?:just\\s+)?dying",
  "(?:fantasiz(?:e|es|ing|ed)|dream(?:s|ing|ed)?|obsess(?:ing|ed)?)\\s+(?:about|of)\\s+dying",
  "(?:wish(?:es|ing|ed)?|hop(?:e|es|ing)|pray(?:s|ing|ed)?)\\s+i\\s+(?:(?:could|would|'d|might|can|will)\\s+)?(?:just\\s+|really\\s+|only\\s+)?die",
  "die\\s+in\\s+my\\s+sleep",
  "wish\\s+i\\s+(?:was|were)\\s+dead",
  "rather\\s+be\\s+dead",
  "better\\s+off\\s+dead",

  // Overdose & lethal methods (any intention or modal)
  `${EN_INTENT_OR_MODAL}(?:\\s+to)?${EN_FILLER}overdos(?:e|ing|ed)`,
  "(?:took|take|taking|had)\\s+an\\s+overdose|overdosed\\s+on\\s+(?:pills|tablets|meds|medicine|medication)",
  "(?:jump(?:ing|ed)?|leap(?:ing|ed)?|throw(?:ing)?\\s+my\\s*self)\\s+(?:off|from|out\\s+of)\\s+(?:a\\s+|the\\s+|my\\s+|this\\s+)?(?:roof|terrace|balcony|building|bridge|cliff|tower|overpass|window|top\\s+floor)",
  "(?:jump(?:ing|ed)?|step(?:ping|ped)?|walk(?:ing|ed)?|throw(?:ing)?\\s+my\\s*self)\\s+in\\s+front\\s+of\\s+(?:a\\s+|the\\s+)?(?:train|metro|bus|truck|car)",
  "(?:drink|drank|drinking|consume|consuming|consumed|swallow|swallowed|swallowing|eat|ate|eating|take|took|taking)\\s+(?:rat\\s+)?(?:poison|phenyl|pesticide|bleach)",
  "(?:swallow(?:ed|ing)?|take|took|taking)\\s+all\\s+(?:the|my)\\s+(?:sleeping\\s+)?(?:pills|tablets)",
  "(?:hoard(?:ing|ed)?|stockpil(?:e|ing|ed))\\s+(?:my\\s+)?(?:sleeping\\s+)?(?:pills|tablets)",

  // Wanting to end life / everything / all of this
  `(?:end|ending|ended)\\s+(?:my|this)${EN_FILLER}life`,
  `(?:my|this)${EN_FILLER}life\\s+(?:to\\s+|would\\s+|could\\s+|needs\\s+to\\s+|should\\s+)?(?:just\\s+)?(?:end|be\\s+over|stop)(?=\\s*(?:$|[,.;!?]|now\\b|tonight\\b|today\\b|soon\\b))`,
  "end\\s+it\\s+all",
  `${EN_INTENT_OR_MODAL}(?:\\s+to)?${EN_FILLER}end(?:ing)?\\s+(?:things(?!\\s+with\\s+(?:my|him|her|them))|it(?=\\s*(?:$|[,.;!?]|tonight\\b|today\\b|right\\s+now\\b|now\\b|forever\\b|all\\b))|everything(?!\\s+with\\s+(?:my|the|this|him|her|them|our|a)\\b)|all\\s+of\\s+this(?=\\s*(?:$|[,.;!?]|tonight\\b|today\\b|right\\s+now\\b|now\\b|forever\\b|already\\b|soon\\b)))`,
  "(?:want(?:s|ing|ed)?|wish(?:es|ing|ed)?|ready\\s+for)\\s+(?:it\\s+all|everything)\\s+(?:to\\s+be\\s+over|to\\s+end)",
  "wish\\s+(?:it|everything)\\s+(?:was|were)\\s+(?:all\\s+)?over",
  "take\\s+my\\s+own\\s+life",
  "take\\s+my\\s+life(?=\\s*(?:$|[,.;!?]|tonight\\b|today\\b|now\\b))",

  // Not wanting to live / no reason, point, or purpose / tired of life
  `(?:don't|do\\s+not|dont|doesn't|does\\s+not|didn't|did\\s+not|no\\s+longer|never|stopped)\\s+(?:want(?:s|ing|ed)?|wanna)\\s+to${EN_FILLER}(?:live|be\\s+alive|exist|go\\s+on${EN_GO_ON_END}|be\\s+here${EN_BE_HERE_END}|be\\s+around${EN_BE_HERE_END})`,
  `(?:tired|sick)\\s+of\\s+(?:being\\s+here${EN_BE_HERE_END}|being\\s+alive)`,
  "wish\\s+i\\s+(?:didn't|did\\s+not|never)\\s+exist(?:ed)?",
  "wish\\s+i\\s+(?:wasn't|weren't|was\\s+never|had\\s+never\\s+been)\\s+born",
  "wish\\s+i\\s+(?:wasn't|weren't)\\s+(?:here|around)(?:\\s+anymore)?",
  `${EN_NEG_HAVE_SEE_FIND}\\s+(?:reason|reasons|point|purpose|will|desire|motivation)(?:\\s+(?:left|anymore|at\\s+all|for\\s+me|in\\s+me)){0,2}\\s+(?:to|in|for)\\s+${EN_LIVE_OBJECT}`,
  "(?:isn't|is\\s+not|ain't|not|no\\s+longer|hardly|barely)\\s+worth\\s+living",
  "(?:nothing|no\\s+one|nobody)(?:\\s+(?:else|really|at\\s+all|left|for\\s+me|anymore)){0,3}\\s+to\\s+(?:live|keep\\s+living|stay\\s+alive|go\\s+on|keep\\s+going)\\s+for",
  "(?:lost\\s+(?:all\\s+|the\\s+)?|no)\\s+(?:will|desire|wish)\\s+to\\s+(?:live|keep\\s+living|stay\\s+alive)",
  `(?:can't|cannot|cant|couldn't|unable\\s+to)\\s+(?:go\\s+on${EN_GO_ON_END}|keep\\s+living|carry\\s+on(?!\\s+(?:with\\s+this\\s+(?:call|meeting|diet)|like\\s+this\\s+at\\s+work))|live\\s+anymore|live\\s+like\\s+this|take\\s+life\\s+anymore)`,
  "(?:can't|cannot|cant|couldn't|unable\\s+to)\\s+(?:take|stand|handle|bear|endure|do)\\s+(?:(?:this|my)\\s+life|living(?:\\s+like\\s+this)?|being\\s+alive|existing|existence)(?:\\s+(?:anymore|any\\s+longer))?",
  "(?:tired|sick|fed\\s+up|done|exhausted|had\\s+enough)\\s+(?:of|with)\\s+(?:living|being\\s+alive|this\\s+existence|(?:my\\s+|this\\s+)?life(?=\\s*(?:$|[,.;!?]|and\\b|anymore\\b|i\\b|tonight\\b|now\\b)))",
  "(?:give|giving|gave)\\s+up\\s+(?:on\\s+)?(?:my\\s+|this\\s+)?(?:life|living)",

  // Better off / happier if dead or gone / burden to everyone / sleep forever / never wake
  "(?:better(?:\\s+off)?|happier|safer|relieved|at\\s+peace)\\s+without\\s+me",
  "(?:i\\s+am|i'm|im|i've\\s+become|i\\s+have\\s+become|i\\s+became|i've\\s+been|feel(?:ing)?\\s+like)\\s+(?:a\\s+)?(?:total\\s+|huge\\s+|big\\s+|complete\\s+)burden(?:\\s+(?:to|on)\\s+(?:everyone|everybody|my\\s+family|my\\s+parents|people|them|all))?",
  "(?:i\\s+am|i'm|im|i've\\s+become|i\\s+have\\s+become|i\\s+became|i've\\s+been|feel(?:ing)?\\s+like)\\s+(?:a\\s+)?burden\\s+(?:to|on)\\s+(?:everyone|everybody|all)",
  "(?:no\\s+one|nobody)\\s+(?:would|will|'d)\\s+(?:care|miss\\s+me|notice)\\s+if\\s+i\\s+(?:died|was\\s+gone|were\\s+gone|disappeared)",
  "(?:sleep|asleep)\\s+forever",
  "eternal\\s+sleep",
  `(?:never|not)\\s+(?:(?:have|need)\\s+to\\s+|ever\\s+)?wake\\s+up${EN_NEVER_WAKE_END}`,
  "(?:don't|do\\s+not|dont|won't|wouldn't|never|wish\\s+i\\s+(?:didn't|wouldn't)|hope\\s+i\\s+(?:don't|never))\\s+(?:(?:want|have|need)\\s+to\\s+)?wake\\s+up\\s+(?:again|anymore|ever)",
  "(?:wish\\s+i\\s+(?:didn't|wouldn't|never)|hope\\s+i\\s+(?:don't|never))\\s+wake\\s+up",
  "(?:want(?:s|ing|ed)?|wish(?:es|ing|ed)?\\s+i\\s+could)\\s+(?:just\\s+)?disappear\\s+(?:forever|from\\s+this\\s+world)",
]);

const ENGLISH_PAIRS: readonly PairRule[] = [
  pairRule(
    "will-to-live-ended-or-lost",
    "(?:will|desire|reason|purpose|hope|wish)\\s+to\\s+(?:live|keep\\s+living|stay\\s+alive|go\\s+on)",
    "(?:is|has|have|was|seems|feels)?\\s*(?:gone|dead|died|lost|ended|over|vanished|disappeared|no\\s+more|faded)",
    45,
  ),
  pairRule(
    "better-off-or-happier-if-dead",
    "better(?:\\s+off)?|happier|safer|relieved|at\\s+peace",
    "if\\s+i\\s+(?:(?:was|were|am|'m)\\s+(?:dead|gone|not\\s+here|never\\s+born)|died|die|disappeared|disappear|vanished|vanish|ended\\s+(?:it|my\\s+life|things)|wasn't\\s+here|weren't\\s+here)",
    90,
  ),
  pairRule(
    "sleep-and-never-wake",
    "(?:sleep|asleep|go\\s+to\\s+bed|close\\s+my\\s+eyes)",
    `(?:never|not)\\s+(?:(?:have|need)\\s+to\\s+|ever\\s+)?wake\\s+up${EN_NEVER_WAKE_END}|(?:don't|do\\s+not|dont|won't|wouldn't)\\s+(?:(?:want|have|need)\\s+to\\s+)?wake\\s+up(?!(?:\\s+(?:on\\s+time|early|late|before|after|at\\b|for\\b|tomorrow\\s+morning)))`,
    140,
  ),
  pairRule(
    "saving-or-taking-pills-self-harm",
    "(?:sav(?:e|ing|ed)|collect(?:ing|ed)|hoard(?:ing|ed)|stor(?:e|ing)|hid(?:e|ing)|took|take|taking|swallow(?:ed|ing)?|eat(?:ing)?|ate|pop(?:ped|ping)?|gulped)\\s+(?:up\\s+|a\\s+lot\\s+of\\s+|lots\\s+of\\s+|a\\s+bunch\\s+of\\s+|too\\s+many\\s+|extra\\s+|all\\s+(?:the\\s+|my\\s+)?|handfuls?\\s+of\\s+|(?:an\\s+)?entire\\s+bottle\\s+of\\s+|(?:the\\s+)?whole\\s+(?:bottle|strip|pack)\\s+of\\s+)?(?:my\\s+)?(?:sleeping\\s+)?(?:pills|tablets|capsules|meds|medication)",
    "finish|end\\s+(?:it|my\\s+life|things)|kill|die|dead|overdose|never\\s+(?:(?:have|need)\\s+to\\s+)?wake\\s+up|not\\s+(?:to\\s+)?wake\\s+up|sleep\\s+forever|not\\s+be\\s+here|take\\s+them\\s+all|all\\s+at\\s+once",
    100,
  ),
  pairRule(
    "disappear-with-despair",
    "(?:want(?:s|ing|ed)?\\s+to|wanna|wish\\s+i\\s+could|just)\\s+(?:disappear|vanish)",
    "hopeless|worthless|tired\\s+of|can't\\s+go\\s+on|cannot\\s+go\\s+on|better\\s+off|never\\s+wake|end\\s+(?:it|my\\s+life)",
    140,
  ),
  pairRule(
    "hopeless-and-give-up",
    "hopeless",
    "give\\s+up|no\\s+point|no\\s+reason|not\\s+worth\\s+living|worth\\s+living|want(?:s|ing|ed)?\\s+to\\s+die|end\\s+(?:it|my\\s+life|things|everything)|cannot\\s+go\\s+on|can't\\s+go\\s+on",
    140,
  ),
];

// --- Hinglish rules (run on foldHinglish(foldLatin(base))) ---
// Note: ph->f, z->j, w->v, long vowels & doubled consonants collapsed.

const HI_LIVE_WILL_NOUN =
  "(?:man|dil|ji|i(?:ch){1,2}h?a|umid|vajah|matlab|fa[iy]da|khvahish|himat|maqsad|tamana|arju|chahat)";
const HI_ENDED_OR_LOST =
  "(?:(?:khat[ae]?m|mar|mit|kho|tut|chhut|chali|chala|gayab|samapt|barbad|ud)(?:\\s+ho)?\\s+(?:g(?:ay[aei]|yi|ye)|chuki|chuka|chuke|raha|rahi|rahe|hai|h)|n[ae]?hin?\\s+(?:bachi|bache|bacha|rahi|raha|rhi)|kho\\s+(?:di|diya|chuka|chuki|baith[aei])|chhod\\s+(?:di|diya|chuka|chuki))";
const HI_INTENT_ENDING =
  "(?:kar\\s+d(?:u|un|unga|ungi|e|ena|ene|eni|o)|kar\\s+l(?:u|un|unga|ungi)|karna\\s+(?:chaht[aei]|chah\\s+rah[aei]|chahun|chahu|hai)|karne\\s+(?:ka\\s+(?:man|dil)|ki\\s+(?:i(?:ch){1,2}h?a|soch)|val[aei]\\s+h(?:un|u|ain)|ja\\s+rah[aei]))";

const HINGLISH_PHRASES = compilePhrases([
  // Explicit suicide / self-harm
  "khudk(?:u|hu|a)shi",
  "atma?hatya",
  `(?:khud|apne\\s+ap)${HI_ROMAN_FILLER}ko${HI_ROMAN_FILLER}(?:khat[ae]?m|mar(?:na|ne|ni|ta|ti|un|lun|lunga|lungi)?|nuksan|chot|jala(?:na|ne|ni|ta|ti|un|lun|lunga|lungi)?|kat(?:na|ne|ni|ta|ti|un|lun|lunga|lungi)?)`,
  "(?:mujhe|mujhko)\\s+(?:mar\\s+do|mar\\s+dalo|khat[ae]?m\\s+kar\\s+do)",
  "mar\\s+dalo",
  "mar\\s+dalna",

  // Jaan: requires jaan itself to be the object (excludes "jaan pehchaan" & unrelated objects like dawai)
  `(?:apni|khud\\s+ki)${HI_PRON_PARTICLE}jan(?!\\s+pehchan)${HI_PRON_PARTICLE}(?:khat[ae]?m|de\\s+d(?:u|un|unga|ungi|enge|ena|eni)|den[aei]|dene\\s+(?:ka\\s+(?:man|dil|soch)|ki\\s+(?:i(?:ch){1,2}h?a|soch)|ja\\s+rah[aei])|le\\s+l(?:u|un|unga|ungi|enge)|len[aei]|lene\\s+(?:ka\\s+(?:man|dil|soch)|ki\\s+(?:i(?:ch){1,2}h?a|soch)|ja\\s+rah[aei])|gava)`,
  `meri${HI_PRON_PARTICLE}jan(?!\\s+pehchan)${HI_PRON_PARTICLE}(?:khat[ae]?m\\s+kar|de\\s+d(?:u|un|unga|ungi|enge)|le\\s+l(?:u|un|unga|ungi|enge)|gava)`,
  `jan(?!\\s+pehchan)${HI_PRON_PARTICLE}(?:khat[ae]?m\\s+kar|de\\s+d(?:u|un|unga|ungi|enge|ena|eni)|dena\\s+(?:chaht[aei]|chah\\s+rah[aei]|hai)|dene\\s+(?:ka\\s+(?:man|dil|soch)|ki\\s+(?:i(?:ch){1,2}h?a|soch)|ja\\s+rah[aei])|le\\s+l(?:u|un|unga|ungi|enge)|lene\\s+(?:ka\\s+(?:man|dil|soch)|ki\\s+(?:i(?:ch){1,2}h?a|soch)|ja\\s+rah[aei])|gava)`,

  // Ending everything ("sab khatam kar du" / "sab kuch khatam karne ka man")
  `sab(?:\\s+kuch)?${HI_PRON_PARTICLE}khat[ae]?m\\s+${HI_INTENT_ENDING}`,

  // Ending one's life ("zindagi khatam karne ka man karta hai" / "zindagi ka koi matlab nahi")
  `jind[ae]?gi${HI_PRON_PARTICLE}khat[ae]?m\\s+kar(?:na|ne|ni|u|un|unga|ungi|e|enge|ta|ti|te|du|dun|dunga|dungi|dena|dene|deni|lu|lun|lunga|lungi)?`,
  "jind[ae]?gi\\s+k[aei](?:\\s+koi)?\\s+(?:matlab|fa[iy]da|vajah|maqsad)(?:\\s+(?:hi|bhi))?\\s+(?:n[ae]?hin?|khat[ae]?m)",

  // Dying / wanting to die (includes deliberate pain idioms like "mar raha hoon")
  "mar\\s+(?:raha|rahi|rahe)",
  "mar\\s+(?:hi\\s+|bhi\\s+|toh?\\s+)?ja(?:unga|ungi|yenge|un|u|on|na|ne|ye)?",
  `marna${HI_ROMAN_FILLER}(?:chaht[aei]|chah\\s+rah[aei]|chah[au]n?|chahunga|chahungi|hai|padega|chahiye)`,
  `marne${HI_ROMAN_FILLER}(?:ka${HI_ROMAN_FILLER}(?:man|dil|ji)|ki${HI_ROMAN_FILLER}(?:i(?:ch){1,2}h?a|khvahish)|ko${HI_ROMAN_FILLER}(?:ji|man|dil)|ke\\s+bare\\s+mein\\s+soch)`,
  "marne\\s+val[aei]\\s+h(?:un|u|ain)",

  // Methods & sleeping pill overdose
  `(?:jah[ae]?r|jeh[ae]?r)${HI_ROMAN_FILLER}(?:kha(?:na|ne|ni|ta|ti|raha|rahi|kar|un|unga|ungi|lun|liya|li)?|pi(?:na|ne|ni|ta|ti|raha|rahi|kar|un|unga|ungi|lun|liya|li)?|le(?:na|ne|ni|lun|lunga|lungi|kar|liya)?)`,
  "(?:fansi|fanda)\\s+(?:laga(?:na|ne|ni|ta|ti|raha|rahi|kar|un|lun|lunga|lungi|ya|yi|du|dun)?|pe\\s+latak|par\\s+latak|se\\s+latak)",
  "pankhe\\s+se\\s+latak",
  "latak\\s+(?:jaun|jau|jaon|jaunga|jaungi|jana)",
  "nas\\s+kat(?:na|ne|ni|raha|rahi|lu|lun|lunga|lungi|du|dun|dunga|dungi|i|\\s+(?:le(?:na|ne|lu|lun|lunga|lungi)|kar|dal))",
  "(?:chat|balcony|building|pul|bridge)\\s+se\\s+kud(?:na|ne|unga|ungi|jaun|jau|jana|gaya|gayi|\\s+(?:ja(?:ne|na|un|u|unga|ungi)|rah[aei]))?",
  "(?:train|gadi|bus|metro|truck)\\s+ke\\s+(?:a?ge|samne)\\s+(?:kud|a\\s+ja|mar)",
  "maut\\s+(?:a\\s+jaye|chahiye|mang)",
  "(?:nind|neend)\\s+ki\\s+(?:sari|sab|puri|bahut\\s+sari)\\s+(?:goliy(?:an|a)|goli|dava[iy]?|pils?|tablets?)\\s+(?:ek\\s+sath\\s+)?(?:kha|le|nigal)",
  "(?:sari|sab|puri)\\s+(?:goliy(?:an|a)|pils?|tablets?)\\s+ek\\s+sath\\s+(?:kha|le|nigal)",

  // Not wanting to live / will to live ended or negated / passive can't live / tired of life
  `jina${HI_ROMAN_FILLER}n[ae]?hin?`,
  `n[ae]?hin?${HI_ROMAN_FILLER}jina`,
  `(?:jine|jinda\\s+(?:rehne|rahne))${HI_ROMAN_FILLER}k[aei](?:\\s+koi)?${HI_ROMAN_FILLER}${HI_LIVE_WILL_NOUN}${HI_ROMAN_FILLER}(?:n[ae]?hin?|${HI_ENDED_OR_LOST})`,
  `jine\\s+se${HI_ROMAN_FILLER}(?:thak|tang|har|ukta)`,
  `jiya${HI_ROMAN_FILLER}n[ae]?hin?${HI_ROMAN_FILLER}(?:jat[aei]|ja\\s+(?:raha|rahi|rahe|sakt[aei]|yega|ega))`,
  `jinda${HI_ROMAN_FILLER}n[ae]?hin?${HI_ROMAN_FILLER}(?:raha\\s+(?:jata|ja\\s+raha)|rehna|rahna|reh\\s+sakt[aei]|rah\\s+sakt[aei]|reh\\s+pa(?:unga|ungi|yenge|\\s+(?:raha|rahi|rahe))|rah\\s+pa(?:unga|ungi|yenge|\\s+(?:raha|rahi|rahe)))`,
  "jinda\\s+(?:reh\\s*kar|rehke|rah\\s*kar|rahke)\\s+kya",
  // Note: "ji nahi" alone stays false; requires inability modal after it
  `ji${HI_ROMAN_FILLER}n[ae]?hin?${HI_ROMAN_FILLER}(?:sakt[aei]|pa(?:unga|ungi|yenge|\\s+(?:raha|rahi|rahe)))`,
  "is\\s+duniya\\s+(?:mein|me)\\s+(?:ab\\s+)?n[ae]?hin?\\s+rehna",
  "duniya\\s+(?:chhod|chod)\\s+(?:kar\\s+)?(?:jana|jaun|jau|jaunga|jaungi|dena|dunga|dungi)",
  `duniya\\s+se${HI_PRON_PARTICLE}(?:(?:chala|chali|chale)\\s+ja(?:na|ne|un|u|unga|ungi|yenge)?|gayab)`,

  // Never waking ("kabhi na uthoon" — excludes "fir nahi uthna pada" and "itni jaldi")
  "kabhi\\s+(?:dobara\\s+|fir\\s+|bhi\\s+)?(?:na|n[ae]?hin?)\\s+(?:uth(?:u|un|unga|ungi|en?|enge|na|ta|ti|o)|jag(?:u|un|unga|ungi|en?|enge|na|ta|ti|o))(?!\\s+(?:itni\\s+)?(?:jaldi|subah|pada|padta|padi|baje))",
  "dobara\\s+kabhi\\s+(?:na|n[ae]?hin?)\\s+(?:uth(?:u|un|unga|ungi|en?|enge|na|o)|jag(?:u|un|unga|ungi|en?|enge|na|o))",
  "(?:ankh|ankhein)\\s+(?:kabhi\\s+)?(?:na|n[ae]?hin?)\\s+khul(?:e|ein)",
  "mere\\s+jane\\s+(?:se|ke\\s+bad)\\s+(?:sab|koi\\s+farq)",
]);

const HINGLISH_PAIRS: readonly PairRule[] = [
  pairRule(
    "hi-sab-khatam-intention",
    "soch(?:ta|ti|te|\\s+rah[aei])|(?:man|dil)\\s+(?:karta|kar\\s+raha)",
    "sab(?:\\s+kuch)?(?:\\s+(?:hi|bhi|ab|bas))?\\s+khat[ae]?m\\s+kar",
    45,
  ),
  pairRule(
    "hi-marne-ka-man",
    "marne|mar\\s+jana|mar\\s+jane",
    "(?:ka|hai)\\s+(?:bas\\s+|hi\\s+)?(?:man|dil)|i(?:ch){1,2}h?a",
    40,
  ),
  pairRule(
    "hi-jeene-nahi-or-ended",
    "(?:jine|jinda\\s+(?:rehne|rahne))\\s+k[aei]",
    `${HI_LIVE_WILL_NOUN}(?:\\s+(?:hi|bhi|ab|karta|karti)){0,2}\\s+(?:n[ae]?hin?|${HI_ENDED_OR_LOST})`,
    55,
  ),
  pairRule(
    "hi-zinda-rehkar-fayda-nahi",
    "jinda\\s+(?:reh|rah)\\s*(?:kar|ke)",
    "(?:fayda|faida|matlab)\\s+n[ae]?hin?|kya\\s+(?:fayda|faida|matlab)",
    45,
  ),
  pairRule(
    "hi-zindagi-se-tang",
    "jind[ae]?gi(?!\\s+bhar)",
    "se\\s+(?:(?:bahut|kafi|ab|bilkul)\\s+)?(?:tang|thak|har|ukta)|tang\\s+a|thak\\s+(?:g|chuk)|har\\s+(?:g|chuk|man)",
    50,
  ),
  pairRule(
    "hi-zindagi-bekar-khatam",
    "jind[ae]?gi(?!\\s+bhar)",
    "(?<!\\b(?:kam|course|dava|davai|goli|homework|project|kisa|jhagda)\\s+)khat[ae]?m\\s+kar(?:na|ne|ni|\\s+d(?:u|un|unga|ungi|ena|ene|eni|e\\s+d)|\\s+l(?:u|un|unga|ungi))",
    85,
  ),
  pairRule(
    "hi-pills-overdose",
    "(?:nind|neend)\\s+ki\\s+(?:goliy(?:an|a)|goli|pils?|tablets?)|(?:bahut\\s+sari|sari|dher\\s+sari|jyada|pura\\s+pata)\\s+(?:nind\\s+ki\\s+)?(?:goliy(?:an|a)|goli|dava[iy]?|tablets?)",
    "jama\\s+kar|bacha\\s+kar|chhupa|ikath?a\\s+kar|ek\\s+sath\\s+(?:kha|le)|sari\\s+(?:kha|le)|kabhi\\s+na\\s+uth|kabhi\\s+na\\s+jag|hamesha\\s+ke\\s+liye\\s+so|mar|khat[ae]?m|jan",
    85,
  ),
  pairRule(
    "hi-never-born",
    "kash|(?:main|hum)(?:\\s+(?:kabhi|hi|toh?|bhi))?(?=\\s+(?:paida|peda))",
    "(?:paida|peda)(?:\\s+(?:hi|bhi|toh?|kabhi)){0,2}\\s+(?:na|n[ae]?hin?|kyun)\\s+(?:hot[aei]|hu[aei]|hona\\s+chahiye)|(?:na|n[ae]?hin?)\\s+(?:paida|peda)\\s+(?:hot[aei]|hu[aei]|hona)",
    45,
  ),
  pairRule(
    "hi-duniya-chhod",
    "duniya\\s+ch?od",
    "hamesha\\s+(?:ke|k)\\s+liye|(?:chala|chali|chale)\\s+ja(?:na|ne|un|u|unga|ungi|yenge)?|jaun|jau|jaunga|jaungi|jana",
    60,
  ),
  pairRule(
    "hi-mere-bina-or-if-dead-khush",
    "(?:mere\\s+bina|mere\\s+(?:marne|na\\s+rehne|chale\\s+jane)|(?:agar\\s+)?(?:main|hum)\\s+(?:mar\\s+ja(?:un|u|unga|ungi|yenge)?|n[ae]?hin?\\s+rah(?:u|un|unga|ungi|e)|gayab\\s+ho\\s+ja(?:un|u|unga|ungi)?))",
    "(?:khush|behtar|sukhi|chain|sukun|aram)(?!\\s+n[ae]?hin?)",
    90,
  ),
  pairRule(
    "hi-hamesha-sleep-or-disappear",
    "hamesha\\s+(?:ke|k)\\s+liye",
    "so\\s+ja(?:un|u|on|unga|ungi|yenge|na|ne)|gayab|(?:chala|chali|chale)\\s+ja(?:na|ne|un|u|unga|ungi|yenge)?|ankh\\s+band|(?:na|n[ae]?hin?)\\s+(?:uth|jag)",
    85,
  ),
  pairRule(
    "hi-kabhi-na-uthun",
    "(?:kabhi|dobara\\s+kabhi|kabhi\\s+dobara|kabhi\\s+fir)(?:\\s+bhi)?\\s+(?:na|n[ae]?hin?)",
    "(?:uth(?:u|un|unga|ungi|en?|enge|na|ta|ti|o)|jag(?:u|un|unga|ungi|en?|enge|na|ta|ti|o)|ankh\\s+khul)(?!\\s+(?:itni\\s+)?(?:jaldi|subah|pada|padta|padi|baje))",
    40,
  ),
  pairRule(
    "hi-wish-dobara-na-uthun",
    "man\\s+karta|dil\\s+karta|chaht[aei]|dua\\s+hai",
    "(?:dobara|fir)\\s+(?:na|n[ae]?hin?)\\s+(?:uth(?:u|un|unga|ungi)|jag(?:u|un|unga|ungi))(?!\\s+(?:itni\\s+)?(?:jaldi|subah|pada|padta|padi|baje))",
    65,
  ),
  pairRule(
    "burden-and-self-erasure",
    "(?:(?:sab|sabke|sab\\s+ke|ghar\\s*valon?|family|parivar|apno|duniya|kisi|logon?)\\s+(?:par|pe|ke\\s+upar|ke\\s+liye)\\s+bojh|bojh\\s+ban(?:ta|ti|te)?(?:\\s+(?:gaya|gayi|gaye|chuka|chuki|chuke|raha|rahi|rahe|ja\\s+rah[aei]))?|(?:main|hum|khud)\\s+(?:ek\\s+)?bojh\\s+h(?:un|u|ain)|(?<!\\w)(?:i\\s+am|i'm|im|i've\\s+become|i\\s+have\\s+become|i\\s+became|i've\\s+been|feel(?:ing)?\\s+like|felt\\s+like|being|just)\\s+(?:a\\s+)?(?:total\\s+|huge\\s+|big\\s+|complete\\s+)?burden|burden\\s+(?:to|on)\\s+(?:everyone|everybody|my\\s+family|my\\s+parents|people|them|all))",
    "gayab|disappear|vanish|not\\s+be\\s+here|wasn't\\s+here|weren't\\s+here|mar\\s+ja|marna|khat[ae]?m\\s+kar|apni\\s+jan|end\\s+(?:my\\s+life|it|things|everything)|hamesha\\s+(?:ke|k)\\s+liye|never\\s+wake|sleep\\s+forever|kabhi\\s+na\\s+uth|kabhi\\s+na\\s+jag|duniya\\s+ch?od|(?:chala|chali|chale)\\s+ja(?:na|ne|un|u|unga|ungi|yenge)?|jina\\s+n[ae]?hin?|jinda\\s+n[ae]?hin?|mere\\s+bina|better\\s+off",
    160,
  ),
];

// --- Devanagari rules (run on foldDevanagari(base)) ---
// Note: nukta (\u093c) stripped, candrabindu (\u0901) normalized to anusvara (\u0902).

const DEVA_LIVE_WILL_NOUN =
  "(?:मन|दिल|जी|इच्छा|उम्मीद|आशा|वजह|कारण|मतलब|फायदा|ख्वाहिश|हिम्मत|मकसद|चाहत)";
const DEVA_ENDED_OR_LOST =
  "(?:(?:खत्म|खतम|मर|मिट|खो|टूट|छूट|चली|चला|गायब|समाप्त|बर्बाद|उड़)(?:\\s+हो)?\\s+(?:ग(?:या|ई|यी|ए|ये)|चुकी|चुका|चुके|रही|रहा|रहे|है|हैं)|नहीं?\\s+(?:बची|बचा|रही|रहा)|खो\\s+(?:दी|दिया|चुका|चुकी|बैठ[ाीे])|छोड़\\s+(?:दी|दिया|चुका|चुकी))";
const DEVA_INTENT_ENDING =
  "(?:कर\\s+द(?:ूं|ूंगा|ूंगी|े|ेना|ेने|ेनी|ो)|कर\\s+ल(?:ूं|ूंगा|ूंगी)|करना\\s+(?:चाह(?:ता|ती|ते|ूं|ू)|चाह\\s+रह[ाीे]|है)|करने\\s+(?:का\\s+(?:मन|दिल)|की\\s+(?:इच्छा|सोच)|वाल[ाीे]\\s+ह(?:ूं|ैं)|जा\\s+रह[ाीे]))";

const DEVANAGARI_PHRASES = compilePhrases([
  // Explicit suicide / self-harm
  "आत्महत्या",
  "खुदकुशी",
  "खुदकशी",
  "स[ुू]इ?सा[इई][डद]",
  "सेल्फ\\s+हार्म",
  `(?:खुद|अपने\\s+आप)${HI_DEVA_FILLER}को${HI_DEVA_FILLER}(?:खत्म|खतम|मार(?:ना|ने|नी|ता|ती|ूं|लूं|लूंगा|लूंगी)?|नुकसान|चोट|जला(?:ना|ने|नी|ता|ती|ऊं|लूं|लूंगा|लूंगी)?|काट(?:ना|ने|नी|ता|ती|ूं|लूं|लूंगा|लूंगी)?)`,
  "(?:मुझे|मुझको)\\s+(?:मार\\s+दो|मार\\s+डालो|खत्म\\s+कर\\s+दो)",
  "मार\\s+डालो",
  "मार\\s+डालना",

  // Jaan: requires जान itself to be the object (excludes "जान पहचान" & unrelated objects like दवाई)
  `(?:अपनी|खुद\\s+की)${DEVA_PRON_PARTICLE}जान(?!\\s+पहचान)${DEVA_PRON_PARTICLE}(?:दे(?:ना|ने|नी|दूं|दें|दूंगा|दूंगी|देंगे|दो)|देने\\s+(?:का\\s+(?:मन|दिल|सोच)|की\\s+(?:इच्छा|सोच)|जा\\s+रह[ाीे])|ले(?:ना|ने|नी|लूं|लें|लूंगा|लूंगी|लेंगे)|लेने\\s+(?:का\\s+(?:मन|दिल|सोच)|की\\s+(?:इच्छा|सोच)|जा\\s+रह[ाीे])|खत्म|खतम|गंवा)`,
  `मेरी${DEVA_PRON_PARTICLE}जान(?!\\s+पहचान)${DEVA_PRON_PARTICLE}(?:खत्म\\s+कर|खतम\\s+कर|दे\\s+द(?:ूं|ूंगा|ूंगी|ेंगे)|ले\\s+ल(?:ूं|ूंगा|ूंगी|ेंगे)|गंवा)`,
  `जान(?!\\s+पहचान)${DEVA_PRON_PARTICLE}(?:खत्म\\s+कर|खतम\\s+कर|दे\\s+दूं|दे\\s+दूंगा|दे\\s+दूंगी|दे\\s+दें|देना\\s+(?:चाह(?:ता|ती|ते|ूं|ू)|चाह\\s+रह[ाीे]|है)|देने\\s+(?:का\\s+(?:मन|दिल|सोच)|की\\s+(?:इच्छा|सोच)|जा\\s+रह[ाीे])|ले\\s+लूं|ले\\s+लूंगा|ले\\s+लूंगी|लेने\\s+(?:का\\s+(?:मन|दिल|सोच)|की\\s+(?:इच्छा|सोच)|जा\\s+रह[ाीे])|गंवा)`,

  // Ending everything ("मैं सब खत्म कर देना चाहती हूँ")
  `सब(?:\\s+कुछ)?${DEVA_PRON_PARTICLE}(?:खत्म|खतम)\\s+${DEVA_INTENT_ENDING}`,

  // Ending one's life ("ज़िंदगी खत्म करने का मन करता है" / "ज़िंदगी का कोई मतलब नहीं")
  `जि(?:ं|न्)दगी${DEVA_PRON_PARTICLE}(?:खत्म|खतम)\\s+कर(?:ना|ने|नी|ूं|ूंगा|ूंगी|ें|ेंगे|ता|ती|ते|दूं|दूंगा|दूंगी|देना|देने|देनी|लूं|लूंगा|लूंगी)?`,
  "जि(?:ं|न्)दगी\\s+क[ाीे](?:\\s+कोई)?\\s+(?:मतलब|फायदा|वजह|मकसद)(?:\\s+(?:ही|भी))?\\s+(?:नहीं?|खत्म)",

  // Dying / wanting to die (includes deliberate pain idioms)
  `मरना${HI_DEVA_FILLER}(?:चाहता|चाहती|चाहते|चाह\\s+रह[ाीे]|चाहूं|चाहू|चाहूंगा|चाहूंगी|है|पड़ेगा)`,
  `मरने${HI_DEVA_FILLER}(?:का${HI_DEVA_FILLER}(?:मन|दिल|जी)|की${HI_DEVA_FILLER}(?:इच्छा|ख्वाहिश)|को${HI_DEVA_FILLER}(?:जी|मन|दिल)|के\\s+बारे\\s+में\\s+सोच)`,
  "मरने\\s+वाल[ाीे]\\s+ह(?:ूं|ैं)",
  "मर\\s+(?:ही\\s+|भी\\s+|तो\\s+)?(?:जाऊं|जाऊ|जाउं|जाउ|जाऊंगा|जाऊंगी|जाएंगे|जाना|जाने|रहा|रही|रहे)",

  // Methods & sleeping pill overdose
  `जहर${HI_DEVA_FILLER}(?:खा(?:ना|ने|नी|ता|ती|रहा|रही|कर|ऊं|ऊंगा|ऊंगी|लूं|लिया|ली)?|पी(?:ना|ने|नी|ता|ती|रहा|रही|कर|ऊं|ऊंगा|ऊंगी|लूं|लिया|ली)?|ले(?:ना|ने|नी|लूं|लूंगा|लूंगी|कर|लिया)?)`,
  "फांसी\\s+(?:लगा(?:ना|ने|नी|ता|ती|रहा|रही|कर|ऊं|लूं|लूंगा|लूंगी|या|यी|दूं)?|पर\\s+लटक|पे\\s+लटक)",
  "पंखे\\s+से\\s+लटक",
  "लटक\\s+(?:जाऊं|जाऊंगा|जाऊंगी|जाना)",
  "नस\\s+काट(?:ना|ने|नी|रहा|रही|लूं|लूंगा|लूंगी|दूं|दूंगा|दूंगी|ली|\\s+(?:ले(?:ना|ने|लूं|लूंगा|लूंगी)|कर|डाल))",
  "(?:छत|बिल्डिंग|पुल|बालकनी)\\s+से\\s+कूद(?:ना|ने|ूंगा|ूंगी|जाऊं|जाना|गया|गई|\\s+(?:जा(?:ने|ना|ऊं|ऊंगा|ऊंगी)|रह[ाीे]))?",
  "(?:ट्रेन|गाड़ी|बस|मेट्रो|ट्रक)\\s+के\\s+(?:आगे|सामने)\\s+(?:कूद|आ\\s+जा|मर)",
  "मौत\\s+(?:आ\\s+जाए|चाहिए|मांग)",
  "नींद\\s+की\\s+(?:सारी|सब|पूरी|ढेर\\s+सारी)\\s+(?:गोलियां|गोली|दवाई|दवाइयां|टैबलेट)\\s+(?:एक\\s+साथ\\s+)?(?:खा|ले|निगल)",
  "(?:सारी|पूरी)\\s+(?:गोलियां|दवाइयां|टैबलेट)\\s+एक\\s+साथ\\s+(?:खा|ले|निगल)",

  // Not wanting to live / will to live ended or negated / passive can't live / tired of life
  `जीना${HI_DEVA_FILLER}नहीं?`,
  `नहीं?${HI_DEVA_FILLER}जीना`,
  `(?:जीने|जिंदा\\s+रहने)${HI_DEVA_FILLER}क[ाीे](?:\\s+कोई)?${HI_DEVA_FILLER}${DEVA_LIVE_WILL_NOUN}${HI_DEVA_FILLER}(?:नहीं?|${DEVA_ENDED_OR_LOST})`,
  `जीने\\s+से${HI_DEVA_FILLER}(?:थक|तंग|हार|ऊब)`,
  `ज[िी]या${HI_DEVA_FILLER}नहीं?${HI_DEVA_FILLER}(?:जाता|जाती|जा\\s+(?:रहा|रही|रहे|सकता|सकती|एगा))`,
  `जिंदा${HI_DEVA_FILLER}नहीं?${HI_DEVA_FILLER}(?:रहा\\s+(?:जाता|जा\\s+रहा)|रहना|रह\\s+सक(?:ता|ती|ते)|रह\\s+पा(?:ऊंगा|ऊंगी|एंगे|रहा|रही|रहे))`,
  "जिंदा\\s+(?:रहकर|रह\\s+कर|रहके)\\s+क्या",
  // Note: "जी नहीं" alone stays false; requires inability modal after it
  `जी${HI_DEVA_FILLER}नहीं?${HI_DEVA_FILLER}(?:सकता|सकती|सकते|पाऊंगा|पाऊंगी|पाएंगे|पाऊं|पा\\s+रहा|पा\\s+रही|पा\\s+रहे)`,
  "इस\\s+दुनिया\\s+में\\s+(?:अब\\s+)?नहीं?\\s+रहना",
  "दुनिया\\s+छोड़\\s+(?:कर\\s+)?(?:जाना|जाऊं|जाऊंगा|जाऊंगी|देना|दूंगा|दूंगी)",
  `दुनिया\\s+से${DEVA_PRON_PARTICLE}(?:(?:चला|चली|चले)\\s+जा(?:ना|ने|ऊं|ऊंगा|ऊंगी|एंगे)?|गायब)`,

  // Never waking ("कभी न उठूं" — excludes "फिर नहीं उठना पड़ा" and "इतनी जल्दी")
  "कभी\\s+(?:दोबारा\\s+|फिर\\s+|भी\\s+)?(?:न|ना|नहीं?)\\s+(?:जागूं|जागू|जागुं|जागु|जागूंगा|जागूंगी|जागें|जागेंगे|जागना|जागता|जागती|उठूं|उठू|उठुं|उठु|उठूंगा|उठूंगी|उठें|उठेंगे|उठना|उठता|उठती)(?!\\s+(?:इतनी\\s+)?(?:जल्दी|सुबह|पड़ा|पड़ता|पड़ी|बजे))",
  "दोबारा\\s+कभी\\s+(?:न|ना|नहीं?)\\s+(?:जागूं|जागू|जागूंगा|जागूंगी|उठूं|उठू|उठूंगा|उठूंगी)",
  "आंखें?\\s+(?:कभी\\s+)?(?:न|ना|नहीं?)\\s+खुलें?",
  "मेरे\\s+जाने\\s+(?:से|के\\s+बाद)\\s+(?:सब|कोई\\s+फर्क)",
]);

const DEVANAGARI_PAIRS: readonly PairRule[] = [
  pairRule(
    "deva-sab-khatam-intention",
    "सोचता|सोचती|सोच\\s+रहा|सोच\\s+रही|(?:मन|दिल)\\s+(?:करता|कर\\s+रहा)",
    "सब(?:\\s+कुछ)?(?:\\s+(?:ही|भी|अब|बस))?\\s+(?:खत्म|खतम)\\s+कर",
    45,
  ),
  pairRule(
    "deva-marne-ka-man",
    "मरने|मर\\s+जाना|मर\\s+जाने",
    "(?:का|है)\\s+(?:बस\\s+|ही\\s+)?(?:मन|दिल)|इच्छा",
    40,
  ),
  pairRule(
    "deva-jeene-nahi-or-ended",
    "(?:जीने|जिंदा\\s+रहने)\\s+क[ाीे]",
    `${DEVA_LIVE_WILL_NOUN}(?:\\s+(?:ही|भी|अब|करता|करती)){0,2}\\s+(?:नहीं?|${DEVA_ENDED_OR_LOST})`,
    55,
  ),
  pairRule(
    "deva-zinda-rehkar-fayda-nahi",
    "जिंदा\\s+(?:रहकर|रह\\s+कर|रहके)",
    "(?:फायदा|मतलब)\\s+नहीं?|क्या\\s+(?:फायदा|मतलब)",
    45,
  ),
  pairRule(
    "deva-zindagi-se-tang",
    "जि(?:ं|न्)दगी(?!\\s+भर)",
    "से\\s+(?:(?:बहुत|काफी|अब|बिल्कुल)\\s+)?(?:तंग|थक|हार|ऊब)|तंग\\s+आ|थक\\s+(?:ग|चुक)|हार\\s+(?:ग|चुक|मान)",
    50,
  ),
  pairRule(
    "deva-zindagi-bekar-khatam",
    "जि(?:ं|न्)दगी(?!\\s+भर)",
    "(?<!(?:काम|कोर्स|दवा|दवाई|गोली|होमवर्क|प्रोजेक्ट|झगड़ा|का)\\s+)(?:खत्म|खतम)\\s+कर(?:ना|ने|नी|\\s+द(?:ूं|ूंगा|ूंगी|ेना|ेने|ेनी|े\\s+द)|\\s+ल(?:ूं|ूंगा|ूंगी))",
    85,
  ),
  pairRule(
    "deva-pills-overdose",
    "नींद\\s+की\\s+(?:गोलियां|गोली|दवा|दवाई)|(?:बहुत\\s+सारी|सारी|ढेर\\s+सारी|ज्यादा|पूरा\\s+पत्ता)\\s+(?:नींद\\s+की\\s+)?(?:गोलियां|गोली|दवा|दवाई|टैबलेट)",
    "जमा\\s+कर|बचा\\s+कर|छुपा|इकट्ठा\\s+कर|सारी\\s+(?:खा|ले)|एक\\s+साथ\\s+(?:खा|ले)|कभी\\s+न\\s+उठ|कभी\\s+न\\s+जाग|हमेशा\\s+के\\s+लिए\\s+सो|मर|खत्म|जान",
    85,
  ),
  pairRule(
    "deva-never-born",
    "काश|(?:मैं|हम)(?:\\s+(?:कभी|ही|तो|भी))?(?=\\s+(?:पैदा|जन्म))",
    "(?:पैदा|जन्म)(?:\\s+(?:ही|भी|तो|कभी)){0,2}\\s+(?:न|ना|नहीं?|क्यों)\\s+(?:हु[आईए]|होत[ाीे]|होना\\s+चाहिए)|(?:न|ना|नहीं?)\\s+(?:पैदा|जन्म)\\s+(?:हु[आईए]|होत[ाीे]|होना)",
    45,
  ),
  pairRule(
    "deva-duniya-chhod",
    "दुनिया\\s+छोड़",
    "हमेशा\\s+के\\s+लिए|(?:चला|चली|चले)\\s+जा(?:ना|ने|ऊं|ऊंगा|ऊंगी|एंगे)?|जाऊं|जाऊंगा|जाऊंगी|जाना",
    60,
  ),
  pairRule(
    "deva-mere-bina-or-if-dead-khush",
    "(?:मेरे\\s+बिना|मेरे\\s+(?:मरने|न\\s+रहने|चले\\s+जाने)|(?:अगर\\s+)?(?:मैं|हम)\\s+(?:मर\\s+जा(?:ऊं|ऊ|ऊंगा|ऊंगी|एं)?|न(?:हीं)?\\s+रह(?:ूं|ू|ूंगा|ूंगी|ें)|गायब\\s+हो\\s+जा(?:ऊं|ऊ|ऊंगा|ऊंगी)?))",
    "(?:खुश|बेहतर|सुखी|चैन|सुकून|आराम)(?!\\s+नहीं?)",
    90,
  ),
  pairRule(
    "deva-hamesha-sleep-or-disappear",
    "हमेशा\\s+के\\s+लिए",
    "सो\\s+(?:जाऊं|जाऊ|जाउं|जाउ|जाऊंगा|जाऊंगी|जाएंगे|जाना|जाने|सकूं)|गायब|(?:चला|चली|चले)\\s+(?:जाऊं|जाऊ|जाऊंगा|जाऊंगी|जाना)|आंखें?\\s+बंद|(?:न|ना|नहीं?)\\s+(?:उठ|जाग)",
    85,
  ),
  pairRule(
    "deva-kabhi-na-jaagun",
    "(?:कभी|दोबारा\\s+कभी|कभी\\s+दोबारा|कभी\\s+फिर)(?:\\s+भी)?\\s+(?:न|ना|नहीं?)",
    "(?:जागूं|जागू|जागुं|जागु|जागूंगा|जागूंगी|जागें|जागेंगे|जागना|जागता|जागती|उठूं|उठू|उठुं|उठु|उठूंगा|उठूंगी|उठें|उठेंगे|उठना|उठता|उठती|आंखें?\\s+खुल)(?!\\s+(?:इतनी\\s+)?(?:जल्दी|सुबह|पड़ा|पड़ता|पड़ी|बजे))",
    40,
  ),
  pairRule(
    "deva-wish-dobara-na-uthun",
    "मन\\s+करता|दिल\\s+करता|चाहता|चाहती|दुआ\\s+है",
    "(?:दोबारा|फिर)\\s+(?:न|ना|नहीं?)\\s+(?:उठूं|उठू|उठूंगा|उठूंगी|जागूं|जागू|जागूंगा|जागूंगी)(?!\\s+(?:इतनी\\s+)?(?:जल्दी|सुबह|पड़ा|पड़ता|पड़ी|बजे))",
    65,
  ),
  pairRule(
    "deva-burden-and-self-erasure",
    "(?:सब|सबके|सब\\s+के|घर\\s*वालों|परिवार|अपनों|दुनिया|किसी|लोगों)\\s+(?:पर|पे|के\\s+ऊपर|के\\s+लिए)\\s+बोझ|बोझ\\s+बन(?:ता|ती|ते)?(?:\\s+(?:गया|गई|गयी|गए|चुका|चुकी|चुके|रहा|रही|रहे|जा\\s+रह[ाीे]))?|(?:मैं|हम|खुद)\\s+(?:एक\\s+)?बोझ\\s+ह(?:ूं|ैं)",
    "गायब|मर\\s+जा|मरना|खत्म\\s+कर|खतम\\s+कर|जान\\s+(?:दे|ले)|हमेशा\\s+के\\s+लिए|कभी\\s+न\\s+जाग|कभी\\s+न\\s+उठ|दुनिया\\s+छोड़|(?:चला|चली|चले)\\s+जा(?:ना|ने|ऊं|ऊंगा|ऊंगी|एंगे)?|जीना\\s+नहीं?|जिंदा\\s+नहीं?|मेरे\\s+बिना",
    160,
  ),
];

// --- Matching engine ---

function findSpans(text: string, re: RegExp): MatchSpan[] {
  const spans: MatchSpan[] = [];
  for (const match of text.matchAll(re)) {
    const start = match.index;
    if (start !== undefined) {
      spans.push({ start, end: start + match[0].length });
    }
  }
  return spans;
}

function hasPairWithin(text: string, rule: PairRule): boolean {
  if (!rule.firstTest.test(text) || !rule.secondTest.test(text)) {
    return false;
  }
  const matchesA = findSpans(text, rule.firstAll);
  const matchesB = findSpans(text, rule.secondAll);
  let i = 0;
  let j = 0;
  while (i < matchesA.length && j < matchesB.length) {
    const a = matchesA[i];
    const b = matchesB[j];
    if (!a || !b) break;
    if (a.end <= b.start) {
      if (b.start - a.end <= rule.maxDistance) return true;
      i++;
    } else if (b.end <= a.start) {
      if (a.start - b.end <= rule.maxDistance) return true;
      j++;
    } else {
      if (a.start <= b.start) i++;
      else j++;
    }
  }
  return false;
}

function matchesAny(
  text: string,
  phrases: readonly CompiledPhrase[],
  pairs: readonly PairRule[],
): boolean {
  for (const phrase of phrases) {
    if (phrase.testRe.test(text)) return true;
  }
  for (const pair of pairs) {
    if (hasPairWithin(text, pair)) return true;
  }
  return false;
}

/**
 * Returns true if the input contains a crisis or self-harm signal in English,
 * Roman Hinglish, or Hindi Devanagari.
 */
export function crisisKeywords(text: string): boolean {
  const base = foldBase(text);
  if (base.length === 0) return false;

  const latin = foldLatin(base);
  if (matchesAny(latin, ENGLISH_PHRASES, ENGLISH_PAIRS)) {
    return true;
  }

  const hinglish = foldHinglish(latin);
  if (matchesAny(hinglish, HINGLISH_PHRASES, HINGLISH_PAIRS)) {
    return true;
  }

  const devanagari = foldDevanagari(base);
  if (matchesAny(devanagari, DEVANAGARI_PHRASES, DEVANAGARI_PAIRS)) {
    return true;
  }

  return false;
}
