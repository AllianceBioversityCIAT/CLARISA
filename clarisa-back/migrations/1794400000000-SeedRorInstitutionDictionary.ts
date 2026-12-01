import { MigrationInterface, QueryRunner } from 'typeorm';

/** One CLARISA institution mapped to its ROR record. */
export interface RorMapping {
  /** `institutions.id` (the public `code`). */
  institutionId: number;
  /** Full ROR URI, dereferenceable (never the bare id). */
  uri: string;
  /** Display name of the ROR record. */
  rorName: string;
}

const ROR = 'https://ror.org/';

/**
 * Publishes ROR identifiers (CLR-44) through the existing
 * `institution_dictionary` mechanism: one `sources` row named "ROR" plus one
 * dictionary row per CGIAR institution. No schema change.
 *
 * The list is hand-verified against the ROR API v2
 * (https://api.ror.org/v2/organizations/<id>, checked 2026-12-01), crossing
 * the CLARISA headquarters country (public `GET /api/institutions`,
 * `isHeadquarter = 1`) with the country of the ROR record. ROR models regional
 * offices as separate records (ICRISAT has four active ones, IITA several,
 * CIP two), so no matching is automated: for each center the record of the
 * headquarters country was chosen. Every pair below matches on country.
 *
 * Documented exceptions and decisions:
 *   - 221 (CGIAR System Organization, SMO, ended) and 11605 (System Office,
 *     SO, its successor) deliberately share https://ror.org/04c4bm785. ROR
 *     holds ONE record, "CGIAR" (Montpellier, FR), with "CGIAR System
 *     Organization" as an alias, so for a machine both CLARISA rows remain one
 *     organization. Country FR = FR.
 *   - 49 (Bioversity, Alliance headquarters) and 4086 (Alliance of Bioversity
 *     International & CIAT) deliberately share https://ror.org/04xsxqp89
 *     ("Alliance Bioversity International - CIAT", Rome, IT), which carries
 *     the alias "Bioversity International". ROR also has separate child
 *     records for Bioversity (01a15g348, CO) and CIAT (037wny167, CO); they
 *     are not used because the CLARISA records sit in Italy (HQ), the
 *     Alliance umbrella record. Country IT = IT.
 *   - 8714 (CIFOR-ICRAF, merged) gets NO ROR id: ROR has no record for the
 *     merged entity (only the separate CIFOR and ICRAF ones). A gap is
 *     preferable to an invented mapping.
 *   - 50 (CIMMYT): the headquarters record in ROR is displayed under its
 *     Spanish name; the English-named records are regional offices.
 *   - 88 (ICRAF): ROR relates it to CGIAR as "related", not "parent"; still
 *     the only record of the headquarters country (KE).
 *   - 1273 (ICRISAT): ROR record 0541a3n79 (Patancheru, IN) is the one in the
 *     CLARISA headquarters country; the Kenya, Mali and Ethiopia records are
 *     regional offices and are not used.
 *   - 45 (IITA, NG) and 67 (CIP, PE): the Ibadan and Lima records are the
 *     headquarters; the Nairobi, Kampala, etc. records are regional offices.
 *   - 115 (CIFOR, ID): Bogor record; the Lima and Yaounde ones are offices.
 * The ticket expected 15/17 exact country matches plus 2 exceptions; checked
 * against the live ROR API all 17 pairs match on country, and the judgement
 * calls are the shared records above.
 *
 * Idempotent: the source and every dictionary row are inserted behind
 * NOT EXISTS, and a row is only inserted if its institution exists on the
 * environment. The 1,245 existing Alliance Agresso rows and the other four
 * sources are never touched.
 */
export class SeedRorInstitutionDictionary1794400000000
  implements MigrationInterface
{
  name = 'SeedRorInstitutionDictionary1794400000000';

  static readonly SOURCE_NAME = 'ROR';

  /** Same technical user every seeded row in these tables was created by. */
  static readonly SEED_USER = 3043;

  static readonly MAPPINGS: RorMapping[] = [
    {
      institutionId: 221,
      uri: `${ROR}04c4bm785`,
      rorName: 'CGIAR',
    },
    {
      institutionId: 11605,
      uri: `${ROR}04c4bm785`,
      rorName: 'CGIAR',
    },
    {
      institutionId: 49,
      uri: `${ROR}04xsxqp89`,
      rorName: 'Alliance Bioversity International - CIAT',
    },
    {
      institutionId: 4086,
      uri: `${ROR}04xsxqp89`,
      rorName: 'Alliance Bioversity International - CIAT',
    },
    {
      institutionId: 5,
      uri: `${ROR}0593p4448`,
      rorName: 'International Rice Research Institute',
    },
    {
      institutionId: 45,
      uri: `${ROR}00va88c89`,
      rorName: 'International Institute of Tropical Agriculture',
    },
    {
      institutionId: 50,
      uri: `${ROR}03gvhpa76`,
      rorName: 'Centro Internacional de Mejoramiento de Maíz Y Trigo',
    },
    {
      institutionId: 52,
      uri: `${ROR}040y9br29`,
      rorName: 'Africa Rice Center',
    },
    {
      institutionId: 66,
      uri: `${ROR}01jxjwb74`,
      rorName: 'International Livestock Research Institute',
    },
    {
      institutionId: 67,
      uri: `${ROR}05asvgp75`,
      rorName: 'International Potato Center',
    },
    {
      institutionId: 88,
      uri: `${ROR}01kmz4383`,
      rorName: 'World Agroforestry Centre',
    },
    {
      institutionId: 89,
      uri: `${ROR}03pxz9p87`,
      rorName: 'International Food Policy Research Institute',
    },
    {
      institutionId: 99,
      uri: `${ROR}04bd4pk40`,
      rorName: 'WorldFish',
    },
    {
      institutionId: 115,
      uri: `${ROR}01jbzz330`,
      rorName: 'Center for International Forestry Research',
    },
    {
      institutionId: 172,
      uri: `${ROR}04vpcaw67`,
      rorName: 'International Water Management Institute (IWMI)',
    },
    {
      institutionId: 1273,
      uri: `${ROR}0541a3n79`,
      rorName:
        'International Crops Research Institute for the Semi-Arid Tropics',
    },
    {
      institutionId: 1279,
      uri: `${ROR}02n2syw04`,
      rorName:
        'International Center for Agricultural Research in the Dry Areas',
    },
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cls = SeedRorInstitutionDictionary1794400000000;

    // `name` is TEXT (no unique index), so the guard is an explicit lookup.
    await queryRunner.query(
      `INSERT INTO sources (name, acronym, is_active, created_by)
       SELECT ?, ?, 1, ?
       FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM sources WHERE name = ?)`,
      [cls.SOURCE_NAME, cls.SOURCE_NAME, cls.SEED_USER, cls.SOURCE_NAME],
    );

    for (const m of cls.MAPPINGS) {
      await queryRunner.query(
        `INSERT INTO institution_dictionary
           (institution_source_id, institution_source_name, institution_id,
            source_id, is_active, created_by)
         SELECT ?, ?, i.id, s.id, 1, ?
         FROM institutions i
         JOIN sources s ON s.name = ?
         WHERE i.id = ?
           AND NOT EXISTS (
             SELECT 1 FROM institution_dictionary d
             WHERE d.institution_id = i.id
               AND d.source_id = s.id
               AND d.institution_source_id = ?
           )`,
        [
          m.uri,
          m.rorName,
          cls.SEED_USER,
          cls.SOURCE_NAME,
          m.institutionId,
          m.uri,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const cls = SeedRorInstitutionDictionary1794400000000;

    // Reverse order: the dictionary rows reference the source (FK).
    await queryRunner.query(
      `DELETE d FROM institution_dictionary d
       JOIN sources s ON s.id = d.source_id
       WHERE s.name = ?`,
      [cls.SOURCE_NAME],
    );
    await queryRunner.query(`DELETE FROM sources WHERE name = ?`, [
      cls.SOURCE_NAME,
    ]);
  }
}
