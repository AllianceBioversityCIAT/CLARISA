import { Component, ContentChildren, EventEmitter, Input, NO_ERRORS_SCHEMA, Output, QueryList, SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { PrimeTemplate, SharedModule } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { RecordsTabComponent } from './records-tab.component';

/** PrimeNG's table as far as paging goes: it draws the toolbar and follows `first` both ways. */
@Component({ selector: 'p-table', template: `<ng-container *ngTemplateOutlet="named('caption')"></ng-container>` })
class PagedTableStub {
  @Input() value: unknown[] = [];
  @Input() first = 0;
  @Output() firstChange = new EventEmitter<number>();
  @ContentChildren(PrimeTemplate) templates!: QueryList<PrimeTemplate>;
  named(name: string) {
    return this.templates?.find(t => t.getType() === name)?.template ?? null;
  }
}

const f = (code: string, type: string, over: object = {}) => ({
  id: code.length,
  code,
  label: code,
  type,
  position: 1,
  status: 'published',
  is_required: 0,
  ...over
});

describe('RecordsTabComponent', () => {
  const api = { records: jest.fn() };

  function create(detail: object): RecordsTabComponent {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      declarations: [RecordsTabComponent],
      providers: [{ provide: ControlListsApiService, useValue: api }],
      schemas: [NO_ERRORS_SCHEMA]
    }).overrideComponent(RecordsTabComponent, { set: { template: '<div></div>' } });
    const c = TestBed.createComponent(RecordsTabComponent).componentInstance;
    c.detail = detail as never;
    c.ngOnChanges({ detail: new SimpleChange(undefined, detail, true) });
    return c;
  }

  const published = (fields: object[]) => ({ code: 'varieties', status: 'published', fields });

  beforeEach(() => jest.clearAllMocks());

  describe('the page on screen after a search or a filter', () => {
    const thirty = () =>
      of(Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: i === 1 ? 'Common bean' : `Variety ${i + 1}`, is_active: i !== 0 })));

    it('goes back to the first page when the search changes (on page 3, a search with one match left an empty table)', () => {
      api.records.mockReturnValue(thirty());
      const c = create(published([f('name', 'text')]));
      c.first = 20;
      c.search = 'bean';
      c.onSearch();
      expect(c.rows.map(r => r.id)).toEqual([2]);
      expect(c.first).toBe(0);
    });

    it('goes back to the first page when the status filter changes', () => {
      api.records.mockReturnValue(thirty());
      const c = create(published([f('name', 'text')]));
      c.first = 20;
      c.setFilter('inactive');
      expect(c.rows.map(r => r.id)).toEqual([1]);
      expect(c.first).toBe(0);
    });

    it('keeps the page when the records are read again and that page still exists, and leaves it when it does not', () => {
      api.records.mockReturnValue(thirty());
      const c = create(published([f('name', 'text')]));
      c.first = 20;
      c.onWritten();
      expect(c.first).toBe(20);
      api.records.mockReturnValue(of([{ id: 1, name: 'Maize', is_active: true }]));
      c.onWritten();
      expect(c.first).toBe(0);
    });

    it('on the real template: the table reports its page, and typing a search sends it back to the first one', async () => {
      api.records.mockReturnValue(thirty());
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        declarations: [RecordsTabComponent, PagedTableStub],
        imports: [FormsModule, SharedModule],
        providers: [{ provide: ControlListsApiService, useValue: api }],
        schemas: [NO_ERRORS_SCHEMA]
      }).compileComponents();
      const fixture = TestBed.createComponent(RecordsTabComponent);
      const detail = published([f('name', 'text')]);
      fixture.componentInstance.detail = detail as never;
      fixture.componentInstance.ngOnChanges({ detail: new SimpleChange(undefined, detail, true) });
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const table = fixture.debugElement.query(By.directive(PagedTableStub)).componentInstance as PagedTableStub;
      table.firstChange.emit(20);
      fixture.detectChanges();
      expect(fixture.componentInstance.first).toBe(20);
      expect(table.first).toBe(20);

      const input = fixture.nativeElement.querySelector('input[aria-label="Search records"]') as HTMLInputElement;
      input.value = 'bean';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.componentInstance.rows.map(r => r.id)).toEqual([2]);
      expect(table.first).toBe(0);
    });
  });

  it('does not read anything for a draft list', () => {
    const c = create({ code: 'varieties', status: 'draft', fields: [f('name', 'text', { status: 'draft' })] });
    expect(api.records).not.toHaveBeenCalled();
    expect(c.published).toBe(false);
    expect(c.loaded).toBe(true);
  });

  it('shows active records by default, filters, and searches the visible values', () => {
    api.records.mockReturnValue(
      of([
        { id: 1, name: 'Maize', is_active: true },
        { id: 2, name: 'Rice', is_active: false },
        { id: 3, name: 'Beans', is_active: true }
      ])
    );
    const c = create(published([f('name', 'text')]));
    expect(c.rows.map(r => r.id)).toEqual([1, 3]);
    expect(c.counts).toEqual({ active: 2, inactive: 1, all: 3 });
    c.setFilter('inactive');
    expect(c.rows.map(r => r.id)).toEqual([2]);
    c.setFilter('all');
    c.search = 'bea';
    c.recompute();
    expect(c.rows.map(r => r.id)).toEqual([3]);
  });

  it('shows the label of a related record, #id when it cannot be resolved, and Yes / No / — for booleans', () => {
    api.records.mockImplementation((code: string) =>
      code === 'crops'
        ? of([{ id: 5, name: 'Maize', is_active: true }])
        : of([{ id: 1, crop: 5, other: 9, staple: false, size: 0, note: null, is_active: true }])
    );
    const fields = [
      f('crop', 'relation', { relation_code: 'crops' }),
      f('other', 'relation', { relation_code: 'crops' }),
      f('staple', 'boolean'),
      f('size', 'integer'),
      f('note', 'text')
    ];
    const c = create(published(fields));
    const row = c.rows[0];
    expect(c.display(c.fields[0], row)).toBe('Maize');
    expect(c.display(c.fields[1], row)).toBe('#9');
    expect(c.display(c.fields[2], row)).toBe('No');
    expect(c.display(c.fields[3], row)).toBe('0');
    expect(c.display(c.fields[4], row)).toBe('—');
  });

  it('keeps going when a related list cannot be read (null), and shows #id', () => {
    api.records.mockImplementation((code: string) =>
      code === 'crops' ? throwError(() => ({ status: 500 })) : of([{ id: 1, crop: 5, is_active: true }])
    );
    const c = create(published([f('crop', 'relation', { relation_code: 'crops' })]));
    expect(c.related['crops']).toBeNull();
    expect(c.display(c.fields[0], c.rows[0])).toBe('#5');
    expect(c.error).toBeNull();
  });

  it('shows the back message when the records cannot be read, and recovers on retry', () => {
    api.records.mockReturnValueOnce(throwError(() => ({ status: 403, error: { message: 'Not your list.' } })));
    const c = create(published([f('name', 'text')]));
    expect(c.error).toBe('Not your list.');
    api.records.mockReturnValue(of([]));
    c.load();
    expect(c.error).toBeNull();
    expect(c.records).toEqual([]);
  });

  it('reads again only when the table itself changed', () => {
    api.records.mockReturnValue(of([]));
    const c = create(published([f('name', 'text')]));
    expect(api.records).toHaveBeenCalledTimes(1);
    const same = published([f('name', 'text')]);
    c.detail = same as never;
    c.ngOnChanges({ detail: new SimpleChange(c.detail, same, false) });
    expect(api.records).toHaveBeenCalledTimes(1);
    const withField = published([f('name', 'text'), f('size', 'integer')]);
    const before = c.detail;
    c.detail = withField as never;
    c.ngOnChanges({ detail: new SimpleChange(before, withField, false) });
    expect(api.records).toHaveBeenCalledTimes(2);
  });

  it('tells the workspace why it should read the list again: a saved write or an unknown outcome', () => {
    api.records.mockReturnValue(of([]));
    const c = create(published([f('name', 'text')]));
    const reasons: string[] = [];
    c.changed.subscribe(r => reasons.push(r));
    c.onWritten();
    c.onWritten('unsettled');
    expect(reasons).toEqual(['saved', 'unsettled']);
  });
});
