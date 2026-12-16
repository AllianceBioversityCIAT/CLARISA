import { FormBuilder } from '@angular/forms';
import { of } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { GlossaryFieldsDialogComponent } from './glossary-fields-dialog.component';
import { GlossaryEffectiveField, GlossaryGroup, GlossaryGroupsApiService } from '../../services/glossary-groups-api.service';
import { field } from '../../utils/dynamic-fields.testing';

describe('GlossaryFieldsDialogComponent', () => {
  let api: { [k in keyof GlossaryGroupsApiService]?: jest.Mock };
  let confirm: jest.Mock;
  let component: GlossaryFieldsDialogComponent;

  const own = field('review_date', 'date', { label: 'Review date' });
  const inherited = field('owner', 'text', { label: 'Owner', inherited_from: 'glossary' });
  const locked = field('portfolios', 'multi_list', { label: 'Portfolios', locked: true });

  const group = (fields: GlossaryEffectiveField[]): GlossaryGroup => ({
    id: 2,
    code: 'methods',
    label: 'Methods',
    parent_code: 'glossary',
    depth: 1,
    term_count: 0,
    is_default: false,
    fields
  });

  beforeEach(() => {
    api = {
      getSchemaFields: jest.fn(() => of([{ id: 9, code: 'owner', label: 'Owner', type: 'text', list_code: null, help: null }])),
      getFieldLists: jest.fn(() => of([{ code: 'status', label: 'Status', count: 3 }])),
      addField: jest.fn(() => of([own])),
      updateField: jest.fn(() => of([own])),
      removeField: jest.fn(() => of([]))
    };
    confirm = jest.fn();
    component = new GlossaryFieldsDialogComponent(
      api as unknown as GlossaryGroupsApiService,
      new FormBuilder(),
      { add: jest.fn() } as unknown as MessageService,
      { confirm } as unknown as ConfirmationService
    );
    component.group = group([locked, inherited, own]);
  });

  it('shows inherited and locked fields as read-only, with the reason', () => {
    expect(component.isReadOnly(inherited)).toBe(true);
    expect(component.isReadOnly(locked)).toBe(true);
    expect(component.isReadOnly(own)).toBe(false);
    expect(component.readOnlyReason(inherited)).toMatch(/inherited/i);
    expect(component.readOnlyReason(locked)).toMatch(/cannot be changed or removed/i);
  });

  it('cannot remove or edit an inherited field', () => {
    component.remove(inherited);
    component.remove(locked);
    component.openEdit(inherited);

    expect(confirm).not.toHaveBeenCalled();
    expect(api.removeField).not.toHaveBeenCalled();
    expect(component.view).toBe('list');
  });

  it('asks before removing an own field, then removes it and reports the new list', () => {
    const changed = jest.fn();
    component.fieldsChanged.subscribe(changed);

    component.remove(own);
    const { accept } = confirm.mock.calls[0][0];
    accept();

    expect(api.removeField).toHaveBeenCalledWith('methods', 'review_date');
    expect(changed).toHaveBeenCalledWith([]);
    expect(component.fields).toEqual([]);
  });

  // Yeck 16-dic-2026: «¿por qué sale use an existing field? Yo creo que es mejor crear uno nuevo, normalmente un grupo es único».
  it('adding a field opens on "Create a new field"', () => {
    component.openAdd();
    expect(component.addMode).toBe('new');
  });

  // Yeck 16-dic-2026: the type is chosen as in Control lists («debería ser igual para llevar la línea gráfica»).
  it('a new field has no type until one is picked, and cannot be created without it', () => {
    component.openAdd();
    component.newForm.patchValue({ label: 'Review date' });
    expect(component.newForm.get('type')!.value).toBeNull();
    expect(component.typeOpen).toBe(true);
    component.submitAdd();
    expect(api.addField).not.toHaveBeenCalled();

    component.pickType('date');
    expect(component.typeOpen).toBe(false);
    expect(component.chosenType?.value).toBe('date');
    component.submitAdd();
    expect(api.addField).toHaveBeenCalledWith('methods', { create: { label: 'Review date', code: 'review_date', type: 'date', required: false } });
  });

  it('"Change" opens the type picker again, and picking a list type asks for its options', () => {
    component.openAdd();
    component.pickType('text');
    component.reopenTypes();
    expect(component.typeOpen).toBe(true);
    component.pickType('list');
    expect(component.newNeedsList).toBe(true);
  });

  it('offers only the schema fields the group does not have yet', () => {
    component.openAdd();

    // `owner` is already inherited, so nothing is left to link.
    expect(component.existingOptions).toEqual([]);
  });

  it('generates the code from the label until it is edited by hand', () => {
    component.openAdd();
    component.newForm.get('label')!.setValue('Review date (UTC)');
    expect(component.newForm.get('code')!.value).toBe('review_date_utc');

    component.onCodeInput();
    component.newForm.get('code')!.setValue('rev_date');
    component.newForm.get('label')!.setValue('Another label');
    expect(component.newForm.get('code')!.value).toBe('rev_date');
  });

  it('creates a field with typed options and sends them one per line as a list', () => {
    component.openAdd();
    component.setAddMode('new');
    component.newForm.patchValue({ label: 'Maturity', type: 'list', options_text: 'Draft\n\nApproved' });
    component.setListSource('type');
    component.submitAdd();

    expect(api.addField).toHaveBeenCalledWith('methods', {
      create: { label: 'Maturity', code: 'maturity', type: 'list', required: false, options: ['Draft', 'Approved'] }
    });
  });

  it('a list type needs a list or options before it can be created', () => {
    component.openAdd();
    component.setAddMode('new');
    component.newForm.patchValue({ label: 'Maturity', type: 'multi_list' });
    component.submitAdd();

    expect(component.newForm.invalid).toBe(true);
    expect(api.addField).not.toHaveBeenCalled();

    component.newForm.patchValue({ list_code: 'status' });
    component.submitAdd();
    expect(api.addField).toHaveBeenCalledWith('methods', {
      create: { label: 'Maturity', code: 'maturity', type: 'multi_list', required: false, list_code: 'status' }
    });
  });

  it('links an existing field with its required flag', () => {
    (api.getSchemaFields as jest.Mock).mockReturnValue(of([{ id: 10, code: 'doi', label: 'DOI', type: 'url', list_code: null, help: null }]));
    component.openAdd();
    component.setAddMode('existing');
    component.existingForm.patchValue({ field_code: 'doi', required: true });
    component.submitAdd();

    expect(api.addField).toHaveBeenCalledWith('methods', { field_code: 'doi', required: true });
  });

  // PrimeNG redraws the option list when [options] gets a new array; a getter that built one per change
  // detection made the click on an option land on a list that was already gone (clarisatest 2026-12-10).
  it('keeps the same option arrays between change detection passes', () => {
    component.schemaFields = [{ id: 9, code: 'owner', label: 'Owner', type: 'text', list_code: null, help: null }] as any;
    component.fieldLists = [{ code: 'status', label: 'Status', count: 3 }] as any;
    expect(component.existingOptions).toBe(component.existingOptions);
    expect(component.listOptions).toBe(component.listOptions);
    const before = component.listOptions;
    component.fieldLists = [{ code: 'crops', label: 'Crops', count: 2 }] as any;
    expect(component.listOptions).not.toBe(before);
    expect(component.listOptions.map(o => o.value)).toEqual(['crops']);
  });
});
