// core/meds/__tests__/review_fixes.test.ts
// Pure TypeScript regression suite for X0-fix1 and X0-fix2 review defects.
// (File-reading audit tests live in data/meds-integrity.test.ts.)
import { describe, expect, it } from 'vitest';
import { checkClashes } from '../clash.js';
import { findMentions } from '../mentions.js';
import { resolveMedicine } from '../resolver.js';
import { GENERICS } from '../index.js';

describe('Review Defect Regression Suite (X0-fix1 & X0-fix2)', () => {
  describe('X0-fix1 Items 1-4: Clash Engine Accuracy & Multi-Origin Retention', () => {
    it('guarantees medicineA corresponds to genericA and medicineB to genericB', () => {
      const result = checkClashes(['Warf 5mg', 'Disprin Regular 325mg']);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);

      const clash = result.clashes.find(
        (c) =>
          (c.genericA === 'warfarin' && c.genericB === 'aspirin') ||
          (c.genericA === 'aspirin' && c.genericB === 'warfarin')
      );
      expect(clash).toBeDefined();

      if (clash?.medicineA.toLowerCase().includes('warf')) {
        expect(clash.genericA).toBe('warfarin');
        expect(clash.genericNameA.toLowerCase()).toContain('warfarin');
        expect(clash.medicineB.toLowerCase()).toContain('disprin');
        expect(clash.genericB).toBe('aspirin');
        expect(clash.genericNameB.toLowerCase()).toContain('aspirin');
      } else {
        expect(clash?.genericA).toBe('aspirin');
        expect(clash?.genericNameA.toLowerCase()).toContain('aspirin');
        expect(clash?.medicineB.toLowerCase()).toContain('warf');
        expect(clash?.genericB).toBe('warfarin');
        expect(clash?.genericNameB.toLowerCase()).toContain('warfarin');
      }
    });

    it('does NOT flag duplicate ingredient for a single multi-ingredient product (Limcee 500mg)', () => {
      const result = checkClashes(['Limcee 500mg']);
      expect(result.duplicateIngredients).toHaveLength(0);
    });

    it('preserves distinct product pairs clashing on the same generic pair', () => {
      const result = checkClashes(['Warf 5mg', 'Disprin Regular 325mg', 'Ecosprin 75']);
      const warfAspirinClashes = result.clashes.filter(
        (c) =>
          (c.genericA === 'warfarin' && c.genericB === 'aspirin') ||
          (c.genericA === 'aspirin' && c.genericB === 'warfarin')
      );

      expect(warfAspirinClashes.length).toBe(2);
      const medicinePairs = warfAspirinClashes.map((c) => [c.medicineA, c.medicineB].sort().join(' + '));
      expect(medicinePairs).toContain(['Disprin Regular 325mg', 'Warf 5mg'].sort().join(' + '));
      expect(medicinePairs).toContain(['Ecosprin 75', 'Warf 5mg'].sort().join(' + '));
    });

    it('preserves originA and originB from structured inputs and keeps both when duplicate across user+visit', () => {
      const result = checkClashes([
        { phrase: 'Warf 5mg', origin: 'user' },
        { phrase: 'Disprin Regular 325mg', origin: 'visit' },
      ]);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);
      const clash = result.clashes[0];
      expect(clash).toBeDefined();
      if (clash?.medicineA === 'Warf 5mg') {
        expect(clash.originA).toBe('user');
        expect(clash.originB).toBe('visit');
      } else {
        expect(clash?.originA).toBe('visit');
        expect(clash?.originB).toBe('user');
      }
    });
  });

  describe('X0-fix2 Section B: Observed Resolver Failure Regressions (Lines 39-43 & Items 8-13)', () => {
    it('resolves "Dolo 650mg", "Ecosprin 150", "Ecosprin AV 75", and "Montair 10" to their exact variants', () => {
      const dolo650 = resolveMedicine('Dolo 650mg');
      expect(dolo650.brand?.id).toBe('dolo-650');
      expect(dolo650.ingredients[0]?.strength).toBe('650 mg');

      const eco150 = resolveMedicine('Ecosprin 150');
      expect(eco150.brand?.id).toBe('ecosprin-150');
      expect(eco150.ingredients[0]?.genericId).toBe('aspirin');
      expect(eco150.ingredients[0]?.strength).toBe('150 mg');

      const ecoAv75 = resolveMedicine('Ecosprin AV 75');
      expect(ecoAv75.brand?.id).toBe('ecosprin-av-75mg');
      expect(ecoAv75.ingredients.map((i) => i.genericId).sort()).toEqual(['aspirin', 'atorvastatin']);

      const montair10 = resolveMedicine('Montair 10');
      expect(montair10.brand?.id).toBe('montair-10mg');
      expect(montair10.ingredients.map((i) => i.genericId)).toEqual(['montelukast']);
    });

    it('never reports an unmatched or unstated strength ("Eltroxin 100", "Crocin 500", "Dolo 1000", "Pan-D 40", "डोलो")', () => {
      for (const [phrase, expectedGid] of [
        ['Eltroxin 100', 'levothyroxine'],
        ['Crocin 500', 'paracetamol'],
        ['Dolo 1000', 'paracetamol'],
        ['Pan-D 40', 'pantoprazole'],
      ] as const) {
        const res = resolveMedicine(phrase);
        expect(res.confidence).toBe('alias');
        expect(res.brand).toBeUndefined();
        expect(res.strengthMismatch).toBe(true);
        expect(res.ingredients.map((i) => i.genericId)).toContain(expectedGid);
        for (const ing of res.ingredients) {
          expect(ing.strength).toBeUndefined();
        }
      }

      const doloDev = resolveMedicine('डोलो');
      expect(doloDev.confidence).toBe('alias');
      expect(doloDev.brand).toBeUndefined();
      expect(doloDev.ingredients).toEqual([{ genericId: 'paracetamol', genericName: 'Paracetamol' }]);
    });

    it('returns candidates for all bare mixed families ("Montair", "Pan", "Telma", "टेल्मा", "Amaryl", "Zerodol", "Meftal")', () => {
      for (const bare of ['Montair', 'Pan', 'Telma', 'टेल्मा', 'Amaryl', 'Zerodol', 'Meftal']) {
        const res = resolveMedicine(bare);
        expect(res.confidence).toBe('fuzzy');
        expect(res.ambiguousFamily).toBe(true);
        expect(res.ingredients).toHaveLength(0);
        expect(res.candidates?.length).toBeGreaterThanOrEqual(2);
      }

      // Uniform family ("Dolo") resolves directly without strength
      const dolo = resolveMedicine('Dolo');
      expect(dolo.confidence).toBe('alias');
      expect(dolo.brand).toBeUndefined();
      expect(dolo.ingredients).toEqual([{ genericId: 'paracetamol', genericName: 'Paracetamol' }]);
    });

    it('never resolves family + absent variant word ("Shelcal XT", "Rantac D", "Pantocid D") to base product', () => {
      const rantacD = resolveMedicine('Rantac D');
      expect(rantacD.confidence).toBe('unknown');
      expect(rantacD.unresolvedVariant).toBe(true);
      expect(rantacD.ingredients).toHaveLength(0);

      const shelcalXt = resolveMedicine('Shelcal XT');
      expect(shelcalXt.confidence).toBe('unknown');
      expect(shelcalXt.ingredients).toHaveLength(0);

      const pantocidD = resolveMedicine('Pantocid D');
      expect(pantocidD.confidence).toBe('unknown');
      expect(pantocidD.unresolvedVariant).toBe(true);
      expect(pantocidD.ingredients).toHaveLength(0);
    });

    it('enforces whole-name + same-first-letter fuzzy rules ("crosin" -> Crocin not Trypsin, "levofloxacin" -> nothing)', () => {
      const crosin = resolveMedicine('crosin');
      expect(crosin.confidence).toBe('fuzzy');
      expect(crosin.ingredients).toHaveLength(0);
      const names = crosin.candidates?.map((c) => c.name.toLowerCase()) ?? [];
      expect(names.some((n) => n.includes('crocin'))).toBe(true);
      expect(names.some((n) => n.includes('trypsin'))).toBe(false);

      const levo = resolveMedicine('levofloxacin');
      expect(levo.confidence).toBe('unknown');
      expect(levo.candidates).toBeUndefined();
      expect(levo.ingredients).toHaveLength(0);
    });

    it('normalizes leading and trailing dosage forms ("tablet Dolo 650", "Dolo 650 tablet", "Calpol 500 goli", "Pan 40mg capsule")', () => {
      expect(resolveMedicine('tablet Dolo 650').brand?.id).toBe('dolo-650');
      expect(resolveMedicine('Dolo 650 tablet').brand?.id).toBe('dolo-650');
      expect(resolveMedicine('Calpol 500 goli').brand?.id).toBe('calpol-500');
      expect(resolveMedicine('Pan 40mg capsule').brand?.id).toBe('pan-40mg');
    });

    it('asserts clean generic synonyms and transcript mention protection', () => {
      const forbidden = new Set([
        'para',
        'pcm',
        'asa',
        'ibu',
        'aceclo',
        'dolo',
        'crocin',
        'brufen',
        'voveran',
      ]);
      for (const g of GENERICS) {
        for (const syn of g.synonyms) {
          expect(forbidden.has(syn.toLowerCase())).toBe(false);
        }
      }

      const mentions = findMentions('Paragraph 1: patient was seen on time and felt good.');
      expect(mentions).toHaveLength(0);
    });
  });
});
