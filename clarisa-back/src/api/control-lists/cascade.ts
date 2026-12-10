import { HttpException } from '@nestjs/common';

/**
 * Deleting a list takes along the options lists created with its fields
 * («Create a new list here»), and theirs in turn (decision of 2026-12-10).
 * Which list was born from which field is recorded in
 * `cl_lists.origin_field_id`, never read from its description. A list chosen
 * with «Use an existing list» has no mark, so it is never taken along.
 *
 * An options list that a list staying behind still uses is kept, as a list
 * of its own: deleting never breaks another list.
 */
export interface BornList {
  id: number;
  code: string;
  name: string;
  status: 'draft' | 'published';
  table_name: string;
  /** The list whose field it was created with. */
  from_list_id: number;
}

/** A list with a field (draft or published) pointing to another list. */
export interface ListUser {
  id: number;
  name: string;
}

export interface CascadePlan {
  /** What goes with the list, in an order that can be dropped: every list after all the lists that point to it. */
  going: BornList[];
  /** Born from a list that goes, but a list that stays uses it. */
  kept: { list: BornList; by: string[] }[];
}

/**
 * `born`: the lists created with a field of `rootId` or of another born list.
 * `users`: for each born list, the lists that point to it. A list pointing to
 * itself does not count. Repeats until nothing changes, so the order of
 * `born` never decides the answer.
 */
export function planCascade(
  rootId: number,
  born: BornList[],
  users: Map<number, ListUser[]>,
): CascadePlan {
  const gone = new Set<number>([rootId]);
  const going: BornList[] = [];
  const others = (b: BornList) =>
    (users.get(b.id) ?? []).filter((u) => u.id !== b.id);

  let changed = true;
  while (changed) {
    changed = false;
    for (const b of born) {
      if (gone.has(b.id) || !gone.has(b.from_list_id)) continue;
      if (others(b).every((u) => gone.has(u.id))) {
        gone.add(b.id);
        going.push(b);
        changed = true;
      }
    }
  }

  const kept = born
    .filter((b) => !gone.has(b.id) && gone.has(b.from_list_id))
    .map((b) => ({
      list: b,
      by: [
        ...new Set(
          others(b)
            .filter((u) => !gone.has(u.id))
            .map((u) => u.name),
        ),
      ],
    }));
  return { going, kept };
}

function records(n: number): string {
  return n === 0 ? 'no records' : `${n} ${n === 1 ? 'record' : 'records'}`;
}

/** "A", "A and B", "A, B and C". */
function and(items: string[]): string {
  return items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** What the delete dialog adds to its message. `rows`: records of each list that goes. */
export function cascadeMessage(
  plan: CascadePlan,
  rows: Map<number, number>,
): string {
  const parts: string[] = [];
  if (plan.going.length === 1) {
    const b = plan.going[0];
    parts.push(
      `It also deletes the options list "${b.name}" (${records(rows.get(b.id) ?? 0)}), created with one of its fields.`,
    );
  } else if (plan.going.length > 1) {
    parts.push(
      `It also deletes the options lists created with its fields: ${and(
        plan.going.map((b) => `"${b.name}" (${records(rows.get(b.id) ?? 0)})`),
      )}.`,
    );
  }
  for (const k of plan.kept) {
    const names = and(k.by.map((n) => `"${n}"`));
    parts.push(
      `The options list "${k.list.name}" stays, because ${names} also ${k.by.length === 1 ? 'uses' : 'use'} it.`,
    );
  }
  return parts.join(' ');
}

/**
 * Why an options list stayed, for the screen: CLARISA's own message when it
 * wrote one for a person, never the database's (it names tables and keys).
 */
export function leftReason(e: unknown): string {
  return e instanceof HttpException ? e.message : 'The database refused it.';
}
