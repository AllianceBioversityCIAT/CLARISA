import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  FakeManager,
  fakeDataSource,
} from '../global-concepts/utils/fake-manager.spec-helper';
import { GcScheme } from '../global-concepts/entities/gc-scheme.entity';
import {
  GcCollection,
  GcCollectionField,
  GcCollectionMember,
} from '../global-concepts/entities/gc-collection.entity';
import {
  GcField,
  GcFieldType,
} from '../global-concepts/entities/gc-field.entity';
import { GcListValue } from '../global-concepts/entities/gc-list-value.entity';
import { Portfolio } from '../portfolio/entities/portfolio.entity';
import { User } from '../user/entities/user.entity';
import { Glossary } from './entities/glossary.entity';
import { GlossaryGroupsService } from './glossary-groups.service';

const user = { userId: 1, email: 'admin@cgiar.org' } as any;

/** The store, per group, in memory: what GlossaryGroupsService calls. */
function memoryStore() {
  const terms = new Map<
    string,
    Map<number, { g: Glossary; extra: Record<string, unknown> }>
  >();
  let nextId = 900;
  const bucket = (code: string) => {
    if (!terms.has(code)) terms.set(code, new Map());
    return terms.get(code)!;
  };
  return {
    terms,
    allIn: jest.fn(async (code: string) =>
      [...bucket(code).values()].map((t) => t.g),
    ),
    byIdIn: jest.fn(
      async (code: string, id: number) =>
        bucket(code).get(Number(id))?.g ?? null,
    ),
    saveIn: jest.fn(async (code: string, g: Glossary) => {
      if (g.id === undefined || g.id === null) g.id = nextId++;
      const prev = bucket(code).get(Number(g.id));
      bucket(code).set(Number(g.id), { g, extra: prev?.extra ?? {} });
    }),
    extraIn: jest.fn(async (code: string, id: number) => {
      const t = bucket(code).get(Number(id));
      return t ? { ...t.extra } : null;
    }),
    extrasIn: jest.fn(
      async (code: string) =>
        new Map(
          [...bucket(code).entries()].map(([id, t]) => [id, { ...t.extra }]),
        ),
    ),
    setExtraIn: jest.fn(
      async (code: string, id: number, next: Record<string, unknown>) => {
        bucket(code).get(Number(id))!.extra = { ...next };
      },
    ),
    setPortfoliosIn: jest.fn(
      async (code: string, id: number, ids: number[]) => {
        bucket(code).get(Number(id))!.extra.portfolios = ids.map(String);
      },
    ),
  };
}

function world() {
  const db = new FakeManager();
  const scheme = db.seed(GcScheme, { code: 'meliaf-taxonomy' } as any);
  const glossary = db.seed(GcCollection, {
    scheme_id: scheme.id,
    code: 'glossary',
    label: 'prms-glossary',
    ordered: false,
    glossary_group: true,
    parent_id: null,
  } as any);
  // A taxonomy collection: never a glossary group.
  db.seed(GcCollection, {
    scheme_id: scheme.id,
    code: 'crops',
    label: 'Crops',
    ordered: false,
    glossary_group: false,
    parent_id: null,
  } as any);
  const portfolios = db.seed(GcField, {
    scheme_id: scheme.id,
    code: 'portfolios',
    label: 'Portfolios',
    type: GcFieldType.MULTI_LIST,
    list_code: 'portfolios',
    required: false,
    is_public: true,
    sort: 0,
    is_active: true,
    help: null,
  } as any);
  db.seed(GcField, {
    scheme_id: scheme.id,
    code: 'related',
    label: 'Related',
    type: GcFieldType.TERM_LINK,
    list_code: null,
    required: false,
    is_public: true,
    sort: 1,
    is_active: true,
  } as any);
  db.seed(GcCollectionField, {
    collection_id: glossary.id,
    field_id: portfolios.id,
    required: false,
    sort: 0,
  } as any);
  for (const v of [
    { value: '2', label: 'CGIAR portfolio 2022-2024' },
    { value: '3', label: 'CGIAR portfolio 2025-2030' },
  ])
    db.seed(GcListValue, {
      scope: 'meliaf-taxonomy',
      list_code: 'portfolios',
      sort: 0,
      is_active: true,
      ...v,
    } as any);
  db.seed(Portfolio, {
    name: 'CGIAR portfolio 2022-2024',
    acronym: 'P22',
  } as any);
  db.seed(Portfolio, {
    name: 'CGIAR portfolio 2025-2030',
    acronym: 'P25',
  } as any);

  const store = memoryStore();
  const fields = {
    create: jest.fn(async (_scheme: string, dto: any) => {
      if (db.rows(GcField).some((f) => f.code === dto.code))
        throw new ConflictException(`The field "${dto.code}" already exists`);
      return db.seed(GcField, {
        scheme_id: scheme.id,
        sort: 10,
        is_active: true,
        list_code: dto.list_code ?? null,
        help: dto.help ?? null,
        ...dto,
      });
    }),
    update: jest.fn(async (_scheme: string, id: number, dto: any) => {
      const f = db.rows(GcField).find((x) => Number(x.id) === Number(id))!;
      Object.assign(f, dto);
      return f;
    }),
  };
  const catalog = {
    addListValue: jest.fn(async (_scheme: string, dto: any) =>
      db.seed(GcListValue, {
        scope: 'meliaf-taxonomy',
        list_code: dto.list_code,
        value: dto.label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        label: dto.label,
        sort: db.rows(GcListValue).length,
        is_active: true,
      } as any),
    ),
  };
  const concepts = {
    lockScheme: jest.fn(async () => scheme),
    loadLists: jest.fn(async () => {
      const lists = new Map<string, Map<string, string>>();
      for (const r of db.rows(GcListValue).filter((v) => v.is_active)) {
        const m = lists.get(r.list_code) ?? new Map<string, string>();
        m.set(r.value.toLowerCase(), r.value);
        m.set(r.label.toLowerCase(), r.value);
        lists.set(r.list_code, m);
      }
      return lists;
    }),
  };
  const service = new GlossaryGroupsService(
    fakeDataSource(db),
    store as any,
    fields as any,
    catalog as any,
    concepts as any,
  );
  return { db, scheme, glossary, service, store, fields, catalog, concepts };
}

describe('GlossaryGroupsService', () => {
  describe('groups', () => {
    it('lists only glossary groups; prms-glossary first, carrying portfolios (locked)', async () => {
      const { service } = world();
      await service.createGroup({ label: 'Alliance terms' });
      const groups = await service.listGroups();
      expect(groups.map((g) => g.code)).toEqual(['glossary', 'alliance-terms']);
      expect(groups[0]).toMatchObject({
        label: 'prms-glossary',
        is_default: true,
        depth: 1,
      });
      expect(groups[0].fields).toEqual([
        expect.objectContaining({
          code: 'portfolios',
          inherited_from: null,
          locked: true,
          options: [
            { value: '2', label: 'CGIAR portfolio 2022-2024' },
            { value: '3', label: 'CGIAR portfolio 2025-2030' },
          ],
        }),
      ]);
    });

    it('a new group starts clean: no portfolios', async () => {
      const { service } = world();
      const group = await service.createGroup({ label: 'Alliance terms' });
      expect(group.fields).toEqual([]);
      expect(group.parent_code).toBeNull();
    });

    it('a subgroup inherits the fields of every ancestor, marked with their origin', async () => {
      const { service } = world();
      await service.createGroup({
        label: 'PRMS crops',
        parent_code: 'glossary',
      });
      await service.addField('prms-crops', {
        create: { label: 'Crop family', type: GcFieldType.TEXT },
      });
      await service.createGroup({
        label: 'PRMS cereals',
        parent_code: 'prms-crops',
      });
      const fields = await service.addField('prms-cereals', {
        create: { label: 'Season', type: GcFieldType.TEXT },
      });
      expect(fields.map((f) => [f.code, f.inherited_from, f.locked])).toEqual([
        ['portfolios', 'glossary', true],
        ['crop_family', 'prms-crops', false],
        ['season', null, false],
      ]);
      const cereals = await service.getGroup('prms-cereals');
      expect(cereals).toMatchObject({ depth: 3, parent_code: 'prms-crops' });
    });

    it('refuses a fourth level', async () => {
      const { service } = world();
      await service.createGroup({ label: 'L2', parent_code: 'glossary' });
      await service.createGroup({ label: 'L3', parent_code: 'l2' });
      await expect(
        service.createGroup({ label: 'L4', parent_code: 'l3' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('does not loop on a broken parent chain', async () => {
      const { service, db } = world();
      const a = await service.createGroup({ label: 'A' });
      const b = await service.createGroup({ label: 'B', parent_code: 'a' });
      // A cycle written by hand in the database: A → B → A.
      db.rows(GcCollection).find((c) => Number(c.id) === a.id)!.parent_id =
        b.id;
      const got = await service.getGroup('b');
      expect(got.depth).toBe(2);
    });

    it('reserves glossary and prms-glossary, and refuses an existing collection code', async () => {
      const { service } = world();
      await expect(
        service.createGroup({ label: 'PRMS glossary' }),
      ).rejects.toThrow(ConflictException);
      await expect(service.createGroup({ label: 'Glossary' })).rejects.toThrow(
        ConflictException,
      );
      await expect(service.createGroup({ label: 'Crops' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('refuses an unknown parent and an unknown group', async () => {
      const { service } = world();
      await expect(
        service.createGroup({ label: 'X', parent_code: 'crops' }),
      ).rejects.toThrow(BadRequestException);
      await expect(service.getGroup('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('fields', () => {
    it('the seeded portfolios link cannot be removed nor renamed', async () => {
      const { service } = world();
      await expect(
        service.removeField('glossary', 'portfolios'),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.updateField('glossary', 'portfolios', { label: 'Programs' }),
      ).rejects.toThrow(ConflictException);
      const fields = await service.updateField('glossary', 'portfolios', {
        required: true,
      });
      expect(fields[0].required).toBe(true);
    });

    it('an inherited field is edited and removed only in its own group', async () => {
      const { service } = world();
      await service.createGroup({ label: 'Sub', parent_code: 'glossary' });
      await expect(service.removeField('sub', 'portfolios')).rejects.toThrow(
        /edit it in that group/,
      );
      await expect(
        service.addField('sub', { field_code: 'portfolios' }),
      ).rejects.toThrow(/already comes from glossary/);
    });

    it('creates the field not required in the scheme; required lives in the link', async () => {
      const { service, fields, db } = world();
      await service.createGroup({ label: 'Alliance terms' });
      const out = await service.addField('alliance-terms', {
        create: { label: 'Owner unit', type: GcFieldType.TEXT, required: true },
      });
      expect(fields.create).toHaveBeenCalledWith(
        'meliaf-taxonomy',
        expect.objectContaining({
          code: 'owner_unit',
          required: false,
          is_public: true,
        }),
      );
      expect(out).toEqual([
        expect.objectContaining({ code: 'owner_unit', required: true }),
      ]);
      expect(
        db.rows(GcField).find((f) => f.code === 'owner_unit')!.required,
      ).toBe(false);
    });

    it('a list field with inline options creates its own list first', async () => {
      const { service, catalog } = world();
      await service.createGroup({ label: 'Alliance terms' });
      const out = await service.addField('alliance-terms', {
        create: {
          label: 'Theme',
          type: GcFieldType.MULTI_LIST,
          options: ['Water', ' water ', 'Soil', ''],
        },
      });
      expect(catalog.addListValue).toHaveBeenCalledTimes(2);
      expect(catalog.addListValue).toHaveBeenCalledWith(
        'meliaf-taxonomy',
        expect.objectContaining({
          list_code: 'theme',
          label: 'Water',
          new_list: true,
        }),
      );
      expect(out[0]).toMatchObject({
        code: 'theme',
        list_code: 'theme',
        options: [
          { value: 'water', label: 'Water' },
          { value: 'soil', label: 'Soil' },
        ],
      });
    });

    it('a list field needs options or an existing list', async () => {
      const { service } = world();
      await service.createGroup({ label: 'G' });
      await expect(
        service.addField('g', {
          create: { label: 'Kind', type: GcFieldType.LIST },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('refuses term_link fields, to create or to link', async () => {
      const { service } = world();
      await service.createGroup({ label: 'G' });
      await expect(
        service.addField('g', {
          create: { label: 'See also', type: GcFieldType.TERM_LINK },
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.addField('g', { field_code: 'related' }),
      ).rejects.toThrow(BadRequestException);
      expect((await service.schemeFields()).map((f) => f.code)).toEqual([
        'portfolios',
      ]);
    });

    it('removing an own field keeps it in the scheme', async () => {
      const { service, db } = world();
      await service.createGroup({ label: 'G' });
      await service.addField('g', {
        create: { label: 'Note', type: GcFieldType.TEXT },
      });
      expect(await service.removeField('g', 'note')).toEqual([]);
      expect(db.rows(GcField).some((f) => f.code === 'note')).toBe(true);
    });
  });

  describe('terms', () => {
    async function groupWithFields() {
      const w = world();
      await w.service.createGroup({ label: 'Alliance terms' });
      await w.service.addField('alliance-terms', {
        create: { label: 'Owner unit', type: GcFieldType.TEXT, required: true },
      });
      await w.service.addField('alliance-terms', {
        create: {
          label: 'Theme',
          type: GcFieldType.LIST,
          options: ['Water', 'Soil'],
        },
      });
      return w;
    }

    it('creates a term in its group with its custom values', async () => {
      const { service, store } = await groupWithFields();
      const t = await service.createTerm(
        'alliance-terms',
        {
          term: 'Water security',
          definition: 'Reliable access to water.',
          extra: { owner_unit: 'Climate', theme: 'Water' },
        },
        user,
      );
      expect(store.saveIn).toHaveBeenCalledWith(
        'alliance-terms',
        expect.anything(),
        expect.anything(),
        user,
      );
      expect(t).toMatchObject({
        term: 'Water security',
        group_code: 'alliance-terms',
        is_active: true,
        extra: { owner_unit: 'Climate', theme: 'water' },
        portfolios: [],
      });
      expect(store.terms.get('glossary')?.size ?? 0).toBe(0);
    });

    it('names who made the last change of each term', async () => {
      const w = await groupWithFields();
      w.db.seed(User, {
        id: 1,
        first_name: 'Ana',
        last_name: 'Ruiz',
        email: 'admin@cgiar.org',
      } as any);
      w.db.seed(User, {
        id: 2,
        first_name: '',
        last_name: '',
        email: 'editor@cgiar.org',
      } as any);
      const created = await w.service.createTerm(
        'alliance-terms',
        {
          term: 'Water security',
          definition: 'Reliable access to water.',
          extra: { owner_unit: 'Climate' },
        },
        user,
      );
      expect(created.last_modified_by).toEqual({
        id: 1,
        name: 'Ana Ruiz',
        email: 'admin@cgiar.org',
      });
      const edited = await w.service.updateTerm(
        'alliance-terms',
        created.id,
        { definition: 'Steady access to water.' },
        { userId: 2, email: 'editor@cgiar.org' } as any,
      );
      expect(edited.last_modified_by).toEqual({
        id: 2,
        name: 'editor@cgiar.org',
        email: 'editor@cgiar.org',
      });
      const [listed] = await w.service.listTerms('alliance-terms');
      expect(listed.last_modified_by?.name).toBe('editor@cgiar.org');
    });

    it('leaves the author empty when the user id does not resolve', async () => {
      const { service } = await groupWithFields();
      const t = await service.createTerm(
        'alliance-terms',
        { term: 'Soil', definition: 'Ground.', extra: { owner_unit: 'X' } },
        user,
      );
      expect(t.last_modified_by).toBeNull();
    });

    it('a field required in the group is required on create', async () => {
      const { service } = await groupWithFields();
      await expect(
        service.createTerm(
          'alliance-terms',
          { term: 'X', definition: 'Y' },
          user,
        ),
      ).rejects.toThrow(/Required custom field\(s\) missing: owner_unit/);
    });

    it('refuses portfolios in a group without the field', async () => {
      const { service } = await groupWithFields();
      await expect(
        service.createTerm(
          'alliance-terms',
          {
            term: 'X',
            definition: 'Y',
            portfolio_ids: [1],
            extra: { owner_unit: 'A' },
          },
          user,
        ),
      ).rejects.toThrow(/does not carry portfolios/);
      await expect(
        service.createTerm(
          'alliance-terms',
          {
            term: 'X',
            definition: 'Y',
            extra: { owner_unit: 'A', portfolios: ['2'] },
          },
          user,
        ),
      ).rejects.toThrow(/Unknown custom field\(s\): portfolios/);
    });

    it('refuses a value of a field the group does not carry', async () => {
      const { service, db, scheme } = await groupWithFields();
      db.seed(GcField, {
        scheme_id: scheme.id,
        code: 'other_group_field',
        label: 'Other',
        type: GcFieldType.TEXT,
        is_active: true,
        sort: 5,
      } as any);
      await expect(
        service.createTerm(
          'alliance-terms',
          {
            term: 'X',
            definition: 'Y',
            extra: { owner_unit: 'A', other_group_field: 'z' },
          },
          user,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('a subgroup of prms-glossary takes portfolios and validates the ids', async () => {
      const { service } = world();
      await service.createGroup({ label: 'Sub', parent_code: 'glossary' });
      const t = await service.createTerm(
        'sub',
        { term: 'Outcome', definition: 'A change.', portfolio_ids: [2] },
        user,
      );
      expect(t.extra).toEqual({});
      await expect(
        service.createTerm(
          'sub',
          { term: 'Other', definition: 'B', portfolio_ids: [99] },
          user,
        ),
      ).rejects.toThrow(/Unknown portfolio id/);
    });

    it('prms-glossary terms are created by the existing routes, but take custom values here', async () => {
      const { service, store, glossary } = world();
      await expect(
        service.createTerm('glossary', { term: 'X', definition: 'Y' }, user),
      ).rejects.toThrow(ConflictException);
      await service.addField('glossary', {
        create: { label: 'Owner unit', type: GcFieldType.TEXT },
      });
      const g = Object.assign(new Glossary(), {
        id: 5,
        title: 'Impact',
        definition: 'A lasting change.',
        auditableFields: { is_active: true },
      });
      store.terms.set(
        'glossary',
        new Map([[5, { g, extra: { portfolios: ['3'] } }]]),
      );
      const t = await service.setTermExtra(
        'glossary',
        5,
        { owner_unit: 'Climate' },
        user,
      );
      // The stored portfolios survive: setExtraIn gets the full extra.
      expect(store.setExtraIn).toHaveBeenLastCalledWith(
        'glossary',
        5,
        { portfolios: ['3'], owner_unit: 'Climate' },
        expect.anything(),
        user,
      );
      expect(t.extra).toEqual({ owner_unit: 'Climate' });
      expect(Number(glossary.id)).toBeGreaterThan(0);
    });

    it('updates a term only inside its group; another group answers 404', async () => {
      const { service } = await groupWithFields();
      const t = await service.createTerm(
        'alliance-terms',
        { term: 'Water security', definition: 'D', extra: { owner_unit: 'A' } },
        user,
      );
      await service.createGroup({ label: 'Other' });
      await expect(
        service.updateTerm('other', t.id, { definition: 'E' }, user),
      ).rejects.toThrow(NotFoundException);
      const up = await service.updateTerm(
        'alliance-terms',
        t.id,
        { definition: 'E', is_active: false, extra: { theme: 'Soil' } },
        user,
      );
      expect(up).toMatchObject({
        definition: 'E',
        is_active: false,
        extra: { owner_unit: 'A', theme: 'soil' },
      });
      await expect(
        service.updateTerm(
          'alliance-terms',
          t.id,
          { extra: { owner_unit: '' } },
          user,
        ),
      ).rejects.toThrow(/required and cannot be emptied/);
    });

    it('refuses a repeated title inside the group', async () => {
      const { service } = await groupWithFields();
      await service.createTerm(
        'alliance-terms',
        { term: 'Water security', definition: 'D', extra: { owner_unit: 'A' } },
        user,
      );
      await expect(
        service.createTerm(
          'alliance-terms',
          {
            term: ' water   security ',
            definition: 'D',
            extra: { owner_unit: 'A' },
          },
          user,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('counts the members of each group', async () => {
      const { service, db, glossary } = world();
      db.seed(GcCollectionMember, {
        collection_id: glossary.id,
        concept_id: 1,
      } as any);
      const [g] = await service.listGroups();
      expect(g.term_count).toBe(1);
    });
  });

  // Fable review 2026-12-10: findings 2, 4 and 6.
  describe('concurrency, field creation and nulls', () => {
    async function groupWithText() {
      const w = world();
      await w.service.createGroup({ label: 'Alliance terms' });
      await w.service.addField('alliance-terms', {
        create: { label: 'Owner unit', type: GcFieldType.TEXT },
      });
      return w;
    }

    /** lockScheme ran during `work`, before any store call of it. */
    async function expectLockedFirst(
      w: ReturnType<typeof world>,
      work: () => Promise<unknown>,
    ) {
      const before = w.concepts.lockScheme.mock.calls.length;
      const storeCalls = () =>
        [w.store.allIn, w.store.byIdIn, w.store.saveIn, w.store.extraIn]
          .flatMap((f) => f.mock.invocationCallOrder)
          .sort((a, b) => a - b);
      const storeBefore = storeCalls().length;
      await work();
      expect(w.concepts.lockScheme.mock.calls.length).toBe(before + 1);
      expect(w.concepts.lockScheme).toHaveBeenLastCalledWith(
        expect.anything(),
        'meliaf-taxonomy',
      );
      const lockAt = w.concepts.lockScheme.mock.invocationCallOrder.at(-1)!;
      const firstStore = storeCalls().slice(storeBefore)[0];
      if (firstStore !== undefined) expect(lockAt).toBeLessThan(firstStore);
    }

    it('locks the scheme first in every write (no duplicate on a double submit)', async () => {
      const w = await groupWithText();
      await expectLockedFirst(w, () =>
        w.service.createGroup({ label: 'Second group' }),
      );
      await expectLockedFirst(w, () =>
        w.service.addField('second-group', { field_code: 'owner_unit' }),
      );
      let id = 0;
      await expectLockedFirst(w, async () => {
        id = (
          await w.service.createTerm(
            'alliance-terms',
            { term: 'Water security', definition: 'D' },
            user,
          )
        ).id;
      });
      await expectLockedFirst(w, () =>
        w.service.updateTerm('alliance-terms', id, { definition: 'E' }, user),
      );
      await expectLockedFirst(w, () =>
        w.service.setTermExtra('alliance-terms', id, { owner_unit: 'A' }, user),
      );
    });

    it('answers 409, not 500, when the unique key refuses a write', async () => {
      const w = await groupWithText();
      const dup = Object.assign(new Error('Duplicate entry'), {
        code: 'ER_DUP_ENTRY',
        errno: 1062,
      });
      w.store.saveIn.mockRejectedValueOnce(dup);
      await expect(
        w.service.createTerm(
          'alliance-terms',
          { term: 'Water security', definition: 'D' },
          user,
        ),
      ).rejects.toThrow(ConflictException);
      const wrapped = Object.assign(new Error('QueryFailedError'), {
        driverError: { code: 'ER_DUP_ENTRY', errno: 1062 },
      });
      jest.spyOn(w.db, 'save').mockRejectedValueOnce(wrapped as never);
      await expect(
        w.service.createGroup({ label: 'Third group' }),
      ).rejects.toThrow(ConflictException);
    });

    it('checks the field code before writing any list value', async () => {
      const w = await groupWithText();
      await expect(
        w.service.addField('alliance-terms', {
          create: {
            label: 'Owner unit',
            type: GcFieldType.LIST,
            options: ['North', 'South'],
          },
        }),
      ).rejects.toThrow(ConflictException);
      expect(w.catalog.addListValue).not.toHaveBeenCalled();
    });

    it('dedupes options by their stored value, so the list is never half written', async () => {
      const w = world();
      await w.service.createGroup({ label: 'Alliance terms' });
      await w.service.addField('alliance-terms', {
        create: {
          label: 'Stage',
          type: GcFieldType.LIST,
          options: ['In review', 'In-review', 'Done'],
        },
      });
      expect(w.catalog.addListValue).toHaveBeenCalledTimes(2);
      expect(
        w.catalog.addListValue.mock.calls.map((c: any[]) => c[1].label),
      ).toEqual(['In review', 'Done']);
    });

    it('treats null like an absent value: no 500, no silent deactivation', async () => {
      const w = await groupWithText();
      const t = await w.service.createTerm(
        'alliance-terms',
        { term: 'Water security', definition: 'D', portfolio_ids: null } as any,
        user,
      );
      const out = await w.service.updateTerm(
        'alliance-terms',
        t.id,
        {
          definition: null,
          is_active: null,
          portfolio_ids: null,
          source: null,
          extra: null,
        } as any,
        user,
      );
      expect(out.is_active).toBe(true);
      expect(out.definition).toBe('D');
    });
  });
});
