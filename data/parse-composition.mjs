// data/parse-composition.mjs
// Shared reviewed composition parser and product name matcher.
// Used at build time by verify-brands.mjs and in offline integrity tests under data/.

/**
 * Exact reviewed ingredient name map (lowercase cleaned chemical name -> canonical genericId).
 * No substring matching: every ingredient component on a source page must equal a key here
 * after removing strengths and explicitly reviewed salt/release qualifiers.
 */
export const EXACT_INGREDIENT_MAP = new Map([
  // Pain, Fever, NSAIDs, Antispasmodics, Muscle Relaxants, Enzymes
  ['paracetamol', 'paracetamol'],
  ['acetaminophen', 'paracetamol'],
  ['aspirin', 'aspirin'],
  ['acetylsalicylic acid', 'aspirin'],
  ['acetyl salicylic acid', 'aspirin'],
  ['caffeine', 'caffeine'],
  ['ibuprofen', 'ibuprofen'],
  ['diclofenac', 'diclofenac'],
  ['aceclofenac', 'aceclofenac'],
  ['mefenamic acid', 'mefenamic-acid'],
  ['dicyclomine', 'dicyclomine'],
  ['dicycloverine', 'dicyclomine'],
  ['mebeverine', 'mebeverine'],
  ['thiocolchicoside', 'thiocolchicoside'],
  ['tizanidine', 'tizanidine'],
  ['baclofen', 'baclofen'],
  ['chlorzoxazone', 'chlorzoxazone'],
  ['serratiopeptidase', 'serratiopeptidase'],
  ['serrapeptase', 'serratiopeptidase'],
  ['chymotrypsin-trypsin', 'trypsin-chymotrypsin'],
  ['trypsin chymotrypsin', 'trypsin-chymotrypsin'],
  ['trypsin-chymotrypsin', 'trypsin-chymotrypsin'],

  // Gastrointestinal
  ['pantoprazole', 'pantoprazole'],
  ['omeprazole', 'omeprazole'],
  ['rabeprazole', 'rabeprazole'],
  ['esomeprazole', 'esomeprazole'],
  ['lansoprazole', 'lansoprazole'],
  ['ranitidine', 'ranitidine'],
  ['domperidone', 'domperidone'],
  ['ondansetron', 'ondansetron'],
  ['sucralfate', 'sucralfate'],

  // Respiratory, Cold & Allergy
  ['levocetirizine', 'levocetirizine'],
  ['cetirizine', 'cetirizine'],
  ['fexofenadine', 'fexofenadine'],
  ['bilastine', 'bilastine'],
  ['chlorpheniramine', 'chlorpheniramine'],
  ['pheniramine', 'pheniramine'],
  ['phenylephrine', 'phenylephrine'],
  ['montelukast', 'montelukast'],
  ['budesonide', 'budesonide'],
  ['formoterol', 'formoterol'],
  ['levosalbutamol', 'levosalbutamol'],
  ['levalbuterol', 'levosalbutamol'],
  ['salbutamol', 'salbutamol'],
  ['albuterol', 'salbutamol'],
  ['ipratropium', 'ipratropium'],
  ['ambroxol', 'ambroxol'],
  ['guaiphenesin', 'guaiphenesin'],
  ['guaifenesin', 'guaiphenesin'],
  ['dextromethorphan', 'dextromethorphan'],

  // Antibiotics & Anti-infectives
  ['amoxicillin', 'amoxicillin'],
  ['amoxycillin', 'amoxicillin'],
  ['clavulanic acid', 'clavulanic-acid'],
  ['clavulanate', 'clavulanic-acid'],
  ['azithromycin', 'azithromycin'],
  ['cefixime', 'cefixime'],
  ['cefpodoxime', 'cefpodoxime'],
  ['ciprofloxacin', 'ciprofloxacin'],
  ['ofloxacin', 'ofloxacin'],
  ['norfloxacin', 'norfloxacin'],
  ['metronidazole', 'metronidazole'],
  ['tinidazole', 'tinidazole'],

  // Cardiovascular & Antihypertensives
  ['telmisartan', 'telmisartan'],
  ['amlodipine', 'amlodipine'],
  ['cilnidipine', 'cilnidipine'],
  ['olmesartan', 'olmesartan'],
  ['atenolol', 'atenolol'],
  ['metoprolol', 'metoprolol'],
  ['carvedilol', 'carvedilol'],
  ['propranolol', 'propranolol'],
  ['clonidine', 'clonidine'],
  ['hydrochlorothiazide', 'hydrochlorothiazide'],
  ['furosemide', 'furosemide'],
  ['frusemide', 'furosemide'],
  ['torsemide', 'torsemide'],
  ['torasemide', 'torsemide'],
  ['spironolactone', 'spironolactone'],

  // Statins & Antithrombotics
  ['atorvastatin', 'atorvastatin'],
  ['rosuvastatin', 'rosuvastatin'],
  ['clopidogrel', 'clopidogrel'],
  ['ticagrelor', 'ticagrelor'],
  ['apixaban', 'apixaban'],
  ['rivaroxaban', 'rivaroxaban'],
  ['warfarin', 'warfarin'],

  // Diabetes & Endocrine
  ['metformin', 'metformin'],
  ['glimepiride', 'glimepiride'],
  ['sitagliptin', 'sitagliptin'],
  ['linagliptin', 'linagliptin'],
  ['vildagliptin', 'vildagliptin'],
  ['dapagliflozin', 'dapagliflozin'],
  ['empagliflozin', 'empagliflozin'],
  ['semaglutide', 'semaglutide'],
  ['levothyroxine', 'levothyroxine'],
  ['thyroxine', 'levothyroxine'],

  // Vitamins & Minerals (salt-specific where clinically distinct)
  ['cholecalciferol', 'cholecalciferol'],
  ['vit d3', 'cholecalciferol'],
  ['vitamin d3', 'cholecalciferol'],
  ['calcitriol', 'calcitriol'],
  ['calcium carbonate', 'calcium-carbonate'],
  ['ascorbic acid', 'ascorbic-acid'],
  ['sodium ascorbate', 'ascorbic-acid'],
  ['vit c', 'ascorbic-acid'],
  ['vitamin c', 'ascorbic-acid'],
  ['methylcobalamin', 'methylcobalamin'],
  ['mecobalamin', 'methylcobalamin'],
  ['cyanocobalamin', 'cyanocobalamin'],
  ['cyanocobalamin(vit b12)', 'cyanocobalamin'],
  ['folic acid', 'folic-acid'],
  ['folate', 'folic-acid'],
  ['pyridoxine', 'pyridoxine'],
  ['vit b6', 'pyridoxine'],
  ['vitamin b6', 'pyridoxine'],
  ['niacinamide', 'niacinamide'],
  ['nicotinamide', 'niacinamide'],
  ['vit b3', 'niacinamide'],
  ['vitamin b3', 'niacinamide'],
  ['thiamine', 'thiamine'],
  ['vit b1', 'thiamine'],
  ['vitamin b1', 'thiamine'],
  ['riboflavin', 'riboflavin'],
  ['vit b2', 'riboflavin'],
  ['vitamin b2', 'riboflavin'],
  ['calcium pantothenate', 'pantothenic-acid'],
  ['pantothenic acid', 'pantothenic-acid'],
  ['vit b5', 'pantothenic-acid'],
  ['vitamin b5', 'pantothenic-acid'],
  ['biotin', 'biotin'],
  ['tocopheryl acetate', 'vitamin-e'],
  ['vitamin e', 'vitamin-e'],
  ['ferrous ascorbate', 'ferrous-ascorbate'],
  ['ferrous fumarate', 'ferrous-fumarate'],
  ['zinc sulphate', 'zinc-sulphate'],
  ['zinc sulfate', 'zinc-sulphate'],

  // CNS & Psychiatry
  ['escitalopram', 'escitalopram'],
  ['fluoxetine', 'fluoxetine'],
  ['duloxetine', 'duloxetine'],
  ['amitriptyline', 'amitriptyline'],
  ['nortriptyline', 'nortriptyline'],
  ['alprazolam', 'alprazolam'],
  ['clonazepam', 'clonazepam'],
  ['lorazepam', 'lorazepam'],
  ['clobazam', 'clobazam'],
  ['carbamazepine', 'carbamazepine'],
  ['valproic acid', 'valproic-acid'],
  ['sodium valproate', 'valproic-acid'],
]);

// Explicit reviewed list of trailing salt and release qualifiers that may be stripped
// ONLY after checking EXACT_INGREDIENT_MAP (so 'sodium valproate' or 'ferrous fumarate' never lose their key identity).
export const REVIEWED_TRAILING_QUALIFIERS = [
  'magnesium trihydrate',
  'dihydrochloride',
  'hydrochloride',
  'hydrobromide',
  'besylate',
  'bisulphate',
  'bisulfate',
  'sodium',
  'potassium',
  'oxalate',
  'maleate',
  'tartrate',
  'succinate',
  'mesylate',
  'phosphate',
  'medoxomil',
  'proxetil',
  'sustained release',
  'extended release',
  'delayed release',
  'controlled release',
  'sr',
  'cr',
  'er',
  'dr',
  'xr',
  'mr',
  'ip',
  'bp',
  'usp',
];

/**
 * Strip strength quantities from a single ingredient token and return cleaned name + formatted strength.
 */
export function extractStrengthAndName(rawPart) {
  let cleaned = rawPart.trim();
  let strength = '';

  const strengthMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|iu|au|ml|%|w\/v|w\/w)\b/i);
  if (strengthMatch) {
    const rawNum = Number(strengthMatch[1]);
    const numStr = Number.isFinite(rawNum) ? String(rawNum) : strengthMatch[1];
    const unitRaw = strengthMatch[2].toLowerCase();
    const unit = unitRaw === 'iu' || unitRaw === 'au' ? unitRaw.toUpperCase() : unitRaw;
    strength = `${numStr} ${unit}`;
    cleaned = cleaned.replace(new RegExp(`\\b${strengthMatch[1].replace('.', '\\.')}\\s*${strengthMatch[2]}\\b`, 'gi'), ' ');
  }

  // Clean empty parentheses left behind when strength was inside "(325.0 Mg)"
  cleaned = cleaned.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
  return { nameText: cleaned, strength };
}

/**
 * Resolve a single non-composite name token (after strength removal) against EXACT_INGREDIENT_MAP,
 * stripping only explicitly reviewed trailing qualifiers if needed.
 */
function resolveSingleToken(token) {
  let norm = token.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!norm) return null;

  if (EXACT_INGREDIENT_MAP.has(norm)) {
    return EXACT_INGREDIENT_MAP.get(norm);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const q of REVIEWED_TRAILING_QUALIFIERS) {
      if (norm.endsWith(` ${q}`)) {
        norm = norm.slice(0, -(q.length + 1)).trim();
        changed = true;
        if (EXACT_INGREDIENT_MAP.has(norm)) {
          return EXACT_INGREDIENT_MAP.get(norm);
        }
      }
    }
  }

  return null;
}

/**
 * Resolves an ingredient name clause that may include parenthetical or slash aliases
 * (e.g. "Aspirin / Acetyl Salicylic Acid", "Niacinamide(Nicotinamide/Vit B3)").
 * Every alias token listed inside the clause MUST resolve to the EXACT SAME genericId.
 */
export function resolveReviewedGeneric(nameText) {
  const direct = resolveSingleToken(nameText);
  if (direct) return direct;

  // Extract parenthetical / slash alternatives, e.g. "PARACETAMOL(ACETAMINOPHEN)"
  const normalized = nameText.replace(/[()]/g, '/');
  const parts = normalized.split('/').map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return null;

  const resolvedIds = new Set();
  for (const part of parts) {
    const id = resolveSingleToken(part);
    if (!id) {
      return null; // Unrecognized token inside alias clause -> reject whole brand
    }
    resolvedIds.add(id);
  }

  if (resolvedIds.size !== 1) {
    // Disagreement within the same clause (e.g. "Mecobalamin / Cyanocobalamin") -> reject!
    return null;
  }

  return Array.from(resolvedIds)[0];
}

/**
 * Parses a raw structured composition string into canonical `{ genericId, strength }[]`.
 * Strictly refuses unrecognized ingredients or internal disagreements, returning `null`.
 * No hard-coded brand exceptions or silent skips.
 */
export function parseComposition(rawComp) {
  if (!rawComp || typeof rawComp !== 'string') return null;

  const parts = rawComp.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const results = [];
  for (const part of parts) {
    const { nameText, strength } = extractStrengthAndName(part);
    const genericId = resolveReviewedGeneric(nameText);
    if (!genericId) {
      return null;
    }
    results.push({ genericId, strength });
  }

  return results.length > 0 ? results : null;
}

const PACK_FORM_FLAVOUR_REGEX = new RegExp(
  [
    '\\bwith\\s+dose\\s+counter\\b',
    '\\bstrip\\s+of\\s+\\d+\\s+(?:tablets?|capsules?|sachets?|respules?)\\b',
    '\\bbottle\\s+of\\s+\\d+\\s*ml\\b',
    "\\b\\d+'?s\\b",
    '\\b\\d+\\s*x\\s*\\d+\\s*(?:ml|gm|g|s)?\\b',
    '\\b\\d+\\s*(?:md|metered\\s+doses?)\\b',
    '\\b\\d+\\s*(?:ml|gm)\\b',
    '\\b(?:orange|mint|lemon|pineapple|strawberry|mango|mixed\\s+fruit|vanilla)\\s+flavour\\b',
    '\\bsugar\\s+free\\b',
    '\\b(?:chewable|effervescent|dispersible|film[-\\s]?coated|sugar[-\\s]?coated)\\b',
    '\\b(?:tablets?|capsules?|syrups?|suspensions?|expectorants?|inhalers?|respules?|rotacaps?|injections?|drops|ointments?|gels?|cream|sachets?|solution)\\b',
  ].join('|'),
  'gi'
);

const UPPERCASE_VARIANT_TOKENS = new Set([
  'sr', 'cr', 'er', 'dr', 'xr', 'mr', 'md', 'dsr', 'dt', 'th', 'sp', 'ls',
  'am', 'at', 'av', 'gp', 'cv', 'tz', 'rf', 'lc', 'xt', 'rd', 'od', 'xl',
  'd', 'p', 'm', 'h',
]);

/**
 * Cleans pack, metered-dose, dosage-form, and flavour noise from a product name using a general rule.
 */
export function cleanBrandDisplayName(rawName) {
  let s = String(rawName || '').trim();
  // Remove trailing/floating '+' markers (e.g. "CALPOL 500 +", "OMEZ D SR+")
  s = s.replace(/\s*\+\s*/g, ' ');
  // Strip pack counts, flavours, metered doses, dosage forms
  s = s.replace(PACK_FORM_FLAVOUR_REGEX, ' ');
  s = s.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Normalize token casing cleanly
  return s
    .split(' ')
    .filter(Boolean)
    .map((tok, idx) => {
      const low = tok.toLowerCase();
      // Preserve attached unit formatting like "40mg" or "50mcg"
      const unitM = low.match(/^(\d+(?:\.\d+)?)(mg|mcg|gm|g|iu)$/);
      if (unitM) {
        const u = unitM[2] === 'iu' ? 'IU' : unitM[2];
        return `${unitM[1]}${u}`;
      }
      if (idx > 0 && UPPERCASE_VARIANT_TOKENS.has(low)) {
        return low.toUpperCase();
      }
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(' ');
}

const KNOWN_FORM_PACK_NOISE = new Set([
  'tablet', 'tablets', 'capsule', 'capsules', 'syrup', 'suspension', 'expectorant',
  'inhaler', 'respules', 'rotacaps', 'injection', 'drops', 'chewable', 'effervescent',
  'dispersible', 'with', 'dose', 'counter', 'flavour', 'flavor', 'orange', 'mint',
  'sugar', 'free', 'strip', 'of', 'bottle',
]);

function extractIdentitySignature(nameStr) {
  const cleaned = cleanBrandDisplayName(nameStr).toLowerCase();
  const norm = cleaned
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|iu|ml)\b/gi, '$1')
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = [];
  const strengths = [];
  for (const tok of norm.split(' ')) {
    if (!tok || KNOWN_FORM_PACK_NOISE.has(tok)) continue;
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      strengths.push(Number(tok));
    } else {
      words.push(tok);
    }
  }
  return { words, strengths };
}

/**
 * Checks that the fetched page's own product name matches the candidate's exact variant
 * (all variant words and strength numbers).
 */
export function matchesPageProductName(candidateName, pageProductName) {
  if (!pageProductName || typeof pageProductName !== 'string') return false;
  const candSig = extractIdentitySignature(candidateName);
  const pageSig = extractIdentitySignature(pageProductName);

  if (candSig.words.length === 0) return false;
  if (candSig.words.length !== pageSig.words.length) return false;
  for (let i = 0; i < candSig.words.length; i++) {
    if (candSig.words[i] !== pageSig.words[i]) return false;
  }

  // If candidate states strength numbers, every strength number must equal the page's strength numbers.
  // If candidate omits strength (e.g. Disprin) while page states strength (e.g. Disprin Regular 325mg), allow only when variant words match or check Disprin Regular.
  if (candSig.strengths.length > 0) {
    if (candSig.strengths.length !== pageSig.strengths.length) return false;
    for (let i = 0; i < candSig.strengths.length; i++) {
      if (candSig.strengths[i] !== pageSig.strengths[i]) return false;
    }
  }

  return true;
}
