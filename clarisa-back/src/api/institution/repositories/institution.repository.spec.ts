import { FindAllOptions } from '../../../shared/entities/enums/find-all-options';
import { ValidityStatusOptions } from '../../../shared/entities/enums/validity-status-options';
import { InstitutionRepository } from './institution.repository';

/**
 * SQL statements and bindings of the institution reads.
 *
 * CLR-48 — `api/institutions/simple/:id` and `api/institution-dictionary/get/:id`
 * answered 200 with an empty body for every id: the id was pushed into the
 * values but the `where i.id = ?` clause was never written, so the id landed
 * on the `i.is_active in (?)` placeholder and no row matched.
 *
 * CLR-49 — `show=all` bound the single string '1,0' to `i.is_active in (?)`,
 * which MySQL reads as 1, so "all" meant "active only" and an inactive
 * institution could not be fetched even by its own id. `show=all` now adds no
 * active filter at all, as every other CLARISA catalog does.
 *
 * These tests pin the statement and its values, so a placeholder and its value
 * can never drift apart again on these reads.
 */
describe('InstitutionRepository — institution reads', () => {
  let repository: InstitutionRepository;
  let query: jest.SpyInstance;

  const placeholders = (sql: string): number => (sql.match(/\?/g) ?? []).length;
  /** The part of the statement after the last join: where the filters live. */
  const filters = (sql: string): string =>
    sql.split(
      'left join institution_types it on i.institution_type_id = it.id',
    )[1];

  beforeEach(() => {
    const dataSource: any = { createEntityManager: () => ({}) };
    repository = new InstitutionRepository(dataSource, {} as any);
    query = jest
      .spyOn(repository, 'query')
      .mockResolvedValue([{ code: 221, name: 'Institution 221' }]);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('simple reads by id return the institution whatever its state', () => {
    it('institutions/simple/:id filters by the requested id only', async () => {
      const result = await repository.findInstitutionSimpleById(221);

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('where i.id = ?');
      expect(sql).not.toContain('i.is_active in (?)');
      expect(values).toEqual([221]);
      expect(placeholders(sql)).toBe(values.length);
      expect(result).toEqual({ code: 221, name: 'Institution 221' });
    });

    it('institution-dictionary/get/:id filters by the requested id only', async () => {
      const result = await repository.findInstitutionSourceEntriesById(221);

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('where i.id = ?');
      expect(sql).not.toContain('i.is_active in (?)');
      expect(sql).toContain('as institutionRelatedList');
      expect(values).toEqual([221]);
      expect(placeholders(sql)).toBe(values.length);
      expect(result).toEqual({ code: 221, name: 'Institution 221' });
    });
  });

  describe('simple lists', () => {
    it.each([
      [FindAllOptions.SHOW_ONLY_ACTIVE, '1'],
      [FindAllOptions.SHOW_ONLY_INACTIVE, '0'],
    ])('institutions/simple?show=%s filters by state', async (option, flag) => {
      await repository.findAllInstitutionsSimple(option);

      const [sql, values] = query.mock.calls[0];
      expect(sql).not.toContain('i.id = ?');
      expect(sql).toContain('where i.is_active in (?)');
      expect(values).toEqual([flag]);
      expect(placeholders(sql)).toBe(values.length);
    });

    it('institutions/simple?show=all has no state filter', async () => {
      await repository.findAllInstitutionsSimple(FindAllOptions.SHOW_ALL);

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql).trim()).toBe('');
      expect(values).toEqual([]);
      expect(sql).toContain('i.is_active,');
    });

    it.each([
      [FindAllOptions.SHOW_ONLY_ACTIVE, '1'],
      [FindAllOptions.SHOW_ONLY_INACTIVE, '0'],
    ])(
      'institution-dictionary?show=%s filters by state',
      async (option, flag) => {
        await repository.findInstitutionSourceEntries(option);

        const [sql, values] = query.mock.calls[0];
        expect(sql).not.toContain('i.id = ?');
        expect(sql).toContain('where i.is_active in (?)');
        expect(sql).toContain('as institutionRelatedList');
        expect(values).toEqual([flag]);
        expect(placeholders(sql)).toBe(values.length);
      },
    );

    it('institution-dictionary?show=all has no state filter', async () => {
      await repository.findInstitutionSourceEntries(FindAllOptions.SHOW_ALL);

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql).trim()).toBe('');
      expect(values).toEqual([]);
    });
  });

  describe('full reads (api/institutions)', () => {
    it.each([
      [FindAllOptions.SHOW_ONLY_ACTIVE, '1'],
      [FindAllOptions.SHOW_ONLY_INACTIVE, '0'],
    ])('show=%s filters by state', async (option, flag) => {
      await repository.findInstitutions(option);

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql)).toMatch(
        /^\s*where i\.is_active in \(\?\)\s*group by i\.id\s*$/,
      );
      expect(values).toEqual([flag]);
    });

    it('show=all has no state filter', async () => {
      await repository.findInstitutions(FindAllOptions.SHOW_ALL);

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql)).toMatch(/^\s*group by i\.id\s*$/);
      expect(values).toEqual([]);
      expect(sql).toContain('i.is_active,');
    });

    it.each([
      [
        ValidityStatusOptions.SHOW_ONLY_ACTIVE,
        'where (i.end_date is null or i.end_date > curdate())',
      ],
      [
        ValidityStatusOptions.SHOW_ONLY_ENDED,
        'where i.end_date is not null and i.end_date <= curdate()',
      ],
    ])(
      'show=all with status=%s opens the where clause itself',
      async (status, clause) => {
        await repository.findInstitutions(
          FindAllOptions.SHOW_ALL,
          undefined,
          undefined,
          status,
        );

        const [sql, values] = query.mock.calls[0];
        expect(filters(sql)).toContain(clause);
        expect(values).toEqual([]);
      },
    );

    it('show=active with a status keeps both filters', async () => {
      await repository.findInstitutions(
        FindAllOptions.SHOW_ONLY_ACTIVE,
        undefined,
        undefined,
        ValidityStatusOptions.SHOW_ONLY_ENDED,
      );

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql)).toContain(
        'where i.is_active in (?) and i.end_date is not null and i.end_date <= curdate()',
      );
      expect(values).toEqual(['1']);
    });

    it('institutions/get/:id finds the institution whatever its state', async () => {
      const result = await repository.findInstitutionById(557);

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql)).toMatch(
        /^\s*where i\.id in \(\?\)\s*group by i\.id\s*$/,
      );
      expect(values).toEqual([557]);
      expect(result).toEqual({ code: 221, name: 'Institution 221' });
    });

    it('a read by several ids binds one value per id', async () => {
      await repository.findInstitutions(
        FindAllOptions.SHOW_ALL,
        undefined,
        [12, 557, 10021],
      );

      const [sql, values] = query.mock.calls[0];
      expect(filters(sql)).toMatch(
        /^\s*where i\.id in \(\?, \?, \?\)\s*group by i\.id\s*$/,
      );
      expect(values).toEqual([12, 557, 10021]);
      expect(placeholders(sql)).toBe(values.length);
    });

    it('several ids keep their order next to the other filters', async () => {
      await repository.findInstitutions(
        FindAllOptions.SHOW_ONLY_ACTIVE,
        1796000000000,
        [12, 557],
      );

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('i.id in (?, ?) and i.is_active in (?)');
      expect(values).toEqual([1796000000000, 12, 557, '1']);
      expect(placeholders(sql)).toBe(values.length);
    });

    it('an empty id list returns nothing without querying', async () => {
      const result = await repository.findInstitutions(
        FindAllOptions.SHOW_ALL,
        undefined,
        [],
      );

      expect(query).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });

    it('the incremental sync (from) with show=all has no state filter', async () => {
      await repository.findInstitutions(FindAllOptions.SHOW_ALL, 1796000000000);

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('where i.updated_at >= FROM_UNIXTIME(? / 1000');
      expect(sql).not.toContain('i.is_active in (?)');
      expect(values).toEqual([1796000000000]);
    });
  });
});
