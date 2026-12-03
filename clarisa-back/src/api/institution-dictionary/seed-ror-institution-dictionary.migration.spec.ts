import { QueryRunner } from 'typeorm';
import { SeedRorInstitutionDictionary1794400000000 as Migration } from '../../../migrations/1794400000000-SeedRorInstitutionDictionary';

/** Records the SQL the migration sends. */
const runner = () => {
  const calls: Array<[string, unknown[]]> = [];
  const qr = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push([sql.replace(/\s+/g, ' ').trim(), params]);
      return [];
    }),
  } as unknown as QueryRunner;
  return { qr, calls };
};

describe('SeedRorInstitutionDictionary1794400000000', () => {
  const migration = new Migration();

  it('maps 17 institutions with full ROR URIs, one row each', () => {
    const rows = Migration.MAPPINGS;
    expect(rows).toHaveLength(17);
    expect(new Set(rows.map((r) => r.institutionId)).size).toBe(17);
    rows.forEach((r) =>
      expect(r.uri).toMatch(/^https:\/\/ror\.org\/0[0-9a-hjkmnp-z]{8}$/),
    );
  });

  it('keeps the shared and excluded cases the ticket fixes', () => {
    const uri = (id: number) =>
      Migration.MAPPINGS.find((r) => r.institutionId === id)?.uri;
    expect(uri(221)).toBe('https://ror.org/04c4bm785');
    expect(uri(11605)).toBe(uri(221));
    expect(uri(49)).toBe('https://ror.org/04xsxqp89');
    expect(uri(4086)).toBe(uri(49));
    expect(uri(8714)).toBeUndefined();
  });

  it('seeds the source as ROR/ROR behind NOT EXISTS, before the rows', async () => {
    const { qr, calls } = runner();
    await migration.up(qr);
    const [sql, params] = calls[0];
    expect(sql).toMatch(/^INSERT INTO sources/);
    expect(sql).toMatch(/NOT EXISTS/);
    expect(params.slice(0, 2)).toEqual(['ROR', 'ROR']);
    expect(params[2]).toBe(3043);
  });

  it('inserts 17 guarded dictionary rows and never updates or deletes', async () => {
    const { qr, calls } = runner();
    await migration.up(qr);
    const rows = calls.filter(([s]) =>
      /^INSERT INTO institution_dictionary/.test(s),
    );
    expect(rows).toHaveLength(17);
    rows.forEach(([s, p]) => {
      expect(s).toMatch(/NOT EXISTS/);
      expect(p[0]).toMatch(/^https:\/\/ror\.org\//);
      expect(p[2]).toBe(3043);
    });
    expect(
      calls.some(([s]) => /^(UPDATE|DELETE|ALTER|CREATE|DROP)/i.test(s)),
    ).toBe(false);
  });

  it('is idempotent: a second run sends the same guarded statements', async () => {
    const first = runner();
    const second = runner();
    await migration.up(first.qr);
    await migration.up(second.qr);
    expect(second.calls).toEqual(first.calls);
    first.calls.forEach(([s]) => expect(s).toMatch(/NOT EXISTS/));
  });

  it('down deletes dictionary rows first (FK), then the source', async () => {
    const { qr, calls } = runner();
    await migration.down(qr);
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toMatch(/^DELETE d FROM institution_dictionary/);
    expect(calls[1][0]).toMatch(/^DELETE FROM sources/);
    expect(calls[0][1]).toEqual(['ROR']);
    expect(calls[1][1]).toEqual(['ROR']);
  });
});
