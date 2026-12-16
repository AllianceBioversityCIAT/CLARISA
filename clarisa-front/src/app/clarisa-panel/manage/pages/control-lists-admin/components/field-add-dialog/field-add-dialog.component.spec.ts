import { NO_ERRORS_SCHEMA, SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { of, Subject, throwError } from 'rxjs';
import { FieldRow, ListDetail } from '../../models/control-lists.models';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { addColumn, pasteBlock } from '../../utils/options-grid';
import { FieldAddDialogComponent } from './field-add-dialog.component';

const api = { addField: jest.fn() };

const list = { id: 7, code: 'crops', name: 'Crops', status: 'draft', rows: 0, pending_changes: 0, fields: [] } as unknown as ListDetail;

/** The dialog open on «Options · Write the options here», with a label. */
async function openOnOptions(): Promise<any> {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    declarations: [FieldAddDialogComponent],
    imports: [FormsModule],
    providers: [{ provide: ControlListsApiService, useValue: api }, MessageService],
    schemas: [NO_ERRORS_SCHEMA]
  })
    .overrideComponent(FieldAddDialogComponent, { set: { template: '<div></div>' } })
    .compileComponents();
  const dialog: any = TestBed.createComponent(FieldAddDialogComponent).componentInstance;
  Object.assign(dialog, { list, takenCodes: ['crops'], visible: true });
  dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
  dialog.label = 'Type';
  dialog.onLabelChange();
  dialog.onTypeChange('relation');
  return dialog;
}

describe('Add field · the options written as a sheet', () => {
  beforeEach(() => api.addField.mockReset());

  it('sends the names alone, as always, while the sheet has only its Name column', async () => {
    const dialog = await openOnOptions();
    api.addField.mockReturnValue(new Subject());
    pasteBlock(dialog.grid, 0, 0, 'Cereal\nRoot\nLegume');
    expect(dialog.valid).toBe(true);
    dialog.submit();
    expect(api.addField.mock.calls[0][1].options_list).toEqual({ code: 'crops_type', name: 'Crops – Type', options: ['Cereal', 'Root', 'Legume'] });
  });

  it('sends the columns and the rows with their typed values once a column was added', async () => {
    const dialog = await openOnOptions();
    api.addField.mockReturnValue(new Subject());
    addColumn(dialog.grid, 'Hectares', 'decimal');
    addColumn(dialog.grid, 'Staple', 'boolean');
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t12.5\tyes\nRoot\t3\tno\nLegume\t\t\nTuber\t7\tTRUE');
    expect(dialog.optionsError).toBe('');
    expect(dialog.valid).toBe(true);
    dialog.submit();

    expect(api.addField).toHaveBeenCalledTimes(1);
    const [listId, body] = api.addField.mock.calls[0];
    expect(listId).toBe(7);
    expect(body).toMatchObject({ code: 'type', label: 'Type', type: 'relation' });
    expect(body.options_list).toEqual({
      code: 'crops_type',
      name: 'Crops – Type',
      columns: [
        { code: 'hectares', label: 'Hectares', type: 'decimal' },
        { code: 'staple', label: 'Staple', type: 'boolean' }
      ],
      rows: [
        { name: 'Cereal', hectares: 12.5, staple: true },
        { name: 'Root', hectares: 3, staple: false },
        { name: 'Legume', staple: false },
        { name: 'Tuber', hectares: 7, staple: true }
      ]
    });
    expect(body.options_list.options).toBeUndefined();
    expect(body.relation_list_id).toBeUndefined();
    expect(typeof body.request_id).toBe('string');
  });

  it('does not save while a cell, a name or a header has a problem, and says which one', async () => {
    const dialog = await openOnOptions();
    const hectares = addColumn(dialog.grid, 'Hectares', 'decimal')!;
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t12,000\nRoot\t3');
    expect(dialog.valid).toBe(false);
    expect(dialog.optionsError).toContain('Row 1 · Hectares');
    dialog.submit();
    expect(api.addField).not.toHaveBeenCalled();

    dialog.grid.rows[0].cells[hectares.id] = '12000';
    expect(dialog.valid).toBe(true);
    dialog.grid.rows[1].name = ' CEREAL ';
    expect(dialog.optionsError).toBe('"CEREAL" is repeated.');
    expect(dialog.valid).toBe(false);
    dialog.grid.rows[1].name = 'Root';
    hectares.code = 'is_active';
    expect(dialog.optionsError).toContain('Column Hectares');
    expect(dialog.valid).toBe(false);
    dialog.submit();
    expect(api.addField).not.toHaveBeenCalled();
  });

  it('needs at least one option: columns alone are not a list of options', async () => {
    const dialog = await openOnOptions();
    addColumn(dialog.grid, 'Hectares', 'decimal');
    expect(dialog.valid).toBe(false);
    dialog.submit();
    expect(api.addField).not.toHaveBeenCalled();
  });

  it('two taps on «Add field» send one request', async () => {
    const dialog = await openOnOptions();
    api.addField.mockReturnValue(new Subject());
    addColumn(dialog.grid, 'Hectares', 'decimal');
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t12.5');
    dialog.submit();
    dialog.submit();
    expect(api.addField).toHaveBeenCalledTimes(1);
  });

  it('a retry of the same sheet carries the same operation id, so the back resumes it; a changed sheet carries another', async () => {
    const dialog = await openOnOptions();
    api.addField.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'boom' } })));
    const hectares = addColumn(dialog.grid, 'Hectares', 'decimal')!;
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t12.5');
    dialog.submit();
    dialog.submit();
    expect(api.addField).toHaveBeenCalledTimes(2);
    const [first, retry] = api.addField.mock.calls.map(call => call[1]);
    expect(retry.request_id).toBe(first.request_id);
    expect(retry.options_list).toEqual(first.options_list);

    dialog.grid.rows[0].cells[hectares.id] = '13';
    dialog.submit();
    expect(api.addField.mock.calls[2][1].request_id).not.toBe(first.request_id);
  });

  it('counts the options in the message once they are saved', async () => {
    const dialog = await openOnOptions();
    const toast = jest.spyOn(TestBed.inject(MessageService), 'add');
    api.addField.mockReturnValue(of({ id: 1, label: 'Type', code: 'type', type: 'relation' } as unknown as FieldRow));
    addColumn(dialog.grid, 'Hectares', 'decimal');
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t12.5\nRoot\t3');
    dialog.submit();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ detail: '"Type" was added with its 2 options.' }));
  });

  it('grows with the sheet: each column asks for more room, up to a limit, and only while the sheet shows', async () => {
    const dialog = await openOnOptions();
    expect(dialog.dialogStyle).toEqual({ width: '42rem', maxWidth: '94vw' });
    expect(dialog.dialogClass).toBe('admin-dialog af-dialog af-dialog--step-0');
    addColumn(dialog.grid);
    expect(dialog.dialogStyle).toEqual({ width: '48rem', maxWidth: '94vw' });
    // The class changes with the width: it is what makes PrimeNG's dialog redraw.
    expect(dialog.dialogClass).toBe('admin-dialog af-dialog af-dialog--step-1');
    for (let i = 0; i < 8; i++) addColumn(dialog.grid);
    expect(dialog.dialogStyle).toEqual({ width: '72rem', maxWidth: '94vw' });
    expect(dialog.dialogClass).toBe('admin-dialog af-dialog af-dialog--step-4');
    dialog.setSource('existing');
    expect(dialog.dialogStyle).toEqual({ width: '42rem', maxWidth: '94vw' });
    expect(dialog.dialogClass).toBe('admin-dialog af-dialog af-dialog--step-0');
    // The same object every time: the dialog is not restyled on each check.
    expect(dialog.dialogStyle).toBe(dialog.dialogStyle);
  });

  it('asks before closing once a column was added, even with no option written', async () => {
    const dialog = await openOnOptions();
    dialog.label = '';
    expect(dialog.isDirty()).toBe(false);
    addColumn(dialog.grid);
    expect(dialog.isDirty()).toBe(true);
  });

  it('opens with an empty sheet every time', async () => {
    const dialog = await openOnOptions();
    addColumn(dialog.grid, 'Hectares');
    pasteBlock(dialog.grid, 0, 0, 'Cereal\t1');
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, false) });
    expect(dialog.grid.columns).toEqual([]);
    expect(dialog.options).toEqual([]);
    expect(dialog.grid.rows.length).toBe(3);
  });
});
