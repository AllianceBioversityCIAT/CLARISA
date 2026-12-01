# Vocabulary licensing: options, upstream license map and recommendation

- Ticket: CLR-25 (research subtask of CLR-7, "Define licensing strategy for CLARISA vocabularies")
- Status: draft for review. This document is a research input. It is not legal advice and it does not take the decision. The decision belongs to CGIAR / Alliance leadership and Alliance legal (CLR-26).
- Date: 2026-12-01
- Convention: every external claim carries a source URL. Anything that could not be confirmed is marked `[to be confirmed]`.

## 1. Scope and what is already licensed

- The repository code is under the Apache License 2.0 (`LICENSE` at the repository root). That license covers the source code only. It does not state terms for the data (vocabularies, code lists, names, identifiers) that CLARISA stores and serves through its API. No data license is declared today, which is the gap raised in CLR-7.
- One part of the code base already models a license for data: the Global Concepts module has a `license` column on schemes and releases (`clarisa-back/src/api/global-concepts/entities/gc-scheme.entity.ts`, `gc-release.entity.ts`), exported as `dcterms:license` (`clarisa-back/src/api/global-concepts/services/concepts-export.service.ts`). The classic list endpoints (countries, institutions, etc.) have no equivalent field.
- Two kinds of content must be separated:
  - CLARISA-owned content: curation, structure, mappings, CGIAR-specific lists, descriptions written by CGIAR staff.
  - Upstream content: codes, names and records taken from third-party standards or registries. CLARISA cannot relicense these; it can only comply with, and surface, the upstream terms.

## 2. Licensing options for CLARISA-owned content

Reference points on the licenses themselves:
- CC BY 4.0: reuse, remix and commercial use allowed with credit. CC BY-SA 4.0: same plus adaptations must be shared under the same or a compatible license. Source: https://creativecommons.org/share-your-work/cclicenses/
- CC 4.0 licenses also cover sui generis database rights, and Creative Commons states it recommends CC0 for scientific data and notes CC licenses can be used for data where CC0 is not desired. CC0 cannot be revoked once applied. Sources: https://wiki.creativecommons.org/wiki/CC0_use_for_data , https://wiki.creativecommons.org/CC0_FAQ

| Option | Machine reuse | Attribution burden | Compatibility | Main tradeoffs |
|-|-|-|-|-|
| A. CC0 1.0 (public domain dedication) | Best. No conditions, so harvesters and linked-data consumers can merge it with anything. | None for consumers. CGIAR may still request credit as a norm, not a legal term. | Compatible with every other license, including CC BY upstream data when combined (the upstream credit still has to be kept for that part). | Irrevocable. No legal lever to require credit or stop misrepresentation. Cannot be applied to upstream content CLARISA does not own. Marie's stated preference (CLR-7). |
| B. CC BY 4.0 | Very good. Only condition is credit, which can be automated with a license field and a source URL in the response. | Low to moderate. Consumers must credit CGIAR / CLARISA and indicate changes; with many records and derived datasets, stacking credits is the usual complaint. | Compatible with CC BY upstream (GeoNames) and one-way compatible into CC BY-SA. This is CGIAR's default for publications. | Adds a (small) attribution obligation versus CC0. Keeps credit and provenance visible. |
| C. CC BY-SA 4.0 | Good for open consumers, poor for closed or mixed-license systems because adaptations must be shared alike. | Moderate (credit plus share-alike). | Narrower. Cannot be mixed freely with data under incompatible terms; it would block some CGIAR platforms that merge CLARISA data into other products. | Strongest "keep it open" guarantee; highest friction for integrators. Not named in the CGIAR policy default (see section 4). |
| D. Mixed per source (a default for CLARISA-owned content plus an explicit per-collection or per-record license/source) | Good if the license is a machine-readable field on each collection or record; poor if it exists only in prose. | Varies by source. | Required in practice for any collection containing upstream data whose license cannot be changed. | More metadata work and more cases to maintain; it is the only option that is accurate for aggregated content. |

Observation: options A to C are candidates for the default on CLARISA-owned content. Option D is not an alternative to them. It is how any default is applied to a registry that aggregates third-party data, so the realistic choice is "A, B or C as the default, delivered through the mechanics of D".

## 3. Upstream license map

CLARISA collections were inventoried from `clarisa-back/src/api/*` (one folder per collection) and the integrations in `clarisa-back/src/integration/*`. Collections that are not external vocabularies (users, roles, permissions, api-key, settings, app-secret, handlebars-template, monitoring and similar) are out of scope.

### 3.1 Collections that carry an external standard or registry

| CLARISA collection (repo path) | Upstream source evident in the repo | Upstream license found | Source URL | Status |
|-|-|-|-|-|
| Countries (`api/country`: `iso_alpha_2`, `iso_alpha_3`, `iso_numeric`) | ISO 3166-1 codes; numeric code aligned with UN M49 | ISO states it allows free use of its country, currency and language codes; older ISO statements limited free use to internal / non-commercial use and said commercial products may require a fee; the purchased collection may not be resold. Boundaries not settled in public sources. | https://www.iso.org/iso-3166-country-codes.html (as reported by search; direct fetch returned HTTP 403) , https://help.iso.org/en/articles/376097-what-can-i-do-with-the-country-codes-collection-that-i-have-purchased | Partly confirmed. Redistribution terms for ISO text on the live platform: `[to be confirmed]` with ISO / Alliance legal |
| Regions (`api/region`: `iso_numeric`, `um49Code` in DTOs) and region types | UN M49 geographic regions and groupings | No explicit license or copyright statement found for the current online M49 list or its files. UN states it is prepared for use in UN publications and carries a statistical-convenience disclaimer. | https://unstats.un.org/unsd/methodology/m49 | `[to be confirmed]` (UN terms of use of the UN Statistics Division site) |
| Subnational divisions (`api/first-order-administrative-division`, `second-order-administrative-division`, `subnational-scope`; `ISO3166_2` field in `integration/ost/dto/order-administrative-division.dto.ts`) | Code calls the GeoNames web service for ADM1/ADM2 (`integration/geonames/geonames.api.ts`); ISO 3166-2 codes appear in OST DTOs. The CLR-7 description says some ISO administrative levels were paid for under license. | GeoNames: Creative Commons Attribution (CC BY); the readme states version 4.0; credit to GeoNames with a link is requested; commercial use allowed. ISO 3166-2: ISO commercial collection terms (see Countries). | https://www.geonames.org/export/ , https://geonames.org/about.html | GeoNames confirmed as CC BY. Which subnational rows actually came from GeoNames versus a paid ISO source: `[to be confirmed]` from the data owner |
| Languages (`api/language`: `iso_alpha_2`, `iso_alpha_3`) | ISO 639 (639-1 two-letter, 639-2/3 three-letter) | ISO 639-3 code set: may be incorporated into software or web systems, commercial or not, with attribution to SIL (per search snippet of the SIL download page). Older Ethnologue terms were stricter. ISO 639-1/-2 (Library of Congress registration authority): not checked. | https://iso639-3.sil.org/code_tables/download_tables (reported via search, live page not opened) , https://www.iso.org/iso-639-language-code | Partly confirmed. Which ISO 639 parts CLARISA uses: `[to be confirmed]`. Live SIL terms: `[to be confirmed]` |
| Institutions (`api/institution`, `institution-dictionary`, `institution-type`, `old-institution`, `partner-request`) | No ROR, GRID or Wikidata identifier is referenced in `clarisa-back/src` (searched for `ror`, `wikidata`, `grid`). Records appear curated by partner requests and dictionary entries from CGIAR platforms. | If ROR is the reference: ROR IDs and metadata are CC0 1.0; location data in ROR comes from GeoNames under CC BY 4.0. GRID (retired from public releases in 2021) was released as CC0. Wikidata structured data: CC0. | https://ror.org/about/terms (via search; direct fetch HTTP 429) , https://zenodo.org/records/17703052 , https://www.digital-science.com/blog/2021/07/grid-passes-torch-to-ror/ , https://www.wikidata.org/wiki/Wikidata:Licensing | ROR / GRID / Wikidata licenses confirmed. Whether any CLARISA institution record is derived from them: `[to be confirmed]`. Institution names are otherwise CGIAR-curated, rights holder `[to be confirmed]` |
| SDGs, SDG targets, SDG indicators (`api/sdg`, `sdg-target`, `sdg-indicator`) | UN 2030 Agenda goals, targets and global indicator framework | UN SDG logo and 17 icons are governed by UN SDG guidelines (free use as per guidelines, non-commercial without permission, commercial and fundraising via sdgpermissions@un.org). No license statement for the goal / target / indicator text was found. CLARISA stores an `icon` field per SDG. | https://www.un.org/sustainabledevelopment/communication/ , https://www.un.org/sustainabledevelopment/wp-content/uploads/2023/09/E_SDG_Guidelines_Sep20238.pdf | Icons: guidelines found. Text reuse terms: `[to be confirmed]` (UN Terms of Use) |
| Geopositions (`api/geoposition`) | Not evident from the repo | Not determined | - | `[to be confirmed]` |

### 3.2 Collections whose content appears CGIAR-defined

These are CGIAR / Alliance frameworks or lists that CLARISA curates and serves. In the repo they have no external source reference, so they are treated as candidates for the CLARISA-owned default. The rights holder per collection is `[to be confirmed]`.

- CGIAR entities, entity types, centers, initiatives (`cgiar-entity`, `cgiar-entity-type`, `center`, `initiative`, `workpackage`, `portfolio`, `science-group`).
- Impact areas, action areas, outcomes and indicators (`impact-area`, `impact-area-indicator`, `action-area`, `action-area-outcome`, `action-area-outcome-indicator`, `end-of-initiative-outcome`, `outcome-indicator`, `global-target`, `projected-benefit*`, `depth-description`, `lever`). Theory of Change related content may have a separate owner, `[to be confirmed]`.
- Innovation, policy and study classifications (`innovation-type`, `innovation-readiness-level`, `innovation-use-level`, `innovation-characteristic`, `policy-type`, `policy-stage`, `study-type`, `technology-development-stage`, `investment-type`, `beneficiary`, `environmental-benefit`, `governance-type`, `funding-source`, `business-category`, `account-type`, `technical-field`). Some of these list a `source` (`api/source`) naming the platform that supplied them; whether any was adopted from an external standard is `[to be confirmed]`.
- Glossary and acronyms (`glossary`, `general-acronym`) and Global Concepts schemes (MELIAF taxonomy and others, `global-concepts`), which already store a per-scheme `license`.

## 4. Alignment with CGIAR policy

- Policy: "CGIAR Open and FAIR Data Assets Policy", approved by the System Management Board, effective 16 April 2021 (decision reference SB/M19/EDP3). Text: https://cgspace.cgiar.org/server/api/core/bitstreams/3c39bf16-b35d-4faa-b509-b29d045a9144/content
- Relevant text, section 4.1 b) i): data assets "shall be published Open Access ... with default permissive Creative Commons (or similar standard) machine-readable licenses (e.g. CC 0 or CC BY)", with MIT or GNU licenses for software, algorithms, databases, and "Metadata shall record the license delineating the use of data assets."
- Section 4.1 d) i): "Machine-readable permissive licenses shall be applied to data assets" and the conditions for reuse must be "clearly established upon publication". Section 4.1 c): data assets and metadata shall be interoperable and use accepted vocabularies.
- Implication: CC0 and CC BY are both named by the policy as acceptable defaults. CC BY-SA is not named (it would fall under "or similar standard" only by interpretation, `[to be confirmed]` with legal). A machine-readable license field is consistent with the requirement that metadata record the license.
- Observation on CGIAR practice: CGIAR's public materials state publications are CC BY 4.0 unless indicated otherwise, and that data assets are managed under FAIR principles with permissive machine-readable licenses where possible. Source: https://huggingface.co/spaces/CGIAR/README/blob/main/README.md and https://www.cgiar.org/how-we-work/accountability/open-access/faq (reported via search; pages not opened in full).
- The policy text itself is not stated to be CC BY in the sources found; ILRI's repository record lists it as "Other" (https://dspace7test.ilri.org/items/8ed356a7-c9e7-461c-99de-e134363392da/full). Not relevant to the choice, noted for citation accuracy.
- Whether Alliance Bioversity-CIAT legal imposes constraints beyond the CGIAR policy: `[to be confirmed]` (this is CLR-26).

## 5. Draft recommendation (for review)

1. Default for CLARISA-owned content (section 3.2): CC BY 4.0 or CC0 1.0 are both policy-compliant. Recommended for review: CC0 1.0 for the curated vocabulary data (structure, identifiers, mappings, labels written by CGIAR), because it matches the stated preference in CLR-7, gives the lowest friction for machine consumers and for combining with CC0 sources (ROR, Wikidata), and CC recommends CC0 for scientific data. Fallback if leadership or legal prefer to keep credit and provenance enforceable: CC BY 4.0, which is CGIAR's customary default and still machine-friendly. CC BY-SA 4.0 is not recommended: share-alike conflicts with the integrations that merge CLARISA data into other platforms, and it is not named in the policy.
2. Mixed-per-source mechanics, regardless of the default: attach a license to each collection (and, where records differ, to the record) as a machine-readable field holding a license URI, plus a `source` and attribution text for upstream-derived content. Upstream terms prevail over the CLARISA default for the upstream part (for example credit to GeoNames for location data under CC BY).
3. Keep the code license (Apache-2.0) and the data license documented separately in the repository and in the API documentation so consumers do not read the code license as covering data.
4. Do not apply CC0 to any collection until the `[to be confirmed]` upstream items below are cleared, in particular ISO 3166 / ISO 3166-2 and the UN SDG text and M49. Where terms do not allow redistribution under an open license, the field should state the upstream terms, or the content should be flagged and handled by the data owner.
5. Decision and sign-off: leadership and Alliance legal (CLR-26). Implementation of the license field in responses and documentation belongs to the remaining work under CLR-7 after approval.

## 6. Open items to confirm

- ISO 3166-1 / 3166-2: terms of the paid collection CLARISA used, and whether names and codes may be redistributed openly through the API.
- UN M49: license or terms of use for the region list.
- ISO 639: which parts are used (639-1, -2, -3) and the live terms of each registration authority.
- SDG goal, target and indicator text: UN reuse terms; icon use under the UN guidelines for CLARISA's own icon field.
- Institutions: whether records are derived from ROR, GRID, Wikidata or other registries; rights holder for CGIAR-curated names.
- Subnational divisions: actual origin of each administrative level in the data (GeoNames versus a paid ISO source).
- Geopositions: origin.
- Rights holder (CGIAR System Organization, Alliance Bioversity-CIAT or another center) for each CGIAR-defined collection in section 3.2, and any third-party content inside the `source`-tagged lists.
- Alliance legal constraints and whether CC BY-SA is acceptable under the policy's "similar standard" wording.
- Direct reading of pages that blocked or rate-limited automated fetching (ISO, ROR terms): conclusions above come from search results for those.
