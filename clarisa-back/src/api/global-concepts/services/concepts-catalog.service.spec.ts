import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  ConceptsCatalogService,
  toListValue,
} from './concepts-catalog.service';
import { ConceptsAdminService } from './concepts-admin.service';
import { ConceptGraphLoader } from './concept-graph.loader';
import { FakeManager, fakeDataSource } from '../utils/fake-manager.spec-helper';
import { GcScheme } from '../entities/gc-scheme.entity';
import { GcConcept, GcConceptStatus } from '../entities/gc-concept.entity';
import { GcListValue } from '../entities/gc-list-value.entity';
import {
  GcCollection,
  GcCollectionMember,
} from '../entities/gc-collection.entity';

describe('ConceptsCatalogService', () => {
  let db: FakeManager;
  let service: ConceptsCatalogService;
  let concepts: GcScheme;

  const concept = (scheme: GcScheme, term_id: number, label: string) =>
    db.seed(GcConcept, {
      scheme_id: scheme.id,
      term_id,
      preferred_label: label,
      language: 'en',
      status: GcConceptStatus.APPROVED,
    });

  beforeEach(() => {
    db = new FakeManager();
    concepts = db.seed(GcScheme, { code: 'concepts', title: 'Concepts' });
    db.seed(GcListValue, {
      scope: '',
      list_code: 'term_type',
      value: 'concept',
      label: 'Concept',
      sort: 0,
      is_active: true,
    });
    const ds = fakeDataSource(db);
    service = new ConceptsCatalogService(
      ds,
      new ConceptsAdminService(ds, new ConceptGraphLoader()),
    );
  });

  it('slugs labels like the seed', () => {
    expect(toListValue('IA (ex ante)')).toBe('ia_ex_ante');
  });

  it('creates a collection and keeps members inside its scheme (V33)', async () => {
    const other = db.seed(GcScheme, { code: 'prms', title: 'PRMS' });
    concept(concepts, 1, 'Outcome');
    concept(concepts, 2, 'Output');
    concept(other, 3, 'Foreign');
    await service.createCollection('concepts', {
      code: 'Core',
      label: 'Core terms',
      ordered: true,
    });
    await expect(
      service.createCollection('concepts', { code: 'core', label: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.setMembers('concepts', 'core', { term_ids: [1, 3] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const c = await service.setMembers('concepts', 'core', {
      term_ids: [2, 1, 2],
    });
    expect(c.members.map((m) => m.term_id)).toEqual([2, 1]);
    expect(db.rows(GcCollectionMember).map((m) => m.position)).toEqual([1, 2]);
    await service.deleteCollection('concepts', 'core');
    expect(db.rows(GcCollectionMember)).toHaveLength(0);
    await expect(
      service.updateCollection('concepts', 'core', { label: 'y' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses to rename, fill or delete a glossary group made in the panel', async () => {
    concept(concepts, 1, 'Outcome');
    db.seed(GcCollection, {
      scheme_id: concepts.id,
      code: 'alliance-terms',
      label: 'Alliance terms',
      ordered: false,
      glossary_group: true,
      parent_id: null,
    } as any);
    await expect(
      service.updateCollection('concepts', 'alliance-terms', { label: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);
    // A taxonomy concept put in a group would become a glossary term.
    await expect(
      service.setMembers('concepts', 'alliance-terms', { term_ids: [1] }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.deleteCollection('concepts', 'alliance-terms'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows(GcCollection).map((c) => c.label)).toEqual([
      'Alliance terms',
    ]);
    expect(db.rows(GcCollectionMember)).toHaveLength(0);
  });

  it('adds list values with an immutable slug and refuses duplicates', async () => {
    const v = await service.addListValue('concepts', {
      list_code: 'term_type',
      label: 'Data source',
    });
    expect(v).toMatchObject({ value: 'data_source', sort: 1, shared: false });
    await expect(
      service.addListValue('concepts', {
        list_code: 'term_type',
        label: 'Concept',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.addListValue('concepts', { list_code: 'colour', label: 'Red' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const off = await service.updateListValue('concepts', v.id, {
      is_active: false,
      label: 'Data sources',
    });
    expect(off).toMatchObject({
      value: 'data_source',
      is_active: false,
      label: 'Data sources',
    });
  });

  it('does not let a scheme edit another scheme-scoped value', async () => {
    const row = db.seed(GcListValue, {
      scope: 'prms',
      list_code: 'term_type',
      value: 'kpi',
      label: 'KPI',
      sort: 0,
      is_active: true,
    });
    await expect(
      service.updateListValue('concepts', row.id, { label: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
