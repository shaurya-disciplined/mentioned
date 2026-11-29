// core/meds/__tests__/resolver.test.ts
import { describe, expect, it } from 'vitest';
import { BRANDS } from '../data/index.js';
import { parseMedicineIdentity, resolveMedicine } from '../resolver.js';

describe('Medicine Resolver', () => {
  describe('Exact and Alias Brand Lookups', () => {
    it('resolves standard Indian brands exactly when variant and strength match', () => {
      const dolo = resolveMedicine('Dolo 650');
      expect(dolo.confidence).toBe('exact');
      expect(dolo.brand?.id).toBe('dolo-650');
      expect(dolo.ingredients).toHaveLength(1);
      expect(dolo.ingredients[0]?.genericId).toBe('paracetamol');
      expect(dolo.ingredients[0]?.strength).toBe('650 mg');

      const razo = resolveMedicine('Razo 20mg');
      expect(razo.confidence).toBe('exact');
      expect(razo.brand?.id).toBe('razo-20mg');
      expect(razo.ingredients[0]?.genericId).toBe('rabeprazole');
      expect(razo.ingredients[0]?.strength).toBe('20 mg');
    });

    it('resolves brands case-insensitively and with punctuation variations', () => {
      const crocin = resolveMedicine('crocin advance');
      expect(crocin.confidence).toBe('exact');
      expect(crocin.brand?.id).toBe('crocin-advance');

      const augmentin = resolveMedicine('augmentin-625-duo');
      expect(augmentin.confidence).toBe('alias');
      expect(augmentin.brand?.id).toBe('augmentin-625-duo');
    });

    it('resolves generic names directly without fabricating strength', () => {
      const para = resolveMedicine('paracetamol');
      expect(para.confidence).toBe('exact');
      expect(para.generic?.id).toBe('paracetamol');
      expect(para.ingredients[0]?.genericId).toBe('paracetamol');
      expect(para.ingredients[0]?.strength).toBeUndefined();

      const acet = resolveMedicine('acetaminophen');
      expect(acet.confidence).toBe('alias');
      expect(acet.generic?.id).toBe('paracetamol');
    });
  });

  describe('Suffix Traps & Strength Safety (Rules 8-11)', () => {
    it('differentiates single-agent PPI vs D combination (Razo vs Razo D)', () => {
      const razo = resolveMedicine('Razo 20mg');
      const razoD = resolveMedicine('Razo D');

      expect(razo.brand?.id).toBe('razo-20mg');
      expect(razo.ingredients).toHaveLength(1);
      expect(razo.ingredients[0]?.genericId).toBe('rabeprazole');

      expect(razoD.brand?.id).toBe('razo-d');
      expect(razoD.ingredients).toHaveLength(2);
      expect(razoD.ingredients.map((i) => i.genericId).sort()).toEqual([
        'domperidone',
        'rabeprazole',
      ]);

      // Bare "Razo" has mixed family (Razo 20mg vs Razo D) -> must return candidates
      const razoBare = resolveMedicine('Razo');
      expect(razoBare.confidence).toBe('fuzzy');
      expect(razoBare.ambiguousFamily).toBe(true);
      expect(razoBare.ingredients).toHaveLength(0);
    });

    it('differentiates Pan D vs Pantocid DSR', () => {
      const panD = resolveMedicine('Pan D');
      const pantocidDsr = resolveMedicine('Pantocid DSR');

      expect(panD.brand?.id).toBe('pan-d');
      expect(panD.ingredients.map((i) => i.genericId).sort()).toEqual([
        'domperidone',
        'pantoprazole',
      ]);
      // Speaker did not state a strength on "Pan D" -> do not report unstated strengths
      expect(panD.ingredients[0]?.strength).toBeUndefined();

      expect(pantocidDsr.brand?.id).toBe('pantocid-dsr');
      expect(pantocidDsr.ingredients).toHaveLength(2);
    });

    it('differentiates Telma vs Telma H vs Telma AM and omits implied brand/strength when strength is unstated', () => {
      const telma40 = resolveMedicine('Telma 40');
      expect(telma40.brand?.id).toBe('telma-40');
      expect(telma40.ingredients[0]?.genericId).toBe('telmisartan');
      expect(telma40.ingredients[0]?.strength).toBe('40 mg');

      // "Telma H" omits strength -> resolves ingredients without strength and NO strength-implying brand object
      const telmaH = resolveMedicine('Telma H');
      expect(telmaH.confidence).toBe('alias');
      expect(telmaH.brand).toBeUndefined();
      expect(telmaH.ingredients.map((i) => i.genericId).sort()).toEqual([
        'hydrochlorothiazide',
        'telmisartan',
      ]);
      for (const ing of telmaH.ingredients) {
        expect(ing.strength).toBeUndefined();
      }

      // "Telma H 40mg" states matching strength -> resolves exact brand
      const telmaH40 = resolveMedicine('Telma H 40mg');
      expect(telmaH40.brand?.id).toBe('telma-h-40mg');

      const telmaAM = resolveMedicine('Telma AM');
      expect(telmaAM.confidence).toBe('alias');
      expect(telmaAM.brand).toBeUndefined();
      expect(telmaAM.ingredients.map((i) => i.genericId).sort()).toEqual([
        'amlodipine',
        'telmisartan',
      ]);
    });

    it('differentiates Zerodol vs Zerodol-P vs Zerodol-SP vs Zerodol-TH', () => {
      const zerodol = resolveMedicine('Zerodol 100');
      const zerodolP = resolveMedicine('Zerodol P');
      const zerodolSP = resolveMedicine('Zerodol SP');
      const zerodolTH = resolveMedicine('Zerodol TH');

      expect(zerodol.brand?.id).toBe('zerodol-100');
      expect(zerodol.ingredients[0]?.genericId).toBe('aceclofenac');

      expect(zerodolP.brand?.id).toBe('zerodol-p');
      expect(zerodolP.ingredients.map((i) => i.genericId).sort()).toEqual([
        'aceclofenac',
        'paracetamol',
      ]);

      expect(zerodolSP.brand?.id).toBe('zerodol-sp');
      expect(zerodolSP.ingredients.map((i) => i.genericId).sort()).toEqual([
        'aceclofenac',
        'paracetamol',
        'serratiopeptidase',
      ]);

      expect(zerodolTH.confidence).toBe('alias');
      expect(zerodolTH.brand).toBeUndefined();
      expect(zerodolTH.ingredients.map((i) => i.genericId).sort()).toEqual([
        'aceclofenac',
        'thiocolchicoside',
      ]);
    });

    it('differentiates Meftal 500 vs Meftal Forte vs Meftal Spas', () => {
      const meftal500 = resolveMedicine('Meftal 500');
      const meftalForte = resolveMedicine('Meftal Forte');
      const meftalSpas = resolveMedicine('Meftal Spas');

      expect(meftal500.brand?.id).toBe('meftal-500');
      expect(meftal500.ingredients[0]?.genericId).toBe('mefenamic-acid');

      expect(meftalForte.brand?.id).toBe('meftal-forte');
      expect(meftalForte.ingredients.map((i) => i.genericId).sort()).toEqual([
        'mefenamic-acid',
        'paracetamol',
      ]);

      expect(meftalSpas.brand?.id).toBe('meftal-spas');
      expect(meftalSpas.ingredients.map((i) => i.genericId).sort()).toEqual([
        'dicyclomine',
        'mefenamic-acid',
      ]);
    });

    it('resolves exact product Flexon without confusing with Flexon MR', () => {
      const flexon = resolveMedicine('Flexon');
      expect(flexon.confidence).toBe('exact');
      expect(flexon.brand?.id).toBe('flexon');
      expect(flexon.ingredients.map((i) => i.genericId).sort()).toEqual([
        'ibuprofen',
        'paracetamol',
      ]);

      const flexonMr = resolveMedicine('Flexon MR');
      expect(flexonMr.confidence).toBe('exact');
      expect(flexonMr.brand?.id).toBe('flexon-mr');
      expect(flexonMr.ingredients.map((i) => i.genericId).sort()).toEqual([
        'chlorzoxazone',
        'ibuprofen',
        'paracetamol',
      ]);
    });

    it('differentiates Calpol 500 vs Calpol 650', () => {
      const calpol500 = resolveMedicine('Calpol 500');
      const calpol650 = resolveMedicine('Calpol 650');

      expect(calpol500.brand?.id).toBe('calpol-500');
      expect(calpol500.ingredients[0]?.strength).toBe('500 mg');

      expect(calpol650.brand?.id).toBe('calpol-650');
      expect(calpol650.ingredients[0]?.strength).toBe('650 mg');
    });
  });

  describe('Devanagari Lookups', () => {
    it('resolves uniform Devanagari family names without inventing strength, and returns candidates for mixed families', () => {
      const doloDev = resolveMedicine('डोलो');
      expect(['exact', 'alias']).toContain(doloDev.confidence);
      expect(doloDev.brand).toBeUndefined();
      expect(doloDev.ingredients[0]?.genericId).toBe('paracetamol');
      expect(doloDev.ingredients[0]?.strength).toBeUndefined();

      const telmaDev = resolveMedicine('टेल्मा');
      expect(telmaDev.confidence).toBe('fuzzy');
      expect(telmaDev.ambiguousFamily).toBe(true);
      expect(telmaDev.ingredients).toHaveLength(0);
      expect(telmaDev.candidates?.length).toBeGreaterThanOrEqual(4);

      const paraDev = resolveMedicine('पैरासिटामोल');
      expect(['exact', 'alias']).toContain(paraDev.confidence);
      expect(paraDev.generic?.id).toBe('paracetamol');

      const panDDev = resolveMedicine('पैन डी');
      expect(['exact', 'alias']).toContain(panDDev.confidence);
      expect(panDDev.brand?.id).toBe('pan-d');

      const aspirinDev = resolveMedicine('एस्पिरिन');
      expect(['exact', 'alias']).toContain(aspirinDev.confidence);
      expect(aspirinDev.generic?.id).toBe('aspirin');
    });
  });

  describe('Fuzzy Matching Rules (Rule 12)', () => {
    it('never silently accepts a fuzzy match; returns candidates for confirmation', () => {
      const result = resolveMedicine('Metformn');
      expect(result.confidence).toBe('fuzzy');
      expect(result.brand).toBeUndefined();
      expect(result.generic).toBeUndefined();
      expect(result.ingredients).toHaveLength(0);
      expect(result.candidates).toBeDefined();
      expect(result.candidates?.length).toBeGreaterThan(0);
      expect(result.candidates?.[0]?.name).toContain('Metformin');
    });

    it('does not auto-resolve look-alike drug names', () => {
      const clonaz = resolveMedicine('Clonazepam');
      expect(clonaz.confidence).toBe('exact');
      expect(clonaz.generic?.id).toBe('clonazepam');

      const clobaz = resolveMedicine('Clobazam');
      expect(clobaz.confidence).toBe('exact');
      expect(clobaz.generic?.id).toBe('clobazam');

      expect(clonaz.generic?.id).not.toBe(clobaz.generic?.id);
    });
  });

  describe('Ordinary Word & Typed-Field Pan Rule (Rule 13)', () => {
    it('rejects non-medicine ordinary English words as unknown', () => {
      const ordinaryWords = ['can', 'nice', 'nice-o', 'may', 'it', 'so', 'as', 'at', 'be', 'do', 'pain', 'all'];
      for (const word of ordinaryWords) {
        const res = resolveMedicine(word);
        expect(res.confidence).toBe('unknown');
        expect(res.ingredients).toHaveLength(0);
      }
    });

    it('returns Pan family candidates in typed medicine field resolveMedicine("Pan")', () => {
      const pan = resolveMedicine('Pan');
      expect(pan.confidence).toBe('fuzzy');
      expect(pan.ambiguousFamily).toBe(true);
      expect(pan.ingredients).toHaveLength(0);
      const candIds = pan.candidates?.map((c) => c.id) ?? [];
      expect(candIds).toContain('pan-40mg');
      expect(candIds).toContain('pan-d');
    });

    it('reports completely unknown phrases as unknown', () => {
      const res = resolveMedicine('Xylophone Fantasia Extra 999');
      expect(res.confidence).toBe('unknown');
      expect(res.brand).toBeUndefined();
      expect(res.generic).toBeUndefined();
      expect(res.ingredients).toHaveLength(0);
    });
  });

  describe('Item 15: Invariant Suite Over EVERY Brand in BRANDS', () => {
    it('appending an absent variant word to ANY brand NEVER resolves to a product or ingredients', () => {
      for (const brand of BRANDS) {
        const probe = `${brand.name} Xyzz`;
        const res = resolveMedicine(probe);
        expect(res.confidence).toBe('unknown');
        expect(res.brand).toBeUndefined();
        expect(res.ingredients).toHaveLength(0);
        expect(res.unresolvedVariant).toBe(true);
      }
    });

    it('stating a nonexistent strength (9876mg) on ANY brand NEVER reports 9876mg or the sibling strength/brand object', () => {
      for (const brand of BRANDS) {
        const id = parseMedicineIdentity(brand.name);
        const probe = `${id.variantKey} 9876mg`;
        const res = resolveMedicine(probe);
        expect(res.brand).toBeUndefined();
        for (const ing of res.ingredients) {
          expect(ing.strength).toBeUndefined();
        }
        if (res.confidence === 'alias') {
          expect(res.strengthMismatch).toBe(true);
        }
      }
    });

    it('every bare mixed-composition family without an exact strengthless product NEVER resolves to ingredients', () => {
      const familyMap = new Map<string, typeof BRANDS>();
      for (const brand of BRANDS) {
        const { familyWord } = parseMedicineIdentity(brand.name);
        const list = familyMap.get(familyWord) ?? [];
        list.push(brand);
        familyMap.set(familyWord, list);
      }

      for (const [familyWord, members] of familyMap.entries()) {
        const sigs = new Set(
          members.map((m) =>
            Array.from(new Set(m.ingredients.map((i) => i.genericId)))
              .sort()
              .join('+')
          )
        );
        const hasExactBareProduct = members.some((m) => {
          const id = parseMedicineIdentity(m.name);
          return id.variantWords.length === 1 && id.strengths.length === 0;
        });

        if (sigs.size > 1 && !hasExactBareProduct) {
          const res = resolveMedicine(familyWord);
          expect(res.confidence).toBe('fuzzy');
          expect(res.ambiguousFamily).toBe(true);
          expect(res.ingredients).toHaveLength(0);
          expect(res.candidates?.length).toBe(members.length);
        }
      }
    });
  });
});
