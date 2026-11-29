// core/meds/__tests__/clash.test.ts
import { describe, expect, it } from 'vitest';
import { checkClashes } from '../clash.js';

describe('Clash Engine', () => {
  describe('Drug-Drug Interaction Detection by Severity', () => {
    it('detects Major severity clashes (Aspirin + Ibuprofen)', () => {
      const result = checkClashes(['Aspirin', 'Ibuprofen']);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);

      const majorClash = result.clashes.find(
        (c) =>
          (c.genericA === 'aspirin' && c.genericB === 'ibuprofen') ||
          (c.genericA === 'ibuprofen' && c.genericB === 'aspirin')
      );
      expect(majorClash).toBeDefined();
      expect(majorClash?.severity).toBe('Major');
      expect(majorClash?.status).toBe('clash_found');
      expect(majorClash?.source).toBe('DDInter 2.0');
      expect(majorClash?.sourceUrl).toBe('https://ddinter2.scbdd.com/');
      expect(majorClash?.advice).toContain('Ask your doctor about');
    });

    it('detects Moderate severity clashes (Clopidogrel + Pantoprazole)', () => {
      const result = checkClashes(['Clopilet 75mg', 'Pantoprazole']);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);

      const moderateClash = result.clashes.find(
        (c) =>
          (c.genericA === 'clopidogrel' && c.genericB === 'pantoprazole') ||
          (c.genericA === 'pantoprazole' && c.genericB === 'clopidogrel')
      );
      expect(moderateClash).toBeDefined();
      expect(moderateClash?.severity).toBe('Moderate');
      expect(moderateClash?.status).toBe('clash_found');
      expect(moderateClash?.advice).toContain('Ask your doctor about');
    });

    it('detects Minor severity clashes (Pantoprazole + Aspirin)', () => {
      const result = checkClashes(['Pantoprazole', 'Aspirin']);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);

      const minorClash = result.clashes.find(
        (c) =>
          (c.genericA === 'aspirin' && c.genericB === 'pantoprazole') ||
          (c.genericA === 'pantoprazole' && c.genericB === 'aspirin')
      );
      expect(minorClash).toBeDefined();
      expect(minorClash?.severity).toBe('Minor');
      expect(minorClash?.status).toBe('clash_found');
      expect(minorClash?.advice).toContain('Ask your doctor about');
    });

    it('sorts clashes deterministically by severity (Major > Moderate > Minor > Unknown)', () => {
      const result = checkClashes(['Aspirin', 'Ibuprofen', 'Clopilet 75mg', 'Pantoprazole']);
      expect(result.clashes.length).toBeGreaterThanOrEqual(3);

      const severities = result.clashes.map((c) => c.severity);
      const rank: Record<'Major' | 'Moderate' | 'Minor' | 'Unknown', number> = {
        Major: 4,
        Moderate: 3,
        Minor: 2,
        Unknown: 1,
      };
      for (let i = 0; i < severities.length - 1; i++) {
        const cur = severities[i];
        const next = severities[i + 1];
        if (cur && next) {
          expect(rank[cur]).toBeGreaterThanOrEqual(rank[next]);
        }
      }
    });
  });

  describe('ATC Coverage Model: Checked None Listed vs Not Covered', () => {
    it('classifies pairs as checked_none_listed when covered by download and known to DDInter (Pantoprazole + Levocetirizine)', () => {
      const result = checkClashes(['Pantoprazole', 'Levocetirizine']);
      const noneListed = result.checkedNoneListed.find(
        (p) =>
          (p.genericA === 'levocetirizine' && p.genericB === 'pantoprazole') ||
          (p.genericA === 'pantoprazole' && p.genericB === 'levocetirizine')
      );
      expect(noneListed).toBeDefined();
      expect(noneListed?.status).toBe('checked_none_listed');
      expect(noneListed?.advice).toContain('No interaction');
      expect(noneListed?.advice.toLowerCase()).not.toContain('safe');
    });

    it('classifies pairs as not_covered when ATC group was not downloaded (Telmisartan + Amlodipine)', () => {
      const result = checkClashes(['Telma 40', 'Amlong 5']);
      const notCovered = result.notCovered.find(
        (p) =>
          (p.genericA === 'amlodipine' && p.genericB === 'telmisartan') ||
          (p.genericA === 'telmisartan' && p.genericB === 'amlodipine')
      );
      expect(notCovered).toBeDefined();
      expect(notCovered?.status).toBe('not_covered');
      expect(notCovered?.reason).toBe('atc_not_downloaded');
      expect(notCovered?.advice).toContain('not covered in our current dataset');
    });

    it('classifies pairs as not_covered when a drug is uncatalogued in DDInter (Domperidone)', () => {
      const result = checkClashes(['Domstal', 'Dolo 650']);
      const notCovered = result.notCovered.find(
        (p) =>
          (p.genericA === 'domperidone' && p.genericB === 'paracetamol') ||
          (p.genericA === 'paracetamol' && p.genericB === 'domperidone')
      );
      expect(notCovered).toBeDefined();
      expect(notCovered?.status).toBe('not_covered');
      expect(notCovered?.reason).toBe('drug_not_in_ddinter');
    });
  });

  describe('Duplicate Active Ingredient & Multi-Origin Retention', () => {
    it('detects duplicate active ingredients across distinct products', () => {
      const result = checkClashes(['Dolo 650', 'Crocin Advance']);
      expect(result.duplicateIngredients).toHaveLength(1);

      const dup = result.duplicateIngredients[0];
      expect(dup).toBeDefined();
      expect(dup?.genericId).toBe('paracetamol');
      expect(dup?.products).toHaveLength(2);
      expect(dup?.products.map((p) => p.brandId).sort()).toEqual(['crocin-advance', 'dolo-650']);
      expect(dup?.advice).toContain('contain Paracetamol');
      expect(dup?.advice).toContain('Ask your doctor or pharmacist');
    });

    it('detects duplicate active ingredients when a combination product shares an ingredient with a single-agent product', () => {
      const result = checkClashes(['Razo D', 'Razo 20mg']);
      const dup = result.duplicateIngredients.find((d) => d.genericId === 'rabeprazole');
      expect(dup).toBeDefined();
      expect(dup?.products).toHaveLength(2);
      expect(dup?.products.map((p) => p.brandId).sort()).toEqual(['razo-20mg', 'razo-d']);
    });

    it('does NOT report a duplicate clash when the same medicine is entered twice', () => {
      const result = checkClashes(['Dolo 650', 'Dolo 650']);
      expect(result.duplicateIngredients).toHaveLength(0);
      expect(result.clashes).toHaveLength(0);
    });

    it('treats the same product heard with and without a strength or with different spacing/hyphens as one product without false duplicates', () => {
      const voveran = checkClashes([
        { phrase: 'Voveran SR 100', origin: 'visit' },
        { phrase: 'Voveran-SR 100', origin: 'visit' },
        { phrase: 'Voveran SR', origin: 'visit' },
        { phrase: 'Telma 40', origin: 'user' },
      ]);
      expect(voveran.duplicateIngredients).toHaveLength(0);
      const telmaDiclofenacClashes = voveran.clashes.filter(
        (c) =>
          (c.genericA === 'diclofenac' && c.genericB === 'telmisartan') ||
          (c.genericA === 'telmisartan' && c.genericB === 'diclofenac')
      );
      expect(telmaDiclofenacClashes).toHaveLength(1);

      const thyro = checkClashes([
        { phrase: 'Thyronorm 50mcg', origin: 'user' },
        { phrase: 'Thyronorm', origin: 'visit' },
      ]);
      expect(thyro.duplicateIngredients).toHaveLength(0);

      const voveranBareCall = checkClashes(['Voveran SR', 'Voveran SR 100', 'Voveran-SR 100']);
      expect(voveranBareCall.duplicateIngredients).toHaveLength(0);
    });

    it('still warns for two genuinely different products sharing an ingredient or two different explicit strengths', () => {
      const twoBrands = checkClashes(['Dolo 650', 'Combiflam']);
      expect(twoBrands.duplicateIngredients.some((d) => d.genericId === 'paracetamol')).toBe(true);

      const twoBrandStrengths = checkClashes(['Dolo 500', 'Dolo 650']);
      expect(twoBrandStrengths.duplicateIngredients.some((d) => d.genericId === 'paracetamol')).toBe(true);

      const twoGenericStrengths = checkClashes(['Paracetamol 500mg', 'Paracetamol 650mg']);
      expect(twoGenericStrengths.duplicateIngredients.some((d) => d.genericId === 'paracetamol')).toBe(true);
    });

    it('retains BOTH user and visit origins when the same product appears in both lists (Item 16)', () => {
      const result = checkClashes([
        { phrase: 'Warf 5mg', origin: 'user' },
        { phrase: 'Warf 5mg', origin: 'visit' },
        { phrase: 'Disprin Regular 325mg', origin: 'visit' },
      ]);

      expect(result.duplicateIngredients).toHaveLength(0);
      expect(result.clashes.length).toBeGreaterThanOrEqual(1);
      const clash = result.clashes.find(
        (c) =>
          (c.genericA === 'warfarin' && c.genericB === 'aspirin') ||
          (c.genericA === 'aspirin' && c.genericB === 'warfarin')
      );
      expect(clash).toBeDefined();
      if (clash?.genericA === 'warfarin') {
        expect(clash.originsA).toEqual(['user', 'visit']);
        expect(clash.originA).toBe('user+visit');
        expect(clash.originsB).toEqual(['visit']);
        expect(clash.originB).toBe('visit');
      } else {
        expect(clash?.originsB).toEqual(['user', 'visit']);
        expect(clash?.originB).toBe('user+visit');
        expect(clash?.originsA).toEqual(['visit']);
        expect(clash?.originA).toBe('visit');
      }
    });
  });

  describe('Intra-Combination Pair Exclusion', () => {
    it('does NOT report clashes between ingredients inside the SAME combination product', () => {
      const result = checkClashes(['Pan D']);
      expect(result.clashes).toHaveLength(0);
      expect(result.duplicateIngredients).toHaveLength(0);

      const res2 = checkClashes(['Zerodol P']);
      expect(res2.clashes).toHaveLength(0);
      expect(res2.duplicateIngredients).toHaveLength(0);

      const res3 = checkClashes(['Augmentin 625 Duo']);
      expect(res3.clashes).toHaveLength(0);
      expect(res3.duplicateIngredients).toHaveLength(0);
    });
  });

  describe('Unresolved Medicine Reporting & Safety Language', () => {
    it('explicitly lists unresolved or unconfirmed medicines without silently dropping them', () => {
      const result = checkClashes(['Dolo 650', 'NonExistentDrugXYZ', 'Metformn']);
      expect(result.unresolvedMedicines.length).toBe(2);

      const unknown = result.unresolvedMedicines.find((u) => u.phrase === 'NonExistentDrugXYZ');
      expect(unknown).toBeDefined();
      expect(unknown?.confidence).toBe('unknown');

      const fuzzy = result.unresolvedMedicines.find((u) => u.phrase === 'Metformn');
      expect(fuzzy).toBeDefined();
      expect(fuzzy?.confidence).toBe('fuzzy');
      expect(fuzzy?.candidates).toBeDefined();
    });

    it('strictly avoids medical advice, prescribing, or claiming safety', () => {
      const result = checkClashes(['Aspirin', 'Ibuprofen', 'Razo 20mg', 'Levocetirizine', 'Telma 40', 'Amlong 5']);

      const allAdviceStrings = [
        ...result.clashes.map((c) => c.advice),
        ...result.duplicateIngredients.map((d) => d.advice),
        ...result.checkedNoneListed.map((n) => n.advice),
        ...result.notCovered.map((nc) => nc.advice),
      ];

      for (const str of allAdviceStrings) {
        const lower = str.toLowerCase();
        expect(lower).not.toContain('safe to take');
        expect(lower).not.toContain('is safe');
        expect(lower).not.toContain('stop taking');
        expect(lower).not.toContain('discontinue');
        expect(lower).toMatch(/ask your doctor|check with your doctor|discuss with your doctor/);
      }
    });
  });
});
