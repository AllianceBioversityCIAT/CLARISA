import { GlossaryGroupFields1796688000000 as Migration } from '../../../migrations/1796688000000-GlossaryGroupFields';

/**
 * A tiny stand-in for MySQL: knows which tables and columns exist and how
 * many rows each backup holds, and records every statement.
 */
function fakeRunner(state: {
  tables: Set<string>;
  columns: Set<string>;
  backupRows?: Record<string, number>;
}) {
  const calls: string[] = [];
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    calls.push(s);
    if (s.includes('INFORMATION_SCHEMA.TABLES'))
      return [{ found: state.tables.has(String(params[0])) ? 1 : 0 }];
    if (s.includes('INFORMATION_SCHEMA.COLUMNS'))
      return [
        { found: state.columns.has(`${params[0]}.${params[1]}`) ? 1 : 0 },
      ];
    let m = /^CREATE TABLE IF NOT EXISTS `(\w+)` LIKE/.exec(s);
    if (m) {
      state.tables.add(m[1]);
      return [];
    }
    m = /^SELECT COUNT\(\*\) AS n FROM `(\w+)`/.exec(s);
    if (m) return [{ n: state.backupRows?.[m[1]] ?? 0 }];
    m = /^INSERT INTO `(\w+_bak_20261210)` SELECT/.exec(s);
    if (m) {
      state.backupRows = { ...(state.backupRows ?? {}), [m[1]]: 5 };
      return [];
    }
    m = /^ALTER TABLE `(\w+)` ADD COLUMN `(\w+)`/.exec(s);
    if (m) {
      state.columns.add(`${m[1]}.${m[2]}`);
      return [];
    }
    m = /^ALTER TABLE `(\w+)` DROP COLUMN `(\w+)`/.exec(s);
    if (m) {
      state.columns.delete(`${m[1]}.${m[2]}`);
      return [];
    }
    if (s.startsWith('CREATE TABLE IF NOT EXISTS `gc_collection_fields`')) {
      state.tables.add('gc_collection_fields');
      return [];
    }
    if (s.startsWith('DROP TABLE IF EXISTS `gc_collection_fields`')) {
      state.tables.delete('gc_collection_fields');
      return [];
    }
    return [];
  });
  return { runner: { query } as never, calls, query };
}

const baseTables = () =>
  new Set([
    'gc_collections',
    'gc_collection_members',
    'gc_fields',
    'gc_concepts',
    'gc_schemes',
  ]);

describe('GlossaryGroupFields1796688000000', () => {
  it('copies the four tables before any change, with LIKE and INSERT', async () => {
    const { runner, calls } = fakeRunner({
      tables: baseTables(),
      columns: new Set(),
    });
    await new Migration().up(runner);
    const firstAlter = calls.findIndex((c) => c.startsWith('ALTER TABLE'));
    for (const t of Migration.BACKUP_TABLES) {
      const like = calls.indexOf(
        `CREATE TABLE IF NOT EXISTS \`${t}_bak_20261210\` LIKE \`${t}\``,
      );
      const insert = calls.indexOf(
        `INSERT INTO \`${t}_bak_20261210\` SELECT * FROM \`${t}\``,
      );
      expect(like).toBeGreaterThanOrEqual(0);
      expect(insert).toBeGreaterThan(like);
      expect(insert).toBeLessThan(firstAlter);
    }
    expect(calls.some((c) => / AS SELECT /i.test(c))).toBe(false);
  });

  it('adds both columns, the links table, the label and the portfolios link', async () => {
    const state = { tables: baseTables(), columns: new Set<string>() };
    const { runner, calls, query } = fakeRunner(state);
    await new Migration().up(runner);
    expect(state.columns.has('gc_collections.glossary_group')).toBe(true);
    expect(state.columns.has('gc_collections.parent_id')).toBe(true);
    expect(state.tables.has('gc_collection_fields')).toBe(true);
    const table = calls.find((c) =>
      c.startsWith('CREATE TABLE IF NOT EXISTS `gc_collection_fields`'),
    );
    expect(table).toContain('`required` tinyint NOT NULL DEFAULT 0');
    expect(table).toContain('UNIQUE KEY `UQ_gc_collection_fields`');
    const label = query.mock.calls.find(([sql]) =>
      /SET c.glossary_group = 1, c.label = \?/.test(sql),
    );
    expect(label?.[1]).toEqual([
      'prms-glossary',
      'meliaf-taxonomy',
      'glossary',
      'prms-glossary',
    ]);
    const link = query.mock.calls.find(([sql]) =>
      /INSERT INTO gc_collection_fields/.test(sql),
    );
    expect(link?.[0]).toMatch(/NOT EXISTS/);
    expect(link?.[1]).toEqual(['portfolios', 'meliaf-taxonomy', 'glossary']);
    // The collection code never changes: the running back reads it.
    const setClauses = calls
      .map((c) => /\bSET (.*?) WHERE\b/.exec(c)?.[1])
      .filter(Boolean);
    expect(setClauses.length).toBeGreaterThan(0);
    expect(setClauses.some((c) => /\bcode\b/.test(c as string))).toBe(false);
  });

  it('is idempotent: a second run adds no column and never refills a backup', async () => {
    const state = { tables: baseTables(), columns: new Set<string>() };
    await new Migration().up(fakeRunner(state).runner);
    const again = fakeRunner(state);
    await new Migration().up(again.runner);
    expect(again.calls.some((c) => c.startsWith('ALTER TABLE'))).toBe(false);
    expect(
      again.calls.some((c) => /^INSERT INTO `\w+_bak_20261210`/.test(c)),
    ).toBe(false);
  });

  it('does not fail on a database without the taxonomy tables', async () => {
    const { runner, calls } = fakeRunner({
      tables: new Set(),
      columns: new Set(),
    });
    await expect(new Migration().up(runner)).resolves.toBeUndefined();
    expect(calls.some((c) => c.startsWith('ALTER TABLE'))).toBe(false);
    expect(calls.some((c) => c.includes('LIKE'))).toBe(false);
  });

  it('down drops what it added, restores the label only if unchanged, keeps backups', async () => {
    const state = { tables: baseTables(), columns: new Set<string>() };
    await new Migration().up(fakeRunner(state).runner);
    const back = fakeRunner(state);
    await new Migration().down(back.runner);
    expect(state.tables.has('gc_collection_fields')).toBe(false);
    expect(state.columns.has('gc_collections.glossary_group')).toBe(false);
    expect(state.columns.has('gc_collections.parent_id')).toBe(false);
    const label = back.query.mock.calls.find(([sql]) =>
      /SET c.label = \?/.test(sql),
    );
    expect(label?.[0]).toMatch(/AND c.label = \?/);
    expect(label?.[1]).toEqual([
      'Glossary',
      'meliaf-taxonomy',
      'glossary',
      'prms-glossary',
    ]);
    expect(back.calls.some((c) => /DROP TABLE[^;]*_bak_/.test(c))).toBe(false);
  });
});
