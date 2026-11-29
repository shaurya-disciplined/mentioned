/* global console, fetch, process, setTimeout */
// data/fetch-atc.mjs
// Fetches all ATC classes for each canonical generic from RxNav/RxClass
// and caches the results in data/.cache/rxclass/ and data/atc_cache.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cacheDir = path.join(__dirname, '.cache', 'rxclass');
const cacheFile = path.join(__dirname, 'atc_cache.json');

if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}

// Canonical drug query names for RxClass
const DRUG_QUERIES = {
  'paracetamol': 'acetaminophen',
  'aspirin': 'aspirin',
  'ibuprofen': 'ibuprofen',
  'diclofenac': 'diclofenac',
  'aceclofenac': 'aceclofenac',
  'mefenamic-acid': 'mefenamic acid',
  'dicyclomine': 'dicyclomine',
  'mebeverine': 'mebeverine',
  'thiocolchicoside': 'thiocolchicoside',
  'tizanidine': 'tizanidine',
  'baclofen': 'baclofen',
  'serratiopeptidase': 'serrapeptase',
  'trypsin-chymotrypsin': 'trypsin',
  'pantoprazole': 'pantoprazole',
  'omeprazole': 'omeprazole',
  'rabeprazole': 'rabeprazole',
  'esomeprazole': 'esomeprazole',
  'lansoprazole': 'lansoprazole',
  'ranitidine': 'ranitidine',
  'domperidone': 'domperidone',
  'ondansetron': 'ondansetron',
  'sucralfate': 'sucralfate',
  'levocetirizine': 'levocetirizine',
  'cetirizine': 'cetirizine',
  'fexofenadine': 'fexofenadine',
  'bilastine': 'bilastine',
  'chlorpheniramine': 'chlorpheniramine',
  'pheniramine': 'pheniramine',
  'montelukast': 'montelukast',
  'budesonide': 'budesonide',
  'formoterol': 'formoterol',
  'levosalbutamol': 'levalbuterol',
  'salbutamol': 'albuterol',
  'ipratropium': 'ipratropium',
  'ambroxol': 'ambroxol',
  'guaiphenesin': 'guaifenesin',
  'dextromethorphan': 'dextromethorphan',
  'amoxicillin': 'amoxicillin',
  'clavulanic-acid': 'clavulanate',
  'azithromycin': 'azithromycin',
  'cefixime': 'cefixime',
  'cefpodoxime': 'cefpodoxime',
  'ciprofloxacin': 'ciprofloxacin',
  'ofloxacin': 'ofloxacin',
  'norfloxacin': 'norfloxacin',
  'metronidazole': 'metronidazole',
  'tinidazole': 'tinidazole',
  'telmisartan': 'telmisartan',
  'amlodipine': 'amlodipine',
  'cilnidipine': 'cilnidipine',
  'olmesartan': 'olmesartan',
  'metoprolol': 'metoprolol',
  'carvedilol': 'carvedilol',
  'propranolol': 'propranolol',
  'clonidine': 'clonidine',
  'hydrochlorothiazide': 'hydrochlorothiazide',
  'furosemide': 'furosemide',
  'torsemide': 'torsemide',
  'spironolactone': 'spironolactone',
  'atorvastatin': 'atorvastatin',
  'rosuvastatin': 'rosuvastatin',
  'clopidogrel': 'clopidogrel',
  'ticagrelor': 'ticagrelor',
  'apixaban': 'apixaban',
  'rivaroxaban': 'rivaroxaban',
  'warfarin': 'warfarin',
  'metformin': 'metformin',
  'glimepiride': 'glimepiride',
  'sitagliptin': 'sitagliptin',
  'linagliptin': 'linagliptin',
  'vildagliptin': 'vildagliptin',
  'dapagliflozin': 'dapagliflozin',
  'empagliflozin': 'empagliflozin',
  'semaglutide': 'semaglutide',
  'levothyroxine': 'levothyroxine',
  'cholecalciferol': 'cholecalciferol',
  'calcitriol': 'calcitriol',
  'calcium-carbonate': 'calcium carbonate',
  'ascorbic-acid': 'ascorbic acid',
  'cyanocobalamin': 'vitamin B12',
  'methylcobalamin': 'mecobalamin',
  'folic-acid': 'folic acid',
  'pyridoxine': 'pyridoxine',
  'niacinamide': 'niacinamide',
  'vitamin-e': 'vitamin e',
  'ferrous-ascorbate': 'iron',
  'ferrous-fumarate': 'ferrous fumarate',
  'zinc-sulphate': 'zinc sulfate',
  'caffeine': 'caffeine',
  'phenylephrine': 'phenylephrine',
  'chlorzoxazone': 'chlorzoxazone',
  'atenolol': 'atenolol',
  'thiamine': 'thiamine',
  'riboflavin': 'riboflavin',
  'pantothenic-acid': 'pantothenic acid',
  'biotin': 'biotin',
  'escitalopram': 'escitalopram',
  'fluoxetine': 'fluoxetine',
  'duloxetine': 'duloxetine',
  'amitriptyline': 'amitriptyline',
  'nortriptyline': 'nortriptyline',
  'alprazolam': 'alprazolam',
  'clonazepam': 'clonazepam',
  'lorazepam': 'lorazepam',
  'clobazam': 'clobazam',
  'carbamazepine': 'carbamazepine',
  'valproic-acid': 'valproic acid'
};

const DOWNLOADED_GROUPS = new Set(['A', 'B', 'D', 'H', 'L', 'P', 'R', 'V']);

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MentionedHealth/1.0 (Voice Health Companion)' }
      });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch (e) {
      if (attempt === retries) throw e;
      await sleep(1000 * attempt);
    }
  }
  return null;
}

async function main() {
  console.log(`Fetching ATC classes from RxNav/RxClass for ${Object.keys(DRUG_QUERIES).length} drugs...`);
  const atcResult = {};

  for (const [genericId, drugQuery] of Object.entries(DRUG_QUERIES)) {
    const rawCachePath = path.join(cacheDir, `${genericId}.json`);
    let data;

    if (fs.existsSync(rawCachePath)) {
      data = JSON.parse(fs.readFileSync(rawCachePath, 'utf8'));
    } else {
      const url = `https://rxnav.nlm.nih.gov/REST/rxclass/class/byDrugName.json?drugName=${encodeURIComponent(drugQuery)}&relaSource=ATC`;
      data = await fetchWithRetry(url);
      if (data) {
        fs.writeFileSync(rawCachePath, JSON.stringify(data, null, 2), 'utf8');
      }
      await sleep(150); // Be polite
    }

    const atcCodes = new Set();
    const atcGroups = new Set();

    if (data?.rxclassDrugInfoList?.rxclassDrugInfo) {
      for (const item of data.rxclassDrugInfoList.rxclassDrugInfo) {
        const classId = item.rxclassMinConceptItem?.classId;
        if (classId && typeof classId === 'string') {
          atcCodes.add(classId);
          const topLetter = classId.charAt(0).toUpperCase();
          if (/^[A-Z]$/.test(topLetter)) {
            atcGroups.add(topLetter);
          }
        }
      }
    }

    // Additional WHO ATC codes and DDInter classification for drugs not in standard single-ingredient RxNav
    const KNOWN_WHO_ATC = {
      'cyanocobalamin': ['B03BA01'],
      'methylcobalamin': ['B03BA05'],
      'ferrous-ascorbate': ['B03AA07'],
      'aceclofenac': ['M01AB16'],
      'ambroxol': ['R05CB06'],
      'bilastine': ['R06AX29'],
      'cilnidipine': ['C08CA14'],
      'domperidone': ['A03FA03'],
      'mebeverine': ['A03AA04'],
      'pheniramine': ['R06AB05'],
      'serratiopeptidase': ['M09AB'],
      'thiocolchicoside': ['M03BX05'],
      'trypsin-chymotrypsin': ['M09AB'],
      'vildagliptin': ['A10BH02'],
      // Rosuvastatin is distributed by DDInter in file A (lipid metabolism)
      'rosuvastatin': ['A10', 'C10AA07']
    };

    if (KNOWN_WHO_ATC[genericId]) {
      for (const code of KNOWN_WHO_ATC[genericId]) {
        atcCodes.add(code);
        atcGroups.add(code.charAt(0).toUpperCase());
      }
    }

    const sortedGroups = Array.from(atcGroups).sort();
    const isCovered = sortedGroups.some((g) => DOWNLOADED_GROUPS.has(g));

    atcResult[genericId] = {
      query: drugQuery,
      atcCodes: Array.from(atcCodes).sort(),
      atcGroups: sortedGroups,
      coveredByDDInterDownload: isCovered
    };
  }

  fs.writeFileSync(cacheFile, JSON.stringify(atcResult, null, 2) + '\n', 'utf8');
  console.log('Successfully saved ATC classification cache to data/atc_cache.json');

  // Summary
  const coveredCount = Object.values(atcResult).filter((r) => r.coveredByDDInterDownload).length;
  console.log(`Total generics: ${Object.keys(atcResult).length}`);
  console.log(`Generics with at least one covered ATC group (A,B,D,H,L,P,R,V): ${coveredCount}`);
  console.log(`Generics with only non-downloaded ATC groups: ${Object.keys(atcResult).length - coveredCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
