import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A curated subset of one scheme that does not touch the hierarchy. */
@Entity('gc_collections')
export class GcCollection {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  scheme_id: number;

  @Column({ type: 'varchar', length: 100 })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  label: string;

  @Column({ type: 'tinyint', default: 0 })
  ordered: boolean;

  /**
   * A group of the glossary panel (2026-12-10): its concepts are glossary
   * terms, written only by `GlossaryStore`. The collection `glossary` is one.
   */
  @Column({ type: 'tinyint', default: 0 })
  glossary_group: boolean;

  /** Parent group of a glossary subgroup, which inherits its fields. */
  @Column({ type: 'bigint', nullable: true })
  parent_id: number | null;
}

/**
 * A custom field a glossary group carries (2026-12-10). The field itself is
 * scheme-wide (`gc_fields`); this link says which group's terms carry it and
 * whether it is required there. `required` lives here and not in
 * `gc_fields.required`, which the taxonomy enforces on every concept.
 */
@Entity('gc_collection_fields')
export class GcCollectionField {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  collection_id: number;

  @Column({ type: 'bigint' })
  field_id: number;

  @Column({ type: 'tinyint', default: 0 })
  required: boolean;

  @Column({ type: 'int', default: 0 })
  sort: number;
}

@Entity('gc_collection_members')
export class GcCollectionMember {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ type: 'bigint' })
  collection_id: number;

  /** Always a concept of the collection's own scheme (V33). */
  @Column({ type: 'bigint' })
  concept_id: number;

  @Column({ type: 'int', nullable: true })
  position: number | null;
}
