// core/meds/__tests__/mentions.test.ts
import { describe, expect, it } from 'vitest';
import { findMentions } from '../mentions.js';

describe('Mention Finder', () => {
  it('identifies known medicines in natural clinical transcripts', () => {
    const text = 'Patient was advised to take Dolo 650 twice daily after food and Pan D in the morning.';
    const mentions = findMentions(text);

    expect(mentions).toHaveLength(2);
    expect(mentions[0]?.id).toBe('dolo-650');
    expect(mentions[0]?.matchedText).toBe('Dolo 650');
    expect(mentions[0]?.confidence).toBe('exact');
    expect(mentions[1]?.id).toBe('pan-d');
    expect(mentions[1]?.matchedText).toBe('Pan D');
    expect(mentions[1]?.confidence).toBe('exact');
  });

  it('preserves composite suffix medicines without truncating to base name and avoids inventing strengths', () => {
    const text = 'Doctor switched the prescription from Telma 40 to Telma AM and added Zerodol-SP for swelling.';
    const mentions = findMentions(text);

    expect(mentions).toHaveLength(3);
    expect(mentions[0]?.id).toBe('telma-40');
    expect(mentions[1]?.matchedText).toBe('Telma AM');
    expect(mentions[1]?.ingredients.map((i) => i.genericId).sort()).toEqual([
      'amlodipine',
      'telmisartan',
    ]);
    // Speaker said "Telma AM" without 40mg -> never invent 40 mg
    for (const ing of mentions[1]?.ingredients ?? []) {
      expect(ing.strength).toBeUndefined();
    }
    expect(mentions[2]?.id).toBe('zerodol-sp');

    const bareTelma = mentions.filter((m) => m.matchedText === 'Telma');
    expect(bareTelma).toHaveLength(0);
  });

  it('guards against ordinary English words ("pan", "can", "pain", "nice") in prose', () => {
    const ordinaryText =
      'I heated oil in a pan on the stove. The nurse was very nice and polite. ' +
      'The patient complained of severe pain in the left arm. Can we proceed?';

    const mentions = findMentions(ordinaryText);
    expect(mentions).toHaveLength(0);
  });

  it('reports ambiguous family mentions ("Telma", "टेल्मा", "Zerodol", "Allegra") with candidates and uniform Devanagari without strength', () => {
    const text =
      'डॉक्टर साहब ने सुबह डोलो लेने को बोला था, फिर टेल्मा और शाम को Zerodol या Allegra लेने को कहा।';
    const mentions = findMentions(text);

    expect(mentions).toHaveLength(4);

    // "डोलो" -> uniform Dolo family (Paracetamol) with NO strength reported
    const doloM = mentions[0];
    expect(doloM?.matchedText).toBe('डोलो');
    expect(doloM?.confidence).toBe('alias');
    expect(doloM?.ingredients[0]?.genericId).toBe('paracetamol');
    expect(doloM?.ingredients[0]?.strength).toBeUndefined();

    // "टेल्मा" -> ambiguous mixed family with candidates
    const telmaM = mentions[1];
    expect(telmaM?.matchedText).toBe('टेल्मा');
    expect(telmaM?.confidence).toBe('ambiguous');
    expect(telmaM?.kind).toBe('brand_family');
    expect(telmaM?.candidates?.length).toBeGreaterThanOrEqual(4);
    expect(telmaM?.ingredients).toHaveLength(0);

    // "Zerodol" -> ambiguous mixed family
    const zerodolM = mentions[2];
    expect(zerodolM?.matchedText).toBe('Zerodol');
    expect(zerodolM?.confidence).toBe('ambiguous');
    expect(zerodolM?.candidates?.some((c) => c.name === 'Zerodol SP')).toBe(true);

    // "Allegra" -> ambiguous mixed family (Allegra 120mg vs Allegra M)
    const allegraM = mentions[3];
    expect(allegraM?.matchedText).toBe('Allegra');
    expect(allegraM?.confidence).toBe('ambiguous');
    expect(allegraM?.candidates?.map((c) => c.id).sort()).toEqual(['allegra-120mg', 'allegra-m']);
  });

  it('reports a family name followed by an unknown variant word ("Rantac D", "Pantocid D") as unresolved, never as base product', () => {
    const text = 'Patient was prescribed Rantac D in the evening and Pantocid D before breakfast.';
    const mentions = findMentions(text);

    expect(mentions).toHaveLength(2);
    expect(mentions[0]?.matchedText).toBe('Rantac D');
    expect(mentions[0]?.confidence).toBe('unresolved');
    expect(mentions[0]?.unresolvedVariant).toBe(true);
    expect(mentions[0]?.ingredients).toHaveLength(0);

    expect(mentions[1]?.matchedText).toBe('Pantocid D');
    expect(mentions[1]?.confidence).toBe('unresolved');
    expect(mentions[1]?.unresolvedVariant).toBe(true);
    expect(mentions[1]?.ingredients).toHaveLength(0);
  });

  it('discards overlapping sub-matches so composite names stay unified', () => {
    const text = 'Patient is on Augmentin 625 Duo for bacterial sinusitis.';
    const mentions = findMentions(text);

    expect(mentions).toHaveLength(1);
    expect(mentions[0]?.id).toBe('augmentin-625-duo');
    expect(mentions[0]?.matchedText).toBe('Augmentin 625 Duo');
  });

  it('scans a 5,000+ character clinical transcript in well under 100ms after warmup (Rule 13)', () => {
    const sentence =
      'Patient has been taking Dolo 650 after breakfast and Telma AM before lunch while mentioning Rantac D and Pan D yesterday. ';
    const transcript = sentence.repeat(45); // ~5,400 chars
    expect(transcript.length).toBeGreaterThan(5000);

    // Warmup call
    const warmMentions = findMentions(transcript);
    expect(warmMentions.length).toBeGreaterThan(100);

    const startMs = Date.now();
    for (let k = 0; k < 10; k++) {
      findMentions(transcript);
    }
    const perCallMs = (Date.now() - startMs) / 10;

    expect(perCallMs).toBeLessThan(100);
  });
});
