/**
 * The validity contract of an institution, written for people who consume the
 * public API and have never seen this code. It is published as the description
 * of `GET api/institutions` and `GET api/institutions/get/{id}` in the public
 * OpenAPI document, which the api-reference page renders as plain text (the page
 * escapes the description), so it carries no markup.
 *
 * Text only: it declares no response schema. Documenting the lineage keys as a
 * schema was tried and reverted because the generated contract marked as
 * non-nullable keys that are null in real rows, which breaks a strict client.
 */
export const INSTITUTION_VALIDITY_CONTRACT =
  'Validity and lineage. ' +
  '1) endDate empty means the institution is valid and can be used; a date means its validity closes on that day (inclusive) and, once it has passed (validityStatus "ended"), the record must not be used for new data. While endDate is still in the future, validityStatus is "ending": still usable, retirement announced. replacedBy says which institution to use instead. ' +
  '2) is_active and endDate are independent: is_active is the logical delete flag of the platform, endDate says whether the institution is consumable. Neither implies the other. ' +
  '3) An ended institution blocks new selection only. Reading history is never blocked: ids are never deleted or reused, and a retired institution still answers 200 on GET get/{id}, never 404 or 410. ' +
  '4) replacedBy, replaces, previousNames and previousAcronyms are always arrays, empty when there is nothing to report, never null. ' +
  '5) The name and acronym inside replacedBy and replaces are only a visual hint. code is the only key to join on. ' +
  '6) An institution with no end date has endDate null; no far-future placeholder date is used. ' +
  '7) Mapping to standards: startDate and endDate to dcterms:valid, replacedBy to dcterms:isReplacedBy, replaces to dcterms:replaces, previousNames and previousAcronyms to skos:historyNote, validityStatus "ended" to owl:deprecated. ' +
  '8) Countries are out of scope: this validity and lineage model applies to institutions only. ' +
  '9) Deliberate difference from ROR: ROR renames a record in place, while CLARISA keeps the old record and creates a new one, so reports that already cite the old name stay unchanged. previousNames and previousAcronyms compensate, so a consumer that resolves by an old name or acronym still finds the institution. ' +
  'The API only informs and never filters: use ?status=active|ended|all to narrow the list (default all).';
