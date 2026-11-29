// core/meds/__tests__/integrity.test.ts
// Pure TypeScript catalog integrity tests (no Node built-ins; filesystem checks live in data/meds-integrity.test.ts).
import { describe, expect, it } from 'vitest';
import { BRANDS, GENERICS, INTERACTIONS, STT_HINTS } from '../index.js';

describe('Data Integrity & Catalog Compliance', () => {
  it('contains 100 to 150 verified Indian brands with valid generic IDs and HTTPS URLs', () => {
    expect(BRANDS.length).toBeGreaterThanOrEqual(100);
    expect(BRANDS.length).toBeLessThanOrEqual(150);

    const genericIdSet = new Set(GENERICS.map((g) => g.id));
    const brandIds = new Set<string>();

    for (const brand of BRANDS) {
      expect(brand.id.length).toBeGreaterThan(0);
      expect(brand.name.length).toBeGreaterThan(0);
      expect(brand.sourceUrl).toMatch(/^https:\/\//);
      expect(brandIds.has(brand.id)).toBe(false);
      brandIds.add(brand.id);

      expect(brand.ingredients.length).toBeGreaterThan(0);
      for (const ing of brand.ingredients) {
        expect(genericIdSet.has(ing.genericId)).toBe(true);
      }
    }
  });

  it('stores esomeprazole (never omeprazole) for Nexpro 40mg, Nexpro RD 40mg, and Sompraz 40mg (Item 1)', () => {
    for (const id of ['nexpro-40mg', 'nexpro-rd-40mg', 'sompraz-40mg']) {
      const brand = BRANDS.find((b) => b.id === id);
      expect(brand).toBeDefined();
      const gids = brand?.ingredients.map((i) => i.genericId) ?? [];
      expect(gids).toContain('esomeprazole');
      expect(gids).not.toContain('omeprazole');
    }
  });

  it('includes Item 7 DDInter mappings and avoids false statin Major clashes on niacinamide', () => {
    const genMap = new Map(GENERICS.map((g) => [g.id, g]));
    expect(genMap.get('salbutamol')?.ddinterId).toBe('DDInter1632');
    expect(genMap.get('levosalbutamol')?.ddinterId).toBe('DDInter1063');
    expect(genMap.get('torsemide')?.ddinterId).toBe('DDInter1836');
    expect(genMap.get('clavulanic-acid')?.ddinterId).toBe('DDInter394');
    expect(genMap.get('niacinamide')?.ddinterId).toBe('DDInter1289');
    expect(genMap.get('niacinamide')?.ddinterName).toBe('Nicotinamide');

    const statinNiacinMajor = INTERACTIONS.filter(
      (i) =>
        i.severity === 'Major' &&
        ((i.genericA === 'niacinamide' &&
          (i.genericB === 'atorvastatin' || i.genericB === 'rosuvastatin')) ||
          (i.genericB === 'niacinamide' &&
            (i.genericA === 'atorvastatin' || i.genericA === 'rosuvastatin')))
    );
    expect(statinNiacinMajor).toHaveLength(0);
  });

  it('has zero alias conflicts across all brands (Item 14)', () => {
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
  });

  it('all interaction pairs reference valid canonical generics with deterministic ordering', () => {
    const genericIdSet = new Set(GENERICS.map((g) => g.id));
    const validSeverities = new Set(['Major', 'Moderate', 'Minor', 'Unknown']);
    const pairKeys = new Set<string>();

    expect(INTERACTIONS.length).toBeGreaterThan(0);

    for (const inter of INTERACTIONS) {
      expect(genericIdSet.has(inter.genericA)).toBe(true);
      expect(genericIdSet.has(inter.genericB)).toBe(true);
      expect(validSeverities.has(inter.severity)).toBe(true);
      expect(inter.genericA.localeCompare(inter.genericB)).toBeLessThan(0);

      const key = `${inter.genericA}|${inter.genericB}`;
      expect(pairKeys.has(key)).toBe(false);
      pairKeys.add(key);

      expect(inter.source).toBe('DDInter 2.0');
      expect(inter.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('prioritizes top common Indian brands within the first 40 STT hints with no duplicates (Item 17)', () => {
    expect(STT_HINTS.length).toBeGreaterThan(200);
    expect(STT_HINTS.length).toBeLessThanOrEqual(500);

    // No case-insensitive duplicates
    const seenLower = new Set<string>();
    for (const h of STT_HINTS) {
      const low = h.toLowerCase();
      expect(seenLower.has(low)).toBe(false);
      seenLower.add(low);
    }

    // Priority families required within the first 40 hints
    const first40Lower = STT_HINTS.slice(0, 40).map((s) => s.toLowerCase());
    const requiredTopFamilies = [
      'dolo',
      'crocin',
      'pan',
      'combiflam',
      'telma',
      'glycomet',
      'ecosprin',
      'thyronorm',
    ];
    for (const fam of requiredTopFamilies) {
      expect(first40Lower.some((h) => h.startsWith(fam))).toBe(true);
    }
  });
});
