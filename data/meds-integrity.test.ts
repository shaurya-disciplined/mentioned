// data/meds-integrity.test.ts
// Node-side audit and data-pipeline regression tests verifying audit records,
// exact reviewed ingredient mapping, product name verification, and single-source-of-truth hygiene.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRANDS, GENERICS } from '../core/meds/index.js';
import {
  matchesPageProductName,
  parseComposition,
} from './parse-composition.mjs';

const dataDir = import.meta.dirname;
const rootDir = path.resolve(dataDir, '..');

interface VerificationRecord {
  brandId: string;
  brandName: string;
  pageProductName: string;
  sourceUrl: string;
  httpStatus: number;
  checkedAt: string;
  pageComposition: string;
  matchedComposition: string;
}

interface CandidateEntry {
  id: string;
  name: string;
  url: string;
}

describe('Data Pipeline Integrity & X0-fix2 Audit Compliance', () => {
  const verificationRecords: VerificationRecord[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'verification_records.json'), 'utf8')
  );
  const candidates: CandidateEntry[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'brand_candidates.json'), 'utf8')
  );
  const atcCache: Record<string, { atcCodes: string[]; atcGroups: string[] }> = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'atc_cache.json'), 'utf8')
  );

  const recordsById = new Map(verificationRecords.map((r) => [r.brandId, r]));

  it('has clean candidate schema in data/brand_candidates.json and removes legacy files', () => {
    expect(fs.existsSync(path.join(dataDir, 'brand-candidates.mjs'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'verified_brands.json'))).toBe(false);
    expect(candidates.length).toBeGreaterThanOrEqual(100);
    for (const c of candidates) {
      expect(typeof c.id).toBe('string');
      expect(typeof c.name).toBe('string');
      expect(c.url).toMatch(/^https:\/\//);
    }
  });

  it('re-parses every verification record pageComposition offline and matches brands.json ingredients & strengths exactly (Item 3)', () => {
    expect(verificationRecords.length).toBe(BRANDS.length);

    for (const brand of BRANDS) {
      const rec = recordsById.get(brand.id);
      expect(rec).toBeDefined();
      if (!rec) continue;

      expect(rec.httpStatus).toBe(200);
      expect(rec.sourceUrl).toBe(brand.sourceUrl);
      expect(rec.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(rec.pageProductName.length).toBeGreaterThan(0);
      expect(matchesPageProductName(brand.name, rec.pageProductName)).toBe(true);

      const reparsed = parseComposition(rec.pageComposition);
      expect(reparsed).not.toBeNull();
      expect(reparsed).toEqual(brand.ingredients);
    }
  });

  it('rejects unreviewed substring ingredients, bare minerals, and invented symptoms (Items 1 & 2)', () => {
    // Substring traps
    expect(parseComposition('LEVOFLOXACIN 500MG')).toBeNull();
    expect(parseComposition('BROMPHENIRAMINE 4MG')).toBeNull();
    // Unspecified salts
    expect(parseComposition('ELEMENTAL CALCIUM 500MG')).toBeNull();
    expect(parseComposition('ELEMENTAL IRON 100MG')).toBeNull();
    expect(parseComposition('ELEMENTAL ZINC 20MG')).toBeNull();
    // Invented Disprin symptom string must fail
    expect(parseComposition('Headache')).toBeNull();

    // True Esomeprazole salt string maps strictly to esomeprazole, never omeprazole
    expect(parseComposition('ESOMEPRAZOLE MAGNESIUM TRIHYDRATE  40 mg')).toEqual([
      { genericId: 'esomeprazole', strength: '40 mg' },
    ]);

    // Real PharmEasy structured string for Disprin Regular 325mg
    expect(parseComposition('Aspirin / Acetyl Salicylic Acid(325.0 Mg)')).toEqual([
      { genericId: 'aspirin', strength: '325 mg' },
    ]);
  });

  it('drops Autrin due to disagreeing public labels and cleans pack/flavour noise from brand names (Items 4 & 5)', () => {
    expect(BRANDS.some((b) => b.id === 'autrin')).toBe(false);
    expect(BRANDS.some((b) => b.id === 'shelcal-500')).toBe(false);

    for (const b of BRANDS) {
      expect(b.name.toLowerCase()).not.toContain('orange flavour');
      expect(b.name.toLowerCase()).not.toMatch(/\b\d+\s*md\b/);
      expect(b.name).not.toContain('+');
    }
  });

  it('stores conflict-free product-specific aliases only and leaves no absolute paths in docs (Items 14 & 18)', () => {
    const aliasOwner = new Map<string, string>();
    for (const brand of BRANDS) {
      const keys = new Set(
        [brand.name, ...brand.aliases].map((s) => s.toLowerCase().trim().replace(/[-_\s]+/g, ' '))
      );
      for (const k of keys) {
        expect(aliasOwner.has(k)).toBe(false);
        aliasOwner.set(k, brand.id);
      }
    }
    // Banned cross-product stems must not sit on single brands
    expect(aliasOwner.has('dolo')).toBe(false);
    expect(aliasOwner.has('calpol')).toBe(false);
    expect(aliasOwner.has('glycomet gp')).toBe(false);

    // Every canonical generic exists in atc_cache.json
    for (const g of GENERICS) {
      expect(atcCache[g.id]).toBeDefined();
    }

    const readme = fs.readFileSync(path.join(dataDir, 'README.md'), 'utf8');
    expect(readme).not.toMatch(/[A-Z]:[/\\]/);
    expect(rootDir.length).toBeGreaterThan(0);
  });
});
