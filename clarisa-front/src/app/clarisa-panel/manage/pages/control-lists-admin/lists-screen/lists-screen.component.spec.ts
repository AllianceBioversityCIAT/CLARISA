import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ControlListsApiService } from '../services/control-lists-api.service';
import { codeParts, ListsScreenComponent } from './lists-screen.component';

const row = (id: number, over: object = {}) => ({
  id,
  code: `l${id}`,
  name: `List ${id}`,
  owner_role_id: 1,
  status: 'draft',
  updated_at: '2026-11-18',
  ...over
});
const detail = (id: number, fields: object[], rows = 0) => ({ ...row(id), fields, rows, pending_changes: 0 });

describe('ListsScreenComponent', () => {
  const api = { lists: jest.fn(), owners: jest.fn(), list: jest.fn(), publicUrl: jest.fn() };
  const router = { navigate: jest.fn() };

  function create(): ListsScreenComponent {
    TestBed.configureTestingModule({
      declarations: [ListsScreenComponent],
      providers: [
        { provide: ControlListsApiService, useValue: api },
        { provide: Router, useValue: router }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).overrideComponent(ListsScreenComponent, { set: { template: '<div></div>' } });
    const component = TestBed.createComponent(ListsScreenComponent).componentInstance;
    component.ngOnInit();
    return component;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    api.owners.mockReturnValue(of([{ id: 1, acronym: 'CL_DESIGNER', description: '' }]));
  });

  it('shows the table first and fills the counts afterwards; a failed detail is null, not a broken table', () => {
    api.lists.mockReturnValue(of([row(1), row(2)]));
    api.list.mockImplementation((id: number) =>
      id === 1 ? of(detail(1, [{ type: 'text' }, { type: 'relation' }], 3)) : throwError(() => ({ status: 500 }))
    );
    const c = create();
    expect(c.state).toBe('ready');
    expect(c.rows[0].counts).toEqual({ fields: 2, records: 3, relations: 1 });
    expect(c.rows[1].counts).toBeNull();
    expect(c.owner(c.rows[0])).toBe('CL_DESIGNER');
  });

  it('keeps a zero count (records 0) instead of treating it as missing', () => {
    api.lists.mockReturnValue(of([row(1)]));
    api.list.mockReturnValue(of(detail(1, [], 0)));
    const c = create();
    expect(c.rows[0].counts).toEqual({ fields: 0, records: 0, relations: 0 });
  });

  it('says the module is off on 404, and the roles do not include it on 403', () => {
    api.lists.mockReturnValue(throwError(() => ({ status: 404, error: { message: 'Not Found' } })));
    expect(create().state).toBe('off');
    TestBed.resetTestingModule();
    api.lists.mockReturnValue(throwError(() => ({ status: 403, error: { message: 'Forbidden' } })));
    expect(create().state).toBe('forbidden');
  });

  it('shows an error with the generic line on a 5xx, and retries', () => {
    api.lists.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    const c = create();
    expect(c.state).toBe('error');
    expect(c.errorMessage).toContain('Could not complete the request');
    api.lists.mockReturnValue(of([]));
    c.load();
    expect(c.state).toBe('ready');
    expect(c.rows).toEqual([]);
  });

  it('survives owners failing, falling back to the role number', () => {
    api.owners.mockReturnValue(throwError(() => ({ status: 500 })));
    api.lists.mockReturnValue(of([row(1)]));
    api.list.mockReturnValue(of(detail(1, [])));
    const c = create();
    expect(c.owner(c.rows[0])).toBe('Role #1');
  });

  it('remembers that the roles failed, reads them again on «New list» and on Retry, and clears the failure when they load', () => {
    api.owners.mockReturnValue(throwError(() => ({ status: 500 })));
    api.lists.mockReturnValue(of([]));
    const c = create();
    expect(c.ownersFailed).toBe(true);

    const answer = new Subject<unknown>();
    api.owners.mockReturnValue(answer);
    c.openNew();
    expect(c.newVisible).toBe(true);
    expect(c.ownersLoading).toBe(true);
    c.retryOwners();
    expect(api.owners).toHaveBeenCalledTimes(2);
    answer.error({ status: 500 });
    expect(c.ownersLoading).toBe(false);
    expect(c.ownersFailed).toBe(true);

    api.owners.mockReturnValue(of([{ id: 1, acronym: 'CL', description: '' }]));
    c.retryOwners();
    expect(c.ownersFailed).toBe(false);
    expect(c.ownersLoading).toBe(false);
    expect(c.owners.length).toBe(1);
  });

  describe('finding a list', () => {
    const many = () => [
      row(1, { name: 'Crops', code: 'crops', status: 'published', description: 'Varieties released by the breeding programmes' }),
      row(2, { name: 'Funding sources', code: 'funding_sources', status: 'published' }),
      row(3, { name: 'Partner projects', code: 'partner_projects', owner_role_id: 2 })
    ];

    beforeEach(() => {
      api.owners.mockReturnValue(
        of([
          { id: 1, acronym: 'SA', description: 'SuperAdmin' },
          { id: 2, acronym: 'MELIAF_DATA_ADMINS', description: 'MELIAF Data Admins' }
        ])
      );
      api.lists.mockReturnValue(of(many()));
      api.list.mockImplementation((id: number) => of(detail(id, [], id)));
    });

    it('shows every list first, with how many are published and how many are drafts', () => {
      const c = create();
      expect(c.rows.map(r => r.id)).toEqual([1, 2, 3]);
      expect(c.counts).toEqual({ all: 3, published: 2, draft: 1 });
      expect(c.filtering).toBe(false);
    });

    it('searches the name, the code, the description and the owner, without minding the case', () => {
      const c = create();
      const find = (text: string): number[] => {
        c.search = text;
        c.recompute();
        return c.rows.map(r => r.id);
      };
      expect(find('  FUNDING ')).toEqual([2]);
      expect(find('partner_pro')).toEqual([3]);
      expect(find('breeding')).toEqual([1]);
      expect(find('meliaf data')).toEqual([3]);
      expect(find('nothing like this')).toEqual([]);
      expect(c.filtering).toBe(true);
    });

    it('filters by status together with the search, and «Clear filters» brings every list back', () => {
      const c = create();
      c.setFilter('draft');
      expect(c.rows.map(r => r.id)).toEqual([3]);
      c.setFilter('published');
      c.search = 'crop';
      c.recompute();
      expect(c.rows.map(r => r.id)).toEqual([1]);
      c.clearFilters();
      expect(c.rows.map(r => r.id)).toEqual([1, 2, 3]);
      expect(c.search).toBe('');
      expect(c.filter).toBe('all');
    });

    it('goes back to the first page on a new search or filter, so the matches are on screen', () => {
      const c = create();
      c.first = 20;
      c.search = 'crop';
      c.recompute();
      expect(c.first).toBe(0);
      c.first = 10;
      c.setFilter('draft');
      expect(c.first).toBe(0);
    });

    it('keeps filling the counts of a list the filter hides', () => {
      const c = create();
      c.setFilter('draft');
      expect(c.all.map(r => r.counts?.records)).toEqual([1, 2, 3]);
    });

    it('names the owner role in words and keeps its acronym for the title', () => {
      const c = create();
      expect(c.owner(c.all[0])).toBe('SuperAdmin');
      expect(c.ownerAcronym(c.all[0])).toBe('SA');
      expect(c.owner(c.all[2])).toBe('MELIAF Data Admins');
      expect(c.ownerAcronym(row(9, { owner_role_id: 77 }) as never)).toBeNull();
    });

    it('cuts a code after each underscore, where it may wrap', () => {
      expect(codeParts('abc_projects_type')).toEqual(['abc_', 'projects_', 'type']);
      expect(codeParts('crops')).toEqual(['crops']);
      expect(codeParts('a__b_')).toEqual(['a__', 'b_']);
      expect(codeParts('abc_projects_type').join('')).toBe('abc_projects_type');
      expect(create().all[1].codeParts).toEqual(['funding_', 'sources']);
    });
  });

  it('opens the workspace of a row and of a new list', () => {
    api.lists.mockReturnValue(of([row(4)]));
    api.list.mockReturnValue(of(detail(4, [])));
    const c = create();
    c.open(c.rows[0]);
    expect(router.navigate).toHaveBeenCalledWith(['/clarisa-panel/manage/control-lists', 4]);
    c.onCreated(row(9) as never);
    expect(router.navigate).toHaveBeenCalledWith(['/clarisa-panel/manage/control-lists', 9]);
  });
});
