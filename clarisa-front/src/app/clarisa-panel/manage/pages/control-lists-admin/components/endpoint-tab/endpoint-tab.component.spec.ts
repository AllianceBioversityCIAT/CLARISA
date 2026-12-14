import { NO_ERRORS_SCHEMA, SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError, TimeoutError } from 'rxjs';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { EndpointTabComponent } from './endpoint-tab.component';

const f = (code: string, type: string, over: object = {}) => ({
  code,
  label: code,
  type,
  type_label: type,
  position: 1,
  status: 'published',
  is_required: 0,
  is_unique: 0,
  is_indexed: 0,
  ...over
});

describe('EndpointTabComponent', () => {
  const api = { publicUrl: (code: string) => `https://api/api/control-lists/${code}`, publicRead: jest.fn() };

  function create(detail: object): EndpointTabComponent {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      declarations: [EndpointTabComponent],
      providers: [{ provide: ControlListsApiService, useValue: api }],
      schemas: [NO_ERRORS_SCHEMA]
    }).overrideComponent(EndpointTabComponent, { set: { template: '<div></div>' } });
    const c = TestBed.createComponent(EndpointTabComponent).componentInstance;
    c.detail = detail as never;
    c.ngOnChanges({ detail: new SimpleChange(undefined, detail, true) });
    return c;
  }

  beforeEach(() => jest.clearAllMocks());

  it('does not call the public address for a draft', () => {
    const c = create({ code: 'crops', status: 'draft', fields: [] });
    expect(api.publicRead).not.toHaveBeenCalled();
    expect(c.address).toBe('https://api/api/control-lists/crops');
  });

  it('lists a variant per filterable field and per relation, and the implicit fields', () => {
    api.publicRead.mockReturnValue(of({ status: 200, body: [] }));
    const c = create({
      code: 'varieties',
      status: 'published',
      fields: [f('name', 'text'), f('category', 'text', { is_indexed: 1 }), f('crop', 'relation', { relation_code: 'crops', relation_name: 'Crops' })]
    });
    const urls = c.variants.map(v => v.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        'https://api/api/control-lists/varieties/get/{id}',
        'https://api/api/control-lists/varieties?show=all',
        'https://api/api/control-lists/varieties?category=<value>',
        'https://api/api/control-lists/varieties?crop=<value>',
        'https://api/api/control-lists/varieties?expand=crop'
      ])
    );
    expect(urls.some(u => u.includes('?name='))).toBe(false);
    expect(c.rows.map(r => r.code)).toEqual(['id', 'name', 'category', 'crop', 'is_active']);
    expect(c.rows.find(r => r.code === 'crop')?.note).toContain('?expand=crop');
  });

  it('shows the first 3 records and says how many there are', () => {
    api.publicRead.mockReturnValue(of({ status: 200, body: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] }));
    const c = create({ code: 'crops', status: 'published', fields: [] });
    expect(c.exampleStatus).toBe(200);
    expect(JSON.parse(c.exampleJson as string)).toHaveLength(3);
    expect(c.exampleNote).toBe('Showing the first 3 of 4 records.');
  });

  it('handles an empty list and an error status', () => {
    api.publicRead.mockReturnValueOnce(of({ status: 200, body: [] }));
    const c = create({ code: 'crops', status: 'published', fields: [] });
    expect(c.exampleJson).toBe('[]');
    expect(c.exampleNote).toBe('The list has no active records yet.');

    api.publicRead.mockReturnValueOnce(throwError(() => ({ status: 404 })));
    c.refresh();
    expect(c.exampleError).toBe('The public address answered 404.');
    api.publicRead.mockReturnValueOnce(throwError(() => ({ status: 0 })));
    c.refresh();
    expect(c.exampleError).toBe('The public address could not be reached.');
  });

  it('names a field type as the rest of the screens do: «Options», never «Relation to another list»', () => {
    api.publicRead.mockReturnValue(of({ status: 200, body: [] }));
    const c = create({
      code: 'varieties',
      status: 'published',
      fields: [
        f('name', 'text', { type_label: 'Short text' }),
        f('crop', 'relation', { type_label: 'Relation to another list', relation_code: 'crops', relation_name: 'Crops' }),
        f('odd', 'geometry', { type_label: 'Geometry' })
      ]
    });
    expect(c.rows.map(r => [r.code, r.type])).toEqual([
      ['id', 'Number'],
      ['name', 'Short text'],
      ['crop', 'Options'],
      ['odd', 'Geometry'],
      ['is_active', 'Yes / No']
    ]);
  });

  it('calls the expand variant «Include the full record of …»', () => {
    api.publicRead.mockReturnValue(of({ status: 200, body: [] }));
    const c = create({
      code: 'varieties',
      status: 'published',
      fields: [
        f('crop', 'relation', { relation_code: 'crops', relation_name: 'Crops' }),
        f('kind', 'relation', { relation_code: 'kinds', relation_name: null })
      ]
    });
    const titles = c.variants.filter(v => v.key.startsWith('e-')).map(v => v.title);
    expect(titles).toEqual(['Include the full record of Crops', 'Include the full record of kind']);
    expect(titles.join()).not.toContain('Nest');
  });

  describe('trying a variant right there', () => {
    const fields = [
      f('name', 'text'),
      f('category', 'text', { is_indexed: 1 }),
      f('crop', 'relation', { relation_code: 'crops', relation_name: 'Crops' })
    ];
    const sample = [
      { id: 7, name: 'Maize', category: 'Cereal crop', crop: 3, is_active: true },
      { id: 8, name: 'Rice', category: 'Cereal', crop: 3, is_active: true }
    ];
    const variant = (c: EndpointTabComponent, key: string) => c.variants.find(v => v.key === key)!;

    function open(): EndpointTabComponent {
      api.publicRead.mockReturnValue(of({ status: 200, body: sample }));
      const c = create({ code: 'varieties', status: 'published', fields });
      api.publicRead.mockClear();
      return c;
    }

    it('runs a variant without a value at once and shows what it answered', () => {
      const c = open();
      api.publicRead.mockReturnValueOnce(of({ status: 200, body: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] }));
      c.openTry(variant(c, 'all'));
      expect(api.publicRead).toHaveBeenCalledWith('varieties', '?show=all');
      expect(c.tryKey).toBe('all');
      expect(c.tryStatus).toBe(200);
      expect(JSON.parse(c.tryJson as string)).toHaveLength(3);
      expect(c.tryNote).toBe('Showing the first 3 of 4 records.');
    });

    it("a variant that needs a value opens with the first record's and waits for Run", () => {
      const c = open();
      c.openTry(variant(c, 'one'));
      expect(c.tryInput).toBe('7');
      expect(api.publicRead).not.toHaveBeenCalled();
      c.openTry(variant(c, 'f-category'));
      expect(c.tryInput).toBe('Cereal crop');
      c.openTry(variant(c, 'f-crop'));
      expect(c.tryInput).toBe('3');
    });

    it('runs with the value written, encoded, and shows one record as it comes', () => {
      const c = open();
      c.openTry(variant(c, 'one'));
      api.publicRead.mockReturnValueOnce(of({ status: 200, body: { id: 7, name: 'Maize' } }));
      c.runTry(variant(c, 'one'));
      expect(api.publicRead).toHaveBeenLastCalledWith('varieties', '/get/7');
      expect(JSON.parse(c.tryJson as string)).toEqual({ id: 7, name: 'Maize' });

      c.openTry(variant(c, 'f-category'));
      c.tryInput = ' Root & tuber ';
      api.publicRead.mockReturnValueOnce(of({ status: 200, body: [] }));
      c.runTry(variant(c, 'f-category'));
      expect(api.publicRead).toHaveBeenLastCalledWith('varieties', '?category=Root%20%26%20tuber');
      expect(c.tryNote).toBe('No active record matches.');
    });

    it('fills the value when the first record arrives after Try was opened, without overwriting what was written', () => {
      const late = new Subject<{ status: number; body: unknown }>();
      api.publicRead.mockReturnValue(late.asObservable());
      const c = create({ code: 'varieties', status: 'published', fields });
      c.openTry(variant(c, 'one'));
      expect(c.tryInput).toBe('');
      late.next({ status: 200, body: sample });
      expect(c.tryInput).toBe('7');

      const later = new Subject<{ status: number; body: unknown }>();
      api.publicRead.mockReturnValue(later.asObservable());
      c.refresh();
      c.openTry(variant(c, 'f-category'));
      c.tryInput = 'Root';
      later.next({ status: 200, body: sample });
      expect(c.tryInput).toBe('Root');
    });

    it('asks for a value instead of calling with an empty one', () => {
      const c = open();
      c.openTry(variant(c, 'one'));
      c.tryInput = '   ';
      c.runTry(variant(c, 'one'));
      expect(api.publicRead).not.toHaveBeenCalled();
      expect(c.tryError).toBe('Write the id to try.');
    });

    it('shows the status and the message of an error answer', () => {
      const c = open();
      c.openTry(variant(c, 'one'));
      c.tryInput = '999';
      api.publicRead.mockReturnValueOnce(throwError(() => ({ status: 404, error: { message: 'Record 999 not found.', statusCode: 404 } })));
      c.runTry(variant(c, 'one'));
      expect(c.tryError).toBe('The address answered 404.');
      expect(JSON.parse(c.tryJson as string)).toEqual({ message: 'Record 999 not found.', statusCode: 404 });
      api.publicRead.mockReturnValueOnce(throwError(() => ({ status: 0 })));
      c.runTry(variant(c, 'one'));
      expect(c.tryError).toBe('The public address could not be reached.');
      expect(c.tryJson).toBeNull();
    });

    it('opening another variant drops the previous answer, even one still on its way', () => {
      const c = open();
      const late = new Subject<{ status: number; body: unknown }>();
      api.publicRead.mockReturnValueOnce(late);
      c.openTry(variant(c, 'all'));
      expect(c.tryLoading).toBe(true);
      c.openTry(variant(c, 'one'));
      late.next({ status: 200, body: [{ id: 1 }] });
      expect(c.tryKey).toBe('one');
      expect(c.tryJson).toBeNull();
      expect(c.tryLoading).toBe(false);
      c.closeTry();
      expect(c.tryKey).toBeNull();
    });

    it('a list without records opens the id empty, never «undefined»', () => {
      api.publicRead.mockReturnValue(of({ status: 200, body: [] }));
      const c = create({ code: 'varieties', status: 'published', fields });
      c.openTry(variant(c, 'one'));
      expect(c.tryInput).toBe('');
    });
  });

  it('says the public address is slow when the call timed out', () => {
    api.publicRead.mockReturnValue(of({ status: 200, body: [] }));
    const c = create({ code: 'crops', status: 'published', fields: [] });
    api.publicRead.mockReturnValueOnce(throwError(() => new TimeoutError()));
    c.refresh();
    expect(c.exampleError).toBe('The public address is taking too long to answer.');
  });
});
