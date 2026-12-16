import { NO_ERRORS_SCHEMA, SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { NewListDialogComponent } from './new-list-dialog.component';

describe('NewListDialogComponent: what «Create list» waits for', () => {
  const api = { createList: jest.fn(), publicUrl: (code: string) => `https://api/control-lists/${code}` };
  const roles = [
    { id: 1, acronym: 'SA', description: 'SuperAdmin' },
    { id: 2, acronym: 'GL', description: 'Glossary' }
  ];

  async function open(owners: object[]): Promise<NewListDialogComponent> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [NewListDialogComponent],
      imports: [FormsModule],
      providers: [{ provide: ControlListsApiService, useValue: api }, MessageService],
      schemas: [NO_ERRORS_SCHEMA]
    })
      .overrideComponent(NewListDialogComponent, { set: { template: '<div></div>' } })
      .compileComponents();
    const dialog = TestBed.createComponent(NewListDialogComponent).componentInstance;
    Object.assign(dialog, { owners, visible: true });
    dialog.ngOnChanges({ visible: new SimpleChange(false, true, true) });
    return dialog;
  }

  it('names the name and the owner role on an empty form with several roles, and nothing once both are there', async () => {
    const dialog = await open(roles);
    expect(dialog.missing).toEqual(['Name', 'Owner role']);
    dialog.name = 'Crops';
    dialog.onNameChange();
    expect(dialog.missing).toEqual(['Owner role']);
    dialog.ownerId = 2;
    expect(dialog.missing).toEqual([]);
    expect(dialog.valid).toBe(true);
  });

  it('does not ask for an owner when the user holds one role', async () => {
    const dialog = await open([roles[0]]);
    expect(dialog.missing).toEqual(['Name']);
  });

  it('asks for the code when the name gives none (a name without letters)', async () => {
    const dialog = await open([roles[0]]);
    dialog.name = '2026';
    dialog.onNameChange();
    expect(dialog.code).toBe('');
    expect(dialog.missing).toEqual(['Code']);
  });

  it('gives the address up to the code, so the template can wrap before it', async () => {
    const dialog = await open([roles[0]]);
    expect(dialog.addressBase).toBe('https://api/control-lists/');
    dialog.code = 'crops';
    expect(dialog.addressBase + dialog.code).toBe(dialog.address);
  });
});
