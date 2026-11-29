# Data Sources, Licences and Attributions

This document credits all external data sources used in the Mentioned medicine data library and defines their applicable licences.

---

## 1. DDInter 2.0 (Drug-Drug Interaction Database)

- **Source**: DDInter 2.0, developed by the Computational Biology and Drug Design Group (CBDD), Central South University.
- **Website**: [https://ddinter2.scbdd.com/](https://ddinter2.scbdd.com/)
- **Licence**: **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)**
  - Full licence text: [https://creativecommons.org/licenses/by-nc-sa/4.0/](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- **Citation**:
  - Xiong G, Yang Z, Yi J, et al. *DDInter: an online drug-drug interaction database towards improving clinical decision-making and patient safety.* Nucleic Acids Res. 2022;50(D1):D1200-D1207.
- **Notice of Transformation**:
  - The interaction dataset in `core/meds/data/interactions.json` is a derivative subset extracted from DDInter 2.0 CSV files (codes A, B, D, H, L, P, R, V).
  - The subset covers interactions among our 91 DDInter-mapped canonical generics (1,537 unique interaction pairs).
  - Severity classifications (`Major`, `Moderate`, `Minor`, `Unknown`) are preserved exactly as reported in DDInter 2.0.
  - **Licence Inheritance**: In accordance with the ShareAlike clause of CC BY-NC-SA 4.0, `core/meds/data/interactions.json` and any direct derivative data files **remain licensed under CC BY-NC-SA 4.0**.

---

## 2. RxNav & RxClass (U.S. National Library of Medicine)

- **Source**: U.S. National Library of Medicine (NLM), National Institutes of Health.
- **Website**: [https://rxnav.nlm.nih.gov/](https://rxnav.nlm.nih.gov/)
- **Licence & Terms**: RxNav and RxClass public APIs provided by the National Library of Medicine. Data produced by the U.S. Government is in the public domain.
- **Usage**: Used by `data/fetch-atc.mjs` at build time to fetch all Anatomical Therapeutic Chemical (ATC) classification classes for canonical generic active ingredients, cached in `data/atc_cache.json`. No runtime network calls are made.

---

## 3. Public Indian Pharmacy Monograph Pages (Netmeds India & PharmEasy India)

- **Sources**:
  - Netmeds Marketplace Limited ([https://www.netmeds.com/](https://www.netmeds.com/))
  - PharmEasy ([https://pharmeasy.in/](https://pharmeasy.in/))
- **Usage & Audit Trail**: Public product pages fetched at build time by `data/verify-brands.mjs` using a generic user agent (`MentionedHealth/1.0`) solely to verify product names, active ingredients, and dosage strengths from structured page fields (`__INITIAL_STATE__` on Netmeds, Schema.org `Drug` LD-JSON on PharmEasy). Every verified brand has a permanent audit entry in `data/verification_records.json` recording `brandId`, `brandName`, `pageProductName`, `sourceUrl`, `httpStatus` (200), `checkedAt`, `pageComposition`, and `matchedComposition`.
