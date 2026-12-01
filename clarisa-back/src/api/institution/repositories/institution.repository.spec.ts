import { FindAllOptions } from '../../../shared/entities/enums/find-all-options';
import { InstitutionRepository } from './institution.repository';

/**
 * SQL bindings of the "simple" institution reads (CLR-48).
 *
 * `api/institutions/simple/:id` and `api/institution-dictionary/get/:id` used
 * to answer 200 with an empty body for every id: the id was pushed into the
 * values but the `where i.id = ?` clause was never written, so the id landed
 * on the `i.is_active in (?)` placeholder and no row matched.
 *
 * These tests pin the statement and its values, so a placeholder and its value
 * can never drift apart again on these reads.
 */
describe('InstitutionRepository — simple reads bind every value to its placeholder', () => {
  let repository: InstitutionRepository;
  let query: jest.SpyInstance;

  const placeholders = (sql: string): number => (sql.match(/\?/g) ?? []).length;

  beforeEach(() => {
    const dataSource: any = { createEntityManager: () => ({}) };
    repository = new InstitutionRepository(dataSource, {} as any);
    query = jest
      .spyOn(repository, 'query')
      .mockResolvedValue([{ code: 221, name: 'Institution 221' }]);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('by id', () => {
    it('institutions/simple/:id filters by the requested id', async () => {
      const result = await repository.findInstitutionSimpleById(221);

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('where i.id = ?');
      expect(sql).toContain('and i.is_active in (?)');
      expect(values).toEqual([221, '1,0']);
      expect(placeholders(sql)).toBe(values.length);
      expect(result).toEqual({ code: 221, name: 'Institution 221' });
    });

    it('institution-dictionary/get/:id filters by the requested id', async () => {
      const result = await repository.findInstitutionSourceEntriesById(221);

      const [sql, values] = query.mock.calls[0];
      expect(sql).toContain('where i.id = ?');
      expect(sql).toContain('and i.is_active in (?)');
      expect(sql).toContain('as institutionRelatedList');
      expect(values).toEqual([221, '1,0']);
      expect(placeholders(sql)).toBe(values.length);
      expect(result).toEqual({ code: 221, name: 'Institution 221' });
    });
  });

  describe('lists stay as they are', () => {
    it.each([
      [FindAllOptions.SHOW_ONLY_ACTIVE, '1'],
      [FindAllOptions.SHOW_ONLY_INACTIVE, '0'],
      [FindAllOptions.SHOW_ALL, '1,0'],
    ])('institutions/simple?show=%s has no id filter', async (option, flag) => {
      await repository.findAllInstitutionsSimple(option);

      const [sql, values] = query.mock.calls[0];
      expect(sql).not.toContain('i.id = ?');
      expect(sql).toContain('where i.is_active in (?)');
      expect(values).toEqual([flag]);
      expect(placeholders(sql)).toBe(values.length);
    });

    it.each([
      [FindAllOptions.SHOW_ONLY_ACTIVE, '1'],
      [FindAllOptions.SHOW_ONLY_INACTIVE, '0'],
      [FindAllOptions.SHOW_ALL, '1,0'],
    ])(
      'institution-dictionary?show=%s has no id filter',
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
  });
});
