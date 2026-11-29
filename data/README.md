# Medicine Data & Clash Engine Pipeline

This directory contains the data sources, ingestion scripts, verification records, and build pipeline for the pure TypeScript medicine and drug interaction engine in `core/meds/`.

---

## 1. Reuse Before Build: Evaluation of Existing Datasets

Existing public clinical pharmacology and drug datasets were evaluated prior to building the pipeline:

| Dataset | Decision | Clinical / Technical Rationale |
| :--- | :--- | :--- |
| **DDInter 2.0** | **Selected & Used** | Curated drug-drug interaction matrix with explicit severity ratings (`Major`, `Moderate`, `Minor`, `Unknown`). 222,383 pairwise interaction rows across 8 downloadable ATC categories (A, B, D, H, L, P, R, V). |
| **RxNav / RxClass API** | **Selected & Used** | U.S. National Library of Medicine API queried by `data/fetch-atc.mjs` to retrieve authoritative Anatomical Therapeutic Chemical (ATC) classes per ingredient, cached in `data/atc_cache.json`. |
| **Netmeds India & PharmEasy** | **Selected & Used** | Public Indian pharmacy pages fetched by `data/verify-brands.mjs` using a generic user agent (`MentionedHealth/1.0`) solely to verify exact product names, active compositions, and strengths from structured page data with audit records in `data/verification_records.json`. |
| **Jan Aushadhi / NLEM** | **Rejected for Automated Ingestion** | Examined for Indian essential medicines. Rejected for automated pipeline ingestion because public releases lack pairwise drug-drug interaction tables, severity gradings, and machine-readable Indian brand variant catalogs. |
| **DailyMed / OpenFDA** | **Rejected for Brand Mapping** | Focuses exclusively on U.S. NDC packaging. Omits Indian brand names, Indian fixed-dose combination formulations, and non-FDA approved molecules widely prescribed in India (e.g. Aceclofenac, Ambroxol, Cilnidipine, Domperidone). |

---

## 2. Verified Dataset Counts

The deterministic pipeline (`data/verify-brands.mjs` + `data/build-meds.mjs`) exports four modular JSON datasets into `core/meds/data/`:
1. `brands.json` — **149** verified Indian pharmaceutical products (150 candidates checked; 1 dropped for unmapped composition `ELEMENTAL CALCIUM 500MG`).
2. `generics.json` — **107** canonical generic entities (**91** mapped to DDInter 2.0; **16** truly absent from DDInter 2.0).
3. `interactions.json` — **1,537** unique interaction pairs extracted from DDInter 2.0:
   - `Major`: 52
   - `Moderate`: 482
   - `Minor`: 96
   - `Unknown`: 907
4. `stt_hints.json` — **404** deduplicated spoken hints ordered by clinical frequency from a curated priority list (with top Indian brand families `Dolo`, `Crocin`, `Pan`, `Combiflam`, `Telma`, `Glycomet`, `Ecosprin`, `Thyronorm` appearing within the first 40).

Entrypoint: `core/meds/data/index.ts` imports and exports typed JSON modules directly in 11 lines.

---

## 3. Indian Brands & Strict Verification (`data/verify-brands.mjs`)

- **Single Source of Truth**: Input candidates are listed once in `data/brand_candidates.json` (`{ id, name, url }`). No invented compositions are stored in candidate entries.
- **Exact Name & Reviewed Ingredient Parsing (`data/parse-composition.mjs`)**:
  - **Product Name Match**: The page's own structured product name (`product.name` on Netmeds, Schema.org `Drug.name` on PharmEasy) must match the candidate's variant words and strength numbers. Mismatches are dropped.
  - **Pack Noise Removal**: Packaging counts (`15's`, `200md`, `100ml`), dosage forms, and flavours (`Orange Flavour`) are cleaned by a general rule.
  - **Exact Reviewed Ingredient Map**: Unanchored substring regexes are banned. Each ingredient clause has strengths and an explicit reviewed list of trailing salt/release qualifiers removed (`hydrochloride`, `besylate`, `magnesium trihydrate`, `sr`, etc.) and must match an exact key in `EXACT_INGREDIENT_MAP`. Bare `"elemental calcium"` is not mapped to `"calcium-carbonate"`.
  - **Dropped / Excluded Candidates**:
    - `shelcal-500` (`Shelcal 500`): dropped during verification because Netmeds `ingredients` states `"CHOLECALCIFEROL(VIT D3) 250IU+ELEMENTAL CALCIUM 500MG"` without naming the calcium salt (`cipcal-500mg` is verified instead with explicit `"Calcium Carbonate 500 mg+Cholecalciferol 250 IU"`).
    - `autrin` (`Autrin`): excluded because public sources disagree (Netmeds `ingredients` lists `PYRIDOXINE 15MCG` while Netmeds `genericnamewithdosage` lists `Methylcobalamin 15 mcg` and PharmEasy conflates mecobalamin/cyanocobalamin).
    - `zincovit` (`Zincovit`): excluded because structured product pages state only `"Minerals+Vitamins"` without verifiable per-ingredient salts/strengths.
    - `omez-d` (plain non-SR Dr. Reddy's `Omez D`): excluded because no distinct structured page existed; verified `Omez D SR` (Omeprazole 20 mg + Domperidone 30 mg) and `Omee D` (Omeprazole 20 mg + Domperidone 10 mg) are included instead.
- **Conflict-Free Aliases**: `brands.json` aliases identify only their exact product variant and strength. Build validation and tests fail if any alias matches two brands. Brand family lookup is derived in `core/meds/resolver.ts`.

---

## 4. DDInter 2.0 Interaction Subset & ATC Coverage Model

### ATC Multi-Class Coverage Model
Drugs frequently belong to multiple ATC classes (for instance, Ibuprofen spans `M` and `R`; Phenylephrine spans `C`, `R`, and `S`; Caffeine spans `D`, `N`, and `V`). All ATC codes per generic are fetched from RxNav/RxClass by `data/fetch-atc.mjs` and cached in `data/atc_cache.json`. Additional verified notes in `fetch-atc.mjs` account for `rosuvastatin` (523 rows in DDInter file `A`), `ferrous-ascorbate` (WHO `B03AA07` iron), and the 12 uncatalogued Indian molecules. Where ATC class cannot be established from RxNav or WHO (`pantothenic-acid`), `coveredByDDInterDownload` stays `false` (`not_covered`).

**Build-Time Invariant Check**:
`data/build-meds.mjs` scans all **222,383** rows across all 8 DDInter CSV files and fails if any row pairs two drugs classified as uncovered by the ATC model:
- Rows scanned: **222,383**
- Rows with both drugs uncovered: **0**

Every pairwise drug check emits one of three explicit states:
1. `clash_found` — DDInter interaction row present (`Major`, `Moderate`, `Minor`, or `Unknown`).
2. `checked_none_listed` — At least one drug belongs to a downloaded ATC category (`A, B, D, H, L, P, R, V`) and both drugs have valid DDInter IDs, with no interaction row listed.
3. `not_covered` — Either at least one drug is absent from DDInter (`drug_not_in_ddinter`), or neither drug belongs to a downloaded ATC group / no ATC class could be established (`atc_not_downloaded`).

### DDInter Name-Differs Mappings (All Reviewed Cases)
Build scripts enforce an exact name/synonym audit: if any generic's name or synonym equals a DDInter drug name while unmapped, the build fails. All cases where the DDInter name differs from the canonical generic name are listed below:

| Canonical Generic | DDInter ID | DDInter Drug Name | Justification |
| :--- | :--- | :--- | :--- |
| `aspirin` | `DDInter20` | Acetylsalicylic acid | Standard INN name indexed by DDInter. |
| `ferrous-ascorbate` | `DDInter975` | Iron | Represents elemental/oral iron chelation interactions (levothyroxine, fluoroquinolones) matching ferrous ascorbate; kept separate from `ferrous-fumarate`. |
| `methylcobalamin` | `DDInter1136` | Mecobalamin | Exact INN synonym for methylcobalamin; kept separate from cyanocobalamin. |
| `niacinamide` | `DDInter1289` | Nicotinamide | Exact chemical synonym (`Nicotinamide`, DDInter1289); never mapped to `Niacin` (nicotinic acid, DDInter1286), preventing false Major statin clashes. |
| `paracetamol` | `DDInter14` | Acetaminophen | Standard USAN name indexed by DDInter. |
| `torsemide` | `DDInter1836` | Torasemide | Standard INN spelling indexed by DDInter. |
| `zinc-sulphate` | `DDInter1966` | Zinc sulfate | US spelling difference (`sulfate` vs `sulphate`). |

### Generics Absent from DDInter 2.0 (16 Unmapped Generics)
The following 16 canonical generics are genuinely absent from DDInter 2.0 CSVs (`ddinterId: null`) and always yield `not_covered` (`reason: 'drug_not_in_ddinter'`):
- **12 Indian / non-FDA prescription drugs**: `aceclofenac`, `ambroxol`, `bilastine`, `cilnidipine`, `domperidone`, `guaiphenesin`, `mebeverine`, `pheniramine`, `serratiopeptidase`, `thiocolchicoside`, `trypsin-chymotrypsin`, `vildagliptin`.
- **4 B-complex vitamins (present in Becosules, not indexed in DDInter 2.0)**: `biotin`, `pantothenic-acid`, `riboflavin`, `thiamine`.

---

## 5. Matching Model & Safety Limitations

- **Exact Variant + Strength Matching**: All non-numeric variant words matter equally (ignoring only unit, dosage-form, and pack words). A phrase resolves to a specific `Brand` only when variant words and any stated strengths match that product.
- **No Fabricated or Implied Strengths**: If a strength is omitted (`Telma H`) or does not match any sibling (`Dolo 1000`, `Crocin 500`, `Eltroxin 100`, `Pan-D 40`), the engine resolves only the ingredient set when all matching-variant products agree, omits all strengths, omits any `brand` object whose name implies a strength, and flags `strengthMismatch: true` when a stated strength mismatched.
- **Brand Family Disambiguation**: Bare family names resolve without strength only when every product in the family (including suffixed ones) shares the same ingredients (`Dolo`, `Crocin`, `Thyronorm`); mixed families (`Pan`, `Telma`, `टेल्मा`, `Montair`, `Amaryl`, `Zerodol`, `Meftal`, `Ecosprin`) return candidate lists.
- **Unknown Variant Protection**: A family name followed by an unknown variant word (`Rantac D`, `Pantocid D`) never resolves to the base product (`unknown` in resolver, `unresolved` in transcript mentions).
- **Medical Advice Limit**: Engine text never advises stopping a medicine or implies a combination is safe; guidance is framed objectively as asking a doctor or pharmacist.

---

## 6. Reproducing the Build & Running Checks

```bash
# 1. Download DDInter CSVs into data/.cache/ddinter/
node data/download-ddinter.mjs

# 2. Fetch ATC classifications from RxNav into data/atc_cache.json
node data/fetch-atc.mjs

# 3. Verify brand candidates (cached under data/.cache/pages/)
node data/verify-brands.mjs

# 4. Build core/meds/data/{generics,interactions,stt_hints}.json and index.ts
node data/build-meds.mjs

# 5. Run workspace typecheck, lint, unit tests, build, and speech-API ban check
npm run check
```
