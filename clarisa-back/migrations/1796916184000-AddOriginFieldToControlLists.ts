import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Control lists: records which field an options list was created with
 * («Create a new list here» in a relation field), so deleting the list that
 * owns that field takes the options list along (decision of 2026-12-10).
 *
 * Before this column the only trace was the description the engine wrote
 * ("Options of the field … of …"), which a user can edit: the relation is
 * stored, never read from text. Lists that already exist keep NULL and are
 * never taken along: no backfill guesses from the description.
 *
 * `ON DELETE SET NULL`: when the field goes (the field alone is deleted, or
 * its list), the options list stays as a list of its own.
 *
 * Strictly additive and idempotent: one nullable column, its index and its
 * foreign key; nothing existing is renamed or changed. down() removes them.
 */
const TABLE = 'cl_lists';
const COLUMN = 'origin_field_id';
const INDEX = 'ix_cl_lists_origin';
const FK = 'fk_cl_lists_origin';

export class AddOriginFieldToControlLists1796916184000
  implements MigrationInterface
{
  name = 'AddOriginFieldToControlLists1796916184000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.has(queryRunner, 'COLUMNS', 'COLUMN_NAME', COLUMN))) {
      await queryRunner.query(
        `ALTER TABLE ${TABLE} ADD COLUMN ${COLUMN} BIGINT NULL AFTER owner_role_id`,
      );
    }
    if (!(await this.has(queryRunner, 'STATISTICS', 'INDEX_NAME', INDEX))) {
      await queryRunner.query(
        `ALTER TABLE ${TABLE} ADD KEY ${INDEX} (${COLUMN})`,
      );
    }
    if (
      !(await this.has(queryRunner, 'TABLE_CONSTRAINTS', 'CONSTRAINT_NAME', FK))
    ) {
      await queryRunner.query(
        `ALTER TABLE ${TABLE} ADD CONSTRAINT ${FK} FOREIGN KEY (${COLUMN}) REFERENCES cl_fields (id) ON DELETE SET NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      await this.has(queryRunner, 'TABLE_CONSTRAINTS', 'CONSTRAINT_NAME', FK)
    ) {
      await queryRunner.query(`ALTER TABLE ${TABLE} DROP FOREIGN KEY ${FK}`);
    }
    if (await this.has(queryRunner, 'STATISTICS', 'INDEX_NAME', INDEX)) {
      await queryRunner.query(`ALTER TABLE ${TABLE} DROP INDEX ${INDEX}`);
    }
    if (await this.has(queryRunner, 'COLUMNS', 'COLUMN_NAME', COLUMN)) {
      await queryRunner.query(`ALTER TABLE ${TABLE} DROP COLUMN ${COLUMN}`);
    }
  }

  /** Is this column / index / constraint already on `cl_lists`? */
  private async has(
    queryRunner: QueryRunner,
    view: 'COLUMNS' | 'STATISTICS' | 'TABLE_CONSTRAINTS',
    column: 'COLUMN_NAME' | 'INDEX_NAME' | 'CONSTRAINT_NAME',
    name: string,
  ): Promise<boolean> {
    const rows = await queryRunner.query(
      `SELECT 1 FROM information_schema.${view}
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND ${column} = ?
        LIMIT 1`,
      [TABLE, name],
    );
    return rows.length > 0;
  }
}
