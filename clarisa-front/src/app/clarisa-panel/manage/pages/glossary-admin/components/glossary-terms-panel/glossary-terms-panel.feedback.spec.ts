import { of, throwError } from 'rxjs';
import { FormBuilder } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { GlossaryTermsPanelComponent, foldText, searchableText, statusHelpFor } from './glossary-terms-panel.component';
import { GlossaryAdminTerm, ManageApiService } from '../../../../services/manage-api.service';
import { GlossaryEffectiveField, GlossaryGroup, GlossaryGroupsApiService } from '../../services/glossary-groups-api.service';
import { field } from '../../utils/dynamic-fields.testing';
import { syncTypedDate } from '../../utils/dynamic-fields';
import { FormControl, Validators } from '@angular/forms';

/**
 * What a tester meets in the first minutes: the search finds what the row shows,
 * the filters keep the table on a page that exists, the status filter agrees with
 * the label, a failed load says so, and a second Enter does not save twice.
 */
const group = (code: string, fields: GlossaryEffectiveField[], extra: Partial<GlossaryGroup> = {}): GlossaryGroup => ({
  id: 1,
  code,
  label: code === 'glossary' ? 'prms-glossary' : code,
  parent_code: null,
  depth: 1,
  term_count: 0,
  is_default: code === 'glossary',
  fields,
  ...extra
});

const row = (id: number, over: Partial<GlossaryAdminTerm> = {}): GlossaryAdminTerm => ({
  id,
  group_id: id,
  term: `Term ${id}`,
  definition: 'Plain definition',
  source: null,
  source_url: null,
  reference_date: null,
  alternative_labels: [],
  is_active: true,
  show_in_dashboard: false,
  application_name: null,
  portfolios: [],
  last_modified_at: null,
  last_modified_by: null,
  group_code: 'crops',
  extra: {},
  ...over
});

describe('GlossaryTermsPanelComponent — search, filters and feedback', () => {
  let api: Record<string, jest.Mock>;
  let groupsApi: Record<string, jest.Mock>;
  let confirm: jest.Mock;
  let component: GlossaryTermsPanelComponent;
  let rows: GlossaryAdminTerm[];

  const groups = [
    group('glossary', [field('portfolios', 'multi_list', { label: 'Portfolios', locked: true })]),
    group('crops', [field('crop_type', 'text', { label: 'Crop type' })], { id: 2, label: 'Crop terms' })
  ];

  beforeEach(() => {
    rows = [];
    api = {
      getGlossaryTerms: jest.fn(() => of([])),
      getAllPortfolios: jest.fn(() => of([])),
      createGlossaryTerm: jest.fn(() => of({ id: 77 })),
      setGlossaryTermStatus: jest.fn(() => of({}))
    };
    groupsApi = {
      getGroups: jest.fn(() => of(groups)),
      getTerms: jest.fn(() => of(rows)),
      createTerm: jest.fn(() => of(row(90))),
      updateTerm: jest.fn(() => of(row(1)))
    };
    confirm = jest.fn();
    component = new GlossaryTermsPanelComponent(
      api as unknown as ManageApiService,
      new FormBuilder(),
      { add: jest.fn() } as unknown as MessageService,
      { confirm } as unknown as ConfirmationService,
      groupsApi as unknown as GlossaryGroupsApiService
    );
    component.ngOnInit();
  });

  const select = (code: string) => {
    component.selectedGroupCode = code;
    component.onGroupChange();
  };

  const shown = () => component.filteredTerms.map(concept => concept.current.term);

  it('search finds a term by another name, its source or a value of its own fields, without caring about accents', () => {
    rows.push(
      row(1, { term: 'Theory of Change', alternative_labels: ['ToC'] }),
      row(2, { term: 'Outcome', source: 'Results Framework 2025' }),
      row(3, { term: 'Cassava', extra: { crop_type: 'Raíz' } }),
      row(4, { term: 'Definición' })
    );
    select('crops');

    const searchFor = (text: string) => {
      component.search = text;
      component.onFiltersChanged();
      return shown();
    };

    expect(searchFor('toc')).toEqual(['Theory of Change']);
    expect(searchFor('results framework')).toEqual(['Outcome']);
    expect(searchFor('raiz')).toEqual(['Cassava']);
    expect(searchFor('definicion')).toEqual(['Definición']);
  });

  it('folds case and accents, and reads list values of the own fields', () => {
    expect(foldText('Ámbito DE Impacto')).toBe('ambito de impacto');
    expect(searchableText(row(5, { extra: { tags: ['Rice', 'Maize'], year: 2026, empty: null } }))).toContain('maize');
  });

  it('the status filter follows the row the table shows, so a row never reads Active under "Inactive"', () => {
    // One concept with two versions (only prms-glossary has versions): the line shows the active one.
    api['getGlossaryTerms'].mockReturnValue(
      of([
        row(1, { group_id: 1, term: 'Shared term', is_active: true, group_code: 'glossary' }),
        row(2, { group_id: 1, term: 'Shared term', is_active: false, group_code: 'glossary' })
      ])
    );
    select('glossary');
    expect(component.filteredTerms[0].current.is_active).toBe(true);

    component.statusFilter = 'inactive';
    component.onFiltersChanged();
    expect(shown()).toEqual([]);

    component.statusFilter = 'active';
    component.onFiltersChanged();
    expect(shown()).toEqual(['Shared term']);
  });

  it('a new search or filter starts on the first page; a reload keeps the page while it still exists', () => {
    for (let id = 1; id <= 40; id++) {
      rows.push(row(id, { term: id <= 3 ? `Rice ${id}` : `Term ${id}` }));
    }
    select('crops');

    component.tableFirst = 30;
    component.applyFilters();
    expect(component.tableFirst).toBe(30);

    component.search = 'rice';
    component.onFiltersChanged();
    expect(component.tableFirst).toBe(0);
    expect(shown().length).toBe(3);

    component.search = '';
    component.applyFilters();
    component.tableFirst = 30;
    component.statusFilter = 'inactive';
    component.applyFilters();
    expect(component.tableFirst).toBe(0);
  });

  it('switching group opens the new group on its first page', () => {
    select('crops');
    component.tableFirst = 15;
    select('glossary');
    expect(component.tableFirst).toBe(0);
  });

  it('a failed load says the terms could not be loaded instead of "no terms yet"', () => {
    groupsApi['getTerms'].mockReturnValue(throwError(() => ({ status: 500 })));
    select('crops');

    expect(component.termsError).toBe(true);
    expect(component.emptyText).toContain('could not be loaded');

    groupsApi['getTerms'].mockReturnValue(of([row(1)]));
    component.loadTerms();
    expect(component.termsError).toBe(false);
  });

  it('an empty group says how to add its first term, and an empty search says how to get the terms back', () => {
    select('crops');
    expect(component.emptyText).toContain('Add term to Crop terms');

    groupsApi['getTerms'].mockReturnValue(of([row(1)]));
    component.loadTerms();
    component.search = 'nothing like this';
    component.onFiltersChanged();
    expect(component.emptyText).toContain('Clear them');
  });

  it('a second submit while the first is saving sends nothing', () => {
    select('crops');
    component.openCreate();
    component.form.patchValue({ term: 'Sorghum', definition: 'A cereal' });

    component.saving = true;
    component.submit();
    expect(groupsApi['createTerm']).not.toHaveBeenCalled();

    component.saving = false;
    component.submit();
    expect(groupsApi['createTerm']).toHaveBeenCalledTimes(1);
  });

  it('creating a term reloads the groups, so the dropdown count is right', () => {
    select('crops');
    const before = groupsApi['getGroups'].mock.calls.length;
    component.openCreate();
    component.form.patchValue({ term: 'Sorghum', definition: 'A cereal' });
    component.submit();
    expect(groupsApi['getGroups'].mock.calls.length).toBe(before + 1);
  });

  it("shows the values of the group's own fields under the term, with the option label for lists", () => {
    const listField = { ...field('stage', 'list', { label: 'Stage' }), options: [{ value: 'draft', label: 'Draft' }] } as GlossaryEffectiveField;
    groupsApi['getGroups'].mockReturnValue(
      of([group('crops', [field('crop_type', 'text', { label: 'Crop type' }), listField], { label: 'Crop terms' })])
    );
    component.loadGroups();
    select('crops');
    expect(component.extraLine(row(1, { extra: { crop_type: 'Root', stage: 'draft' } }))).toBe('Crop type: Root · Stage: Draft');
    expect(component.extraLine(row(2, { extra: { crop_type: '  ' } }))).toBe('');
  });

  it('a date pasted without typing goes through the YYYY-MM-DD check instead of saving an empty date', () => {
    const control = new FormControl('', [Validators.pattern(/^\d{4}-\d{2}-\d{2}$/)]);
    syncTypedDate({ target: { value: '15/01/2026' } } as unknown as Event, control);
    expect(control.value).toBe('15/01/2026');
    expect(control.invalid).toBe(true);
    expect(control.touched).toBe(true);
    // PrimeNG paints the red border on ng-dirty + ng-invalid, same as a typed link
    expect(control.dirty).toBe(true);

    const ok = new FormControl('2026-01-15');
    syncTypedDate({ target: { value: '2026-01-15' } } as unknown as Event, ok);
    expect(ok.touched).toBe(false);
  });

  it('refuses a source link that is not http(s), with the field marked', () => {
    select('crops');
    component.openCreate();
    component.form.patchValue({ term: 'Sorghum', definition: 'A cereal', source_url: 'not a link' });
    component.submit();
    expect(groupsApi['createTerm']).not.toHaveBeenCalled();
    expect(component.form.get('source_url')!.invalid).toBe(true);

    component.form.patchValue({ source_url: 'https://www.cgiar.org' });
    component.submit();
    expect(groupsApi['createTerm']).toHaveBeenCalledTimes(1);
  });

  it('an old term keeps its stored link as it is; only a new or changed link must be http(s)', () => {
    rows.push(row(1, { term: 'Legacy', source_url: 'www.old-site.org' }));
    select('crops');
    component.openEdit(component.terms[0]);
    expect(component.form.get('source_url')!.valid).toBe(true);
    component.submit();
    expect(groupsApi['updateTerm']).toHaveBeenCalledTimes(1);

    component.openEdit(component.terms[0]);
    component.form.patchValue({ source_url: 'still not a link' });
    expect(component.form.get('source_url')!.invalid).toBe(true);
  });

  it('confirmations offer Cancel as plain text and paint Deactivate as a destructive action', () => {
    select('crops');
    component.toggleStatus(row(1, { term: 'Sorghum' }));
    const options = confirm.mock.calls[0][0];
    expect(options.rejectLabel).toBe('Cancel');
    expect(options.rejectButtonStyleClass).toBe('p-button-text');
    expect(options.acceptButtonStyleClass).toBe('btn-caution-solid');
  });

  it('only prms-glossary talks about the public glossary when activating or deactivating', () => {
    select('crops');
    expect(component.statusHelp).toBe(statusHelpFor(false));
    expect(component.statusHelp).not.toContain('public glossary');
    component.toggleStatus(row(1, { term: 'Sorghum' }));
    expect(confirm.mock.calls[0][0].message).not.toContain('public glossary');
    expect(confirm.mock.calls[0][0].message).toContain('Crop terms');

    select('glossary');
    expect(component.statusHelp).toContain('public glossary');
    component.toggleStatus(row(2, { term: 'Accelerator', group_code: 'glossary' }));
    expect(confirm.mock.calls[1][0].message).toContain('public glossary');
  });
});
