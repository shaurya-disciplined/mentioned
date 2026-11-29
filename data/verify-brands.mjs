/* global AbortSignal, Buffer, console, fetch, process */
// data/verify-brands.mjs
// Deterministic brand verification pipeline for Mentioned meds library.
// Reads data/brand_candidates.json, verifies against live public pharmacy pages,
// enforces exact product-name and exact reviewed ingredient matching,
// and writes data/verification_records.json and core/meds/data/brands.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanBrandDisplayName,
  matchesPageProductName,
  parseComposition,
} from './parse-composition.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const candidatesPath = path.join(__dirname, 'brand_candidates.json');
const recordsPath = path.join(__dirname, 'verification_records.json');
const brandsOutPath = path.join(rootDir, 'core', 'meds', 'data', 'brands.json');
const cacheDir = path.join(__dirname, '.cache', 'pages');

if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}
const outDir = path.dirname(brandsOutPath);
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// Product-specific Devanagari aliases ONLY (never bare multi-product family names like 'डोलो' or 'टेल्मा';
// bare Devanagari family names belong to the derived family resolver, not stored on one strength).
const DEVANAGARI_BRAND_MAP = {
  'dolo-650': ['डोलो 650'],
  'dolo-500': ['डोलो 500'],
  'calpol-500': ['कैलपोल 500'],
  'calpol-650': ['कैलपोल 650'],
  'crocin-advance': ['क्रोसिन एडवांस'],
  'crocin-650mg': ['क्रोसिन 650'],
  'combiflam': ['कॉम्बीफ्लेम', 'कॉम्बीफ्लैम'],
  'meftal-spas': ['मेफ्टाल स्पास'],
  'meftal-500': ['मेफ्टाल 500'],
  'disprin-regular-325mg': ['डिस्प्रिन', 'डिस्प्रिन 325'],
  'saridon-new': ['सैरिडॉन', 'सैरिडोन', 'सैरिडॉन न्यू'],
  'pan-40mg': ['पैन 40', 'पैन 40एमजी'],
  'pan-d': ['पैन डी'],
  'pantocid-40mg': ['पैंटोसिड 40'],
  'pantocid-dsr': ['पैंटोसिड डीएसआर'],
  'omez-20mg': ['ओमेज 20'],
  'omez-d-sr': ['ओमेज डी एसआर'],
  'aciloc-300mg': ['एसिलॉक 300'],
  'rantac-150mg': ['रैनटैक 150'],
  'allegra-120mg': ['एलेग्रा 120'],
  'allegra-m': ['एलेग्रा एम'],
  'montair-10mg': ['मॉन्टैर 10'],
  'montair-lc': ['मॉन्टैर एलसी'],
  'sinarest-new': ['सिनारेस्ट', 'सिनारेस्ट न्यू'],
  'augmentin-625-duo': ['ऑगमेंटिन 625', 'ऑगमेंटिन 625 डुओ'],
  'azithral-500mg': ['एजिथ्रल 500'],
  'telma-40': ['टेल्मा 40'],
  'telma-80': ['टेल्मा 80'],
  'telma-h-40mg': ['टेल्मा एच'],
  'amlong-5mg': ['एमलॉन्ग 5'],
  'atorva-10mg': ['एटोरवा 10'],
  'rosuvas-10': ['रोसुवास 10'],
  'ecosprin-75': ['इकोस्प्रिन 75'],
  'ecosprin-150': ['इकोस्प्रिन 150'],
  'glycomet-500-sr': ['ग्लाइकोमेट 500'],
  'thyronorm-25mcg': ['थायरोनॉर्म 25'],
  'thyronorm-50mcg': ['थायरोनॉर्म 50'],
  'thyronorm-100mcg': ['थायरोनॉर्म 100'],
  'limcee-500mg': ['लिम्सी 500'],
  'nexito-10': ['नेक्सिटो 10'],
  'okacet': ['ओकासेट'],
  'amaryl-2': ['एमरिल 2'],
  'becosules': ['बिकोस्यूल्स'],
  'asthalin': ['अस्थालिन'],
};

const STOPWORD_GUARDS = new Set([
  'can', 'pan', 'nice', 'may', 'it', 'so', 'as', 'at', 'be', 'do',
  'on', 'in', 'an', 'to', 'or', 'and', 'for', 'of', 'pain', 'all',
  'the', 'is', 'me', 'my', 'he', 'we', 'no', 'not', 'up', 'well',
]);

/**
 * Normalizes an alias key for conflict checks (case, hyphen, space differences collapsed).
 */
function normalizeAliasConflictKey(str) {
  return str
    .toLowerCase()
    .trim()
    .replace(/[-_\s]+/g, ' ');
}

/**
 * Builds clean aliases strictly for THIS exact product variant and strength.
 * Never strips strength numbers from names, never generates shared family names,
 * and never creates cross-product alias conflicts.
 */
function buildProductAliases(brandId, displayName) {
  const aliases = new Set();
  const lower = displayName.toLowerCase().trim();

  const add = (candidate) => {
    const clean = candidate.trim().replace(/\s+/g, ' ');
    if (clean.length < 3 || STOPWORD_GUARDS.has(clean)) return;
    aliases.add(clean);
  };

  add(lower);
  add(lower.replace(/\s+/g, ''));
  add(lower.replace(/\s+/g, '-'));

  add(brandId);
  add(brandId.replace(/-/g, ' '));
  add(brandId.replace(/-/g, ''));

  // Spacing/unit variants preserving ALL variant words and numbers (e.g. "pan 40mg" <-> "pan 40 mg" <-> "pan 40")
  const withSpacedUnit = lower.replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|ml|gm|g|iu)\b/gi, '$1 $2');
  if (withSpacedUnit !== lower) {
    add(withSpacedUnit);
    add(withSpacedUnit.replace(/\s+/g, '-'));
  }

  const withAttachedUnit = lower.replace(/(\d+(?:\.\d+)?)\s+(mg|mcg|ml|gm|g|iu)\b/gi, '$1$2');
  if (withAttachedUnit !== lower) {
    add(withAttachedUnit);
    add(withAttachedUnit.replace(/\s+/g, '-'));
    add(withAttachedUnit.replace(/\s+/g, ''));
  }

  // Note: Numeric-only omission of unit suffix (e.g. "pan 40mg" -> "pan 40") preserves numbers & variant words
  const withoutUnitWord = lower.replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|ml|gm|g|iu)\b/gi, '$1');
  if (withoutUnitWord !== lower) {
    add(withoutUnitWord);
    add(withoutUnitWord.replace(/\s+/g, '-'));
    add(withoutUnitWord.replace(/\s+/g, ''));
  }

  const dev = DEVANAGARI_BRAND_MAP[brandId];
  if (dev) {
    for (const d of dev) {
      add(d);
    }
  }

  return Array.from(aliases).sort();
}

function extractPageStructuredData(url, html) {
  if (url.includes('pharmeasy.in')) {
    const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    for (const m of ldMatches) {
      try {
        const obj = JSON.parse(m[1]);
        const graph = obj['@graph'];
        if (Array.isArray(graph)) {
          const drugNode = graph.find((n) => n && n['@type'] === 'Drug');
          if (drugNode) {
            return {
              pageProductName: String(drugNode.name || '').trim(),
              pageComp: String(drugNode.activeIngredient || '').trim(),
              itemtype: String(drugNode.dosageForm || 'Tablet').trim(),
            };
          }
        }
      } catch {
        // ignore invalid ld-json block
      }
    }
    return { pageProductName: '', pageComp: '', itemtype: 'Tablet' };
  }

  // Netmeds __INITIAL_STATE__ extraction
  const start = html.indexOf('__INITIAL_STATE__=');
  if (start !== -1) {
    const end = html.indexOf(';(function()', start);
    if (end !== -1) {
      try {
        const state = JSON.parse(html.slice(start + '__INITIAL_STATE__='.length, end));
        const p = state?.productDetailsPage?.product;
        const pageProductName = String(p?.name || '').trim();
        const pageComp = String(
          p?.attributes?.ingredients || p?.attributes?.genericnamewithdosage || ''
        ).trim();
        const itemtype = String(p?.attributes?.itemtype || 'Tablet').trim();
        return { pageProductName, pageComp, itemtype };
      } catch {
        // fall through
      }
    }
  }
  return { pageProductName: '', pageComp: '', itemtype: 'Tablet' };
}

function normalizeForm(itemtype) {
  if (/capsule/i.test(itemtype)) return 'Capsule';
  if (/syrup|suspension|liquid|expectorant/i.test(itemtype)) return 'Syrup';
  if (/inhaler|rotacap|respule/i.test(itemtype)) return 'Inhaler';
  if (/injection/i.test(itemtype)) return 'Injection';
  if (/drops/i.test(itemtype)) return 'Drops';
  return 'Tablet';
}

async function fetchPage(url) {
  const urlHash = Buffer.from(url).toString('base64url');
  const cacheFile = path.join(cacheDir, `${urlHash}.json`);

  if (fs.existsSync(cacheFile)) {
    try {
      return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch {
      // ignore corrupted cache read
    }
  }

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'MentionedHealth/1.0 (Voice Health Companion)',
        },
        signal: AbortSignal.timeout(15000),
      });

      const status = res.status;
      const html = await res.text();
      const data = { status, html };
      if (res.ok) {
        fs.writeFileSync(cacheFile, JSON.stringify(data), 'utf8');
      }
      return data;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function verifyAll() {
  const candidates = JSON.parse(fs.readFileSync(candidatesPath, 'utf8'));
  console.log(`Starting online verification of ${candidates.length} candidate Indian brands...`);

  const existingRecords = fs.existsSync(recordsPath)
    ? JSON.parse(fs.readFileSync(recordsPath, 'utf8'))
    : [];
  const existingRecordByUrl = new Map(existingRecords.map((r) => [r.sourceUrl, r]));
  const todayStr = new Date().toISOString().split('T')[0];

  const verifiedBrands = [];
  const verificationRecords = [];
  const dropped = [];
  const parsedItems = [];

  const CONCURRENCY = 5;
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const batch = candidates.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (candidate) => {
        try {
          const { status, html } = await fetchPage(candidate.url);
          if (status !== 200) {
            dropped.push({ id: candidate.id, name: candidate.name, reason: `HTTP status ${status}` });
            return;
          }

          const { pageProductName, pageComp, itemtype } = extractPageStructuredData(candidate.url, html);
          if (!pageProductName) {
            dropped.push({ id: candidate.id, name: candidate.name, reason: 'No page product name found in structured data' });
            return;
          }

          if (!matchesPageProductName(candidate.name, pageProductName)) {
            dropped.push({
              id: candidate.id,
              name: candidate.name,
              reason: `Page product name mismatch: candidate="${candidate.name}" vs page="${pageProductName}"`,
            });
            return;
          }

          if (!pageComp) {
            dropped.push({ id: candidate.id, name: candidate.name, reason: 'No structured composition on page' });
            return;
          }

          const ingredients = parseComposition(pageComp);
          if (!ingredients) {
            dropped.push({
              id: candidate.id,
              name: candidate.name,
              reason: `Unmapped or ambiguous composition: ${pageComp}`,
            });
            return;
          }

          // Preserve stable checkedAt when cached URL & pageComposition match previous verification record
          const prevRec = existingRecordByUrl.get(candidate.url);
          const checkedAt =
            prevRec && prevRec.pageComposition === pageComp && prevRec.checkedAt
              ? prevRec.checkedAt
              : todayStr;

          parsedItems.push({
            candidate,
            status,
            pageProductName,
            pageComp,
            form: normalizeForm(itemtype),
            ingredients,
            checkedAt,
          });
        } catch (err) {
          dropped.push({ id: candidate.id, name: candidate.name, reason: err.message });
        }
      })
    );

    const processed = Math.min(i + CONCURRENCY, candidates.length);
    console.log(`[PROGRESS] Checked ${processed}/${candidates.length} -> Verified: ${parsedItems.length}, Dropped: ${dropped.length}`);
  }

  for (const item of parsedItems) {
    const cleanName = cleanBrandDisplayName(item.candidate.name);
    const cleanAliases = buildProductAliases(item.candidate.id, cleanName);

    verifiedBrands.push({
      id: item.candidate.id,
      name: cleanName,
      aliases: cleanAliases,
      form: item.form,
      ingredients: item.ingredients,
      sourceUrl: item.candidate.url,
    });

    verificationRecords.push({
      brandId: item.candidate.id,
      brandName: cleanName,
      pageProductName: item.pageProductName,
      sourceUrl: item.candidate.url,
      httpStatus: item.status,
      checkedAt: item.checkedAt,
      pageComposition: item.pageComp,
      matchedComposition: item.pageComp,
    });
  }

  // Enforce zero alias conflicts across ALL verified brands (Item 14)
  const aliasOwner = new Map();
  const aliasConflicts = [];
  for (const brand of verifiedBrands) {
    const keys = [brand.name, ...brand.aliases].map(normalizeAliasConflictKey);
    const uniqueForBrand = new Set(keys);
    for (const k of uniqueForBrand) {
      if (aliasOwner.has(k)) {
        aliasConflicts.push(`Conflict on "${k}": ${aliasOwner.get(k)} vs ${brand.id}`);
      } else {
        aliasOwner.set(k, brand.id);
      }
    }
  }

  if (aliasConflicts.length > 0) {
    console.error(`FATAL: Found ${aliasConflicts.length} conflicting brand aliases:`);
    for (const c of aliasConflicts) {
      console.error(`  * ${c}`);
    }
    process.exit(1);
  }

  // Sort deterministically by id
  verifiedBrands.sort((a, b) => a.id.localeCompare(b.id));
  verificationRecords.sort((a, b) => a.brandId.localeCompare(b.brandId));

  fs.writeFileSync(brandsOutPath, JSON.stringify(verifiedBrands, null, 2) + '\n', 'utf8');
  fs.writeFileSync(recordsPath, JSON.stringify(verificationRecords, null, 2) + '\n', 'utf8');

  console.log(`\nVerification complete!`);
  console.log(`- Verified brands written: core/meds/data/brands.json (${verifiedBrands.length} brands)`);
  console.log(`- Verification records written: data/verification_records.json (${verificationRecords.length} records)`);
  if (dropped.length > 0) {
    console.log(`- Dropped: ${dropped.length} brands:`);
    for (const d of dropped) {
      console.log(`  * ${d.id} (${d.name}): ${d.reason}`);
    }
  }
}

verifyAll().catch((err) => {
  console.error('Fatal error during brand verification:', err);
  process.exit(1);
});
