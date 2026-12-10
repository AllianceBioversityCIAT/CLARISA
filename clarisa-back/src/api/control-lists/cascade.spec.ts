import { BadRequestException } from '@nestjs/common';
import {
  BornList,
  ListUser,
  cascadeMessage,
  leftReason,
  planCascade,
} from './cascade';

/** «Projects» (id 1) is deleted; every born list below hangs from it. */
const ROOT = 1;

const born = (
  id: number,
  name: string,
  from: number,
  status: BornList['status'] = 'published',
): BornList => ({
  id,
  code: name.toLowerCase().replace(/\s+/g, '_'),
  name,
  status,
  table_name: `cl_${name.toLowerCase().replace(/\s+/g, '_')}`,
  from_list_id: from,
});

const uses = (entries: Array<[number, ListUser[]]>) => new Map(entries);
const projects: ListUser = { id: ROOT, name: 'Projects' };

describe('control lists · deleting a list takes its options lists along', () => {
  describe('planCascade', () => {
    it('takes the options list born from one of its fields', () => {
      const type = born(2, 'Project type', ROOT);
      const plan = planCascade(ROOT, [type], uses([[2, [projects]]]));
      expect(plan.going.map((l) => l.id)).toEqual([2]);
      expect(plan.kept).toEqual([]);
    });

    it('keeps one that another list also uses, and says which', () => {
      const type = born(2, 'Project type', ROOT);
      const plan = planCascade(
        ROOT,
        [type],
        uses([[2, [projects, { id: 9, name: 'Grants' }]]]),
      );
      expect(plan.going).toEqual([]);
      expect(plan.kept).toEqual([{ list: type, by: ['Grants'] }]);
    });

    it('does not count the list itself as a user (a field that points to its own list)', () => {
      const type = born(2, 'Project type', ROOT);
      const plan = planCascade(
        ROOT,
        [type],
        uses([[2, [projects, { id: 2, name: 'Project type' }]]]),
      );
      expect(plan.going.map((l) => l.id)).toEqual([2]);
    });

    it('takes a sibling that only lists going away use, whatever order they come in', () => {
      // «Status» is used by «Project type», born from the same list and going too.
      const status = born(2, 'Status', ROOT);
      const type = born(3, 'Project type', ROOT);
      const plan = planCascade(
        ROOT,
        [status, type],
        uses([
          [2, [projects, { id: 3, name: 'Project type' }]],
          [3, [projects]],
        ]),
      );
      // A list is dropped only after every list that points to it.
      expect(plan.going.map((l) => l.id)).toEqual([3, 2]);
      expect(plan.kept).toEqual([]);
    });

    it('takes the options lists born from the fields of a list that goes (theirs in turn)', () => {
      const type = born(2, 'Project type', ROOT);
      const family = born(3, 'Type family', 2);
      const plan = planCascade(
        ROOT,
        [type, family],
        uses([
          [2, [projects]],
          [3, [{ id: 2, name: 'Project type' }]],
        ]),
      );
      expect(plan.going.map((l) => l.id)).toEqual([2, 3]);
    });

    it('leaves alone what was born from a list that stays', () => {
      const type = born(2, 'Project type', ROOT);
      const family = born(3, 'Type family', 2);
      const plan = planCascade(
        ROOT,
        [type, family],
        uses([
          [2, [projects, { id: 9, name: 'Grants' }]],
          [3, [{ id: 2, name: 'Project type' }]],
        ]),
      );
      expect(plan.going).toEqual([]);
      // Only the direct consequence is reported: «Type family» still has its list.
      expect(plan.kept.map((k) => k.list.id)).toEqual([2]);
    });

    it('names each list that keeps it once, even with two fields pointing to it', () => {
      const type = born(2, 'Project type', ROOT);
      const grants: ListUser = { id: 9, name: 'Grants' };
      const plan = planCascade(
        ROOT,
        [type],
        uses([[2, [projects, grants, grants]]]),
      );
      expect(plan.kept[0].by).toEqual(['Grants']);
    });

    it('has nothing to take when no list was born from its fields', () => {
      expect(planCascade(ROOT, [], uses([]))).toEqual({ going: [], kept: [] });
    });
  });

  describe('leftReason (what the screen says about an options list that stayed)', () => {
    it('keeps the message CLARISA already wrote for a person', () => {
      expect(
        leftReason(
          new BadRequestException(
            'Someone else is changing control lists right now.',
          ),
        ),
      ).toBe('Someone else is changing control lists right now.');
    });

    it('never shows the database error itself', () => {
      const raw = new Error(
        'ER_ROW_IS_REFERENCED_2: Cannot delete or update a parent row: a foreign key constraint fails (`clarisadb`.`cl_fields`)',
      );
      expect(leftReason(raw)).toBe('The database refused it.');
      expect(leftReason('boom')).toBe('The database refused it.');
    });
  });

  describe('cascadeMessage', () => {
    it('is empty when nothing else goes or stays', () => {
      expect(cascadeMessage({ going: [], kept: [] }, new Map())).toBe('');
    });

    it('names the options list that goes and its records', () => {
      const type = born(2, 'Project type', ROOT);
      expect(
        cascadeMessage({ going: [type], kept: [] }, new Map([[2, 3]])),
      ).toBe(
        'It also deletes the options list "Project type" (3 records), created with one of its fields.',
      );
    });

    it('says «no records» instead of «0 records»', () => {
      const type = born(2, 'Project type', ROOT, 'draft');
      expect(cascadeMessage({ going: [type], kept: [] }, new Map())).toBe(
        'It also deletes the options list "Project type" (no records), created with one of its fields.',
      );
    });

    it('lists several, each with its own count', () => {
      const type = born(2, 'Project type', ROOT);
      const status = born(3, 'Status', ROOT, 'draft');
      const family = born(4, 'Type family', 2);
      expect(
        cascadeMessage(
          { going: [type, status, family], kept: [] },
          new Map([
            [2, 1],
            [3, 0],
            [4, 5],
          ]),
        ),
      ).toBe(
        'It also deletes the options lists created with its fields: "Project type" (1 record), "Status" (no records) and "Type family" (5 records).',
      );
    });

    it('says which one stays and why', () => {
      const type = born(2, 'Project type', ROOT);
      expect(
        cascadeMessage(
          { going: [], kept: [{ list: type, by: ['Grants', 'Donors'] }] },
          new Map(),
        ),
      ).toBe(
        'The options list "Project type" stays, because "Grants" and "Donors" also use it.',
      );
    });
  });
});
