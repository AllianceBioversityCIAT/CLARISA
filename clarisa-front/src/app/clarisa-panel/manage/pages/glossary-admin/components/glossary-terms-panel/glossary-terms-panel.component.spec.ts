import { of, throwError } from 'rxjs';
import { FormBuilder } from '@angular/forms';
import { ObjectUtils } from 'primeng/utils';
import { ConfirmationService, MessageService } from 'primeng/api';
import { GlossaryTermsPanelComponent } from './glossary-terms-panel.component';
import { field } from '../../utils/dynamic-fields.testing';
import { GlossaryGroupsApiService } from '../../services/glossary-groups-api.service';

import { GlossaryAdminTerm, ManageApiService } from '../../../../services/manage-api.service';

/**
 * The page has prms-glossary chosen (nothing is preselected since 16-dic-2026): these tests are about its terms.
 * No `getTerms`, so its custom values stay unread, as before groups existed.
 */
const prmsGlossary = {
  id: 1,
  code: 'glossary',
  label: 'prms-glossary',
  parent_code: null,
  depth: 1,
  term_count: 0,
  is_default: true,
  fields: [field('portfolios', 'multi_list', { label: 'Portfolios', locked: true })]
};
const groupsApiStub = { getGroups: () => of([prmsGlossary]) } as unknown as GlossaryGroupsApiService;

/**
 * A term written straight into `glossary` without its row in
 * `glossary_portfolios` is invisible under every portfolio filter of the public
 * page, and the panel used to render it as an empty cell. These tests fix the
 * two things that make it findable: the count and the filter.
 */
describe('GlossaryTermsPanelComponent — terms with no portfolio', () => {
  let component: GlossaryTermsPanelComponent;

  const term = (id: number, name: string, portfolioIds: number[], isActive = true, groupId?: number): GlossaryAdminTerm =>
    ({
      id,
      group_id: groupId ?? id,
      term: name,
      definition: `Definition of ${name}`,
      source: null,
      source_url: null,
      reference_date: null,
      is_active: isActive,
      show_in_dashboard: false,
      application_name: null,
      portfolios: portfolioIds.map(portfolioId => ({ id: portfolioId, name: `Portfolio ${portfolioId}`, acronym: `P${portfolioId}` }))
    }) as unknown as GlossaryAdminTerm;

  const terms = [
    term(1, 'Impact', [2, 3]),
    term(2, 'Outcome', [3]),
    term(3, 'Santiago', []),
    term(4, 'Examplee', [], false),
    // The pair that exists in production: same concept, titles that differ by a
    // non-breaking space, related through the group and not through the text.
    term(5, 'Non-IPSR pathway', [2]),
    term(6, 'Non-IPSR pathway\u00a0', [3], true, 5)
  ];

  const portfolios = [
    { code: 1, name: 'CGIAR portfolio 2016-2021', acronym: null, is_active: 0, start_date: 2016 },
    { code: 2, name: 'CGIAR portfolio 2022-2024', acronym: 'P22', is_active: 1, start_date: 2022 },
    { code: 3, name: 'CGIAR portfolio 2025-2030', acronym: 'P25', is_active: 1, start_date: 2025 }
  ];

  beforeEach(() => {
    const apiService = {
      getGlossaryTerms: () => of(terms),
      getAllPortfolios: () => of(portfolios)
    } as unknown as ManageApiService;

    component = new GlossaryTermsPanelComponent(
      apiService,
      new FormBuilder(),
      { add: jest.fn() } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApiStub
    );
    component.groupCode = 'glossary';
    component.ngOnInit();
  });

  it('counts the terms with no portfolio, and how many of those are published', () => {
    expect(component.unassignedCount).toBe(2);
    expect(component.unassignedActiveCount).toBe(1);
  });

  it('offers the "no portfolio" entry only to the filter, never to the edit dialog', () => {
    expect(component.portfolioFilterOptions[0]).toEqual({ label: 'No portfolio linked', value: component.NO_PORTFOLIO });
    expect(component.portfolioOptions.some(option => option.value === component.NO_PORTFOLIO)).toBe(false);
    expect(component.NO_PORTFOLIO).toBeLessThan(0);
  });

  it('lists the unlinked terms, active and inactive alike, so they can be fixed or deactivated', () => {
    component.showUnassigned();

    expect(component.filteredTerms.map(concept => concept.current.term)).toEqual(['Examplee', 'Santiago']);
    expect(component.statusFilter).toBe('all');
  });

  it('keeps filtering by a real portfolio', () => {
    component.portfolioFilter = 2;
    component.applyFilters();

    expect(component.filteredTerms.map(concept => concept.current.term)).toEqual(['Impact', 'Non-IPSR pathway\u00a0']);
  });

  it('shows every concept again once the filters are cleared', () => {
    component.showUnassigned();
    component.clearFilters();

    // Six records, five concepts: the Non-IPSR pair is one term with two
    // definitions, so the table shows it on a single line.
    expect(component.filteredTerms).toHaveLength(5);
    expect(component.terms).toHaveLength(6);
  });

  it('shows the definition of the most recent portfolio on the line, and keeps the rest inside', () => {
    const concept = component.filteredTerms.find(c => c.versions.length > 1);

    // #6 carries 2025-2030 and #5 carries 2022-2024, so the line is #6.
    expect(concept.current.id).toBe(6);
    expect(concept.versions.map(v => v.id)).toEqual([6, 5]);
    // And the line carries the chips of both portfolios, newest first.
    expect(concept.portfolios.map(p => p.id)).toEqual([3, 2]);
  });

  it('counts the versions of a concept through the group, not the term', () => {
    const versioned = component.terms.find(t => t.id === 5);
    const twin = component.terms.find(t => t.id === 6);

    expect(component.versionCount(versioned)).toBe(2);
    // The two titles are not equal — only the group ties them together.
    expect(versioned.term).not.toBe(twin.term);
    expect(component.versionsOf(versioned).map(t => t.id)).toEqual([5, 6]);
  });

  it('leaves a term that stands alone as its own single version', () => {
    expect(component.versionCount(component.terms[0])).toBe(1);
  });

  it('offers to relate every term outside the concept, and never one of its own versions', () => {
    component.openVersions(component.terms.find(t => t.id === 5));
    component.openRelate();

    const offered = component.relateOptions.map(option => option.value);
    expect(offered).not.toContain(5);
    expect(offered).not.toContain(6);
    expect(offered).toContain(1);
  });

  // The dialog froze on a workspace with ~300 terms: every one of these lists
  // was a getter returning a new array, so Angular rebuilt and re-sorted them
  // on every change detection pass — including each keystroke of the
  // dropdown's own filter. They are computed on the opening event instead.
  it('builds the relate list only when the picker is opened', () => {
    component.openVersions(component.terms.find(t => t.id === 5));
    expect(component.relateOptions).toEqual([]);

    component.openRelate();
    expect(component.relateOptions.length).toBeGreaterThan(0);

    component.closeVersions();
    expect(component.relateOptions).toEqual([]);
  });

  it('counts versions from an index instead of scanning the terms per row', () => {
    const scan = jest.spyOn(component, 'versionsOf');

    component.terms.forEach(term => component.versionCount(term));

    expect(scan).not.toHaveBeenCalled();
  });

  it('offers only the active portfolios, both to assign and to filter by', () => {
    expect(component.portfolioOptions.map(option => option.value)).toEqual([2, 3]);
    expect(component.portfolioFilterOptions.map(option => option.value)).toEqual([component.NO_PORTFOLIO, 2, 3]);
  });

  it('keeps a closed portfolio the edited term already carries, so saving never drops it', () => {
    component.openEdit(term(9, 'Legacy', [1, 3]));

    expect(component.dialogPortfolioOptions.map(option => option.value)).toEqual([2, 3, 1]);
    expect(component.dialogPortfolioOptions.find(option => option.value === 1)?.label).toContain('(closed)');

    // A new term starts from the active ones only.
    component.openCreate();
    expect(component.dialogPortfolioOptions.map(option => option.value)).toEqual([2, 3]);
  });

  it('only offers to split the portfolios the record actually holds', () => {
    component.openSplit(component.terms[0]);

    expect(component.splitPortfolioOptions.map(option => option.value)).toEqual([2, 3]);
  });
});

/**
 * Sorting the table (Hector, 2026-09-17: every table needs a way to order it).
 *
 * The rows are concepts, not records, so the header points at nested fields and
 * at one derived field. These tests hold that contract: the fields the template
 * declares have to resolve to something the table can compare.
 */
describe('GlossaryTermsPanelComponent — sortable columns', () => {
  let component: GlossaryTermsPanelComponent;

  const term = (id: number, name: string, portfolioIds: number[]): GlossaryAdminTerm =>
    ({
      id,
      group_id: id,
      term: name,
      definition: `Definition of ${name}`,
      source: null,
      source_url: null,
      reference_date: null,
      is_active: true,
      show_in_dashboard: false,
      application_name: null,
      portfolios: portfolioIds.map(portfolioId => ({ id: portfolioId, name: `Portfolio ${portfolioId}`, acronym: `P${portfolioId}` }))
    }) as unknown as GlossaryAdminTerm;

  const portfolios = [
    { code: 2, name: 'CGIAR portfolio 2022-2024', acronym: 'P22', is_active: 1, start_date: 2022 },
    { code: 3, name: 'CGIAR portfolio 2025-2030', acronym: 'P25', is_active: 1, start_date: 2025 }
  ];

  beforeEach(() => {
    const apiService = {
      getGlossaryTerms: () => of([term(1, 'Outcome', [2]), term(2, 'Impact', [2, 3]), term(3, 'Orphan', [])]),
      getAllPortfolios: () => of(portfolios)
    } as unknown as ManageApiService;

    component = new GlossaryTermsPanelComponent(
      apiService,
      new FormBuilder(),
      { add: jest.fn() } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApiStub
    );
    component.groupCode = 'glossary';
    component.ngOnInit();
  });

  it('orders the Portfolios column by the newest portfolio of the concept, not by the chip text', () => {
    const years = new Map(component.filteredTerms.map(concept => [concept.current.term, concept.portfolioYear]));

    expect(years.get('Impact')).toBe(2025);
    expect(years.get('Outcome')).toBe(2022);
    // No portfolio linked: it sorts at one end instead of breaking the comparison.
    expect(years.get('Orphan')).toBe(0);
  });

  it('declares every sortable column over a value the table can compare', () => {
    // Mirrors the `pSortableColumn` fields of glossary-terms-panel.component.html.
    const sortableColumns = [
      'current.term',
      'current.definition',
      'current.source',
      'portfolioYear',
      'current.is_active',
      'current.last_modified_at'
    ];

    for (const field of sortableColumns) {
      for (const concept of component.filteredTerms) {
        // What the table compares when the reader clicks that header. An empty
        // value is fine — it lands at one end; an object would compare as
        // "[object Object]" and leave the column in no order at all.
        const value = ObjectUtils.resolveFieldData(concept, field);
        expect(value === null || value === undefined || typeof value !== 'object').toBe(true);
      }
    }
  });

  it('orders by a nested column the way the table will', () => {
    const byTerm = [...component.filteredTerms].sort((a, b) =>
      String(ObjectUtils.resolveFieldData(a, 'current.term')).localeCompare(String(ObjectUtils.resolveFieldData(b, 'current.term')), 'en')
    );

    expect(byTerm.map(concept => concept.current.term)).toEqual(['Impact', 'Orphan', 'Outcome']);
  });
});

/**
 * Alternative labels (synonyms, acronyms, older wording). The dialog edits them
 * as one `;`-separated line; the API takes a list, and `[]` clears it.
 */
describe('GlossaryTermsPanelComponent — alternative labels', () => {
  let component: GlossaryTermsPanelComponent;
  let createGlossaryTerm: jest.Mock;
  let updateGlossaryTerm: jest.Mock;

  const stored = {
    id: 7,
    group_id: 7,
    term: 'Impact assessment',
    definition: 'Definition of Impact assessment',
    source: null,
    source_url: null,
    reference_date: null,
    alternative_labels: ['IA', 'Impact study'],
    is_active: true,
    show_in_dashboard: false,
    application_name: null,
    portfolios: []
  } as GlossaryAdminTerm;

  beforeEach(() => {
    createGlossaryTerm = jest.fn(() => of({}));
    updateGlossaryTerm = jest.fn(() => of({}));
    const apiService = {
      getGlossaryTerms: () => of([stored]),
      getAllPortfolios: () => of([]),
      createGlossaryTerm,
      updateGlossaryTerm
    } as unknown as ManageApiService;

    component = new GlossaryTermsPanelComponent(
      apiService,
      new FormBuilder(),
      { add: jest.fn() } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApiStub
    );
    component.groupCode = 'glossary';
    component.ngOnInit();
  });

  it('sends the labels as a clean list, split on ; or |', () => {
    component.openCreate();
    component.form.patchValue({ term: 'Outcome', definition: 'A change', alternative_labels: ' IA ;; Impact study| old name ; ' });

    component.submit();

    expect(createGlossaryTerm).toHaveBeenCalledWith(expect.objectContaining({ alternative_labels: ['IA', 'Impact study', 'old name'] }));
  });

  it('keeps a comma inside a label instead of splitting on it', () => {
    component.openCreate();
    component.form.patchValue({ term: 'Outcome', definition: 'A change', alternative_labels: 'Monitoring, evaluation and learning; MEL' });

    component.submit();

    expect(createGlossaryTerm).toHaveBeenCalledWith(expect.objectContaining({ alternative_labels: ['Monitoring, evaluation and learning', 'MEL'] }));
  });

  it('prefills the input with the stored labels when editing', () => {
    component.openEdit(stored);

    expect(component.form.value.alternative_labels).toBe('IA; Impact study');
  });

  it('prefills an empty input for a term saved before labels existed', () => {
    component.openEdit({ ...stored, alternative_labels: undefined } as unknown as GlossaryAdminTerm);

    expect(component.form.value.alternative_labels).toBe('');
  });

  it('sends an empty list when the input is cleared, so the stored labels are removed', () => {
    component.openEdit(stored);
    component.form.patchValue({ alternative_labels: '  ' });

    component.submit();

    expect(updateGlossaryTerm).toHaveBeenCalledWith(7, expect.objectContaining({ alternative_labels: [] }));
  });

  it('starts a new term with no labels', () => {
    component.openEdit(stored);
    component.openCreate();

    expect(component.form.value.alternative_labels).toBe('');
  });
});

// A 423 "editing is paused" disappeared after PrimeNG's default ~3 s while the
// dialog stayed open; an API error has to stay long enough to be read.
describe('GlossaryTermsPanelComponent — error toasts', () => {
  it('keeps an API error on screen for 8 seconds', () => {
    const add = jest.fn();
    const paused = { status: 423, error: { message: 'Editing of glossary terms is paused.' } };
    const apiService = {
      getGlossaryTerms: () => throwError(() => paused),
      getAllPortfolios: () => of([])
    } as unknown as ManageApiService;
    const component = new GlossaryTermsPanelComponent(
      apiService,
      new FormBuilder(),
      { add } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApiStub
    );

    component.groupCode = 'glossary';
    component.ngOnInit();

    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', life: 8000 }));
  });
});
