import { Observable, of } from 'rxjs';
import { FormBuilder } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { GlossaryTermsPanelComponent } from './glossary-terms-panel.component';
import { GlossaryAdminTerm, ManageApiService } from '../../../../services/manage-api.service';
import { GlossaryEffectiveField, GlossaryGroup, GlossaryGroupsApiService } from '../../services/glossary-groups-api.service';
import { field } from '../../utils/dynamic-fields.testing';

const portfoliosField = field('portfolios', 'multi_list', { label: 'Portfolios', locked: true });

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

describe('GlossaryTermsPanelComponent — groups and dynamic fields', () => {
  let api: Record<string, jest.Mock>;
  let groupsApi: Record<string, jest.Mock>;
  let add: jest.Mock;
  let component: GlossaryTermsPanelComponent;

  const reviewDate = field('review_date', 'date', { label: 'Review date', required: true });
  const groups = [
    group('glossary', [portfoliosField, field('owner', 'text', { label: 'Owner' })]),
    group('clean', [], { id: 2, depth: 2, parent_code: 'glossary' }),
    group('methods', [reviewDate], { id: 3 })
  ];

  const stored = (id: number): any => ({
    id,
    term: 'Method',
    definition: 'How',
    source: null,
    source_url: null,
    reference_date: null,
    alternative_labels: [],
    is_active: true,
    last_modified_at: null,
    group_code: 'methods',
    extra: { review_date: '2026-12-01' },
    portfolios: []
  });

  beforeEach(() => {
    api = {
      getGlossaryTerms: jest.fn(() => of([])),
      getAllPortfolios: jest.fn(() => of([])),
      createGlossaryTerm: jest.fn(() => of({ id: 77 })),
      updateGlossaryTerm: jest.fn(() => of({ id: 5 })),
      setGlossaryTermStatus: jest.fn(() => of({}))
    };
    groupsApi = {
      getGroups: jest.fn(() => of(groups)),
      getTerms: jest.fn(() => of([stored(1)])),
      createTerm: jest.fn(() => of(stored(9))),
      updateTerm: jest.fn(() => of(stored(1))),
      setExtra: jest.fn(() => of(stored(77)))
    };
    add = jest.fn();
    component = new GlossaryTermsPanelComponent(
      api as unknown as ManageApiService,
      new FormBuilder(),
      { add } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApi as unknown as GlossaryGroupsApiService
    );
    component.ngOnInit();
  });

  const select = (code: string) => {
    component.selectedGroupCode = code;
    component.onGroupChange();
  };

  // Yeck 16-dic-2026: «cuando entramos a glosario debería dejar elegir sí o sí la agrupación primero y no caer en una por defecto».
  it('starts with no group chosen: the groups load, no terms do, and nothing is preselected', () => {
    expect(groupsApi['getGroups']).toHaveBeenCalled();
    expect(component.selectedGroupCode).toBeNull();
    expect(component.currentGroup).toBeNull();
    expect(component.isDefaultGroup).toBe(false);
    expect(component.showPortfolios).toBe(false);
    expect(api['getGlossaryTerms']).not.toHaveBeenCalled();
    expect(groupsApi['getTerms']).not.toHaveBeenCalled();
    expect(component.terms).toEqual([]);
  });

  it('does not open the term dialog before a group is chosen', () => {
    component.openCreate();
    expect(component.dialogVisible).toBe(false);
  });

  it('choosing prms-glossary turns the portfolio UI on and loads its terms', () => {
    select('glossary');
    expect(component.isDefaultGroup).toBe(true);
    expect(component.showPortfolios).toBe(true);
    // Portfolios has its own control, so only the other fields are drawn dynamically.
    expect(component.dynamicFields.map(f => f.code)).toEqual(['owner']);
    expect(api['getGlossaryTerms']).toHaveBeenCalledWith('all');
  });

  it('tells the page which group was chosen, so it survives a switch to Bulk upload and back', () => {
    const emitted: string[] = [];
    component.groupCodeChange.subscribe(code => emitted.push(code));
    select('methods');
    expect(emitted).toEqual(['methods']);
  });

  it('opens on the group the page kept, without asking again', () => {
    const again = new GlossaryTermsPanelComponent(
      api as unknown as ManageApiService,
      new FormBuilder(),
      { add } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApi as unknown as GlossaryGroupsApiService
    );
    again.groupCode = 'methods';
    again.ngOnInit();
    expect(again.selectedGroupCode).toBe('methods');
    expect(groupsApi['getTerms']).toHaveBeenCalledWith('methods', 'all');
  });

  it('goes back to choosing when the kept group no longer exists', () => {
    const again = new GlossaryTermsPanelComponent(
      api as unknown as ManageApiService,
      new FormBuilder(),
      { add } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApi as unknown as GlossaryGroupsApiService
    );
    again.groupCode = 'deleted';
    again.ngOnInit();
    expect(again.selectedGroupCode).toBeNull();
    expect(again.terms).toEqual([]);
  });

  it('Try again after a failed groups request reopens the group the page kept', () => {
    groupsApi['getGroups'].mockReturnValueOnce(new Observable<never>(subscriber => subscriber.error({ status: 500 })));
    const again = new GlossaryTermsPanelComponent(
      api as unknown as ManageApiService,
      new FormBuilder(),
      { add } as unknown as MessageService,
      { confirm: jest.fn() } as unknown as ConfirmationService,
      groupsApi as unknown as GlossaryGroupsApiService
    );
    again.groupCode = 'methods';
    again.ngOnInit();
    expect(again.selectedGroupCode).toBeNull();
    expect(again.groupsError).not.toBe('');

    again.retryGroups();
    expect(again.selectedGroupCode).toBe('methods');
  });

  it('names the chosen group on the add button and in the dialog title', () => {
    select('glossary');
    expect(component.addTermLabel).toBe('Add term to prms-glossary');
    component.openCreate();
    expect(component.dialogTitle).toBe('Add term to prms-glossary');
  });

  it('a group without the portfolios field hides the portfolio UI and loads its terms from the groups route', () => {
    select('clean');

    expect(component.showPortfolios).toBe(false);
    expect(component.isDefaultGroup).toBe(false);
    expect(groupsApi['getTerms']).toHaveBeenCalledWith('clean', 'all');
    expect(component.terms.map(t => t.id)).toEqual([1]);
  });

  it('a group that has the portfolios field shows the portfolio UI even when it is not the default', () => {
    component.groups = [...groups, group('with-p', [portfoliosField], { id: 4 })];
    select('with-p');

    expect(component.showPortfolios).toBe(true);
    expect(component.isDefaultGroup).toBe(false);
  });

  it('shows who made the last change of a term of another group', () => {
    const author = { id: 4, name: 'Ana Ruiz', email: 'ana@cgiar.org' };
    groupsApi['getTerms'].mockReturnValue(of([{ ...stored(1), last_modified_by: author }]));
    select('methods');

    expect(component.terms[0].last_modified_by).toEqual(author);
  });

  it('draws the dynamic fields of the group in the dialog and loads the stored values on edit', () => {
    select('methods');
    component.openEdit(component.terms[0]);

    expect(component.dynamicFields.map(f => f.code)).toEqual(['review_date']);
    expect(component.extraGroup.value).toEqual({ review_date: '2026-12-01' });
  });

  it('a required dynamic field blocks the submit and sends nothing', () => {
    select('methods');
    component.openCreate();
    component.form.patchValue({ term: 'New method', definition: 'Steps' });

    component.submit();

    expect(component.extraGroup.invalid).toBe(true);
    expect(component.form.invalid).toBe(true);
    expect(groupsApi['createTerm']).not.toHaveBeenCalled();
    expect(api['createGlossaryTerm']).not.toHaveBeenCalled();
  });

  it('creates in another group through groups/:code/terms with the extra values and no portfolio ids', () => {
    select('methods');
    component.openCreate();
    component.form.patchValue({ term: 'New method', definition: 'Steps' });
    component.extraGroup.patchValue({ review_date: '2026-12-10' });

    component.submit();

    const [code, body] = groupsApi['createTerm'].mock.calls[0];
    expect(code).toBe('methods');
    expect(body.extra).toEqual({ review_date: '2026-12-10' });
    expect(body).not.toHaveProperty('portfolio_ids');
    expect(body).not.toHaveProperty('show_in_dashboard');
  });

  // Yeck 16-dic-2026: «debería decir cada descripción para qué es».
  it('every field of the dialog says what it is for; only prms-glossary mentions the public glossary', () => {
    const keys = ['term', 'definition', 'source', 'sourceUrl', 'referenceDate', 'alternativeLabels', 'portfolios'];
    select('glossary');
    expect(Object.keys(component.hints).sort()).toEqual([...keys].sort());
    keys.forEach(key => expect((component.hints as any)[key]).toMatch(/public glossary|GET api\/glossary/));

    select('methods');
    keys.forEach(key => {
      expect((component.hints as any)[key].length).toBeGreaterThan(20);
      expect((component.hints as any)[key]).not.toMatch(/public glossary|api\/glossary/);
    });
  });

  // Yeck 16-dic-2026: «acabo de crear sample y no se refresca… solo si refresco la página y vuelvo a seleccionar el grupo».
  it('a term created in a subgroup shows in the table right away, without reloading the page', () => {
    let saved: any[] = [];
    groupsApi['getTerms'].mockImplementation(() => of(saved));
    groupsApi['createTerm'].mockImplementation((code: string, body: any) => {
      saved = [{ ...stored(9), term: body.term, group_code: code, extra: {} }];
      return of(saved[0]);
    });
    select('clean');
    expect(component.terms).toEqual([]);

    component.openCreate();
    component.form.patchValue({ term: 'sample', definition: 'A sample' });
    component.submit();

    expect(component.terms.map(t => t.term)).toEqual(['sample']);
    expect(component.filteredTerms.length).toBe(1);
  });

  it('the default group keeps the old create route and stores its dynamic fields with a second call', () => {
    select('glossary');
    component.openCreate();
    component.form.patchValue({ term: 'Impact', definition: 'Change', portfolio_ids: [3] });
    component.extraGroup.patchValue({ owner: 'Team A' });

    component.submit();

    const body = api['createGlossaryTerm'].mock.calls[0][0];
    expect(body.portfolio_ids).toEqual([3]);
    expect(body).not.toHaveProperty('extra');
    expect(groupsApi['setExtra']).toHaveBeenCalledWith('glossary', 77, { owner: 'Team A' });
  });

  it('deactivating a term of another group patches it through its group', () => {
    select('methods');
    const confirm = jest.fn();
    (component as any)._confirmationService = { confirm };

    component.toggleStatus(component.terms[0]);
    confirm.mock.calls[0][0].accept();

    expect(groupsApi['updateTerm']).toHaveBeenCalledWith('methods', 1, { is_active: false });
    expect(api['setGlossaryTermStatus']).not.toHaveBeenCalled();
  });

  it('redraws the dialog fields when the fields dialog changes them', () => {
    select('clean');
    expect(component.dynamicFields).toEqual([]);

    const note = field('note', 'text', { label: 'Note' });
    // The groups reload that follows answers what the back now holds.
    groupsApi['getGroups'].mockReturnValue(of(groups.map(g => (g.code === 'clean' ? { ...g, fields: [note] } : g))));
    component.onFieldsChanged([note]);

    expect(component.dynamicFields.map(f => f.code)).toEqual(['note']);
  });

  it('keeps the term typed by the person when only the dynamic fields call fails', () => {
    groupsApi['setExtra'].mockReturnValue(new Observable<never>(subscriber => subscriber.error({ error: { message: 'Boom field' } })));
    select('glossary');
    component.openCreate();
    component.form.patchValue({ term: 'Impact', definition: 'Change' });
    component.extraGroup.patchValue({ owner: 'x' });

    component.submit();

    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Term saved without its extra fields' }));
    expect(component.dialogVisible).toBe(false);
  });

  it('shapes a group term like a table row (no versions, own concept)', () => {
    select('methods');
    const row = component.terms[0] as GlossaryAdminTerm;

    expect(row.group_id).toBe(row.id);
    expect(component.concepts).toHaveLength(1);
  });

  // Fable review 2026-12-10, findings 1, 3 and 5.
  describe('review fixes', () => {
    const defaultRow = (): any => ({
      id: 5,
      group_id: null,
      term: 'Impact',
      definition: 'Change',
      source: null,
      source_url: null,
      reference_date: null,
      alternative_labels: [],
      is_active: true,
      show_in_dashboard: false,
      application_name: null,
      portfolios: [],
      last_modified_at: null
    });

    it('editing a prms-glossary term keeps its dynamic values: loaded, and untouched ones not sent', () => {
      api['getGlossaryTerms'].mockReturnValue(of([defaultRow()]));
      groupsApi['getTerms'].mockImplementation((code: string) =>
        of(code === 'glossary' ? [{ ...stored(5), group_code: 'glossary', extra: { owner: 'Ana' } }] : [stored(1)])
      );
      select('glossary');
      component.openEdit(component.terms[0]);
      expect(component.extraGroup.get('owner')!.value).toBe('Ana');

      component.form.patchValue({ definition: 'A typo fixed' });
      component.submit();

      expect(api['updateGlossaryTerm']).toHaveBeenCalled();
      expect(groupsApi['setExtra']).not.toHaveBeenCalled();
    });

    it('when the dynamic values cannot be read, the dialog keeps them read-only and never sends them', () => {
      api['getGlossaryTerms'].mockReturnValue(of([defaultRow()]));
      groupsApi['getTerms'].mockImplementation(() => new Observable<never>(subscriber => subscriber.error({ status: 500 })));
      select('glossary');
      expect(component.terms).toHaveLength(1);
      component.openEdit(component.terms[0]);
      expect(component.extraGroup.disabled).toBe(true);

      component.form.patchValue({ definition: 'A typo fixed' });
      component.submit();

      expect(api['updateGlossaryTerm']).toHaveBeenCalled();
      expect(groupsApi['setExtra']).not.toHaveBeenCalled();
    });

    it('reloads every group after a field change, so subgroups get the inherited field', () => {
      const before = groupsApi['getGroups'].mock.calls.length;
      component.onFieldsChanged([portfoliosField]);
      expect(groupsApi['getGroups'].mock.calls.length).toBe(before + 1);
    });

    it('indents by level: the back counts depth from 1', () => {
      expect(component.levelOf(groups[0])).toBe(0);
      expect(component.levelOf(groups[1])).toBe(1);
      expect(component.parentOptions[0].label).toBe('prms-glossary');
    });
  });

  // Same cause as the fields dialog: a fresh array per change detection lost the click on a parent group.
  it('keeps the same parent options array between change detection passes', () => {
    const first = component.parentOptions;
    expect(component.parentOptions).toBe(first);
    expect(first.length).toBe(component.groups.length);
    component.groups = [...component.groups];
    expect(component.parentOptions).not.toBe(first);
  });
});
