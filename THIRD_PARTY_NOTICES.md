# Third-party notices

Mentioned's own code is MIT licensed (see [LICENSE](LICENSE)). The components and data below are not covered by that licence and keep their own terms.

## DDInter 2.0 drug-drug interaction data

- **What:** `core/meds/data/interactions.json`, a derivative subset (1,537 unique interaction pairs among 91 mapped generics) extracted from DDInter 2.0. Severity labels are kept as DDInter reports them.
- **Source:** DDInter 2.0, Computational Biology and Drug Design Group (CBDD), Central South University. https://ddinter2.scbdd.com/
- **Licence:** Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0). https://creativecommons.org/licenses/by-nc-sa/4.0/
- **Consequences:** this data is for non-commercial use only, and derivatives of it (including `interactions.json`) stay under CC BY-NC-SA 4.0. The MIT licence does not apply to it. Anyone who wants to use Mentioned commercially must remove this data or obtain separate permission from its owners.
- **Attribution shown in the app** (Catch report, `DDINTER_CREDIT` in `web/src/screens/visit/logic/types.ts`): "Interaction data from DDInter 2.0 (CBDD, Central South University), licensed under CC BY-NC-SA 4.0." The Medicines screen also links to the DDInter 2.0 site.
- **Citation:** Xiong G, Yang Z, Yi J, et al. DDInter: an online drug-drug interaction database towards improving clinical decision-making and patient safety. Nucleic Acids Res. 2022;50(D1):D1200-D1207.
- **Details of the transformation:** [data/LICENSES.md](data/LICENSES.md).

## @breezystack/lamejs (MP3 encoder)

- **What:** a pure JavaScript port of the LAME MP3 encoder, used in a Web Worker to encode recordings before upload (`web/src/audio/mp3-encoder.ts`). Version range `^1.2.7` in `web/package.json`.
- **Source:** https://github.com/shijinyu/lamejs
- **Licence:** GNU Lesser General Public License v3.0 (LGPL-3.0), as declared in the package's own `package.json` and `LICENSE` file.
- **Notes:** the package is used unmodified, as an ordinary npm dependency, and is replaceable by changing the dependency in `web/package.json` and rebuilding. Its licence text ships in the installed package.

## Fonts

Self-hosted from Fontsource packages, all under the SIL Open Font License 1.1. The licence texts are in [web/src/assets/fonts](web/src/assets/fonts).

| Font | Used for | Copyright | Licence file |
| :--- | :--- | :--- | :--- |
| Eczar | display text | 2014 The Eczar Project Authors (https://github.com/rosettatype/eczar) | `OFL-Eczar.txt` |
| Anek Latin | body text | 2021 The Anek Project Authors (https://github.com/EkType/Anek) | `OFL-Anek.txt` |
| Noto Sans Devanagari | Hindi text | 2022 The Noto Project Authors (https://github.com/notofonts/devanagari) | `OFL-Noto-Sans-Devanagari.txt` |

## Other bundled data

- **ATC classifications:** from the U.S. National Library of Medicine RxNav / RxClass APIs (U.S. Government data, public domain), fetched at build time by `data/fetch-atc.mjs` and cached in `data/atc_cache.json`. No runtime calls.
- **Indian brand verification:** product names, compositions and strengths were checked against public Netmeds India and PharmEasy product pages at build time (`data/verify-brands.mjs`). Only the audit record is kept, in `data/verification_records.json`. See [data/LICENSES.md](data/LICENSES.md).
- **Runtime literature search (Research mode):** abstracts are fetched on request from NCBI PubMed and Europe PMC; nothing from them is bundled.

## Test audio

The recordings in `fixtures/audio/` are synthetic or tone-only, generated for this project with text-to-speech voices. They contain no real patient data. See [fixtures/README.md](fixtures/README.md).

## npm dependencies

Other runtime dependencies (React, React Router, Dexie, Hono, Zod) and the build and test tooling are installed from npm under their own open-source licences; see each package's `LICENSE` in `node_modules` and the manifests in [package.json](package.json), [core/package.json](core/package.json), [server/package.json](server/package.json) and [web/package.json](web/package.json).
