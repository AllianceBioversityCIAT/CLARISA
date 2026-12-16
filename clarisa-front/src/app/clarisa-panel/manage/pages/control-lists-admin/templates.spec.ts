import { Component, ContentChildren, EventEmitter, Input, NO_ERRORS_SCHEMA, Output, QueryList, SimpleChange, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { MessageService, PrimeTemplate, SharedModule } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DropdownModule } from 'primeng/dropdown';
import { InputSwitchModule } from 'primeng/inputswitch';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { ControlListsAdminComponent } from './control-lists-admin.component';
import { DeleteListDialogComponent } from './components/delete-list-dialog/delete-list-dialog.component';
import { DiscardBarComponent } from './components/discard-bar/discard-bar.component';
import { FieldAddDialogComponent } from './components/field-add-dialog/field-add-dialog.component';
import { FieldRenameDialogComponent } from './components/field-rename-dialog/field-rename-dialog.component';
import { FieldTypeDialogComponent } from './components/field-type-dialog/field-type-dialog.component';
import { FieldsTabComponent } from './components/fields-tab/fields-tab.component';
import { RecordsTabComponent } from './components/records-tab/records-tab.component';
import { NewListDialogComponent } from './components/new-list-dialog/new-list-dialog.component';
import { PublishDialogComponent } from './components/publish-dialog/publish-dialog.component';
import { RecordDialogComponent } from './components/record-dialog/record-dialog.component';
import { RecordStatusDialogComponent } from './components/record-status-dialog/record-status-dialog.component';
import { WriteDialogBase } from './components/write-dialog.base';
import { ListWorkspaceComponent } from './list-workspace/list-workspace.component';
import { ListsScreenComponent } from './lists-screen/lists-screen.component';
import { FieldRow, ListDetail } from './models/control-lists.models';
import { ControlListsApiService } from './services/control-lists-api.service';

/**
 * The real templates, drawn: what the other specs cannot see because they swap
 * the template for an empty one. PrimeNG's dialog is a stand-in that only draws
 * its content; the inputs, switches, dropdowns and tables are the real ones.
 */
@Component({ selector: 'p-dialog', template: '<div class="dlg" *ngIf="visible"><ng-content></ng-content></div>' })
class DialogStub {
  @Input() visible = false;
}

/** `primeng/table` cannot be loaded by Jest (a circular import inside the package): a table that draws the same templates. */
@Component({
  selector: 'p-table',
  template: `<table>
    <thead>
      <ng-container *ngTemplateOutlet="named('header')"></ng-container>
    </thead>
    <tbody>
      <ng-container *ngFor="let row of value"
        ><ng-container *ngTemplateOutlet="named('body'); context: { $implicit: row }"></ng-container
      ></ng-container>
      <ng-container *ngIf="!value?.length"><ng-container *ngTemplateOutlet="named('emptymessage')"></ng-container></ng-container>
    </tbody>
  </table>`
})
class TableStub {
  @Input() value: unknown[] = [];
  @Input() styleClass = '';
  @ContentChildren(PrimeTemplate) templates!: QueryList<PrimeTemplate>;
  named(name: string) {
    return this.templates?.find(t => t.getType() === name)?.template ?? null;
  }
}

@Component({ selector: 'app-cl-list-path', template: '' })
class PathStub {
  @Input() list: unknown;
  @Input() onRecords = false;
  @Output() publish = new EventEmitter<void>();
  @Output() records = new EventEmitter<void>();
}

const api = {
  publicUrl: (code: string) => `https://api/control-lists/${code}`,
  deleteImpact: jest.fn(),
  fieldImpact: jest.fn(),
  list: jest.fn(),
  lists: jest.fn(),
  types: jest.fn(),
  owners: jest.fn(),
  sql: jest.fn(),
  records: jest.fn(),
  addField: jest.fn()
};

const field = (over: Partial<FieldRow> = {}): FieldRow =>
  ({
    id: 11,
    list_id: 7,
    code: 'name',
    label: 'Name',
    type: 'text',
    is_required: 0,
    is_unique: 0,
    is_indexed: 0,
    relation_list_id: null,
    position: 1,
    status: 'published',
    type_label: 'Short text',
    relation_name: null,
    relation_code: null,
    ...over
  }) as FieldRow;

const list = {
  id: 7,
  code: 'crops',
  name: 'Crops',
  status: 'draft',
  rows: 0,
  pending_changes: 0,
  owner_role_id: 1,
  fields: [field()]
} as unknown as ListDetail;

const SHARED = [DialogStub, TableStub, DiscardBarComponent];
const IMPORTS = [
  FormsModule,
  ButtonModule,
  InputTextModule,
  InputTextareaModule,
  InputSwitchModule,
  DropdownModule,
  SharedModule,
  NoopAnimationsModule
];

async function draw<T extends WriteDialogBase<any>>(type: Type<T>, inputs: Record<string, unknown> = {}): Promise<ComponentFixture<T>> {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    declarations: [type, ...SHARED],
    imports: IMPORTS,
    providers: [{ provide: ControlListsApiService, useValue: api }, MessageService],
    schemas: [NO_ERRORS_SCHEMA]
  }).compileComponents();
  const fixture = TestBed.createComponent(type);
  const c: any = fixture.componentInstance;
  Object.assign(c, inputs, { visible: true });
  c.ngOnChanges({ visible: new SimpleChange(false, true, true) });
  await settle(fixture);
  return fixture;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

const q = <E extends Element = HTMLElement>(f: ComponentFixture<unknown>, selector: string): E | null => f.nativeElement.querySelector(selector);
const text = (f: ComponentFixture<unknown>): string => (f.nativeElement.textContent as string).replace(/\s+/g, ' ');

describe('the dialogs as drawn', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('new list', () => {
    const roles = [
      { id: 1, acronym: 'CL', description: 'Control lists' },
      { id: 2, acronym: 'GL', description: 'Glossary' }
    ];

    it('tags the owner as required when there are several roles, and its label points at the dropdown', async () => {
      const f = await draw(NewListDialogComponent, { owners: roles });
      const label = q(f, '#cl-new-owner-label') as HTMLElement;
      expect(label.textContent).toContain('Required');
      expect(label.getAttribute('for')).toBe('cl-new-owner');
      expect(q(f, '#cl-new-owner')).not.toBeNull();
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
    });

    it('says what each owner role is, in the options and once chosen, not only its acronym', async () => {
      const f = await draw(NewListDialogComponent, { owners: [...roles, { id: 3, acronym: 'NX', description: '' }] });
      (q(f, '.p-dropdown') as HTMLElement).click();
      await settle(f);
      const items = Array.from(document.body.querySelectorAll('.p-dropdown-item')).map(e => (e.textContent as string).replace(/\s+/g, ' ').trim());
      expect(items).toEqual(['CL · Control lists', 'GL · Glossary', 'NX']);
      (f.componentInstance as any).ownerId = 2;
      await settle(f);
      // One piece of text, exactly as shown: split in two elements the space before «·» was lost in the label (2026-12-10).
      expect((q(f, '.p-dropdown-label .nl-owner-value') as HTMLElement | null)?.textContent).toBe('GL · Glossary');
      // The box that grows with it (new-list-dialog.component.scss): the form's fixed 40 px clipped the second line at 200 %.
      expect(q(f, '.p-dropdown.nl-owner-dd .nl-owner-value')).toBeTruthy();
    });

    it('with one role there is no tag, and no label pointing at nothing', async () => {
      const f = await draw(NewListDialogComponent, { owners: [roles[0]] });
      const label = q(f, '#cl-new-owner-label') as HTMLElement;
      expect(label.textContent).not.toContain('Required');
      expect(label.hasAttribute('for')).toBe(false);
      expect(q(f, '[aria-labelledby="cl-new-owner-label"]')?.textContent).toContain('CL');
    });

    it('roles that failed to load: a note with Retry, Create off, until the roles arrive', async () => {
      const f = await draw(NewListDialogComponent, { owners: [], ownersFailed: true });
      const c: any = f.componentInstance;
      c.name = 'Crops';
      c.onNameChange();
      await settle(f);
      const note = q(f, '.cl-note--warn') as HTMLElement;
      expect(note.textContent).toContain('Your roles could not be loaded, and a list needs an owner role.');
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);

      const retried = jest.fn();
      c.retryOwners.subscribe(retried);
      const retry = note.querySelector('button') as HTMLButtonElement;
      retry.click();
      expect(retried).toHaveBeenCalledTimes(1);

      c.ownersLoading = true;
      await settle(f);
      expect(retry.disabled).toBe(true);
      expect(note.querySelector('.pi-spinner')).not.toBeNull();
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);

      // Several roles arrive: the dropdown, required as always.
      c.owners = roles;
      c.ownersFailed = false;
      c.ownersLoading = false;
      c.ngOnChanges({ owners: new SimpleChange([], roles, false) });
      await settle(f);
      expect(q(f, '.cl-note--warn')).toBeNull();
      expect(q(f, '#cl-new-owner')).not.toBeNull();
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
      c.ownerId = 2;
      await settle(f);
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(false);
    });

    it('one role arriving after a failure is shown read-only and becomes the owner', async () => {
      const f = await draw(NewListDialogComponent, { owners: [], ownersFailed: true });
      const c: any = f.componentInstance;
      c.name = 'Crops';
      c.onNameChange();
      c.owners = [roles[0]];
      c.ownersFailed = false;
      c.ngOnChanges({ owners: new SimpleChange([], [roles[0]], false) });
      await settle(f);
      expect(c.ownerId).toBe(1);
      expect(q(f, '[aria-labelledby="cl-new-owner-label"]')?.textContent).toContain('CL');
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(false);
    });

    it('a Retry that fails again changes the words of the note, so it is heard', async () => {
      const f = await draw(NewListDialogComponent, { owners: [], ownersFailed: true });
      const c: any = f.componentInstance;
      expect(q(f, '.nl-roles__text')?.textContent).toContain('Your roles could not be loaded, and a list needs an owner role.');
      (q(f, '.nl-roles button') as HTMLButtonElement).click();
      c.ownersLoading = true;
      c.ngOnChanges({ ownersLoading: new SimpleChange(false, true, false) });
      c.ownersLoading = false;
      c.ngOnChanges({ ownersLoading: new SimpleChange(true, false, false) });
      await settle(f);
      expect(q(f, '.nl-roles')?.getAttribute('role')).toBe('status');
      expect(q(f, '.nl-roles__text')?.textContent).toContain('Your roles still could not be loaded. Check your connection and try again.');
    });

    it('when the roles arrive after Retry, the keyboard goes to the owner dropdown, or to Name with one role', async () => {
      jest.useFakeTimers();
      try {
        const several = await draw(NewListDialogComponent, { owners: [], ownersFailed: true });
        const c: any = several.componentInstance;
        (q(several, '.nl-roles button') as HTMLButtonElement).click();
        c.owners = roles;
        c.ownersFailed = false;
        c.ngOnChanges({ owners: new SimpleChange([], roles, false) });
        several.detectChanges();
        jest.runAllTimers();
        expect(document.activeElement?.id).toBe('cl-new-owner');

        const one = await draw(NewListDialogComponent, { owners: [], ownersFailed: true });
        const d: any = one.componentInstance;
        (q(one, '.nl-roles button') as HTMLButtonElement).click();
        d.owners = [roles[0]];
        d.ownersFailed = false;
        d.ngOnChanges({ owners: new SimpleChange([], [roles[0]], false) });
        one.detectChanges();
        jest.runAllTimers();
        expect(document.activeElement?.id).toBe('cl-new-name');
      } finally {
        jest.useRealTimers();
      }
    });

    it('stops typing at the limits of the back', async () => {
      const f = await draw(NewListDialogComponent, { owners: [] });
      expect(q(f, '#cl-new-name')?.getAttribute('maxlength')).toBe('150');
      expect(q(f, '#cl-new-code')?.getAttribute('maxlength')).toBe('50');
      expect(q(f, '#cl-new-desc')?.getAttribute('maxlength')).toBe('500');
    });

    it('says a reserved code is a reserved word', async () => {
      const f = await draw(NewListDialogComponent, { owners: [] });
      const c: any = f.componentInstance;
      c.name = 'Crops';
      c.code = 'admin';
      c.onCodeChange();
      await settle(f);
      expect(text(f)).toContain('"admin" is a reserved word. Choose another code.');
      expect(q(f, '#cl-new-code')?.getAttribute('aria-invalid')).toBe('true');
    });

    it('shows «Discard your changes?» above the buttons when closed with a name typed, and not before', async () => {
      const f = await draw(NewListDialogComponent, { owners: [] });
      expect(q(f, 'app-cl-discard-bar')).toBeNull();
      const c: any = f.componentInstance;
      c.name = 'Crops';
      c.onNameChange();
      c.close();
      await settle(f);
      const bar = q(f, 'app-cl-discard-bar') as HTMLElement;
      expect(bar).not.toBeNull();
      const actions = q(f, '.admin-form__actions') as HTMLElement;
      expect(bar.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(document.activeElement?.textContent).toContain('Keep editing');

      (bar.querySelectorAll('button')[0] as HTMLButtonElement).click();
      await settle(f);
      expect(q(f, 'app-cl-discard-bar')).toBeNull();
      expect(c.visible).toBe(true);

      c.close();
      await settle(f);
      (q(f, 'app-cl-discard-bar')?.querySelectorAll('button')[1] as HTMLButtonElement).click();
      await settle(f);
      expect(c.visible).toBe(false);
    });
  });

  describe('add field', () => {
    it('long text: Unique and Filterable are off and disabled, and the hint says why', async () => {
      const f = await draw(FieldAddDialogComponent, { list, types: [{ value: 'long_text', label: 'Long text' }] });
      const c: any = f.componentInstance;
      c.label = 'Notes';
      c.onLabelChange();
      c.isUnique = true;
      c.isIndexed = true;
      c.onTypeChange('long_text');
      await settle(f);
      const unique = q(f, '#cl-fa-uniq') as HTMLInputElement;
      const filterable = q(f, '#cl-fa-idx') as HTMLInputElement;
      expect(unique.disabled).toBe(true);
      expect(filterable.disabled).toBe(true);
      expect(unique.checked).toBe(false);
      expect(filterable.checked).toBe(false);
      expect((q(f, 'label[for=cl-fa-uniq]') as HTMLElement).textContent).toContain('Not available for long text.');
      expect((q(f, 'label[for=cl-fa-idx]') as HTMLElement).textContent).toContain('Not available for long text.');
      expect((q(f, '#cl-fa-req') as HTMLInputElement).disabled).toBe(false);
    });

    it('short text keeps both switches and their usual hints', async () => {
      const f = await draw(FieldAddDialogComponent, { list });
      (f.componentInstance as any).onTypeChange('text');
      await settle(f);
      expect((q(f, '#cl-fa-uniq') as HTMLInputElement).disabled).toBe(false);
      expect((q(f, '#cl-fa-idx') as HTMLInputElement).disabled).toBe(false);
      expect(text(f)).toContain('No two records share a value.');
      expect(text(f)).not.toContain('Not available');
    });

    it('Required is off and disabled on a published list with records', async () => {
      const f = await draw(FieldAddDialogComponent, { list: { ...list, status: 'published', rows: 4 } });
      expect((q(f, '#cl-fa-req') as HTMLInputElement).disabled).toBe(true);
      expect((q(f, '#cl-fa-req') as HTMLInputElement).checked).toBe(false);
      expect((q(f, 'label[for=cl-fa-req]') as HTMLElement).textContent).toContain('Not available');
      expect((q(f, '#cl-fa-uniq') as HTMLInputElement).disabled).toBe(false);
    });

    it('while saving, a click on any switch does not change the rules', async () => {
      api.addField.mockReturnValue(new Subject());
      const f = await draw(FieldAddDialogComponent, { list });
      const c: any = f.componentInstance;
      c.label = 'Name';
      c.onLabelChange();
      c.onTypeChange('text');
      c.submit();
      await settle(f);
      expect(c.saving).toBe(true);
      for (const id of ['cl-fa-req', 'cl-fa-uniq', 'cl-fa-idx']) {
        ((q(f, '#' + id) as HTMLElement).closest('.p-inputswitch') as HTMLElement).click();
      }
      await settle(f);
      expect([c.isRequired, c.isUnique, c.isIndexed]).toEqual([false, false, false]);
      expect((q(f, '#cl-fa-uniq') as HTMLInputElement).disabled).toBe(true);
    });

    it('while Unique is on, Filterable shows on and locked, and the person’s own Filterable is what travels', async () => {
      api.addField.mockReturnValue(new Subject());
      const f = await draw(FieldAddDialogComponent, { list });
      const c: any = f.componentInstance;
      c.label = 'Code';
      c.onLabelChange();
      c.onTypeChange('text');
      ((q(f, '#cl-fa-uniq') as HTMLElement).closest('.p-inputswitch') as HTMLElement).click();
      await settle(f);
      const idx = q(f, '#cl-fa-idx') as HTMLInputElement;
      expect(idx.checked).toBe(true);
      expect(idx.disabled).toBe(true);
      expect((q(f, 'label[for=cl-fa-idx]') as HTMLElement).textContent).toContain('A unique field can always be used as a filter.');
      c.submit();
      expect(api.addField.mock.calls[0][1]).toMatchObject({ is_unique: true, is_indexed: false });
    });

    it('Required stays free on a draft', async () => {
      const f = await draw(FieldAddDialogComponent, { list });
      expect((q(f, '#cl-fa-req') as HTMLInputElement).disabled).toBe(false);
    });

    it('stops typing at the limits of the back, in every box', async () => {
      const f = await draw(FieldAddDialogComponent, { list, types: [{ value: 'relation', label: 'Options' }] });
      const c: any = f.componentInstance;
      c.label = 'Type';
      c.onLabelChange();
      c.onTypeChange('relation');
      c.codeOpen = true;
      c.optionsOpen = true;
      await settle(f);
      expect(q(f, '#cl-fa-label')?.getAttribute('maxlength')).toBe('150');
      expect(q(f, '#cl-fa-code')?.getAttribute('maxlength')).toBe('50');
      expect(q(f, '#cl-fa-oname')?.getAttribute('maxlength')).toBe('150');
      expect(q(f, '#cl-fa-ocode')?.getAttribute('maxlength')).toBe('50');
    });

    it('opens the code box with the reserved-word message', async () => {
      const f = await draw(FieldAddDialogComponent, { list });
      const c: any = f.componentInstance;
      c.label = 'Order';
      c.onLabelChange();
      c.code = 'order';
      c.onCodeChange();
      await settle(f);
      expect(q(f, '#cl-fa-code')).not.toBeNull();
      expect(text(f)).toContain('"order" is a reserved word. Choose another code.');
    });

    it('says the other lists could not be loaded, and still offers to write the options', async () => {
      const f = await draw(FieldAddDialogComponent, { list, listsFailed: true, targets: [] });
      (f.componentInstance as any).onTypeChange('relation');
      await settle(f);
      expect(text(f)).toContain('The other lists could not be loaded');
      expect(text(f)).toContain('The server will check the code');
      expect(q(f, '#cl-fa-options')).not.toBeNull();
    });

    it('is quiet about the lists when they loaded', async () => {
      const f = await draw(FieldAddDialogComponent, { list, listsFailed: false });
      (f.componentInstance as any).onTypeChange('relation');
      await settle(f);
      expect(text(f)).not.toContain('could not be loaded');
    });

    it('calls the list of an existing options field «Options list»', async () => {
      const f = await draw(FieldAddDialogComponent, { list, targets: [{ id: 5, name: 'Kinds', code: 'kinds' }] });
      const c: any = f.componentInstance;
      c.onTypeChange('relation');
      c.setSource('existing');
      await settle(f);
      expect((q(f, 'label[for=cl-fa-rel]') as HTMLElement).textContent).toContain('Options list');
    });
  });

  describe('rename field', () => {
    it('stops typing at the limits and shows the reserved-word message', async () => {
      const f = await draw(FieldRenameDialogComponent, { field: field() });
      expect(q(f, '#cl-fr-label')?.getAttribute('maxlength')).toBe('150');
      expect(q(f, '#cl-fr-code')?.getAttribute('maxlength')).toBe('50');
      (f.componentInstance as any).code = 'select';
      await settle(f);
      expect(text(f)).toContain('"select" is a reserved word. Choose another code.');
    });
  });

  describe('record', () => {
    const fields = [
      field({ id: 1, code: 'name', label: 'Name', type: 'text', is_required: 1 }),
      field({ id: 2, code: 'bio', label: 'Bio', type: 'long_text' }),
      field({ id: 3, code: 'mail', label: 'Mail', type: 'email' }),
      field({ id: 4, code: 'site', label: 'Site', type: 'url' }),
      field({ id: 5, code: 'size', label: 'Size', type: 'integer' }),
      field({ id: 6, code: 'share', label: 'Share', type: 'decimal' })
    ];

    it('stops typing at the length each text type holds, and not for numbers', async () => {
      const f = await draw(RecordDialogComponent, { code: 'crops', fields, record: null });
      expect(q(f, '#cl-rec-name')?.getAttribute('maxlength')).toBe('255');
      expect(q(f, '#cl-rec-bio')?.getAttribute('maxlength')).toBe('65000');
      expect(q(f, '#cl-rec-mail')?.getAttribute('maxlength')).toBe('255');
      expect(q(f, '#cl-rec-site')?.getAttribute('maxlength')).toBe('500');
      expect(q(f, '#cl-rec-size')?.hasAttribute('maxlength')).toBe(false);
      expect(q(f, '#cl-rec-share')?.hasAttribute('maxlength')).toBe(false);
    });

    it('keeps the button off and says which required field is empty', async () => {
      const f = await draw(RecordDialogComponent, { code: 'crops', fields, record: null });
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
      expect(text(f)).toContain('Fill in to continue: Name.');
      (f.componentInstance as any).values = { ...(f.componentInstance as any).values, name: 'Maize' };
      await settle(f);
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(false);
      expect(text(f)).not.toContain('Fill in to continue');
    });

    it('edit: the button is off while a required field is cleared', async () => {
      const f = await draw(RecordDialogComponent, { code: 'crops', fields, record: { id: 4, name: 'Maize', size: 2, is_active: true } });
      const c: any = f.componentInstance;
      c.values = { ...c.values, size: '3' };
      await settle(f);
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(false);
      c.values = { ...c.values, name: '' };
      await settle(f);
      expect((q(f, 'button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
    });

    it('says what the reason is saved as, without promising a history', async () => {
      const f = await draw(RecordDialogComponent, { code: 'crops', fields, record: { id: 4, name: 'Maize', is_active: true } });
      expect(text(f)).toContain('Saved with the record as the reason for its latest change.');
      expect(text(f)).not.toContain('history');
    });

    const crop = field({ id: 9, code: 'crop', label: 'Crop', type: 'relation', is_required: 1, relation_code: 'crops', relation_name: 'Crops' });

    it('required Options with no active record: the hint under the empty dropdown, naming the list', async () => {
      const f = await draw(RecordDialogComponent, {
        code: 'varieties',
        fields: [crop],
        related: { crops: [{ id: 2, name: 'Old', is_active: false }] },
        record: null
      });
      expect(text(f)).toContain('"Crops" has no active records yet. Add one there first.');
    });

    it('no hint when there are records to choose from', async () => {
      const f = await draw(RecordDialogComponent, {
        code: 'varieties',
        fields: [crop],
        related: { crops: [{ id: 1, name: 'Maize', is_active: true }] },
        record: null
      });
      expect(text(f)).not.toContain('has no active records yet');
    });

    it('the dropdown says «Select from Crops»', async () => {
      const f = await draw(RecordDialogComponent, {
        code: 'varieties',
        fields: [crop],
        related: { crops: [{ id: 1, name: 'Maize', is_active: true }] },
        record: null
      });
      expect(q(f, '.p-dropdown-label')?.textContent).toContain('Select from Crops');
    });

    it('closed with something typed it asks first', async () => {
      const f = await draw(RecordDialogComponent, { code: 'crops', fields, record: null });
      const c: any = f.componentInstance;
      c.values = { ...c.values, name: 'Maize' };
      c.close();
      await settle(f);
      expect(q(f, 'app-cl-discard-bar')).not.toBeNull();
    });
  });

  describe('record status', () => {
    it('says what the reason is saved as, and asks before dropping it', async () => {
      const f = await draw(RecordStatusDialogComponent, { code: 'crops', record: { id: 4 }, mode: 'deactivate' });
      expect(text(f)).toContain('Saved with the record as the reason for its latest change.');
      expect(text(f)).not.toContain('history');
      const c: any = f.componentInstance;
      c.close();
      expect(c.visible).toBe(false);
      c.visible = true;
      c.ngOnChanges({ visible: new SimpleChange(false, true, false) });
      c.reason = 'duplicate';
      c.close();
      await settle(f);
      expect(q(f, 'app-cl-discard-bar')).not.toBeNull();
    });
  });

  describe('publish', () => {
    it('says a published list cannot be unpublished, only deleted', async () => {
      const f = await draw(PublishDialogComponent, { list });
      expect(text(f)).toContain('A published list cannot be unpublished, only deleted.');
    });

    it('opens with the keyboard inside: Cancel carries autofocus, the element p-dialog focuses', async () => {
      const f = await draw(PublishDialogComponent, { list });
      expect(q(f, '[autofocus]')?.textContent).toContain('Cancel');
    });
  });

  describe('delete list', () => {
    it('offers «Try again» next to the error, and it reads the impact again', async () => {
      api.deleteImpact.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      const f = await draw(DeleteListDialogComponent, { list });
      const retry = Array.from(f.nativeElement.querySelectorAll('button')).find(b =>
        (b as HTMLElement).textContent?.includes('Try again')
      ) as HTMLButtonElement;
      expect(retry).toBeTruthy();
      api.deleteImpact.mockReturnValueOnce(of({ rows: 0, dependents: [], message: 'No records.' }));
      retry.click();
      await settle(f);
      expect(api.deleteImpact).toHaveBeenCalledTimes(2);
      expect(text(f)).not.toContain('Try again');
      expect(text(f)).toContain('No records.');
    });

    it('has no «Try again» when the impact loaded', async () => {
      api.deleteImpact.mockReturnValue(of({ rows: 0, dependents: [], message: 'No records.' }));
      const f = await draw(DeleteListDialogComponent, { list });
      expect(text(f)).not.toContain('Try again');
    });
  });
});

describe('the workspace as drawn', () => {
  const detail = { ...list, fields: [field()] };

  async function drawWorkspace(over: Partial<ListDetail> = {}): Promise<ComponentFixture<ListWorkspaceComponent>> {
    api.list.mockReturnValue(of({ ...detail, ...over }));
    api.lists.mockReturnValue(of([]));
    api.types.mockReturnValue(of([{ value: 'text', label: 'Short text' }]));
    api.owners.mockReturnValue(of([{ id: 1, acronym: 'CL', description: '' }]));
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [ListWorkspaceComponent, PathStub],
      imports: [ButtonModule],
      providers: [
        { provide: ControlListsApiService, useValue: api },
        { provide: Router, useValue: { navigate: jest.fn() } },
        { provide: MessageService, useValue: { add: jest.fn() } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: '7' })), queryParamMap: new BehaviorSubject(convertToParamMap({})) }
        }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
    const f = TestBed.createComponent(ListWorkspaceComponent);
    f.detectChanges();
    return f;
  }

  it('shows nothing busy while it is not refreshing', async () => {
    const f = await drawWorkspace();
    expect(q(f, '#cl-panel')?.hasAttribute('aria-busy')).toBe(false);
    expect(q(f, 'app-cl-list-path')?.hasAttribute('aria-busy')).toBe(false);
    expect(q(f, '.ws-pill')).toBeNull();
    expect(q(f, '.ws-veil')).toBeNull();
    expect(q(f, '.ws-live')?.getAttribute('role')).toBe('status');
  });

  it('marks the panel and the path busy, dims them and shows «Updating…» while the list is read again', async () => {
    const f = await drawWorkspace();
    const answer = new Subject<unknown>();
    api.list.mockReturnValue(answer);
    f.componentInstance.reload('saved');
    f.detectChanges();
    expect(q(f, '#cl-panel')?.getAttribute('aria-busy')).toBe('true');
    expect(q(f, 'app-cl-list-path')?.getAttribute('aria-busy')).toBe('true');
    expect(q(f, 'app-cl-list-path')?.classList.contains('is-busy')).toBe(true);
    expect(q(f, '.ws-veil')).not.toBeNull();
    expect(q(f, '.ws-live .ws-pill')?.textContent).toContain('Updating…');

    answer.next(detail);
    answer.complete();
    f.detectChanges();
    expect(q(f, '#cl-panel')?.hasAttribute('aria-busy')).toBe(false);
    expect(q(f, 'app-cl-list-path')?.classList.contains('is-busy')).toBe(false);
    expect(q(f, '.ws-pill')).toBeNull();
    expect(q(f, '.ws-veil')).toBeNull();
  });

  it('the tabs are a roving tablist: one tab stop, the arrows do the rest', async () => {
    const f = await drawWorkspace();
    const tabs = Array.from(f.nativeElement.querySelectorAll('[role=tab]')) as HTMLElement[];
    expect(tabs.map(t => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('offers «Edit» next to the title, named for what it edits, off while the list is read again', async () => {
    const f = await drawWorkspace();
    const edit = q(f, '.ws-title button') as HTMLButtonElement;
    expect(edit.textContent).toContain('Edit');
    expect(edit.getAttribute('aria-label')).toBe('Edit the name and description of this list');
    expect(q(f, '.ws-title h1')?.textContent).toContain('Crops');
    expect(edit.disabled).toBe(false);
    edit.click();
    expect(f.componentInstance.editVisible).toBe(true);

    api.list.mockReturnValue(new Subject());
    f.componentInstance.reload('saved');
    f.detectChanges();
    expect(edit.disabled).toBe(true);
  });

  it('keeps the path beside the name while the list is being set up, and gives its room back once the list is in use', async () => {
    const setup = await drawWorkspace();
    expect(q(setup, '.ws-top')?.classList.contains('ws-top--guided')).toBe(true);
    expect(q(setup, '.ws-top > app-cl-list-path.ws-path')).not.toBeNull();
    expect(q(setup, '.ws-title .cl-chip--draft')?.textContent).toContain('Draft');
    expect(q(setup, '.ws-meta code')?.textContent).toBe('crops');
    expect(q(setup, '.ws-crumbs a')?.textContent).toContain('Control lists');

    const noRecords = await drawWorkspace({ status: 'published', rows: 0 });
    expect(q(noRecords, '.ws-top')?.classList.contains('ws-top--guided')).toBe(true);

    const inUse = await drawWorkspace({ status: 'published', rows: 3 });
    expect(q(inUse, '.ws-top')?.classList.contains('ws-top--guided')).toBe(false);
    expect(q(inUse, '.ws-title .cl-chip--published')?.textContent).toContain('Published');
  });

  it('shows one warning with Retry when part of the reference data could not be loaded', async () => {
    api.types.mockReturnValue(throwError(() => ({ status: 500 })));
    const f = await drawWorkspace();
    api.types.mockReturnValue(throwError(() => ({ status: 500 })));
    f.componentInstance.load();
    f.detectChanges();
    const note = q(f, '.ws-partial') as HTMLElement;
    expect(note.textContent).toContain('Part of this screen could not be loaded: the field types.');
    expect(note.textContent).toContain('Retry');
    // The note keeps its action whole on a phone (the stylesheet never squeezes the button of a note with an action).
    expect(note.classList.contains('cl-note--action')).toBe(true);
    api.types.mockReturnValue(of([{ value: 'text', label: 'Short text' }]));
    (note.querySelector('button') as HTMLButtonElement).click();
    f.detectChanges();
    expect(q(f, '.ws-partial')).toBeNull();
  });
});

describe('the lists screen as drawn', () => {
  it('says «Linked lists» and clamps a long description to two lines, with the whole text in its title', async () => {
    const long = 'A very long description. '.repeat(30);
    api.lists.mockReturnValue(
      of([{ id: 1, code: 'crops', name: 'Crops', description: long, owner_role_id: 1, status: 'draft', updated_at: '2026-01-02' }])
    );
    api.owners.mockReturnValue(of([{ id: 1, acronym: 'CL', description: '' }]));
    api.list.mockReturnValue(of({ fields: [], rows: 0 }));
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [ListsScreenComponent, TableStub],
      imports: [ButtonModule, SharedModule, NoopAnimationsModule],
      providers: [
        { provide: ControlListsApiService, useValue: api },
        { provide: Router, useValue: { navigate: jest.fn() } }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
    const f = TestBed.createComponent(ListsScreenComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(text(f)).toContain('Linked lists');
    expect(text(f)).not.toContain('Relations');
    const desc = q(f, '.ls-desc') as HTMLElement;
    expect(desc.getAttribute('title')).toBe(long);
    expect(q(f, 'tbody td.cl-flex-col')).not.toBeNull();
    // Tablet: Name keeps its minimum, Open stays in reach while the table scrolls.
    expect(q(f, 'thead th.cl-flex-col')).not.toBeNull();
    expect((Array.from(f.nativeElement.querySelectorAll('thead th')) as HTMLElement[]).pop()?.classList.contains('cl-sticky-end')).toBe(true);
    expect(
      (Array.from(f.nativeElement.querySelectorAll('tbody tr:first-child > td')) as HTMLElement[]).pop()?.classList.contains('cl-sticky-end')
    ).toBe(true);
  });
});

describe('the fields tab as drawn', () => {
  async function drawTab(over: Partial<ListDetail> = {}): Promise<ComponentFixture<FieldsTabComponent>> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [FieldsTabComponent, TableStub],
      imports: [ButtonModule, SharedModule, NoopAnimationsModule],
      providers: [{ provide: ControlListsApiService, useValue: api }],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
    const f = TestBed.createComponent(FieldsTabComponent);
    f.componentInstance.detail = { ...list, ...over } as ListDetail;
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  it('calls the column «Options list» and the disclosure «Table definition (SQL)»', async () => {
    const f = await drawTab({ status: 'published' });
    expect(text(f)).toContain('Options list');
    expect(text(f)).not.toContain('Options from');
    expect(text(f)).toContain('Table definition (SQL)');
  });

  it('«Check again» asks to read the list again for that reason, not as if a change was saved', async () => {
    const f = await drawTab({ pending_changes: 2 });
    const reasons: string[] = [];
    f.componentInstance.changed.subscribe(r => reasons.push(r));
    const check = Array.from(f.nativeElement.querySelectorAll('button')).find(b =>
      (b as HTMLElement).textContent?.includes('Check again')
    ) as HTMLButtonElement;
    expect(check.parentElement?.classList.contains('cl-note--action')).toBe(true);
    check.click();
    expect(reasons).toEqual(['check']);
  });

  it('has four actions per field, «Change rules» between «Change type» and «Delete», off while a change is applied', async () => {
    const f = await drawTab({ status: 'published' });
    const labels = Array.from(f.nativeElement.querySelectorAll('.row-actions button')).map(b => (b as HTMLElement).getAttribute('aria-label'));
    expect(labels).toEqual(['Rename Name', 'Change type of Name', 'Change rules of Name', 'Delete Name']);
    const rules = q(f, '[aria-label="Change rules of Name"]') as HTMLButtonElement;
    expect(rules.getAttribute('ptooltip') ?? rules.getAttribute('pTooltip')).toBe('Change rules');
    rules.click();
    expect(f.componentInstance.rulesVisible).toBe(true);
    expect(f.componentInstance.target?.id).toBe(11);

    const locked = await drawTab({ pending_changes: 1 });
    expect((q(locked, '[aria-label="Change rules of Name"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows «Filterable» whenever the public address can filter by the field: unique, filterable or a relation', async () => {
    const f = await drawTab({
      fields: [
        field({ id: 1, label: 'Code', is_unique: 1, is_indexed: 0 }),
        field({ id: 2, label: 'Type', type: 'relation', is_indexed: 0 }),
        field({ id: 3, label: 'Notes', is_indexed: 0 })
      ]
    });
    const rules = (Array.from(f.nativeElement.querySelectorAll('td[data-label="Rules"]')) as HTMLElement[]).map(td =>
      Array.from(td.querySelectorAll('.cl-flag, .cell-empty')).map(chip => chip.textContent?.trim())
    );
    expect(rules).toEqual([['Unique', 'Filterable'], ['Filterable'], ['—']]);
  });

  it('leads a row with the icon of its type and says its status in a word, with no pill', async () => {
    const f = await drawTab({
      status: 'published',
      fields: [field({ id: 1, type: 'integer', status: 'published' }), field({ id: 2, type: 'unknown_type', status: 'draft' })]
    });
    const icons = (Array.from(f.nativeElement.querySelectorAll('td[data-card-title] .ft-field__icon')) as HTMLElement[]).map(tile => [
      tile.getAttribute('aria-hidden'),
      tile.querySelector('.pi')?.className
    ]);
    expect(icons).toEqual([
      ['true', 'pi pi-hashtag'],
      ['true', 'pi pi-circle']
    ]);
    const states = (Array.from(f.nativeElement.querySelectorAll('td[data-label="Status"]')) as HTMLElement[]).map(td => [
      td.textContent?.trim(),
      td.querySelector('.ft-status')?.className,
      td.querySelector('.cl-chip')
    ]);
    expect(states).toEqual([
      ['Published', 'ft-status ft-status--published', null],
      ['Draft', 'ft-status ft-status--draft', null]
    ]);
  });

  it('draws no column names over a list without fields, and offers the first field there', async () => {
    const f = await drawTab({ fields: [] });
    expect(f.nativeElement.querySelector('thead tr')).toBeNull();
    // Nothing to scroll sideways on a tablet: the empty table drops the minimum width of its columns.
    const styleOf = (fx: ComponentFixture<FieldsTabComponent>) =>
      (fx.debugElement.query(By.directive(TableStub)).componentInstance as TableStub).styleClass;
    expect(styleOf(f)).toBe('p-datatable-sm admin-table ft-table ft-table--empty');
    const empty = q(f, 'tbody td[colspan="6"] .ft-empty') as HTMLElement;
    expect(empty.textContent).toContain('No fields yet');
    const first = empty.querySelector('button') as HTMLButtonElement;
    expect(first.textContent).toContain('Add the first field');
    first.click();
    expect(f.componentInstance.addVisible).toBe(true);

    const locked = await drawTab({ fields: [], pending_changes: 1 });
    expect((q(locked, '.ft-empty button') as HTMLButtonElement).disabled).toBe(true);
    expect(styleOf(await drawTab())).toBe('p-datatable-sm admin-table ft-table');
  });

  it('keeps the table definition and deleting the list as the last rows of the tab, the definition only once published', async () => {
    const draft = await drawTab({ status: 'draft' });
    expect(draft.nativeElement.querySelectorAll('.ft-more > .ft-more__row').length).toBe(1);
    expect(text(draft)).not.toContain('Table definition (SQL)');
    const danger = q(draft, '.ft-more > .cl-danger') as HTMLElement;
    expect(danger.getAttribute('aria-labelledby')).toBe('cl-danger-title');
    expect(q(draft, '#cl-danger-title')?.textContent).toContain('Delete this list');
    expect(danger.querySelector('button')?.textContent).toContain('Delete list…');

    const published = await drawTab({ status: 'published' });
    const rows = Array.from(published.nativeElement.querySelectorAll('.ft-more > .ft-more__row')) as HTMLElement[];
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Table definition (SQL)');
    expect(rows[1].classList.contains('cl-danger')).toBe(true);
  });

  it('gives the field its minimum and the actions the sticky end on a tablet, with the code under the label', async () => {
    const f = await drawTab({ status: 'published' });
    const heads = Array.from(f.nativeElement.querySelectorAll('thead th')) as HTMLElement[];
    expect(heads[0].classList.contains('cl-flex-col')).toBe(true);
    expect(heads.map(h => (h.textContent ?? '').trim())).toEqual(['Field', 'Type', 'Rules', 'Options list', 'Status', 'Actions']);
    // Each width is a variable with the wide table's value as its fallback: below 1280 px the stylesheet sets the four tighter.
    expect(heads.map(h => h.getAttribute('style'))).toEqual([
      null,
      'width: var(--ft-type, 14%);',
      'width: var(--ft-rules, 22%);',
      'width: var(--ft-options, 17%);',
      'width: var(--ft-status, 100px);',
      'width: 148px;'
    ]);
    // A fixed table gives the column without a width what is left: 47 % of the table minus the 248 px of Status and the actions.
    const widths = heads.map(h => /([\d.]+(?:%|px))\)?;$/.exec(h.getAttribute('style') ?? '')?.[1] ?? '');
    expect(widths).toEqual(['', '14%', '22%', '17%', '100px', '148px']);
    const share = widths.filter(w => w.endsWith('%')).reduce((sum, w) => sum + parseFloat(w), 0);
    const fixed = widths.filter(w => w.endsWith('px')).reduce((sum, w) => sum + parseInt(w, 10), 0);
    expect([share, fixed]).toEqual([53, 248]);
    // At the 930 px minimum of the stylesheet the field keeps 189 px: its 30 px icon, the gap and a label of two words.
    expect(Math.floor((930 * (100 - share)) / 100 - fixed)).toBe(189);
    expect(heads[heads.length - 1].classList.contains('cl-sticky-end')).toBe(true);
    // The header of the actions is read out, not drawn.
    expect(heads[heads.length - 1].querySelector('.cl-sr-only')?.textContent).toBe('Actions');
    // The code is no column of its own any more: it is the second line of the field.
    const first = f.nativeElement.querySelector('tbody tr:first-child > td') as HTMLElement;
    expect(first.querySelector('.cell-primary')?.textContent?.trim()).toBe(f.componentInstance.detail.fields[0].label);
    expect(first.querySelector('code')?.textContent?.trim()).toBe(f.componentInstance.detail.fields[0].code);
    expect(first.getAttribute('data-card-title')).not.toBeNull();
    const cells = Array.from(f.nativeElement.querySelectorAll('tbody tr:first-child > td')) as HTMLElement[];
    expect(cells[0].classList.contains('cl-flex-col')).toBe(true);
    expect(cells[cells.length - 1].classList.contains('cl-sticky-end')).toBe(true);
  });

  it('after a reload, an open dialog reads the fresh field with the same id', async () => {
    const f = await drawTab({ status: 'published' });
    const c = f.componentInstance;
    c.openRules(c.detail.fields[0]);
    const fresh = field({ is_required: 1 });
    const detail = { ...c.detail, fields: [fresh] } as ListDetail;
    c.detail = detail;
    c.ngOnChanges({ detail: new SimpleChange(null, detail, false) });
    expect(c.target).toBe(fresh);
  });
});

describe('the shell as drawn', () => {
  it('gives this module’s toast its own class and spans it across a phone with 12 px margins', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [ControlListsAdminComponent],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
    const f = TestBed.createComponent(ControlListsAdminComponent);
    f.detectChanges();
    const toast = f.debugElement.query(By.css('p-toast'));
    expect(toast.attributes['styleClass']).toBe('cl-toast');
    expect(toast.properties['breakpoints']).toEqual({ '480px': { width: 'calc(100% - 24px)', left: '12px', right: '12px' } });
  });
});

describe('the records tab as drawn', () => {
  async function drawRecords(records: unknown[]): Promise<ComponentFixture<RecordsTabComponent>> {
    api.records.mockReturnValue(of(records));
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [RecordsTabComponent, TableStub],
      imports: [ButtonModule, FormsModule, SharedModule, NoopAnimationsModule],
      providers: [{ provide: ControlListsApiService, useValue: api }],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
    const f = TestBed.createComponent(RecordsTabComponent);
    const detail = { ...list, status: 'published', fields: [field()] } as ListDetail;
    f.componentInstance.detail = detail;
    f.componentInstance.ngOnChanges({ detail: new SimpleChange(undefined, detail, true) });
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  const buttons = (f: ComponentFixture<unknown>, selector: string): HTMLButtonElement[] =>
    Array.from(f.nativeElement.querySelectorAll(selector + ' button')) as HTMLButtonElement[];

  it('offers «Add several» next to «New record», in the header and in the empty state, opening the bulk dialog', async () => {
    const f = await drawRecords([]);
    expect(buttons(f, '.panel-head .rt-actions').map(b => b.textContent?.trim())).toEqual(['Add several', 'New record']);
    expect(buttons(f, '.cl-empty-row .rt-actions').map(b => b.textContent?.trim())).toEqual(['Add several', 'New record']);
    buttons(f, '.panel-head .rt-actions')[0].click();
    expect(f.componentInstance.bulkVisible).toBe(true);
    const several = Array.from(f.nativeElement.querySelectorAll('button')).filter(b => (b as HTMLElement).textContent?.includes('Add several'));
    expect(several.map(b => (b as HTMLElement).getAttribute('aria-label'))).toEqual(['Add several records', 'Add several records']);
  });

  it('gives every data column its minimum and the actions the sticky end', async () => {
    const f = await drawRecords([{ id: 1, name: 'Maize', is_active: true }]);
    expect(f.nativeElement.querySelectorAll('thead th.cl-flex-col').length).toBe(1);
    expect(f.nativeElement.querySelectorAll('tbody td.cl-flex-col').length).toBe(1);
    expect((Array.from(f.nativeElement.querySelectorAll('thead th')) as HTMLElement[]).pop()?.classList.contains('cl-sticky-end')).toBe(true);
    expect(
      (Array.from(f.nativeElement.querySelectorAll('tbody tr:first-child > td')) as HTMLElement[]).pop()?.classList.contains('cl-sticky-end')
    ).toBe(true);
  });

  it('keeps «Add several» off with «New record» while the records could not be read', async () => {
    const f = await drawRecords([]);
    api.records.mockReturnValue(throwError(() => ({ status: 500 })));
    f.componentInstance.load();
    f.detectChanges();
    expect(buttons(f, '.panel-head .rt-actions').map(b => b.disabled)).toEqual([true, true]);
  });
});

describe('change type as drawn', () => {
  it('opens with the keyboard on the type dropdown', async () => {
    api.fieldImpact.mockReturnValue(of({ rows: 0, affected: 0, message: 'Nothing changes.' }));
    const f = await draw(FieldTypeDialogComponent, { field: field(), types: [{ value: 'integer', label: 'Whole number' }] });
    const dropdown = f.debugElement.query(By.css('p-dropdown'));
    expect(dropdown.componentInstance.autofocus).toBe(true);
  });
});
