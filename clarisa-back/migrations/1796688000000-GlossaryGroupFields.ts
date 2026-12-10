import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Glossary groups with their own custom fields (Yeck, 2026-12-10).
 *
 * A glossary group is a collection of the `meliaf-taxonomy` scheme flagged
 * `glossary_group = 1`. The collection that already holds the glossary keeps
 * its code `glossary` (the back still running during the deploy reads it by
 * that code, and `GET api/glossary` must not blink) and is shown as
 * `prms-glossary`. Each group declares the custom fields its terms carry in
 * `gc_collection_fields`; a subgroup (`parent_id`) inherits its ancestors'
 * fields. The glossary group gets the existing `portfolios` field, so every
 * term created there carries it, and a new group starts with no field.
 *
 * Step 0 copies the tables this change touches or writes to
 * (`<table>_bak_20261210`, `CREATE TABLE … LIKE` + `INSERT … SELECT` only
 * while empty, the pattern of `BackupGlossaryBeforeTaxonomyCopy`), where the
 * data lives and by the pipeline itself, so no one needs database access.
 *
 * Idempotent on purpose: in MySQL each DDL statement commits on its own, so a
 * run that fails halfway cannot be rolled back; every step checks
 * INFORMATION_SCHEMA or uses NOT EXISTS so a repeated run changes nothing.
 * The old code is unaffected: its entities name their columns and
 * `synchronize` is off, so the new columns and table are invisible to it.
 */
export class GlossaryGroupFields1796688000000 implements MigrationInterface {
  name = 'GlossaryGroupFields1796688000000';

  static readonly SUFFIX = '_bak_20261210';
  static readonly BACKUP_TABLES = [
    'gc_collections',
    'gc_collection_members',
    'gc_fields',
    'gc_concepts',
  ];
  static readonly SCHEME_CODE = 'meliaf-taxonomy';
  static readonly COLLECTION_CODE = 'glossary';
  static readonly LABEL = 'prms-glossary';
  /** Label the copy migration gave the collection (`1793404800000`). */
  static readonly OLD_LABEL = 'Glossary';
  static readonly FIELD_CODE = 'portfolios';

  private async tableExists(
    queryRunner: QueryRunner,
    table: string,
  ): Promise<boolean> {
    const rows: { found: number | string }[] = await queryRunner.query(
      `SELECT COUNT(*) AS found FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table],
    );
    return Number(rows?.[0]?.found ?? 0) > 0;
  }

  private async columnExists(
    queryRunner: QueryRunner,
    table: string,
    column: string,
  ): Promise<boolean> {
    const rows: { found: number | string }[] = await queryRunner.query(
      `SELECT COUNT(*) AS found FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column],
    );
    return Number(rows?.[0]?.found ?? 0) > 0;
  }

  private async backup(queryRunner: QueryRunner) {
    const cls = GlossaryGroupFields1796688000000;
    for (const table of cls.BACKUP_TABLES) {
      if (!(await this.tableExists(queryRunner, table))) continue;
      const copy = `${table}${cls.SUFFIX}`;
      await queryRunner.query(
        `CREATE TABLE IF NOT EXISTS \`${copy}\` LIKE \`${table}\``,
      );
      const rows: { n: number | string }[] = await queryRunner.query(
        `SELECT COUNT(*) AS n FROM \`${copy}\``,
      );
      if (Number(rows?.[0]?.n ?? 0) === 0) {
        await queryRunner.query(
          `INSERT INTO \`${copy}\` SELECT * FROM \`${table}\``,
        );
      }
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cls = GlossaryGroupFields1796688000000;
    await this.backup(queryRunner);

    if (!(await this.tableExists(queryRunner, 'gc_collections'))) return;

    if (
      !(await this.columnExists(
        queryRunner,
        'gc_collections',
        'glossary_group',
      ))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`gc_collections\` ADD COLUMN \`glossary_group\` tinyint NOT NULL DEFAULT 0`,
      );
    }
    if (
      !(await this.columnExists(queryRunner, 'gc_collections', 'parent_id'))
    ) {
      await queryRunner.query(
        `ALTER TABLE \`gc_collections\` ADD COLUMN \`parent_id\` bigint NULL`,
      );
    }
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`gc_collection_fields\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`collection_id\` bigint NOT NULL,
        \`field_id\` bigint NOT NULL,
        \`required\` tinyint NOT NULL DEFAULT 0,
        \`sort\` int NOT NULL DEFAULT 0,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_gc_collection_fields\` (\`collection_id\`, \`field_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await queryRunner.query(
      `UPDATE gc_collections c
         JOIN gc_schemes s ON s.id = c.scheme_id
          SET c.glossary_group = 1, c.label = ?
        WHERE s.code = ? AND c.code = ?
          AND (c.glossary_group <> 1 OR c.label <> ?)`,
      [cls.LABEL, cls.SCHEME_CODE, cls.COLLECTION_CODE, cls.LABEL],
    );

    await queryRunner.query(
      `INSERT INTO gc_collection_fields (collection_id, field_id, required, sort)
       SELECT c.id, f.id, 0, 0
         FROM gc_collections c
         JOIN gc_schemes s ON s.id = c.scheme_id
         JOIN gc_fields f ON f.scheme_id = s.id AND f.code = ?
        WHERE s.code = ? AND c.code = ?
          AND NOT EXISTS (
            SELECT 1 FROM gc_collection_fields x
             WHERE x.collection_id = c.id AND x.field_id = f.id
          )`,
      [cls.FIELD_CODE, cls.SCHEME_CODE, cls.COLLECTION_CODE],
    );
  }

  /**
   * Drops the links table and the two columns and gives the collection its
   * old label back (only if it still has the one this migration set). The
   * backups stay: a rollback never drops a copy; they go away by hand.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const cls = GlossaryGroupFields1796688000000;
    await queryRunner.query(`DROP TABLE IF EXISTS \`gc_collection_fields\``);
    if (!(await this.tableExists(queryRunner, 'gc_collections'))) return;
    await queryRunner.query(
      `UPDATE gc_collections c
         JOIN gc_schemes s ON s.id = c.scheme_id
          SET c.label = ?
        WHERE s.code = ? AND c.code = ? AND c.label = ?`,
      [cls.OLD_LABEL, cls.SCHEME_CODE, cls.COLLECTION_CODE, cls.LABEL],
    );
    if (await this.columnExists(queryRunner, 'gc_collections', 'parent_id')) {
      await queryRunner.query(
        `ALTER TABLE \`gc_collections\` DROP COLUMN \`parent_id\``,
      );
    }
    if (
      await this.columnExists(queryRunner, 'gc_collections', 'glossary_group')
    ) {
      await queryRunner.query(
        `ALTER TABLE \`gc_collections\` DROP COLUMN \`glossary_group\``,
      );
    }
  }
}
