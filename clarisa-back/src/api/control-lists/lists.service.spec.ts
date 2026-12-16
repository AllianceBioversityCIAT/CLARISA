import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataService } from './data.service';
import { EngineService, LIMITS } from './engine/engine.service';
import { Actor, ListsService, parseOptionsList } from './lists.service';

/**
 * A relation field created with its own options list, when the options come
 * as a grid: extra columns besides `name` and one row per option (2026-12-16).
 *
 * The real services and the real SQL builders run here; only the database is
 * a stand-in that keeps the three catalog tables and the rows of each list
 * table in memory. The real-MySQL suite (`test/control-lists`) covers the same
 * path against a server.
 */

const actor: Actor = { userId: 7, roleIds: [3], isSuper: false };

interface Catalog {
  lists: any[];
  fields: any[];
  ops: any[];
  tables: Map<string, any[][]>;
  ddl: string[];
  inserts: { sql: string; params: unknown[] }[];
}

function build() {
  const db: Catalog = {
    lists: [
      {
        id: 1,
        code: 'crops',
        name: 'Crops',
        description: null,
        owner_role_id: 3,
        table_name: 'cl_crops',
        status: 'draft',
        origin_field_id: null,
      },
    ],
    fields: [
      {
        id: 1,
        list_id: 1,
        code: 'name',
        label: 'Name',
        type: 'text',
        column_name: 'name',
        is_required: 1,
        is_unique: 0,
        is_indexed: 0,
        relation_list_id: null,
        position: 1,
        status: 'draft',
      },
    ],
    ops: [],
    tables: new Map(),
    ddl: [],
    inserts: [],
  };
  let nextList = 10;
  let nextField = 100;

  const main: any = {
    query: async (sql: string, p: any[] = []) => {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q === 'SELECT * FROM cl_lists WHERE id = ?')
        return db.lists.filter((l) => l.id === Number(p[0]));
      if (q === 'SELECT * FROM cl_lists WHERE code = ?')
        return db.lists.filter((l) => l.code === p[0]);
      if (q === 'SELECT id FROM cl_lists WHERE code = ?')
        return db.lists.filter((l) => l.code === p[0]);
      if (q === 'SELECT COUNT(*) AS n FROM cl_lists WHERE owner_role_id = ?')
        return [{ n: db.lists.filter((l) => l.owner_role_id === p[0]).length }];
      if (q.startsWith('INSERT INTO cl_lists')) {
        const id = nextList++;
        db.lists.push({
          id,
          code: p[0],
          name: p[1],
          description: p[2],
          owner_role_id: p[3],
          table_name: p[4],
          status: 'draft',
          origin_field_id: null,
        });
        return { insertId: id };
      }
      if (q.startsWith('SELECT * FROM cl_fields WHERE list_id = ?'))
        return db.fields
          .filter((f) => f.list_id === Number(p[0]))
          .sort((a, b) => a.position - b.position || a.id - b.id);
      if (q === 'SELECT * FROM cl_fields WHERE id = ?')
        return db.fields.filter((f) => f.id === Number(p[0]));
      if (q.startsWith('SELECT COALESCE(MAX(position), 0) + 1 AS p'))
        return [
          {
            p:
              Math.max(
                0,
                ...db.fields
                  .filter((f) => f.list_id === Number(p[0]))
                  .map((f) => f.position),
              ) + 1,
          },
        ];
      if (q.startsWith('INSERT INTO cl_fields')) {
        const id = nextField++;
        db.fields.push({
          id,
          list_id: Number(p[0]),
          code: p[1],
          label: p[2],
          type: p[3],
          column_name: p[4],
          is_required: p[5],
          is_unique: p[6],
          is_indexed: p[7],
          relation_list_id: p[8],
          position: p[9],
          status: 'draft',
        });
        return { insertId: id };
      }
      if (q === 'DELETE FROM cl_fields WHERE list_id = ?') {
        db.fields = db.fields.filter((f) => f.list_id !== Number(p[0]));
        return {};
      }
      if (q === 'DELETE FROM cl_fields WHERE id = ?') {
        db.fields = db.fields.filter((f) => f.id !== Number(p[0]));
        return {};
      }
      if (q === 'DELETE FROM cl_lists WHERE id = ?') {
        db.lists = db.lists.filter((l) => l.id !== Number(p[0]));
        return {};
      }
      if (
        /^SELECT (list_id|id) FROM cl_schema_ops WHERE request_id = \?$/.test(q)
      )
        return db.ops.filter((o) => o.request_id === p[0]);
      if (q.startsWith('UPDATE cl_lists SET origin_field_id = ?')) {
        const l = db.lists.find((x) => x.id === Number(p[1]));
        if (l && l.origin_field_id === null) l.origin_field_id = p[0];
        return {};
      }
      throw new Error(`The stand-in database does not know: ${q}`);
    },
  };

  const engine = new EngineService(
    main,
    {} as any,
    () => 'clarisa',
    () => 120,
  );
  // One change at a time, like GET_LOCK: the second waits for the first.
  let queue: Promise<unknown> = Promise.resolve();
  engine.withSchemaLock = ((fn: any) => {
    const run = queue.then(() => fn({ qr: { query: async () => [] } }));
    queue = run.catch(() => undefined);
    return run;
  }) as any;
  engine.settleList = async () => undefined;
  engine.tableExists = async (table: string) => db.tables.has(table);
  engine.countRows = async (table: string) => db.tables.get(table)?.length ?? 0;
  engine.runDdl = (async (_lock: any, op: any) => {
    const prev = db.ops.find((o) => o.request_id === op.requestId);
    if (prev?.status === 'applied')
      return { requestId: op.requestId, sql: op.sql };
    db.ddl.push(op.sql);
    db.ops.push({
      id: db.ops.length + 1,
      request_id: op.requestId ?? `auto-${db.ops.length}`,
      list_id: op.listId,
      kind: op.kind,
      status: 'applied',
    });
    if (op.intent.kind === 'publish_list') {
      db.tables.set(op.intent.table, []);
      db.lists.find((l) => l.id === op.intent.listId).status = 'published';
      for (const f of db.fields)
        if (op.intent.fieldIds.includes(f.id)) f.status = 'published';
    }
    if (op.intent.kind === 'publish_field')
      db.fields.find((f) => f.id === op.intent.fieldId).status = 'published';
    return { requestId: op.requestId, sql: op.sql };
  }) as any;

  const svc = new ListsService(main, engine);
  const failInsert = { times: 0 };
  const data: any = {
    query: async (sql: string, params: unknown[] = []) => {
      const m = /^INSERT INTO `clarisa`\.`(cl_[a-z0-9_]+)` \(([^)]*)\)/.exec(
        sql,
      );
      if (!m) throw new Error(`The stand-in data source does not know: ${sql}`);
      if (failInsert.times > 0) {
        failInsert.times--;
        throw new Error('simulated failure');
      }
      const cols = m[2].split(', ').length;
      const rows: unknown[][] = [];
      for (let i = 0; i < params.length; i += cols)
        rows.push(params.slice(i, i + cols));
      db.tables.get(m[1]).push(...rows);
      db.inserts.push({ sql, params });
      return { affectedRows: rows.length };
    },
  };
  // Binds itself as the records writer of `svc`.
  new DataService(data, svc, () => 'clarisa');

  const fieldsOf = (code: string) => {
    const l = db.lists.find((x) => x.code === code);
    return db.fields
      .filter((f) => f.list_id === l?.id)
      .sort((a, b) => a.position - b.position);
  };
  return { db, svc, failInsert, fieldsOf };
}

const grid = (over: Record<string, unknown> = {}) => ({
  code: 'kind',
  label: 'Kind',
  type: 'relation',
  options_list: {
    code: 'crops_kind',
    name: 'Crops – Kind',
    columns: [
      { code: 'hectares', label: 'Hectares', type: 'decimal' },
      { code: 'is_staple', label: 'Staple', type: 'boolean' },
      { code: 'since', label: 'Since', type: 'date' },
    ],
    rows: [
      {
        name: 'Cereal',
        hectares: '12.5',
        is_staple: true,
        since: '2026-03-15',
      },
      { name: ' Root ', hectares: 3, is_staple: false },
      { name: 'Legume' },
    ],
    ...over,
  },
});

describe('control lists · a field with its options written as a grid', () => {
  it('creates the options list with Name plus every column, in ONE table, and every row with its typed values', async () => {
    const { db, svc, fieldsOf } = build();
    const r = await svc.addField(1, grid(), actor, 'rid-1');

    const options = db.lists.find((l) => l.code === 'crops_kind');
    expect(options).toMatchObject({
      name: 'Crops – Kind',
      owner_role_id: 3,
      status: 'published',
      origin_field_id: r.id,
    });
    expect(
      fieldsOf('crops_kind').map((f) => [
        f.code,
        f.label,
        f.type,
        f.is_required,
        f.is_unique,
        f.is_indexed,
        f.status,
      ]),
    ).toEqual([
      ['name', 'Name', 'text', 1, 1, 0, 'published'],
      ['hectares', 'Hectares', 'decimal', 0, 0, 0, 'published'],
      ['is_staple', 'Staple', 'boolean', 0, 0, 0, 'published'],
      ['since', 'Since', 'date', 0, 0, 0, 'published'],
    ]);

    // One CREATE TABLE holds the four columns: no ALTER per column.
    expect(db.ddl).toHaveLength(1);
    expect(db.ddl[0]).toContain('CREATE TABLE');
    expect(db.ddl[0]).toContain('`name` VARCHAR(255) NOT NULL');
    expect(db.ddl[0]).toContain('`hectares` DECIMAL(18,4) NULL');
    expect(db.ddl[0]).toContain('`is_staple` TINYINT(1) NULL');
    expect(db.ddl[0]).toContain('`since` DATE NULL');

    // One INSERT, every value already of its type; what a row leaves out is empty.
    expect(db.inserts).toHaveLength(1);
    expect(db.tables.get('cl_crops_kind')).toEqual([
      ['Cereal', '12.5', 1, '2026-03-15', 7],
      ['Root', '3', 0, null, 7],
      ['Legume', null, null, null, 7],
    ]);

    expect(r).toMatchObject({
      code: 'kind',
      type: 'relation',
      list_id: 1,
      relation_list_id: options.id,
      options_list: {
        id: options.id,
        code: 'crops_kind',
        name: 'Crops – Kind',
      },
    });
    expect(fieldsOf('crops').map((f) => f.code)).toEqual(['name', 'kind']);
  });

  it('the shape from before (a list of names) creates exactly what it always did', async () => {
    const { db, svc, fieldsOf } = build();
    const r = await svc.addField(
      1,
      {
        code: 'kind',
        label: 'Kind',
        type: 'relation',
        options_list: {
          code: 'crops_kind',
          name: 'Crops – Kind',
          options: ['Sandy', '  Clay ', 'Loam'],
        },
      },
      actor,
      'rid-old',
    );
    expect(
      fieldsOf('crops_kind').map((f) => [f.code, f.type, f.is_unique]),
    ).toEqual([['name', 'text', 1]]);
    expect(db.tables.get('cl_crops_kind')).toEqual([
      ['Sandy', 7],
      ['Clay', 7],
      ['Loam', 7],
    ]);
    expect(r.options_list).toEqual({
      id: db.lists.find((l) => l.code === 'crops_kind').id,
      code: 'crops_kind',
      name: 'Crops – Kind',
    });
  });

  it('a failure after the list was published is finished by repeating the request: one list, its rows once', async () => {
    const { db, svc, failInsert, fieldsOf } = build();
    failInsert.times = 1;
    await expect(svc.addField(1, grid(), actor, 'rid-2')).rejects.toThrow(
      'simulated failure',
    );
    // Half done: the table exists with its columns, no rows, no relation yet.
    expect(db.lists.find((l) => l.code === 'crops_kind').status).toBe(
      'published',
    );
    expect(db.tables.get('cl_crops_kind')).toEqual([]);
    expect(fieldsOf('crops').map((f) => f.code)).toEqual(['name']);

    const r = await svc.addField(1, grid(), actor, 'rid-2');
    expect(db.lists.filter((l) => l.code === 'crops_kind')).toHaveLength(1);
    expect(fieldsOf('crops_kind')).toHaveLength(4);
    expect(db.ddl).toHaveLength(1);
    expect(db.tables.get('cl_crops_kind')).toHaveLength(3);
    expect(fieldsOf('crops').map((f) => f.code)).toEqual(['name', 'kind']);
    expect(db.lists.find((l) => l.code === 'crops_kind').origin_field_id).toBe(
      r.id,
    );
  });

  it('two identical requests at once, and a third later: one list, one set of rows, the same field', async () => {
    const { db, svc, fieldsOf } = build();
    const [a, b] = await Promise.all([
      svc.addField(1, grid(), actor, 'rid-3'),
      svc.addField(1, grid(), actor, 'rid-3'),
    ]);
    const c = await svc.addField(1, grid(), actor, 'rid-3');
    expect([b.id, c.id]).toEqual([a.id, a.id]);
    expect(db.lists.filter((l) => l.code === 'crops_kind')).toHaveLength(1);
    expect(fieldsOf('crops_kind')).toHaveLength(4);
    expect(db.tables.get('cl_crops_kind')).toHaveLength(3);
    expect(db.inserts).toHaveLength(1);
    expect(fieldsOf('crops').map((f) => f.code)).toEqual(['name', 'kind']);
  });

  it('the same operation id with other columns is another request: refused, and the first list is left as it was', async () => {
    const { db, svc, failInsert, fieldsOf } = build();
    failInsert.times = 1;
    await expect(svc.addField(1, grid(), actor, 'rid-4')).rejects.toThrow(
      'simulated failure',
    );
    const other = grid({
      columns: [{ code: 'hectares', label: 'Hectares', type: 'integer' }],
      rows: [{ name: 'Cereal', hectares: 12 }],
    });
    await expect(svc.addField(1, other, actor, 'rid-4')).rejects.toThrow(
      new ConflictException(
        'That operation id was already used for a different change. Start again from the screen.',
      ),
    );
    expect(fieldsOf('crops_kind').map((f) => f.type)).toEqual([
      'text',
      'decimal',
      'boolean',
      'date',
    ]);
    // Nothing of the other request was written: no rows, no relation.
    expect(db.tables.get('cl_crops_kind')).toEqual([]);
    expect(fieldsOf('crops').map((f) => f.code)).toEqual(['name']);
  });

  it('what is wrong is refused before anything is written', async () => {
    const { db, svc } = build();
    const before = JSON.stringify([db.lists, db.fields, db.ops]);
    const refused: [Record<string, unknown>, RegExp][] = [
      [{ columns: [{ code: 'id', type: 'text' }] }, /managed by the system/],
      [
        { columns: [{ code: 'is_active', type: 'boolean' }] },
        /managed by the system/,
      ],
      [{ columns: [{ code: 'name', type: 'text' }] }, /already has "name"/],
      [{ columns: [{ code: 'select', type: 'text' }] }, /reserved word/],
      [{ columns: [{ code: 'Area', type: 'text' }] }, /is not valid/],
      [
        {
          columns: [
            { code: 'area', type: 'text' },
            { code: 'area', type: 'integer' },
          ],
        },
        /column "area" is repeated/,
      ],
      [
        { columns: [{ code: 'other', type: 'relation' }] },
        /cannot be a relation/,
      ],
      [{ columns: [{ code: 'other', type: 'json' }] }, /Unknown column type/],
      [
        { rows: [{ name: 'Cereal', hectares: '1,5' }] },
        /Row 1: "Hectares" expects a number/,
      ],
      [
        { rows: [{ name: 'Cereal' }, { name: 'cereal ' }] },
        /option "cereal" is repeated/,
      ],
      [
        { rows: [{ name: 'Cereal', area: 3 }] },
        /Row 1: "area" is not a column/,
      ],
      [{ rows: [{ hectares: 3 }] }, /Row 1: the option needs a name/],
      [{ rows: [] }, /at least one option/],
      [{ options: ['Cereal'] }, /not both/],
    ];
    for (const [over, message] of refused) {
      await expect(svc.addField(1, grid(over), actor)).rejects.toThrow(message);
      await expect(svc.addField(1, grid(over), actor)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(JSON.stringify([db.lists, db.fields, db.ops])).toBe(before);
    expect(db.ddl).toEqual([]);
  });

  it('a request the parent list refuses creates no options list', async () => {
    const { db, svc } = build();
    await expect(
      svc.addField(1, { ...grid(), code: 'name' }, actor),
    ).rejects.toThrow('The field "name" already exists in this list.');
    expect(db.lists).toHaveLength(1);
  });
});

describe('control lists · parseOptionsList', () => {
  const base = { code: 'kinds', name: 'Kinds' };

  it('reads the shape from before as names only', () => {
    expect(parseOptionsList({ ...base, options: ['A', ' B '] })).toEqual({
      code: 'kinds',
      name: 'Kinds',
      columns: [],
      options: ['A', 'B'],
      rows: [{ name: 'A' }, { name: 'B' }],
    });
  });

  it('keeps the refusals of the shape from before word for word', () => {
    const bad = (options: unknown) => () =>
      parseOptionsList({ ...base, options });
    expect(bad([])).toThrow('Write at least one option.');
    expect(bad(undefined)).toThrow('Write at least one option.');
    expect(bad(['a', 3])).toThrow('Every option must be text.');
    expect(bad(['a', ' '])).toThrow('An option is empty.');
    expect(bad(['Café', 'cafe'])).toThrow('The option "cafe" is repeated.');
    expect(bad(Array.from({ length: 101 }, (_, i) => `o${i}`))).toThrow(
      'A field can start with 100 options at most; add the rest in the list afterwards.',
    );
    expect(() => parseOptionsList(null)).toThrow(
      'The options list must have a code, a name and its options.',
    );
    expect(() => parseOptionsList(['a'])).toThrow(
      'The options list must have a code, a name and its options.',
    );
  });

  it('converts every value to what its column stores, and leaves empty cells out', () => {
    const parsed = parseOptionsList({
      ...base,
      columns: [
        { code: 'n', label: 'Count', type: 'integer' },
        { code: 'ratio', type: 'decimal' },
        { code: 'on_sale', type: 'boolean' },
        { code: 'day', type: 'date' },
        { code: 'site', type: 'url' },
        { code: 'mail', type: 'email' },
        { code: 'notes', type: 'long_text' },
      ],
      rows: [
        {
          name: 'A',
          n: '12',
          ratio: '3.50',
          on_sale: 'true',
          day: '2026-02-28',
          site: 'https://cgiar.org',
          mail: 'a@cgiar.org',
          notes: 'two\nlines',
        },
        { name: 'B', n: '', ratio: null, on_sale: false, notes: '   ' },
      ],
    });
    expect(parsed.columns[1]).toEqual({
      code: 'ratio',
      label: 'ratio',
      type: 'decimal',
    });
    expect(parsed.options).toEqual(['A', 'B']);
    expect(parsed.rows).toEqual([
      {
        name: 'A',
        n: 12,
        ratio: '3.50',
        on_sale: 1,
        day: '2026-02-28',
        site: 'https://cgiar.org',
        mail: 'a@cgiar.org',
        notes: 'two\nlines',
      },
      { name: 'B', on_sale: 0 },
    ]);
  });

  it('says which row a value does not fit in', () => {
    const one = (type: string, value: unknown) => () =>
      parseOptionsList({
        ...base,
        columns: [{ code: 'x', label: 'X', type }],
        rows: [{ name: 'A' }, { name: 'B', x: value }],
      });
    expect(one('integer', '1.5')).toThrow('Row 2: "X" expects a whole number.');
    expect(one('decimal', '12,000')).toThrow(
      'Row 2: "X" expects a number, for example 12.5',
    );
    expect(one('date', '2026-02-30')).toThrow(
      'Row 2: "X" expects a date as YYYY-MM-DD.',
    );
    expect(one('boolean', 'maybe')).toThrow(
      'Row 2: "X" expects true or false.',
    );
    expect(one('email', 'nobody')).toThrow(
      'Row 2: "X" expects a valid e-mail.',
    );
    expect(one('url', 'cgiar.org')).toThrow(
      'Row 2: "X" expects a link starting with http:// or https://.',
    );
    expect(one('text', { a: 1 })).toThrow('Row 2: "X" expects a single value.');
    expect(one('text', 'x'.repeat(256))).toThrow(
      'Row 2: "X" admits 255 characters at most (it has 256).',
    );
  });

  it('takes as many columns as a list takes fields, counting Name, and no more', () => {
    const columns = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ code: `c${i}`, type: 'text' }));
    const rows = [{ name: 'A' }];
    expect(
      parseOptionsList({
        ...base,
        columns: columns(LIMITS.fieldsPerList - 1),
        rows,
      }).columns,
    ).toHaveLength(LIMITS.fieldsPerList - 1);
    expect(() =>
      parseOptionsList({
        ...base,
        columns: columns(LIMITS.fieldsPerList),
        rows,
      }),
    ).toThrow(
      `An options list takes ${LIMITS.fieldsPerList - 1} columns at most besides Name.`,
    );
  });

  it('takes as many rows as options a field can start with, and a bounded amount of text', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `o${i}` }));
    expect(
      parseOptionsList({ ...base, rows: many(LIMITS.optionsInline) }).rows,
    ).toHaveLength(LIMITS.optionsInline);
    expect(() =>
      parseOptionsList({ ...base, rows: many(LIMITS.optionsInline + 1) }),
    ).toThrow(
      'A field can start with 100 options at most; add the rest in the list afterwards.',
    );
    expect(() =>
      parseOptionsList({
        ...base,
        columns: [{ code: 'notes', type: 'long_text' }],
        rows: Array.from({ length: 40 }, (_, i) => ({
          name: `o${i}`,
          notes: 'n'.repeat(60_000),
        })),
      }),
    ).toThrow(
      'These options carry too much text for one request (the limit is 2 MB). Add the rest in the list afterwards.',
    );
  });

  it('refuses what is not a grid', () => {
    const bad = (over: Record<string, unknown>) => () =>
      parseOptionsList({ ...base, ...over });
    expect(bad({ columns: 'a', rows: [{ name: 'A' }] })).toThrow(
      'The columns of the options list must be a list.',
    );
    expect(bad({ columns: [null], rows: [{ name: 'A' }] })).toThrow(
      'Every column needs a code and a type.',
    );
    expect(bad({ columns: [], rows: 'A' })).toThrow(
      'Write at least one option.',
    );
    expect(bad({ columns: [{ code: 'x', type: 'text' }] })).toThrow(
      'Write at least one option.',
    );
    expect(bad({ rows: ['A'] })).toThrow(
      'Row 1: an option must be an object with its name and one value per column.',
    );
    expect(bad({ rows: [{ name: 7 }] })).toThrow(
      'Row 1: the name of an option must be text.',
    );
    expect(bad({ rows: [{ name: 'x'.repeat(256) }] })).toThrow(
      'admits 255 characters at most.',
    );
    expect(
      bad({
        columns: [{ code: 'x', type: 'text', label: 'L'.repeat(151) }],
        rows: [{ name: 'A' }],
      }),
    ).toThrow('The column label admits 150 characters at most.');
    // A key every object already answers to is never read as a value.
    expect(bad({ rows: [{ name: 'A', constructor: 'x' }] })).toThrow(
      'Row 1: "constructor" is not a column of the options list.',
    );
  });
});
