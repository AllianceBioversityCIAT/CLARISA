import { DECORATORS } from '@nestjs/swagger/dist/constants';
import { AddValidityToInstitutionsDocsMetadata1794300000000 } from '../../../migrations/1794300000000-AddValidityToInstitutionsDocsMetadata';
import { InstitutionController } from './institution.controller';
import { INSTITUTION_VALIDITY_CONTRACT } from './institution-validity-contract';

const KEYS = [
  'startDate',
  'endDate',
  'validityStatus',
  'replacedBy',
  'replaces',
  'previousNames',
  'previousAcronyms',
];

const existing = (): any => ({
  type: 'response',
  properties: {
    code: { order: 0, show_in_table: true },
    name: { order: 1, show_in_table: true },
    acronym: { order: 2, show_in_table: true },
    websiteLink: { order: 3, show_in_table: true },
    added: { order: 4, show_in_table: false },
    institutionType: { order: 5, show_in_table: true },
    countryOfficeDTO: { order: 6, show_in_table: true },
  },
});

/** Minimal stand-in for the row + JSON_SET pair, enough to see the result. */
function fakeRunner(rows: { id: number; response_json: any }[]) {
  const calls: { sql: string; params: any[] }[] = [];
  return {
    calls,
    query: jest.fn(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return rows;
      if (sql.includes('JSON_SET')) {
        const [path, value, id] = params;
        const row = rows.find((r) => r.id === id)!;
        row.response_json.properties[path.replace('$.properties.', '')] =
          JSON.parse(value);
      }
      return { affectedRows: 1 };
    }),
  };
}

describe('institutions docs metadata migration (CLR-39 S6.1)', () => {
  const migration = new AddValidityToInstitutionsDocsMetadata1794300000000();

  it('adds the 7 keys after the highest existing order, with no collision', async () => {
    const rows = [{ id: 7, response_json: existing() }];
    await migration.up(fakeRunner(rows) as any);
    const props = rows[0].response_json.properties;
    const orders = Object.values<any>(props).map((p) => p.order);
    expect(new Set(orders).size).toBe(orders.length);
    expect(KEYS.map((k) => props[k].order)).toEqual([7, 8, 9, 10, 11, 12, 13]);
    expect(props.name.order).toBe(1);
  });

  it('hides the dates from the table', async () => {
    const rows = [{ id: 7, response_json: existing() }];
    await migration.up(fakeRunner(rows) as any);
    const props = rows[0].response_json.properties;
    expect(props.startDate.show_in_table).toBe(false);
    expect(props.endDate.show_in_table).toBe(false);
  });

  it('is idempotent and never overwrites an existing key', async () => {
    const rows = [{ id: 7, response_json: existing() }];
    const runner = fakeRunner(rows);
    await migration.up(runner as any);
    const before = JSON.stringify(rows[0].response_json);
    await migration.up(runner as any);
    expect(JSON.stringify(rows[0].response_json)).toBe(before);
  });

  it('fails loudly when the endpoint row is missing', async () => {
    await expect(migration.up(fakeRunner([]) as any)).rejects.toThrow(
      /api\/institutions/,
    );
  });

  it('fails loudly when the row has no properties', async () => {
    const rows = [{ id: 7, response_json: { type: 'response' } }];
    await expect(migration.up(fakeRunner(rows) as any)).rejects.toThrow(
      /no `response_json.properties`/,
    );
  });

  it('down() removes only the 7 keys', async () => {
    const runner = fakeRunner([]);
    await migration.down(runner as any);
    const { sql } = runner.calls[0];
    for (const k of KEYS) expect(sql).toContain(`$.properties.${k}`);
    expect(sql).toContain('JSON_REMOVE');
  });
});

describe('institution validity contract text (CLR-39 S6.5)', () => {
  const proto = InstitutionController.prototype;
  const ops = [proto.findAll, proto.findOne].map((fn) =>
    Reflect.getMetadata(DECORATORS.API_OPERATION, fn),
  );

  it.each([0, 1])('is published on both read endpoints (%i)', (i) => {
    expect(ops[i].description).toContain(INSTITUTION_VALIDITY_CONTRACT);
  });

  it('states the mandatory points', () => {
    const t = INSTITUTION_VALIDITY_CONTRACT;
    for (const needle of [
      'endDate empty',
      'is_active and endDate are independent',
      'never 404 or 410',
      'never null',
      'code is the only key to join on',
      'no far-future placeholder',
      'dcterms:valid',
      'dcterms:isReplacedBy',
      'dcterms:replaces',
      'skos:historyNote',
      'owl:deprecated',
      'Countries are out of scope',
      'ROR',
    ]) {
      expect(t).toContain(needle);
    }
  });

  it('is plain text: the api-reference page escapes descriptions', () => {
    expect(INSTITUTION_VALIDITY_CONTRACT).not.toMatch(/[<>*`]/);
  });
});
