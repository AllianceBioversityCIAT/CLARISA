import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AccessRole, PermissionGroup } from '../../../../../shared/services/access-admin/access-admin-api.service';
import { RoleGrantsComponent } from './role-grants.component';

const catalog: PermissionGroup[] = [
  {
    module: 'Control lists',
    items: [
      { id: 10, name: '/api/control-lists/admin/schema', label: 'Design control lists', description: 'Create control lists and publish them.' },
      { id: 11, name: '/api/control-lists/admin/data', label: 'Edit control list records', description: null }
    ]
  }
];

const role = (permissionIds: number[], level: AccessRole['level'] = 'module'): AccessRole => ({
  id: 7,
  acronym: 'CL_DESIGNER',
  description: 'Control Lists Designer',
  level,
  isSystem: false,
  memberCount: 0,
  permissionIds
});

describe('RoleGrantsComponent — what a role lets the person do', () => {
  let fixture: ComponentFixture<RoleGrantsComponent>;
  const text = (): string => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ declarations: [RoleGrantsComponent] }).compileComponents();
    fixture = TestBed.createComponent(RoleGrantsComponent);
  });

  const render = (value: AccessRole | null): void => {
    // One render per test: the first change detection paints an OnPush view.
    fixture.componentInstance.role = value;
    fixture.componentInstance.catalog = catalog;
    fixture.detectChanges();
  };

  it('shows nothing until a role is picked', () => {
    render(null);
    expect(fixture.nativeElement.querySelector('.acc-grants')).toBeNull();
  });

  it('lists each permission of the role with its label and description', () => {
    render(role([10, 11]));
    const items = fixture.nativeElement.querySelectorAll('.acc-grants__list li');
    expect(items.length).toBe(2);
    expect(text()).toContain('What CL_DESIGNER lets the person do');
    expect(items[0].textContent).toContain('Design control lists');
    expect(items[0].textContent).toContain('Create control lists and publish them.');
    expect(items[1].textContent).toContain('Edit control list records');
    expect(items[1].querySelector('.acc-grants__desc')).toBeNull();
  });

  it('a super role says it opens everything instead of listing every permission', () => {
    render(role([10, 11], 'super'));
    expect(fixture.nativeElement.querySelector('.acc-grants__list')).toBeNull();
    expect(text()).toContain('Everything in the panel, roles and users included.');
  });

  it('a role without permissions says it opens nothing', () => {
    render(role([]));
    expect(text()).toContain('This role opens nothing yet');
  });

  it('a role whose permissions could not be named does not claim it opens nothing', () => {
    fixture.componentInstance.role = role([10, 11]);
    fixture.componentInstance.catalog = [];
    fixture.detectChanges();
    expect(text()).toContain('could not be loaded');
    expect(text()).not.toContain('opens nothing');
  });
});
