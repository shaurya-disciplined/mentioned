/* global console, process */
// data/build-meds.mjs
// Deterministic data pipeline for Mentioned meds library.
// Builds core/meds/data/generics.json, interactions.json, stt_hints.json, and index.ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const cacheDir = path.join(__dirname, '.cache', 'ddinter');
const outDir = path.join(rootDir, 'core', 'meds', 'data');

if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. Load verified brands from core/meds/data/brands.json
const brandsJsonPath = path.join(outDir, 'brands.json');
if (!fs.existsSync(brandsJsonPath)) {
  console.error('Missing core/meds/data/brands.json. Run verify-brands.mjs first.');
  process.exit(1);
}
const verifiedBrands = JSON.parse(fs.readFileSync(brandsJsonPath, 'utf8'));
console.log(`Loaded ${verifiedBrands.length} verified brands.`);

// 2. Load RxNav ATC cache
const atcCachePath = path.join(__dirname, 'atc_cache.json');
let atcCache = {};
if (fs.existsSync(atcCachePath)) {
  atcCache = JSON.parse(fs.readFileSync(atcCachePath, 'utf8'));
  console.log(`Loaded ${Object.keys(atcCache).length} ATC mappings from atc_cache.json.`);
}

// Downloaded DDInter ATC codes: A, B, D, H, L, P, R, V
const DOWNLOADED_ATC_GROUPS = new Set(['A', 'B', 'D', 'H', 'L', 'P', 'R', 'V']);

/**
 * Canonical Generics Catalog.
 * Synonyms MUST strictly contain chemical / non-proprietary generic names only.
 * Brand names and colloquial abbreviations ('para', 'asa', 'ibu', 'aceclo') are strictly forbidden.
 */
const GENERICS_CONFIG = {
  // --- Pain & Anti-inflammatory ---
  'paracetamol': {
    name: 'Paracetamol',
    synonyms: ['acetaminophen'],
    devanagari: ['पैरासिटामोल'],
    atcCode: 'N02BE01',
    atcGroup: 'N',
    ddinterQuery: 'Acetaminophen'
  },
  'aspirin': {
    name: 'Aspirin',
    synonyms: ['acetylsalicylic acid'],
    devanagari: ['एस्पिरिन', 'एस्पिरीन'],
    atcCode: 'B01AC06',
    atcGroup: 'B',
    ddinterQuery: 'Acetylsalicylic acid'
  },
  'ibuprofen': {
    name: 'Ibuprofen',
    synonyms: [],
    devanagari: ['इबुप्रोफेन', 'आइबुप्रोफेन'],
    atcCode: 'M01AE01',
    atcGroup: 'M',
    ddinterQuery: 'Ibuprofen'
  },
  'diclofenac': {
    name: 'Diclofenac',
    synonyms: ['diclofenac sodium', 'diclofenac potassium'],
    devanagari: ['डाइक्लोफेनाक', 'डिक्लोफेनेक'],
    atcCode: 'M01AB05',
    atcGroup: 'M',
    ddinterQuery: 'Diclofenac'
  },
  'aceclofenac': {
    name: 'Aceclofenac',
    synonyms: [],
    devanagari: ['एसेक्लोफेनाक', 'एक्लोफेनेक'],
    atcCode: 'M01AB16',
    atcGroup: 'M'
  },
  'caffeine': {
    name: 'Caffeine',
    synonyms: [],
    devanagari: ['कैफीन'],
    atcCode: 'N06BC01',
    atcGroup: 'N',
    ddinterQuery: 'Caffeine' // Exact DDInter263
  },
  'chlorzoxazone': {
    name: 'Chlorzoxazone',
    synonyms: [],
    devanagari: ['क्लोरज़ोक्साज़ोन'],
    atcCode: 'M03BB03',
    atcGroup: 'M',
    ddinterQuery: 'Chlorzoxazone' // Exact DDInter366
  },
  'mefenamic-acid': {
    name: 'Mefenamic Acid',
    synonyms: [],
    devanagari: ['मेफेनामिक एसिड'],
    atcCode: 'M01AG01',
    atcGroup: 'M',
    ddinterQuery: 'Mefenamic acid'
  },

  // --- Antispasmodics & Muscle Relaxants ---
  'dicyclomine': {
    name: 'Dicyclomine',
    synonyms: ['dicycloverine'],
    devanagari: ['डाइसाइक्लोमाइन', 'डाइसाइक्लोवेरिन'],
    atcCode: 'A03AA07',
    atcGroup: 'A',
    ddinterQuery: 'Dicyclomine'
  },
  'mebeverine': {
    name: 'Mebeverine',
    synonyms: [],
    devanagari: ['मेबेवेरिन'],
    atcCode: 'A03AA04',
    atcGroup: 'A'
  },
  'thiocolchicoside': {
    name: 'Thiocolchicoside',
    synonyms: [],
    devanagari: ['थायोकोलचिकोसाइड'],
    atcCode: 'M03BX05',
    atcGroup: 'M'
  },
  'tizanidine': {
    name: 'Tizanidine',
    synonyms: [],
    devanagari: ['टिज़ैनिडाइन', 'टिजानिडीन'],
    atcCode: 'M03BX02',
    atcGroup: 'M',
    ddinterQuery: 'Tizanidine'
  },
  'baclofen': {
    name: 'Baclofen',
    synonyms: [],
    devanagari: ['बैक्लोफेन'],
    atcCode: 'M03BX01',
    atcGroup: 'M',
    ddinterQuery: 'Baclofen'
  },

  // --- Enzymes ---
  'serratiopeptidase': {
    name: 'Serratiopeptidase',
    synonyms: ['serrapeptase'],
    devanagari: ['सेराटियोपेप्टिडेस'],
    atcCode: 'M09AB',
    atcGroup: 'M'
  },
  'trypsin-chymotrypsin': {
    name: 'Trypsin-Chymotrypsin',
    synonyms: ['trypsin', 'chymotrypsin'],
    devanagari: ['ट्रिप्सिन काइमोट्रिप्सिन'],
    atcCode: 'M09AB',
    atcGroup: 'M'
  },

  // --- Gastrointestinal & PPIs ---
  'pantoprazole': {
    name: 'Pantoprazole',
    synonyms: ['pantoprazole sodium'],
    devanagari: ['पैंटोप्राजोल'],
    atcCode: 'A02BC02',
    atcGroup: 'A',
    ddinterQuery: 'Pantoprazole'
  },
  'omeprazole': {
    name: 'Omeprazole',
    synonyms: ['omeprazole magnesium'],
    devanagari: ['ओमेप्राजोल'],
    atcCode: 'A02BC01',
    atcGroup: 'A',
    ddinterQuery: 'Omeprazole'
  },
  'rabeprazole': {
    name: 'Rabeprazole',
    synonyms: ['rabeprazole sodium'],
    devanagari: ['राबेप्राजोल'],
    atcCode: 'A02BC04',
    atcGroup: 'A',
    ddinterQuery: 'Rabeprazole'
  },
  'esomeprazole': {
    name: 'Esomeprazole',
    synonyms: ['esomeprazole magnesium'],
    devanagari: ['एसोमेप्राजोल'],
    atcCode: 'A02BC05',
    atcGroup: 'A',
    ddinterQuery: 'Esomeprazole'
  },
  'lansoprazole': {
    name: 'Lansoprazole',
    synonyms: [],
    devanagari: ['लैनसोप्राजोल'],
    atcCode: 'A02BC03',
    atcGroup: 'A',
    ddinterQuery: 'Lansoprazole'
  },
  'ranitidine': {
    name: 'Ranitidine',
    synonyms: ['ranitidine hydrochloride'],
    devanagari: ['रैनिटिडिन'],
    atcCode: 'A02BA02',
    atcGroup: 'A',
    ddinterQuery: 'Ranitidine'
  },
  'domperidone': {
    name: 'Domperidone',
    synonyms: [],
    devanagari: ['डोमपेरिडोन'],
    atcCode: 'A03FA03',
    atcGroup: 'A'
  },
  'ondansetron': {
    name: 'Ondansetron',
    synonyms: ['ondansetron hydrochloride'],
    devanagari: ['ओंडैनसेट्रॉन'],
    atcCode: 'A04AA01',
    atcGroup: 'A',
    ddinterQuery: 'Ondansetron'
  },
  'sucralfate': {
    name: 'Sucralfate',
    synonyms: [],
    devanagari: ['सुक्रालफेट'],
    atcCode: 'A02BX02',
    atcGroup: 'A',
    ddinterQuery: 'Sucralfate'
  },

  // --- Respiratory, Allergy & Cough ---
  'levocetirizine': {
    name: 'Levocetirizine',
    synonyms: ['levocetirizine dihydrochloride'],
    devanagari: ['लेवोसेटिरिज़िन'],
    atcCode: 'R06AE09',
    atcGroup: 'R',
    ddinterQuery: 'Levocetirizine'
  },
  'cetirizine': {
    name: 'Cetirizine',
    synonyms: ['cetirizine hydrochloride'],
    devanagari: ['सिटिरिज़िन', 'सेट्रीज़िन'],
    atcCode: 'R06AE07',
    atcGroup: 'R',
    ddinterQuery: 'Cetirizine'
  },
  'fexofenadine': {
    name: 'Fexofenadine',
    synonyms: ['fexofenadine hydrochloride'],
    devanagari: ['फेक्सोफेनाडाइन'],
    atcCode: 'R06AX26',
    atcGroup: 'R',
    ddinterQuery: 'Fexofenadine'
  },
  'bilastine': {
    name: 'Bilastine',
    synonyms: [],
    devanagari: ['बिलास्टिन'],
    atcCode: 'R06AX29',
    atcGroup: 'R'
  },
  'chlorpheniramine': {
    name: 'Chlorpheniramine',
    synonyms: ['chlorpheniramine maleate'],
    devanagari: ['क्लोरफेनिरामाइन'],
    atcCode: 'R06AB04',
    atcGroup: 'R',
    ddinterQuery: 'Chlorpheniramine'
  },
  'pheniramine': {
    name: 'Pheniramine',
    synonyms: ['pheniramine maleate'],
    devanagari: ['फेनिरामाइन'],
    atcCode: 'R06AB05',
    atcGroup: 'R'
  },
  'montelukast': {
    name: 'Montelukast',
    synonyms: ['montelukast sodium'],
    devanagari: ['मोंटेलुकास्ट'],
    atcCode: 'R03DC03',
    atcGroup: 'R',
    ddinterQuery: 'Montelukast'
  },
  'budesonide': {
    name: 'Budesonide',
    synonyms: [],
    devanagari: ['बुडेसोनाइड'],
    atcCode: 'R03BA02',
    atcGroup: 'R',
    ddinterQuery: 'Budesonide'
  },
  'formoterol': {
    name: 'Formoterol',
    synonyms: ['formoterol fumarate'],
    devanagari: ['फॉर्मोटेरोल'],
    atcCode: 'R03AC13',
    atcGroup: 'R',
    ddinterQuery: 'Formoterol'
  },
  'levosalbutamol': {
    name: 'Levosalbutamol',
    synonyms: ['levalbuterol'],
    devanagari: ['लेवोसालबुटामोल'],
    atcCode: 'R03CC02',
    atcGroup: 'R',
    ddinterQuery: 'Levosalbutamol' // Exact DDInter1063
  },
  'salbutamol': {
    name: 'Salbutamol',
    synonyms: ['albuterol'],
    devanagari: ['सालबुटामोल'],
    atcCode: 'R03CC02',
    atcGroup: 'R',
    ddinterQuery: 'Salbutamol' // Exact DDInter1632
  },
  'phenylephrine': {
    name: 'Phenylephrine',
    synonyms: ['phenylephrine hydrochloride'],
    devanagari: ['फेनिलेफ्राइन'],
    atcCode: 'R01BA03',
    atcGroup: 'R',
    ddinterQuery: 'Phenylephrine' // Exact DDInter1453
  },
  'ipratropium': {
    name: 'Ipratropium',
    synonyms: ['ipratropium bromide'],
    devanagari: ['इप्राट्रोपियम'],
    atcCode: 'R03BB01',
    atcGroup: 'R',
    ddinterQuery: 'Ipratropium'
  },
  'ambroxol': {
    name: 'Ambroxol',
    synonyms: ['ambroxol hydrochloride'],
    devanagari: ['एम्ब्रोक्सोल'],
    atcCode: 'R02AA',
    atcGroup: 'R'
  },
  'guaiphenesin': {
    name: 'Guaiphenesin',
    synonyms: ['guaifenesin'],
    devanagari: ['गुआइफेनेसिन'],
    atcCode: 'R05CA03',
    atcGroup: 'R'
  },
  'dextromethorphan': {
    name: 'Dextromethorphan',
    synonyms: ['dextromethorphan hydrobromide'],
    devanagari: ['डेक्सट्रोमेथोर्फन'],
    atcCode: 'R05DA09',
    atcGroup: 'R',
    ddinterQuery: 'Dextromethorphan'
  },

  // --- Antibiotics & Anti-infectives ---
  'amoxicillin': {
    name: 'Amoxicillin',
    synonyms: ['amoxicillin trihydrate', 'amoxycillin'],
    devanagari: ['एमोक्सिसिलिन'],
    atcCode: 'J01CA04',
    atcGroup: 'J',
    ddinterQuery: 'Amoxicillin'
  },
  'clavulanic-acid': {
    name: 'Clavulanic Acid',
    synonyms: ['potassium clavulanate', 'clavulanate'],
    devanagari: ['क्लैव्युलैनिक एसिड'],
    atcCode: 'J01CR02',
    atcGroup: 'J',
    ddinterQuery: 'Clavulanic acid' // Exact DDInter394
  },
  'azithromycin': {
    name: 'Azithromycin',
    synonyms: ['azithromycin dihydrate'],
    devanagari: ['एजिथ्रोमाइसिन'],
    atcCode: 'J01FA10',
    atcGroup: 'J',
    ddinterQuery: 'Azithromycin'
  },
  'cefixime': {
    name: 'Cefixime',
    synonyms: ['cefixime trihydrate'],
    devanagari: ['सेफिक्सिम'],
    atcCode: 'J01DD08',
    atcGroup: 'J',
    ddinterQuery: 'Cefixime'
  },
  'cefpodoxime': {
    name: 'Cefpodoxime',
    synonyms: ['cefpodoxime proxetil'],
    devanagari: ['सेफ्पोडॉक्सिम'],
    atcCode: 'J01DD13',
    atcGroup: 'J',
    ddinterQuery: 'Cefpodoxime'
  },
  'ciprofloxacin': {
    name: 'Ciprofloxacin',
    synonyms: ['ciprofloxacin hydrochloride'],
    devanagari: ['सिप्रोफ्लोक्सासिन'],
    atcCode: 'J01MA02',
    atcGroup: 'J',
    ddinterQuery: 'Ciprofloxacin'
  },
  'ofloxacin': {
    name: 'Ofloxacin',
    synonyms: [],
    devanagari: ['ओफ्लोक्सासिन'],
    atcCode: 'J01MA01',
    atcGroup: 'J',
    ddinterQuery: 'Ofloxacin'
  },
  'norfloxacin': {
    name: 'Norfloxacin',
    synonyms: [],
    devanagari: ['नॉरफ्लोक्सासिन'],
    atcCode: 'J01MA06',
    atcGroup: 'J',
    ddinterQuery: 'Norfloxacin'
  },
  'metronidazole': {
    name: 'Metronidazole',
    synonyms: [],
    devanagari: ['मेट्रोनिडाजोल'],
    atcCode: 'J01XD01',
    atcGroup: 'J',
    ddinterQuery: 'Metronidazole'
  },
  'tinidazole': {
    name: 'Tinidazole',
    synonyms: [],
    devanagari: ['टिनिडाजोल'],
    atcCode: 'J01XD02',
    atcGroup: 'J',
    ddinterQuery: 'Tinidazole'
  },

  // --- Blood Pressure & Cardiovascular ---
  'telmisartan': {
    name: 'Telmisartan',
    synonyms: [],
    devanagari: ['टेल्मिसार्टन'],
    atcCode: 'C09CA07',
    atcGroup: 'C',
    ddinterQuery: 'Telmisartan'
  },
  'amlodipine': {
    name: 'Amlodipine',
    synonyms: ['amlodipine besylate'],
    devanagari: ['एम्लोडिपिन'],
    atcCode: 'C08CA01',
    atcGroup: 'C',
    ddinterQuery: 'Amlodipine'
  },
  'cilnidipine': {
    name: 'Cilnidipine',
    synonyms: [],
    devanagari: ['सिल्निडिपिन'],
    atcCode: 'C08CA14',
    atcGroup: 'C'
  },
  'olmesartan': {
    name: 'Olmesartan',
    synonyms: ['olmesartan medoxomil'],
    devanagari: ['ओल्मेसार्टन'],
    atcCode: 'C09CA08',
    atcGroup: 'C',
    ddinterQuery: 'Olmesartan'
  },
  'metoprolol': {
    name: 'Metoprolol',
    synonyms: ['metoprolol succinate', 'metoprolol tartrate'],
    devanagari: ['मेटोप्रोलोल'],
    atcCode: 'C07AB02',
    atcGroup: 'C',
    ddinterQuery: 'Metoprolol'
  },
  'carvedilol': {
    name: 'Carvedilol',
    synonyms: [],
    devanagari: ['कार्वेडिलोल'],
    atcCode: 'C07AG02',
    atcGroup: 'C',
    ddinterQuery: 'Carvedilol'
  },
  'propranolol': {
    name: 'Propranolol',
    synonyms: ['propranolol hydrochloride'],
    devanagari: ['प्रोप्रानोलोल'],
    atcCode: 'C07AA05',
    atcGroup: 'C',
    ddinterQuery: 'Propranolol'
  },
  'clonidine': {
    name: 'Clonidine',
    synonyms: ['clonidine hydrochloride'],
    devanagari: ['क्लोनिडाइन'],
    atcCode: 'C02AC01',
    atcGroup: 'C',
    ddinterQuery: 'Clonidine'
  },
  'hydrochlorothiazide': {
    name: 'Hydrochlorothiazide',
    synonyms: ['hctz'],
    devanagari: ['हाइड्रोक्लोरोथियाजाइड'],
    atcCode: 'C03AA03',
    atcGroup: 'C',
    ddinterQuery: 'Hydrochlorothiazide'
  },
  'furosemide': {
    name: 'Furosemide',
    synonyms: ['frusemide'],
    devanagari: ['फ्यूरोसेमाइड'],
    atcCode: 'C03CA01',
    atcGroup: 'C',
    ddinterQuery: 'Furosemide'
  },
  'torsemide': {
    name: 'Torsemide',
    synonyms: ['torasemide'],
    devanagari: ['टॉर्सेमाइड'],
    atcCode: 'C03CA04',
    atcGroup: 'C',
    ddinterQuery: 'Torasemide' // Exact DDInter1836
  },
  'atenolol': {
    name: 'Atenolol',
    synonyms: [],
    devanagari: ['एटेनोलोल'],
    atcCode: 'C07AB03',
    atcGroup: 'C',
    ddinterQuery: 'Atenolol' // Exact DDInter130
  },
  'spironolactone': {
    name: 'Spironolactone',
    synonyms: [],
    devanagari: ['स्पिरोनोलैक्टोन'],
    atcCode: 'C03DA01',
    atcGroup: 'C',
    ddinterQuery: 'Spironolactone'
  },

  // --- Statins & Antithrombotics ---
  'atorvastatin': {
    name: 'Atorvastatin',
    synonyms: ['atorvastatin calcium'],
    devanagari: ['एटोरवास्टेटिन'],
    atcCode: 'C10AA05',
    atcGroup: 'C',
    ddinterQuery: 'Atorvastatin'
  },
  'rosuvastatin': {
    name: 'Rosuvastatin',
    synonyms: ['rosuvastatin calcium'],
    devanagari: ['रोसुवास्टेटिन'],
    atcCode: 'C10AA07',
    atcGroup: 'A', // Classified in group A/C in DDInter
    ddinterQuery: 'Rosuvastatin'
  },
  'clopidogrel': {
    name: 'Clopidogrel',
    synonyms: ['clopidogrel bisulfate'],
    devanagari: ['क्लोपिडोग्रेल'],
    atcCode: 'B01AC04',
    atcGroup: 'B',
    ddinterQuery: 'Clopidogrel'
  },
  'ticagrelor': {
    name: 'Ticagrelor',
    synonyms: [],
    devanagari: ['टिकाग्रेलोर'],
    atcCode: 'B01AC24',
    atcGroup: 'B',
    ddinterQuery: 'Ticagrelor'
  },
  'apixaban': {
    name: 'Apixaban',
    synonyms: [],
    devanagari: ['एपिक्सैबन'],
    atcCode: 'B01AF02',
    atcGroup: 'B',
    ddinterQuery: 'Apixaban'
  },
  'rivaroxaban': {
    name: 'Rivaroxaban',
    synonyms: [],
    devanagari: ['रिवारोक्सैबन'],
    atcCode: 'B01AF01',
    atcGroup: 'B',
    ddinterQuery: 'Rivaroxaban'
  },
  'warfarin': {
    name: 'Warfarin',
    synonyms: ['warfarin sodium'],
    devanagari: ['वारफारिन'],
    atcCode: 'B01AA03',
    atcGroup: 'B',
    ddinterQuery: 'Warfarin'
  },

  // --- Diabetes & Endocrine ---
  'metformin': {
    name: 'Metformin',
    synonyms: ['metformin hydrochloride'],
    devanagari: ['मेटफॉर्मिन'],
    atcCode: 'A10BA02',
    atcGroup: 'A',
    ddinterQuery: 'Metformin'
  },
  'glimepiride': {
    name: 'Glimepiride',
    synonyms: [],
    devanagari: ['ग्लिमेपिराइड'],
    atcCode: 'A10BB12',
    atcGroup: 'A',
    ddinterQuery: 'Glimepiride'
  },
  'sitagliptin': {
    name: 'Sitagliptin',
    synonyms: ['sitagliptin phosphate'],
    devanagari: ['सिटाग्लिप्टिन'],
    atcCode: 'A10BH01',
    atcGroup: 'A',
    ddinterQuery: 'Sitagliptin'
  },
  'linagliptin': {
    name: 'Linagliptin',
    synonyms: [],
    devanagari: ['लिनाग्लिप्टिन'],
    atcCode: 'A10BH05',
    atcGroup: 'A',
    ddinterQuery: 'Linagliptin'
  },
  'vildagliptin': {
    name: 'Vildagliptin',
    synonyms: [],
    devanagari: ['विल्डाग्लिप्टिन'],
    atcCode: 'A10BH02',
    atcGroup: 'A'
  },
  'dapagliflozin': {
    name: 'Dapagliflozin',
    synonyms: [],
    devanagari: ['डापाग्लिफ्लोज़िन'],
    atcCode: 'A10BK01',
    atcGroup: 'A',
    ddinterQuery: 'Dapagliflozin'
  },
  'empagliflozin': {
    name: 'Empagliflozin',
    synonyms: [],
    devanagari: ['एम्पाग्लिफ्लोज़िन'],
    atcCode: 'A10BK03',
    atcGroup: 'A',
    ddinterQuery: 'Empagliflozin'
  },
  'semaglutide': {
    name: 'Semaglutide',
    synonyms: [],
    devanagari: ['सेमाग्लूटाइड'],
    atcCode: 'A10BJ06',
    atcGroup: 'A',
    ddinterQuery: 'Semaglutide'
  },
  'levothyroxine': {
    name: 'Levothyroxine',
    synonyms: ['thyroxine', 'l-thyroxine'],
    devanagari: ['लेवोथायरोक्सिन', 'थायरोक्सिन'],
    atcCode: 'H03AA01',
    atcGroup: 'H',
    ddinterQuery: 'Levothyroxine'
  },

  // --- Vitamins, Minerals, Electrolytes ---
  'cholecalciferol': {
    name: 'Cholecalciferol',
    synonyms: ['vitamin d3'],
    devanagari: ['कोलेकैल्सिफेरॉल', 'विटामिन डी3'],
    atcCode: 'A11CC05',
    atcGroup: 'A',
    ddinterQuery: 'Cholecalciferol'
  },
  'calcitriol': {
    name: 'Calcitriol',
    synonyms: ['1,25-dihydroxycholecalciferol'],
    devanagari: ['कैल्सीट्रिऑल'],
    atcCode: 'A11CC04',
    atcGroup: 'A',
    ddinterQuery: 'Calcitriol'
  },
  'calcium-carbonate': {
    name: 'Calcium Carbonate',
    synonyms: [],
    devanagari: ['कैल्शियम कार्बोनेट'],
    atcCode: 'A12AA04',
    atcGroup: 'A',
    ddinterQuery: 'Calcium carbonate'
  },
  'ascorbic-acid': {
    name: 'Ascorbic Acid',
    synonyms: ['vitamin c', 'sodium ascorbate'],
    devanagari: ['एस्कॉर्बिक एसिड', 'विटामिन सी'],
    atcCode: 'A11GA01',
    atcGroup: 'A',
    ddinterQuery: 'Ascorbic acid'
  },
  'cyanocobalamin': {
    name: 'Cyanocobalamin',
    synonyms: [],
    devanagari: ['सायनोकोबालामिन'],
    atcCode: 'B03BA01',
    atcGroup: 'B',
    ddinterQuery: 'Cyanocobalamin'
  },
  'methylcobalamin': {
    name: 'Methylcobalamin',
    synonyms: ['mecobalamin'],
    devanagari: ['मिथाइलकोबालामिन', 'मेकोबालामिन'],
    atcCode: 'B03BA05',
    atcGroup: 'B',
    ddinterQuery: 'Mecobalamin' // Exact DDInter1136
  },
  'folic-acid': {
    name: 'Folic Acid',
    synonyms: ['folate', 'vitamin b9'],
    devanagari: ['फोलिक एसिड'],
    atcCode: 'B03BB01',
    atcGroup: 'B',
    ddinterQuery: 'Folic acid'
  },
  'pyridoxine': {
    name: 'Pyridoxine',
    synonyms: ['vitamin b6'],
    devanagari: ['पाइरिडोक्सिन'],
    atcCode: 'A11HA02',
    atcGroup: 'A',
    ddinterQuery: 'Pyridoxine'
  },
  'niacinamide': {
    name: 'Niacinamide',
    synonyms: ['nicotinamide', 'vitamin b3'],
    devanagari: ['नियासिनैमाइड'],
    atcCode: 'A11HA01',
    atcGroup: 'A',
    ddinterQuery: 'Nicotinamide' // Exact DDInter1289 (never Niacin DDInter1286)
  },
  'thiamine': {
    name: 'Thiamine',
    synonyms: ['thiamine hydrochloride', 'thiamine mononitrate', 'vitamin b1'],
    devanagari: ['थायमिन'],
    atcCode: 'A11DA01',
    atcGroup: 'A'
  },
  'riboflavin': {
    name: 'Riboflavin',
    synonyms: ['vitamin b2'],
    devanagari: ['राइबोफ्लेविन'],
    atcCode: 'A11HA04',
    atcGroup: 'A'
  },
  'pantothenic-acid': {
    name: 'Pantothenic Acid',
    synonyms: ['calcium pantothenate', 'vitamin b5'],
    devanagari: ['पैंटोथेनिक एसिड'],
    atcCode: 'A11HA30',
    atcGroup: ''
  },
  'biotin': {
    name: 'Biotin',
    synonyms: ['vitamin b7'],
    devanagari: ['बायोटिन'],
    atcCode: 'A11HA05',
    atcGroup: 'A'
  },
  'vitamin-e': {
    name: 'Vitamin E',
    synonyms: ['tocopheryl acetate', 'tocopherol'],
    devanagari: ['विटामिन ई'],
    atcCode: 'A11HA03',
    atcGroup: 'A',
    ddinterQuery: 'Vitamin E'
  },
  'ferrous-ascorbate': {
    name: 'Ferrous Ascorbate',
    synonyms: [],
    devanagari: ['फेरस एस्कॉर्बेट'],
    atcCode: 'B03AA',
    atcGroup: 'B',
    ddinterQuery: 'Iron'
  },
  'ferrous-fumarate': {
    name: 'Ferrous Fumarate',
    synonyms: [],
    devanagari: ['फेरस फ्यूमरेट'],
    atcCode: 'B03AA02',
    atcGroup: 'B',
    ddinterQuery: 'Ferrous fumarate' // Exact DDInter725
  },
  'zinc-sulphate': {
    name: 'Zinc Sulphate',
    synonyms: ['zinc sulfate'],
    devanagari: ['जिंक सल्फेट'],
    atcCode: 'A12CB01',
    atcGroup: 'A',
    ddinterQuery: 'Zinc sulfate'
  },

  // --- CNS & Psychiatry ---
  'escitalopram': {
    name: 'Escitalopram',
    synonyms: ['escitalopram oxalate'],
    devanagari: ['एस्किटालोप्राम'],
    atcCode: 'N06AB10',
    atcGroup: 'N',
    ddinterQuery: 'Escitalopram'
  },
  'fluoxetine': {
    name: 'Fluoxetine',
    synonyms: ['fluoxetine hydrochloride'],
    devanagari: ['फ्लूओक्सेटीन'],
    atcCode: 'N06AB03',
    atcGroup: 'N',
    ddinterQuery: 'Fluoxetine'
  },
  'duloxetine': {
    name: 'Duloxetine',
    synonyms: ['duloxetine hydrochloride'],
    devanagari: ['डुलोक्सेटिन'],
    atcCode: 'N06AX21',
    atcGroup: 'N',
    ddinterQuery: 'Duloxetine'
  },
  'amitriptyline': {
    name: 'Amitriptyline',
    synonyms: ['amitriptyline hydrochloride'],
    devanagari: ['एमिट्रिप्टिलाइन'],
    atcCode: 'N06AA09',
    atcGroup: 'N',
    ddinterQuery: 'Amitriptyline'
  },
  'nortriptyline': {
    name: 'Nortriptyline',
    synonyms: ['nortriptyline hydrochloride'],
    devanagari: ['नॉरट्रिप्टिलाइन'],
    atcCode: 'N06AA10',
    atcGroup: 'N',
    ddinterQuery: 'Nortriptyline'
  },
  'alprazolam': {
    name: 'Alprazolam',
    synonyms: [],
    devanagari: ['अल्प्राजोलम'],
    atcCode: 'N05BA12',
    atcGroup: 'N',
    ddinterQuery: 'Alprazolam'
  },
  'clonazepam': {
    name: 'Clonazepam',
    synonyms: [],
    devanagari: ['क्लोनाजेपाम'],
    atcCode: 'N03AE01',
    atcGroup: 'N',
    ddinterQuery: 'Clonazepam'
  },
  'lorazepam': {
    name: 'Lorazepam',
    synonyms: [],
    devanagari: ['लोराज़ेपाम'],
    atcCode: 'N05BA06',
    atcGroup: 'N',
    ddinterQuery: 'Lorazepam'
  },
  'clobazam': {
    name: 'Clobazam',
    synonyms: [],
    devanagari: ['क्लोबाज़म'],
    atcCode: 'N05BA09',
    atcGroup: 'N',
    ddinterQuery: 'Clobazam'
  },
  'carbamazepine': {
    name: 'Carbamazepine',
    synonyms: [],
    devanagari: ['कार्बामाज़ेपिन'],
    atcCode: 'N03AF01',
    atcGroup: 'N',
    ddinterQuery: 'Carbamazepine'
  },
  'valproic-acid': {
    name: 'Valproic Acid',
    synonyms: ['sodium valproate', 'divalproex'],
    devanagari: ['वैल्परोइक एसिड'],
    atcCode: 'N03AG01',
    atcGroup: 'N',
    ddinterQuery: 'Valproic acid'
  }
};

// 3. Scan DDInter CSVs to build drug catalogue
const DDINTER_CODES = ['A', 'B', 'D', 'H', 'L', 'P', 'R', 'V'];
const ddinterDrugCatalogue = new Map(); // name lower -> { id, originalName }

function parseCsvLine(line) {
  const result = [];
  let inQuotes = false;
  let current = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += c;
    }
  }
  result.push(current.trim());
  return result;
}

for (const code of DDINTER_CODES) {
  const csvFile = path.join(cacheDir, `ddinter_downloads_code_${code}.csv`);
  if (!fs.existsSync(csvFile)) continue;
  const lines = fs.readFileSync(csvFile, 'utf8').split('\n');
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = parseCsvLine(line);
    if (parts.length >= 4) {
      const [idA, nameA, idB, nameB] = parts;
      if (!ddinterDrugCatalogue.has(nameA.toLowerCase())) {
        ddinterDrugCatalogue.set(nameA.toLowerCase(), { id: idA, name: nameA });
      }
      if (!ddinterDrugCatalogue.has(nameB.toLowerCase())) {
        ddinterDrugCatalogue.set(nameB.toLowerCase(), { id: idB, name: nameB });
      }
    }
  }
}
console.log(`Indexed ${ddinterDrugCatalogue.size} distinct drugs from DDInter CSVs.`);

// 4. Resolve Generics with DDInter and ATC
const genericsList = Object.entries(GENERICS_CONFIG).map(([id, cfg]) => {
  // Override ATC code and group from RxNav atc_cache if available
  let atcCode = cfg.atcCode;
  let atcGroup = cfg.atcGroup;
  let covered = DOWNLOADED_ATC_GROUPS.has(cfg.atcGroup);

  if (atcCache[id]) {
    if (atcCache[id].atcCodes && atcCache[id].atcCodes.length > 0) {
      atcCode = atcCache[id].atcCodes[0];
    }
    if (atcCache[id].atcGroups && atcCache[id].atcGroups.length > 0) {
      // Prioritize downloaded ATC group if the drug belongs to multiple ATC classes
      const dlGroup = atcCache[id].atcGroups.find(g => DOWNLOADED_ATC_GROUPS.has(g));
      atcGroup = dlGroup || atcCache[id].atcGroups[0];
    }
    if (typeof atcCache[id].coveredByDDInterDownload === 'boolean') {
      covered = atcCache[id].coveredByDDInterDownload;
    }
  }

  // Cyanocobalamin is vitamin B12 (ATC group B)
  if (id === 'cyanocobalamin') {
    atcCode = 'B03BA01';
    atcGroup = 'B';
    covered = true;
  }
  // Rosuvastatin is group A/C (lipid metabolism under A in DDInter)
  if (id === 'rosuvastatin') {
    atcGroup = 'A';
    covered = true;
  }

  let ddinterId = null;
  let ddinterName = null;
  if (cfg.ddinterQuery) {
    const match = ddinterDrugCatalogue.get(cfg.ddinterQuery.toLowerCase());
    if (match) {
      ddinterId = match.id;
      ddinterName = match.name;
    } else {
      console.warn(`Warning: DDInter query '${cfg.ddinterQuery}' not found for generic '${id}'`);
    }
  }

  return {
    id,
    name: cfg.name,
    synonyms: cfg.synonyms,
    devanagari: cfg.devanagari,
    atcCode,
    atcGroup,
    coveredByDDInterDownload: covered,
    ddinterId,
    ddinterName
  };
}).sort((a, b) => a.id.localeCompare(b.id));

console.log(`Configured ${genericsList.length} canonical generics.`);

// 4b. Item 7 Audit: Print unmatched generics and FAIL if any generic name or synonym
// exactly matches a DDInter catalogue name while remaining unmapped.
const unmappedGenerics = genericsList.filter((g) => !g.ddinterId);
console.log(`\nUnmatched Generics (${unmappedGenerics.length} truly absent from DDInter 2.0):`);
for (const g of unmappedGenerics) {
  console.log(`  - ${g.id} (${g.name})`);
  const candidates = [g.name, ...g.synonyms].map((s) => s.toLowerCase().trim());
  for (const cand of candidates) {
    if (ddinterDrugCatalogue.has(cand)) {
      const ddMatch = ddinterDrugCatalogue.get(cand);
      console.error(
        `FATAL (Item 7): Generic '${g.id}' has name/synonym '${cand}' matching DDInter '${ddMatch.name}' (${ddMatch.id}) but is unmapped!`
      );
      process.exit(1);
    }
  }
}

// 4c. Item 14 Audit: Fail if any brand alias sits on two different verified products.
const brandAliasOwners = new Map();
for (const b of verifiedBrands) {
  const keys = new Set([b.name, ...b.aliases].map((s) => s.toLowerCase().trim().replace(/[-_\s]+/g, ' ')));
  for (const k of keys) {
    if (brandAliasOwners.has(k)) {
      console.error(`FATAL (Item 14): Alias '${k}' conflicts between '${brandAliasOwners.get(k)}' and '${b.id}'!`);
      process.exit(1);
    }
    brandAliasOwners.set(k, b.id);
  }
}

// 5. Build DDInter Interactions Subset and verify coverage invariant
const ddIdToGeneric = new Map();
for (const g of genericsList) {
  if (g.ddinterId) {
    ddIdToGeneric.set(g.ddinterId, g);
  }
}

const interactionsMap = new Map();
const SEVERITY_RANK = { Major: 4, Moderate: 3, Minor: 2, Unknown: 1 };
let totalRowsScanned = 0;
let uncoveredCount = 0;

for (const code of DDINTER_CODES) {
  const csvFile = path.join(cacheDir, `ddinter_downloads_code_${code}.csv`);
  if (!fs.existsSync(csvFile)) continue;
  const lines = fs.readFileSync(csvFile, 'utf8').split('\n');
  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    totalRowsScanned++;
    const parts = parseCsvLine(rawLine);
    if (parts.length < 5) continue;

    const [idA, drugA, idB, drugB, level] = parts;
    const genA = ddIdToGeneric.get(idA);
    const genB = ddIdToGeneric.get(idB);

    if (genA && genB && genA.id !== genB.id) {
      // Check ATC coverage invariant
      if (!genA.coveredByDDInterDownload && !genB.coveredByDDInterDownload) {
        uncoveredCount++;
      }

      const [g1, g2] = [genA.id, genB.id].sort();
      const pairKey = `${g1}|${g2}`;

      const existing = interactionsMap.get(pairKey);
      const newRank = SEVERITY_RANK[level] || 1;
      const currentRank = existing ? (SEVERITY_RANK[existing.severity] || 0) : 0;

      if (!existing || newRank > currentRank) {
        interactionsMap.set(pairKey, {
          genericA: g1,
          genericB: g2,
          severity: level,
          ddinterIdA: g1 === genA.id ? idA : idB,
          ddinterIdB: g1 === genA.id ? idB : idA,
          ddinterDrugA: g1 === genA.id ? drugA : drugB,
          ddinterDrugB: g1 === genA.id ? drugB : drugA,
          source: 'DDInter 2.0',
          sourceUrl: 'https://ddinter2.scbdd.com/'
        });
      }
    }
  }
}

console.log(`Scanned ${totalRowsScanned} DDInter interaction rows across ${DDINTER_CODES.length} files.`);
console.log(`Coverage Invariant Check: ${uncoveredCount} rows with both drugs uncovered.`);
if (uncoveredCount > 0) {
  console.error(`FATAL: Found ${uncoveredCount} rows where neither drug is covered by downloaded ATC groups!`);
  process.exit(1);
}

const interactionsList = Array.from(interactionsMap.values()).sort((a, b) => {
  const cmpA = a.genericA.localeCompare(b.genericA);
  if (cmpA !== 0) return cmpA;
  return a.genericB.localeCompare(b.genericB);
});

console.log(`Extracted ${interactionsList.length} unique interaction pairs.`);

// 6. Generate Clean STT Hints (curated priority order most-common-first, no duplicates)
const seenHints = new Set();
const sttHints = [];

function addHint(str) {
  if (!str) return;
  const clean = str.trim();
  if (clean.length < 3 || clean.includes('/') || clean.startsWith('http')) return;
  const key = clean.toLowerCase();
  if (!seenHints.has(key)) {
    seenHints.add(key);
    sttHints.push(clean);
  }
}

const PRIORITY_FAMILY_ORDER = [
  'dolo', 'crocin', 'pan', 'combiflam', 'telma', 'glycomet', 'ecosprin', 'thyronorm',
  'calpol', 'pantocid', 'omez', 'razo', 'flexon', 'zerodol', 'meftal', 'disprin',
  'saridon', 'sinarest', 'amlong', 'atorva', 'rosuvas', 'amaryl', 'clopilet', 'warf',
  'eltroxin', 'augmentin', 'azithral', 'montair', 'allegra', 'okacet', 'cetzine',
  'asthalin', 'levolin', 'ascoril', 'becosules', 'limcee', 'evion', 'nexito', 'alprax',
];

const priorityRank = new Map(PRIORITY_FAMILY_ORDER.map((fam, idx) => [fam, idx]));
const orderedBrands = [...verifiedBrands].sort((a, b) => {
  const famA = a.name.toLowerCase().split(/[\s-]+/)[0];
  const famB = b.name.toLowerCase().split(/[\s-]+/)[0];
  const rankA = priorityRank.has(famA) ? priorityRank.get(famA) : 9999;
  const rankB = priorityRank.has(famB) ? priorityRank.get(famB) : 9999;
  if (rankA !== rankB) return rankA - rankB;
  return a.name.localeCompare(b.name);
});

const PRIORITY_GENERIC_IDS = [
  'paracetamol', 'pantoprazole', 'omeprazole', 'metformin', 'telmisartan',
  'atorvastatin', 'aspirin', 'amlodipine', 'levothyroxine', 'ibuprofen',
  'azithromycin', 'amoxicillin', 'cetirizine', 'clopidogrel', 'glimepiride',
];
const genericPriorityRank = new Map(PRIORITY_GENERIC_IDS.map((id, idx) => [id, idx]));
const orderedGenerics = [...genericsList].sort((a, b) => {
  const rankA = genericPriorityRank.has(a.id) ? genericPriorityRank.get(a.id) : 9999;
  const rankB = genericPriorityRank.has(b.id) ? genericPriorityRank.get(b.id) : 9999;
  if (rankA !== rankB) return rankA - rankB;
  return a.name.localeCompare(b.name);
});

// Emit English spoken brand names first in priority order (ensures top Indian brands stay in first 40)
for (const b of orderedBrands) {
  addHint(b.name);
}

// Emit priority generic names, then brand Devanagari forms, then generic Devanagari forms
for (const g of orderedGenerics) {
  addHint(g.name);
}
for (const b of orderedBrands) {
  const devAlias = b.aliases.find((a) => /[\u0900-\u097F]/.test(a));
  if (devAlias) addHint(devAlias);
}
for (const g of orderedGenerics) {
  if (g.devanagari && g.devanagari[0]) {
    addHint(g.devanagari[0]);
  }
}

console.log(`Generated ${sttHints.length} clean STT hints.`);

// 7. Write modular JSON files (LF endings)
fs.writeFileSync(path.join(outDir, 'generics.json'), JSON.stringify(genericsList, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'interactions.json'), JSON.stringify(interactionsList, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'stt_hints.json'), JSON.stringify(sttHints, null, 2) + '\n', 'utf8');

// 8. Write clean, modular core/meds/data/index.ts
const tsIndexContent = `// Auto-generated by data/build-meds.mjs - DO NOT EDIT MANUALLY
import brandsData from './brands.json';
import genericsData from './generics.json';
import interactionsData from './interactions.json';
import sttHintsData from './stt_hints.json';
import type { Brand, Generic, InteractionPair } from '../types.js';

export const BRANDS: Brand[] = brandsData as Brand[];
export const GENERICS: Generic[] = genericsData as Generic[];
export const INTERACTIONS: InteractionPair[] = interactionsData as InteractionPair[];
export const STT_HINTS: string[] = sttHintsData as string[];
`;

fs.writeFileSync(path.join(outDir, 'index.ts'), tsIndexContent, 'utf8');
console.log(`\nSuccessfully built and wrote:`);
console.log(`  - core/meds/data/generics.json (${genericsList.length} generics)`);
console.log(`  - core/meds/data/interactions.json (${interactionsList.length} pairs)`);
console.log(`  - core/meds/data/stt_hints.json (${sttHints.length} hints)`);
console.log(`  - core/meds/data/index.ts (11-line clean modular entrypoint)`);
