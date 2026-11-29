// core/meds/__tests__/x1_defects.test.ts
// Regression tests for X1 Part C defects left from X0.
import { describe, expect, it } from 'vitest';
import { BRANDS, checkClashes, findMentions, resolveMedicine } from '../index.js';

describe('X1 Part C: X0 Defect Regressions', () => {
  describe('Defect 1: Pill counts and frequencies are never read as strength', () => {
    it('resolves "Pan D 1 goli" to Pan D without strength mismatch', () => {
      const res = resolveMedicine('Pan D 1 goli');
      expect(res.confidence).toBe('alias');
      expect(res.brand?.id).toBe('pan-d');
      expect(res.strengthMismatch).toBeUndefined();
      expect(res.ingredients.map((i) => i.genericId).sort()).toEqual([
        'domperidone',
        'pantoprazole',
      ]);
      for (const ing of res.ingredients) {
        expect(ing.strength).toBeUndefined();
      }
    });

    it('resolves "Crocin 1 tablet" without treating 1 as strength', () => {
      const res = resolveMedicine('Crocin 1 tablet');
      expect(res.confidence).toBe('alias');
      expect(res.strengthMismatch).toBeUndefined();
      expect(res.statedStrengths).toBeUndefined();
      expect(res.ingredients).toEqual([{ genericId: 'paracetamol', genericName: 'Paracetamol' }]);
    });

    it('resolves "Dolo 2 times a day" and "Dolo 2 baar" without reading 2 as strength', () => {
      for (const phrase of ['Dolo 2 times a day', 'Dolo 2 baar', 'Dolo din mein 2 baar']) {
        const res = resolveMedicine(phrase);
        expect(res.confidence).toBe('alias');
        expect(res.strengthMismatch).toBeUndefined();
        expect(res.unresolvedVariant).toBeUndefined();
        expect(res.ingredients).toEqual([{ genericId: 'paracetamol', genericName: 'Paracetamol' }]);
      }
    });

    it('handles Hinglish/Hindi number words and frequencies ("Telma ek goli", "Telma 40 2 baar")', () => {
      const telmaEk = resolveMedicine('Telma ek goli');
      expect(telmaEk.confidence).toBe('fuzzy');
      expect(telmaEk.ambiguousFamily).toBe(true);
      expect(telmaEk.unresolvedVariant).toBeUndefined();
      expect(telmaEk.candidates?.length).toBeGreaterThanOrEqual(4);

      const telma40Baar = resolveMedicine('Telma 40 2 baar');
      expect(telma40Baar.confidence).toBe('alias');
      expect(telma40Baar.brand?.id).toBe('telma-40');
      expect(telma40Baar.ingredients[0]?.strength).toBe('40 mg');

      const bareFreq = resolveMedicine('2 baar');
      expect(bareFreq.confidence).toBe('unknown');
      expect(bareFreq.ingredients).toHaveLength(0);
    });

    it('handles Devanagari count/frequency phrases ("पैन डी १ गोली", "डोलो ६५० २ बार") and transcript mentions', () => {
      const panDDev = resolveMedicine('पैन डी १ गोली');
      expect(panDDev.confidence).toBe('alias');
      expect(panDDev.brand?.id).toBe('pan-d');

      const doloDevBaar = resolveMedicine('डोलो ६५० २ बार');
      expect(doloDevBaar.confidence).toBe('alias');
      expect(doloDevBaar.brand?.id).toBe('dolo-650');

      const mentions = findMentions('Take Pan D 1 goli before breakfast and Dolo 2 times a day.');
      expect(mentions.map((m) => m.matchedText)).toEqual(['Pan D', 'Dolo']);
      expect(mentions[0]?.id).toBe('pan-d');
      expect(mentions[1]?.ingredients[0]?.genericId).toBe('paracetamol');
    });
  });

  describe('Defect 2: Visit-only bare family or generic merges with matching user product', () => {
    it('merges visit-only bare family "Dolo" into user "Dolo 650" without reporting duplicate', () => {
      const result = checkClashes([
        { phrase: 'Dolo 650', origin: 'user' },
        { phrase: 'Dolo', origin: 'visit' },
      ]);

      expect(result.duplicateIngredients).toHaveLength(0);
      expect(result.unresolvedMedicines).toHaveLength(0);
    });

    it('merges visit-only generic "paracetamol" into user "Dolo 650" and retains both origins on interactions', () => {
      const result = checkClashes([
        { phrase: 'Dolo 650', origin: 'user' },
        { phrase: 'Warf 5mg', origin: 'user' },
        { phrase: 'paracetamol', origin: 'visit' },
      ]);

      expect(result.duplicateIngredients).toHaveLength(0);
      const warfPara = result.clashes.find(
        (c) =>
          (c.genericA === 'warfarin' && c.genericB === 'paracetamol') ||
          (c.genericA === 'paracetamol' && c.genericB === 'warfarin')
      );
      expect(warfPara).toBeDefined();
      if (warfPara?.genericA === 'paracetamol') {
        expect(warfPara.originsA).toEqual(['user', 'visit']);
        expect(warfPara.originA).toBe('user+visit');
      } else {
        expect(warfPara?.originsB).toEqual(['user', 'visit']);
        expect(warfPara?.originB).toBe('user+visit');
      }
    });

    it('still reports duplicate for two different identified products or two user-list entries', () => {
      const twoBrands = checkClashes([
        { phrase: 'Dolo 650', origin: 'user' },
        { phrase: 'Calpol 500', origin: 'visit' },
      ]);
      expect(twoBrands.duplicateIngredients).toHaveLength(1);
      expect(twoBrands.duplicateIngredients[0]?.genericId).toBe('paracetamol');

      const diffFamilyBare = checkClashes([
        { phrase: 'Calpol 500', origin: 'user' },
        { phrase: 'Dolo', origin: 'visit' },
      ]);
      expect(diffFamilyBare.duplicateIngredients).toHaveLength(1);

      const twoUserEntries = checkClashes([
        { phrase: 'Dolo 650', origin: 'user' },
        { phrase: 'Dolo', origin: 'user' },
      ]);
      expect(twoUserEntries.duplicateIngredients).toHaveLength(1);

      const userGenericAndBrand = checkClashes([
        { phrase: 'Dolo 650', origin: 'user' },
        { phrase: 'paracetamol', origin: 'user' },
      ]);
      expect(userGenericAndBrand.duplicateIngredients).toHaveLength(1);
    });
  });

  describe('Defect 3: Devanagari digits are read as numbers', () => {
    it('resolves "डोलो ६५०" and "टेल्मा ४०" in resolver and transcript mentions', () => {
      const dolo = resolveMedicine('डोलो ६५०');
      expect(['exact', 'alias']).toContain(dolo.confidence);
      expect(dolo.brand?.id).toBe('dolo-650');
      expect(dolo.ingredients[0]?.genericId).toBe('paracetamol');
      expect(dolo.ingredients[0]?.strength).toBe('650 mg');

      const telma = resolveMedicine('टेल्मा ४०');
      expect(['exact', 'alias']).toContain(telma.confidence);
      expect(telma.brand?.id).toBe('telma-40');
      expect(telma.ingredients[0]?.genericId).toBe('telmisartan');
      expect(telma.ingredients[0]?.strength).toBe('40 mg');

      const mentions = findMentions('डॉक्टर ने सुबह डोलो ६५० और टेल्मा ४० लेने को कहा।');
      expect(mentions).toHaveLength(2);
      expect(mentions[0]?.id).toBe('dolo-650');
      expect(mentions[1]?.id).toBe('telma-40');
    });
  });

  describe('Defect 4: Shelcal 500 remains excluded under strict verification', () => {
    it('does not include unverified Shelcal 500', () => {
      expect(BRANDS.some((b) => b.id === 'shelcal-500')).toBe(false);
    });
  });
});
