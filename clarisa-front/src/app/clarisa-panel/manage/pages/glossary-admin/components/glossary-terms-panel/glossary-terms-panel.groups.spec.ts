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
  depth: 0,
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
    group('clean', [], { id: 2, depth: 1, parent_code: 'glossary' }),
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

  it('starts on the default group with the portfolio UI on', () => {
    expect(component.selectedGroupCode).toBe('glossary');
    expect(component.isDefaultGroup).toBe(true);
    expect(component.showPortfolios).toBe(true);
    // Portfolios has its own control, so only the other fields are drawn dynamically.
    expect(component.dynamicFields.map(f => f.code)).toEqual(['owner']);
    expect(api['getGlossaryTerms']).toHaveBeenCalledWith('all');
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

  it('the default group keeps the old create route and stores its dynamic fields with a second call', () => {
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

    component.onFieldsChanged([field('note', 'text', { label: 'Note' })]);

    expect(component.dynamicFields.map(f => f.code)).toEqual(['note']);
  });

  it('keeps the term typed by the person when only the dynamic fields call fails', () => {
    groupsApi['setExtra'].mockReturnValue(new Observable<never>(subscriber => subscriber.error({ error: { message: 'Boom field' } })));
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
});
