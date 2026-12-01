# Design: linking CLARISA institutions to external identifiers (ROR, Wikidata, GRID)

Status: draft for review (CLR-24). Tickets: CLR-6 (story), CLR-23 (this document), CLR-44 (ROR via `institution_dictionary`), epic CLR-33.
Scope: design only. No code, no schema change, no data load is proposed for approval here beyond what CLR-44 already specifies.
Convention: anything not verified is marked `[to be confirmed]`.

## 1. Problem

The same organization has a different identifier in CLARISA, ROR, Wikidata and GRID, so downstream tools (MARLO, PRMS, external consumers) cannot reconcile them. CLR-6 asks for external identifiers to be exposed as properties of each institution and for a semi-automatic matching pipeline (fuzzy match plus human review), piloted on the top 100 institutions referenced in MARLO and PRMS.

## 2. Current state (verified from the repository and tickets)

- `institutions` has an internal bigint `id`, name, acronym, `start_date`/`end_date`, `institution_type_id`, `parent_id` (`clarisa-back/src/api/institution/entities/institution.entity.ts`). Lineage lives in `institution_lineage` (epic CLR-33, in production since 2026-08-25 per the CLR-33 comment).
- `institution_dictionary` already exists: `institution_id`, `source_id`, `institution_source_id` (text), `institution_source_name` (text) plus audit columns (`clarisa-back/src/api/institution-dictionary/entities/institution-dictionary.entity.ts`). It is an N:M mapping between a CLARISA institution and an identifier in a named source (`sources`). Per CLR-44 it holds 1,245 Alliance Agresso entries today.
- No ROR, Wikidata or GRID reference exists anywhere in the codebase (comments on CLR-6 and CLR-23, 2026-08-03; re-checked on this branch).
- Size of the problem: CLR-44 reports that exact, unique automatic name matching reaches only 26.4% over 10,390 institutions. Source: CLR-44 description; method behind the figure is not documented there `[to be confirmed]`.
- ROR models regional offices as separate records (CLR-44 cites ICRISAT with 4 active plus 1 withdrawn, IITA 2, CIP 2), so the relation CLARISA institution to ROR record is not always 1:1.

## 3. Target institution record

### 3.1 Identifier facts

- ROR record (API v2, checked 2026-12-01 for `ror.org/04c4bm785`, CGIAR): `external_ids` is an array of `{type, all[], preferred}` with types `fundref`, `grid`, `isni`, `wikidata`. That record carries Wikidata `Q1128401` and GRID `grid.475046.4`. So ROR already publishes the Wikidata and GRID cross-references for the institutions it covers: once a ROR id is verified, the other two can be read from ROR instead of matched independently. Source: https://api.ror.org/v2/organizations?query="CGIAR".
- The CGIAR ROR record is a single active record with `CGIAR System Organization` as an alias (CLR-44, verified 2026-08-05; reconfirmed above).

### 3.2 GRID status

GRID is retired as a living registry. Digital Science's announcement of 2021-07-12 states "In Q4 of 2021, Digital Science's GRID will discontinue its schedule of public releases", with a final public release in September 2021, existing releases staying open, and ROR taking over curation; "ROR will continue to support GRID IDs in its format". Source: https://www.digital-science.com/press-releases/grid-passes-torch-to-ror/. The Org-ID registry also lists GRID as deprecated in favour of ROR (reported by a web search, https://org-id.guide/list/XI-GRID; page itself not opened `[to be confirmed]`). Consequence: GRID must be treated as a legacy crosswalk value only, never as a primary key, and nothing new should be matched against GRID. The date from which individual GRID ids stopped resolving (2022-06-30, as written in `context/institution-versioning-2026-08.md`) was not re-verified here `[to be confirmed]`.

### 3.3 Options for storing the identifiers

Option A (CLR-6 as written): add `ror_id`, `wikidata_id`, `grid_id` columns to `institutions`.
Option B (CLR-44 / decision D-22): keep zero schema change and store each identifier as a row in `institution_dictionary`, one `sources` row per registry (ROR now; Wikidata, GRID later).

| Criterion | A: columns | B: dictionary rows |
|---|---|---|
| Schema change | Migration on a table read by raw SQL in PRMS paths; new keys on `/api/institutions` | None |
| Visible in `/api/institutions` | Yes, immediately | No. Only in `GET /api/institution-dictionary` (CLR-44 states PRMS mostly reads `/api/institutions`, so it may not see it) |
| Many CLARISA institutions to one ROR (SMO/SO, 49/4086) | Works, duplicated value | Works, duplicated value |
| One CLARISA institution to several ROR records | Not representable (scalar) | Representable (several rows) |
| Provenance (who/when/confidence) | Needs extra columns or a side table | Audit columns exist; confidence and reviewer still need a place (see 5.5) |
| Adding a fourth registry (e.g. ISNI, Crossref Funder, both present in ROR `external_ids`) | New migration | A new `sources` row |
| Query cost for consumers | Trivial | Join or second call |
| Contract risk | Additive, but PRMS has mapped unknown values silently before (CLR-33 D-07 note) | None, existing endpoint |

Honest assessment: B is the better storage for the mapping itself (many-to-many, provenance, extensible) and is already specified and sized (4 pt) in CLR-44. A is better for consumption, because consumers get the identifier where they already read institutions. These are not exclusive.

Proposed shape (to be validated in CLR-24):
1. Store of record: `institution_dictionary` (option B). All matching output and review decisions land there.
2. Read exposure: if the review concludes that consumers need the identifiers on `/api/institutions`, add them as derived, read-only, additive fields (for example `externalIds: [{source, id}]`, never null, `[]` when absent, consistent with CLR-33 D-24) computed from the dictionary, instead of physical columns. This avoids a second source of truth that can drift. Whether to do this is an open question (11.2).
3. Internal `id` stays the primary and permanent identifier, never recycled (CLR-33 D-03). External ids are attributes of it, never replacements.
4. Store the full URI (`https://ror.org/<id>`), as CLR-44 requires, not the bare id. Wikidata would be `https://www.wikidata.org/entity/Q...`; GRID, if kept, `https://www.grid.ac/institutes/grid...` is no longer a reliable resolver, so keep the bare GRID id as an opaque legacy value `[to be confirmed]`.

## 4. Relationship with CLR-44

CLR-44 is the first, hand-verified slice of this design: 1 `sources` row ("ROR") plus 17 `institution_dictionary` rows for CGIAR institutions, including shared ROR ids for institutions 221 (SMO/SO) and 49/4086, and 8714 deliberately left without ROR id. Findings that this document takes as inputs:
- Manual seeding was chosen because automatic matching was not reliable enough on regional offices (CLR-44).
- A shared ROR id across two CLARISA rows is the controlled way to keep a renamed or split organization as one organization for machines (CLR-44, CLR-33 D-01/D-02).
- Spot check on 2026-12-01: the ROR affiliation endpoint for "Alliance of Bioversity International and CIAT" returned `https://ror.org/04xsxqp89` (Alliance Bioversity International) with score 1.0 and `chosen: false`, consistent with the ID the CLR-44 ticket assigns to institutions 49 and 4086. This is a spot check, not the full verification.
- The 17 institution ids were not available in the repository, so they were not re-verified in this work (see CLR-44 delivery notes).

## 5. Matching pipeline proposal

Principle: the pipeline proposes, a person decides, nothing is written to production without a reviewed decision.

### 5.1 Sources

- ROR: primary registry. Use the public API v2 (`/organizations?affiliation=` for matching, `/organizations?query=` and `/organizations/<id>` for verification) for the pilot; the ROR data dump for the full run. Dump version and licence terms `[to be confirmed]` (verify the licence before storing ROR data in CLARISA, per the Desktop free-asset rule).
- Wikidata and GRID: taken from the `external_ids` of the confirmed ROR record, not matched independently. Independent Wikidata matching is out of pilot scope.
- Internal signals from CLARISA: name, acronym, country of headquarters (`institution_locations`), institution type, website `[to be confirmed whether stored]`, and existing links in `institution_dictionary`.

### 5.2 Heuristics (ordered)

1. Candidate retrieval: ROR affiliation search on name (+ acronym) restricted by country when known.
2. Normalization before comparing: case, accents, punctuation, legal suffixes, "The", common translations of "University".
3. Features per candidate: name similarity against `names[]` including aliases and acronyms, country equality, type compatibility, acronym equality, `status` (prefer `active`; flag `inactive`/`withdrawn`).
4. Special cases routed to human review regardless of score: ROR has several records for the same organization (regional offices); candidate is a parent or child via ROR `relationships`; CLARISA row has `end_date` or lineage edges; CLARISA row already shared with another institution.

### 5.3 Confidence thresholds

No threshold is proposed as a number without data. Procedure: label a random sample from the pilot set by hand, then pick thresholds that meet the success criteria in section 6. Starting hypothesis, to be tuned: auto-accept proposal only when ROR's `chosen` is true, country matches and name/acronym equality is exact after normalization; everything else goes to review. Even auto-accept candidates are reviewed in the pilot. Numeric cut-offs: `[to be confirmed after labelling]`.

### 5.4 Human review

- Reviewer sees: CLARISA record, top candidates with the features above, link to the ROR page. Decisions: accept, reject, choose another candidate, "no ROR record exists".
- "No match" is a valid and stored outcome (CLR-44: an honest gap beats an invented mapping).
- Who reviews, and the SLA: `[to be confirmed]` (owner proposal: the CLARISA data curators; IT manager approves the process, not each row).
- Every accepted decision is double-checked by the reviewer opening the ROR record, as CLR-44 did by hand for the 17.

### 5.5 Where reviewed mappings are stored

- Accepted mappings: `institution_dictionary` rows under the ROR source (full URI in `institution_source_id`, ROR display name in `institution_source_name`).
- Candidates, scores, rejected proposals and reviewer decisions are working data and do not belong in the production dictionary. Proposal: keep them in a file or table outside the public API during the pilot (for example a CSV in the repository docs or a staging table) `[to be confirmed]`. A permanent review table is only justified if the pilot extends beyond 100 institutions.
- Writes to the dictionary go through an additive, idempotent migration (CLR-44 pattern) or the authenticated admin path. The existing anonymous `PATCH /api/institution-dictionary/update` and the `GET .../get/:id` ignoring `id` (CLR-33 known issues) must be addressed before any bulk automation depends on that module.

## 6. Pilot scope and success criteria

Scope: the top 100 institutions most referenced in MARLO and PRMS.
- Definition of "referenced": number of results/projects/partner links per institution in each system. Exact queries and the union/ranking rule `[to be confirmed]`; MARLO data access `[to be confirmed]`.
- Exclusions to state explicitly: institutions with `is_active = 0` (CLR-33 D-27), and the CGIAR centers already covered by CLR-44.

Measurable criteria (targets are proposals, not agreed figures, `[to be confirmed in CLR-24]`):
- Coverage: share of the 100 with an accepted ROR id. Report also the share where "no ROR record" was the reviewed outcome.
- Precision (false-positive rate): measured on an independent second review of a random sample of accepted mappings (sample size `[to be confirmed]`). Target proposal: 0 known wrong mappings published; any wrong mapping found after publication is a fix, not a statistic.
- Review effort: minutes per institution and share needing a second candidate choice, to size the full run.
- Baseline for comparison: 26.4% exact unique automatic match over 10,390 (CLR-44).
- Reproducibility: the run is repeatable from the stored inputs and the ROR version/date used.

Out of pilot: the remaining ~10,300 institutions, independent Wikidata matching, any change to `/api/institutions`.

## 7. Roadmap to other entity types (sketch, not committed)

The same pattern (one `sources` row per registry, mapping rows, review before publish) can be evaluated per entity. Not committed and not analysed in depth:
- Countries: ISO 3166 codes already exist. Wikidata ids are a possible addition. Constraint from CLR-33 D-23: `iso_alpha_2` is UNIQUE in PRMS and an FK target, so any change must be additive and not create duplicate ISO2 rows.
- Regions/geographic scopes, crops, initiatives: candidate registries (UN M49, Crop Ontology, Wikidata) `[to be confirmed]`; needs its own design.
- A shared mapping mechanism across entities would require a generalized dictionary table, since `institution_dictionary` is institution-specific. Not proposed now.

## 8. Risks

- Consumers may not see identifiers stored only in the dictionary (already accepted for CLR-44).
- ROR is community curated and can change or withdraw records; mappings need a periodic recheck `[to be confirmed cadence]`.
- Wrong mappings propagate silently to downstream tools; hence manual review and the zero-known-wrong criterion.
- Licensing and terms of the ROR data dump and API rate limits `[to be confirmed]` (the API returned HTTP 429 to the documentation site during research, which is a reminder to cap request rate).

## 9. Not specified by the tickets (listed, not designed)

- Authority and workflow for approving institution mappings beyond "reviewed by the IT manager".
- Whether Wikidata ids must be matched independently of ROR.
- Whether identifiers must appear on `/api/institutions`, `/simple` and OpenSearch.
- Update policy when ROR changes a record.
- Timeline of the follow-up implementation story (CLR-6 criterion 5 is created after approval).

## 10. Sources

- ROR API v2: https://api.ror.org/v2/organizations (queried 2026-12-01).
- GRID passes the torch to ROR, Digital Science, 2021-07-12: https://www.digital-science.com/press-releases/grid-passes-torch-to-ror/
- Org-ID guide, GRID entry: https://org-id.guide/list/XI-GRID (not opened).
- Repository and Jira: CLR-6, CLR-23, CLR-33, CLR-44.

## 11. Open questions for the review in CLR-24

1. Confirm option B (dictionary as store of record) over new columns, or choose A.
2. If consumers need it, approve a derived read-only `externalIds` array on institutions, or leave it dictionary-only?
3. Who are the reviewers and what is the acceptable effort per institution?
4. Approve the pilot definition of "most referenced" and who provides MARLO data.
5. Agree the numeric targets for coverage and false positives.
6. Is Wikidata matching in scope beyond what ROR already cross-references?
7. Licence and terms check of the ROR dump before ingestion.
