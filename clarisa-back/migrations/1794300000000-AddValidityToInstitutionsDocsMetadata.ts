import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The panel's documentation tables are metadata-driven: columns come from
 * hp_clarisa_endpoints.response_json. This migration adds the seven validity
 * and lineage keys that `GET api/institutions` already returns (startDate,
 * endDate, validityStatus, replacedBy, replaces, previousNames,
 * previousAcronyms) to that row, so the documentation stops omitting them.
 *
 * Why the `order` values are computed and not hardcoded: the panel indexes its
 * columns by `order`, and an order that is already taken overwrites that column
 * without any error. The row is admin-panel data that no migration seeds, so
 * its current orders are read first and the new keys are placed after the
 * highest one.
 *
 * Only the dates are hidden from the table (`show_in_table: false`): the
 * table's switch has no `date` case. The other keys follow the same rule and
 * stay out of the table too, except `validityStatus`, a plain string.
 *
 * Additive and idempotent: a key already present in `properties` is left
 * untouched, nothing is renamed or removed. Like the glossary migration, it
 * fails loudly when the row is missing or has no `properties`, because
 * `route` carries no unique index and a silent no-op would leave the deploy
 * green with the documentation unchanged. down() removes only the seven keys.
 */
const ROUTE = 'api/institutions';

const field = (
  type: string,
  columnName: string,
  showInTable: boolean,
  objectType: 'field' | 'list' = 'field',
) => ({
  type,
  properties: null,
  column_name: columnName,
  object_type: objectType,
  show_in_table: showInTable,
});

// Insertion order is the display order.
const NEW_PROPERTIES: Record<string, ReturnType<typeof field>> = {
  startDate: field('string', 'Start date', false),
  endDate: field('string', 'End date', false),
  validityStatus: field('string', 'Validity status', true),
  replacedBy: field('list', 'Replaced by', false, 'list'),
  replaces: field('list', 'Replaces', false, 'list'),
  previousNames: field('list', 'Previous names', false, 'list'),
  previousAcronyms: field('list', 'Previous acronyms', false, 'list'),
};

export class AddValidityToInstitutionsDocsMetadata1794300000000
  implements MigrationInterface
{
  name = 'AddValidityToInstitutionsDocsMetadata1794300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows: { id: number; response_json: unknown }[] =
      await queryRunner.query(
        'SELECT `id`, `response_json` FROM `hp_clarisa_endpoints` WHERE `route` = ?',
        [ROUTE],
      );

    if (rows.length === 0) {
      throw new Error(
        `No row in hp_clarisa_endpoints has route = '${ROUTE}', so the ` +
          'validity fields were not added to the panel documentation. This ' +
          'migration is metadata only and safe to re-run: register the ' +
          'endpoint row and run it again. Failing here on purpose, a silent ' +
          'no-op would leave the deploy green with the fields missing.',
      );
    }

    for (const row of rows) {
      const json =
        typeof row.response_json === 'string'
          ? JSON.parse(row.response_json)
          : row.response_json;
      const properties = (json as any)?.properties;
      if (!properties || typeof properties !== 'object') {
        throw new Error(
          `hp_clarisa_endpoints row ${row.id} (${ROUTE}) has no ` +
            '`response_json.properties`; refusing to guess where the validity ' +
            'fields go.',
        );
      }

      let nextOrder =
        Math.max(
          -1,
          ...Object.values<any>(properties).map((p) =>
            Number.isInteger(p?.order) ? p.order : -1,
          ),
        ) + 1;

      for (const [key, definition] of Object.entries(NEW_PROPERTIES)) {
        if (key in properties) continue;
        await queryRunner.query(
          'UPDATE `hp_clarisa_endpoints` SET `response_json` = JSON_SET(`response_json`, ?, CAST(? AS JSON)) WHERE `id` = ?',
          [
            `$.properties.${key}`,
            JSON.stringify({ ...definition, order: nextOrder }),
            row.id,
          ],
        );
        nextOrder += 1;
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE \`hp_clarisa_endpoints\`
       SET \`response_json\` = JSON_REMOVE(\`response_json\`,
         '$.properties.startDate', '$.properties.endDate',
         '$.properties.validityStatus', '$.properties.replacedBy',
         '$.properties.replaces', '$.properties.previousNames',
         '$.properties.previousAcronyms')
       WHERE \`route\` = ?`,
      [ROUTE],
    );
  }
}
