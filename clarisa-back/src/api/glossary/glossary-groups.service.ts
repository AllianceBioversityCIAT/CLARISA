import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  DEFAULT_SCHEME_CODE,
  GLOSSARY_COLLECTION_CODE,
} from '../global-concepts/global-concepts.config';
import {
  GcCollection,
  GcCollectionField,
  GcCollectionMember,
} from '../global-concepts/entities/gc-collection.entity';
import {
  GcField,
  GcFieldType,
} from '../global-concepts/entities/gc-field.entity';
import { GcListValue } from '../global-concepts/entities/gc-list-value.entity';
import { GcScheme } from '../global-concepts/entities/gc-scheme.entity';
import { ConceptsFieldsService } from '../global-concepts/services/concepts-fields.service';
import {
  ConceptsCatalogService,
  toListValue,
} from '../global-concepts/services/concepts-catalog.service';
import { ConceptsAdminService } from '../global-concepts/services/concepts-admin.service';
import {
  FIELD_CODE,
  isReservedExtraKey,
  mergeExtra,
} from '../global-concepts/utils/custom-fields';
import { Portfolio } from '../portfolio/entities/portfolio.entity';
import { UserData } from '../../shared/interfaces/user-data';
import { User } from '../user/entities/user.entity';
import { GlossaryAuditUserDto } from './dto/glossary-admin.dto';
import { Glossary } from './entities/glossary.entity';
import { GLOSSARY_PORTFOLIOS_KEY, GlossaryStore } from './glossary-store';
import {
  AddGroupFieldDto,
  CreateGlossaryGroupDto,
  CreateGroupTermDto,
  EffectiveFieldDto,
  FieldListDto,
  GlossaryGroupDto,
  GroupTermDto,
  NewGroupFieldDto,
  SchemeFieldDto,
  UpdateGlossaryGroupDto,
  UpdateGroupFieldDto,
  UpdateGroupTermDto,
} from './dto/glossary-groups.dto';

/** Deepest a subgroup may sit: group → subgroup → sub-subgroup. */
export const GLOSSARY_GROUP_MAX_DEPTH = 3;
/** Codes no new group may take: the glossary itself and its shown name. */
export const RESERVED_GROUP_CODES = [GLOSSARY_COLLECTION_CODE, 'prms-glossary'];
/** Same shape the taxonomy accepts for a collection code. */
const GROUP_CODE = /^[a-z0-9][a-z0-9_-]{0,99}$/;
const LIST_TYPES = [GcFieldType.LIST, GcFieldType.MULTI_LIST];

const slug = (label: string, sep: '-' | '_') =>
  (label ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, sep)
    .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');

const norm = (v: string | null | undefined) =>
  (v ?? '').replace(/\s+/g, ' ').trim();

const isLocked = (groupCode: string, fieldCode: string) =>
  groupCode === GLOSSARY_COLLECTION_CODE &&
  fieldCode === GLOSSARY_PORTFOLIOS_KEY;

/**
 * Groups of the glossary panel (Yeck, 2026-12-10): a group is a collection of
 * the taxonomy flagged `glossary_group`; it declares the custom fields its
 * terms carry (`gc_collection_fields`) and a subgroup inherits the fields of
 * its ancestors. `glossary` (shown as prms-glossary) is the group of the
 * existing glossary and carries `portfolios`; a new group starts empty.
 *
 * Terms are written through `GlossaryStore` naming the group on every call,
 * so a term never leaves its group and `GET api/glossary` keeps serving only
 * `glossary`. The `glossary` terms keep being created and edited through the
 * existing panel routes (versions per portfolio, merge, bulk); here they only
 * get their custom-field values (`PUT …/extra`).
 */
@Injectable()
export class GlossaryGroupsService {
  constructor(
    private readonly _dataSource: DataSource,
    private readonly _store: GlossaryStore,
    private readonly _fields: ConceptsFieldsService,
    private readonly _catalog: ConceptsCatalogService,
    private readonly _concepts: ConceptsAdminService,
  ) {}

  // ---------------------------------------------------------------- groups

  private async scheme(manager: EntityManager): Promise<GcScheme> {
    const scheme = await manager.findOne(GcScheme, {
      where: { code: DEFAULT_SCHEME_CODE },
    });
    if (!scheme)
      throw new NotFoundException(
        `The scheme ${DEFAULT_SCHEME_CODE} does not exist`,
      );
    return scheme;
  }

  /**
   * The scheme row, locked for this transaction (`SELECT … FOR UPDATE`).
   * Every write takes it first, so two submits of the same form run one after
   * the other: the second sees the first's term, group or link and answers
   * 409 instead of writing a duplicate (Fable review 2026-12-10).
   */
  private lockedScheme(manager: EntityManager): Promise<GcScheme> {
    return this._concepts.lockScheme(manager, DEFAULT_SCHEME_CODE);
  }

  /** Runs a write transaction; a unique-key refusal becomes 409, never 500. */
  private write<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this._dataSource.transaction(work).catch((err: unknown) => {
      const e = err as {
        code?: string;
        errno?: number;
        driverError?: { code?: string; errno?: number };
      };
      const code = e?.code ?? e?.driverError?.code;
      const errno = e?.errno ?? e?.driverError?.errno;
      if (code === 'ER_DUP_ENTRY' || errno === 1062)
        throw new ConflictException(
          'That record already exists (it was probably just saved)',
        );
      throw err;
    });
  }

  private async groupsOf(
    manager: EntityManager,
    scheme: GcScheme,
  ): Promise<GcCollection[]> {
    const rows = await manager.find(GcCollection, {
      where: { scheme_id: scheme.id },
    });
    return rows.filter(
      (c) => !!Number(c.glossary_group) || c.code === GLOSSARY_COLLECTION_CODE,
    );
  }

  private async groupByCode(
    manager: EntityManager,
    scheme: GcScheme,
    code: string,
  ): Promise<{ group: GcCollection; groups: GcCollection[] }> {
    const groups = await this.groupsOf(manager, scheme);
    const group = groups.find(
      (g) => g.code === (code ?? '').trim().toLowerCase(),
    );
    if (!group)
      throw new NotFoundException(`Glossary group "${code}" was not found`);
    return { group, groups };
  }

  /** The group then its ancestors, nearest first; stops on a broken or looping chain. */
  private chain(groups: GcCollection[], group: GcCollection): GcCollection[] {
    const byId = new Map(groups.map((g) => [Number(g.id), g]));
    const out: GcCollection[] = [];
    const seen = new Set<number>();
    let current: GcCollection | undefined = group;
    while (current && !seen.has(Number(current.id))) {
      seen.add(Number(current.id));
      out.push(current);
      current =
        current.parent_id === null || current.parent_id === undefined
          ? undefined
          : byId.get(Number(current.parent_id));
    }
    return out;
  }

  /**
   * Fields a group's terms carry: those of its ancestors (root first) then
   * its own. A field linked at two levels counts once, with the link nearest
   * to the group (its `required`).
   */
  private async effectiveFields(
    manager: EntityManager,
    scheme: GcScheme,
    groups: GcCollection[],
    group: GcCollection,
  ): Promise<EffectiveFieldDto[]> {
    const chain = this.chain(groups, group);
    const links = await manager.find(GcCollectionField, {
      where: { collection_id: In(chain.map((g) => Number(g.id))) },
    });
    if (!links.length) return [];
    const fields = await manager.find(GcField, {
      where: { id: In(links.map((l) => Number(l.field_id))), is_active: true },
    });
    const fieldById = new Map(fields.map((f) => [Number(f.id), f]));
    const level = new Map(chain.map((g, i) => [Number(g.id), i]));
    const codeOf = new Map(chain.map((g) => [Number(g.id), g.code]));
    // Nearest link per field.
    const nearest = new Map<number, GcCollectionField>();
    for (const link of links) {
      const fid = Number(link.field_id);
      const prev = nearest.get(fid);
      if (
        !prev ||
        level.get(Number(link.collection_id))! <
          level.get(Number(prev.collection_id))!
      )
        nearest.set(fid, link);
    }
    const ordered = [...nearest.values()]
      .filter((l) => fieldById.has(Number(l.field_id)))
      .sort(
        (a, b) =>
          level.get(Number(b.collection_id))! -
            level.get(Number(a.collection_id))! ||
          (a.sort ?? 0) - (b.sort ?? 0) ||
          Number(a.id) - Number(b.id),
      );
    const listCodes = [
      ...new Set(
        ordered
          .map((l) => fieldById.get(Number(l.field_id))!)
          .filter((f) => LIST_TYPES.includes(f.type) && f.list_code)
          .map((f) => f.list_code as string),
      ),
    ];
    const values = listCodes.length
      ? await manager.find(GcListValue, {
          where: {
            list_code: In(listCodes),
            scope: In(['', scheme.code]),
            is_active: true,
          },
        })
      : [];
    return ordered.map((link) => {
      const f = fieldById.get(Number(link.field_id))!;
      const from = Number(link.collection_id);
      return {
        id: Number(f.id),
        code: f.code,
        label: f.label,
        type: f.type,
        list_code: f.list_code ?? null,
        help: f.help ?? null,
        required: !!Number(link.required),
        inherited_from: from === Number(group.id) ? null : codeOf.get(from)!,
        locked: isLocked(codeOf.get(from)!, f.code),
        options: LIST_TYPES.includes(f.type)
          ? values
              .filter((v) => v.list_code === f.list_code)
              .sort(
                (a, b) =>
                  (a.sort ?? 0) - (b.sort ?? 0) ||
                  a.label.localeCompare(b.label),
              )
              .map((v) => ({ value: v.value, label: v.label }))
          : [],
      };
    });
  }

  private async present(
    manager: EntityManager,
    scheme: GcScheme,
    groups: GcCollection[],
    group: GcCollection,
  ): Promise<GlossaryGroupDto> {
    const chain = this.chain(groups, group);
    const parent =
      group.parent_id === null || group.parent_id === undefined
        ? undefined
        : groups.find((g) => Number(g.id) === Number(group.parent_id));
    return {
      id: Number(group.id),
      code: group.code,
      label: group.label,
      parent_code: parent?.code ?? null,
      depth: chain.length,
      term_count: await manager.count(GcCollectionMember, {
        where: { collection_id: group.id },
      }),
      is_default: group.code === GLOSSARY_COLLECTION_CODE,
      fields: await this.effectiveFields(manager, scheme, groups, group),
    };
  }

  async listGroups(): Promise<GlossaryGroupDto[]> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const groups = await this.groupsOf(manager, scheme);
    const out: GlossaryGroupDto[] = [];
    for (const g of groups)
      out.push(await this.present(manager, scheme, groups, g));
    // The glossary first, then by name; a subgroup right after its parent.
    const byCode = new Map(out.map((g) => [g.code, g]));
    const path = (g: GlossaryGroupDto): string[] => {
      const names: string[] = [];
      let current: GlossaryGroupDto | undefined = g;
      const seen = new Set<string>();
      while (current && !seen.has(current.code)) {
        seen.add(current.code);
        names.unshift(
          current.is_default ? '\u0000' : current.label.toLowerCase(),
        );
        current = current.parent_code
          ? byCode.get(current.parent_code)
          : undefined;
      }
      return names;
    };
    return out.sort((a, b) => {
      const pa = path(a);
      const pb = path(b);
      for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
        const c = pa[i].localeCompare(pb[i]);
        if (c) return c;
      }
      return pa.length - pb.length;
    });
  }

  async getGroup(code: string): Promise<GlossaryGroupDto> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const { group, groups } = await this.groupByCode(manager, scheme, code);
    return this.present(manager, scheme, groups, group);
  }

  async createGroup(dto: CreateGlossaryGroupDto): Promise<GlossaryGroupDto> {
    const label = norm(dto.label);
    if (!label) throw new BadRequestException('The group name is required');
    return this.write(async (manager) => {
      const scheme = await this.lockedScheme(manager);
      const groups = await this.groupsOf(manager, scheme);
      const code = slug(label, '-');
      if (!GROUP_CODE.test(code))
        throw new BadRequestException(
          'The group name needs at least one letter or digit',
        );
      if (RESERVED_GROUP_CODES.includes(code))
        throw new ConflictException(
          `"${code}" is reserved for the PRMS glossary`,
        );
      const clash = await manager.findOne(GcCollection, {
        where: { scheme_id: scheme.id, code },
      });
      if (clash)
        throw new ConflictException(
          `A group or collection "${code}" already exists`,
        );
      let parent: GcCollection | undefined;
      if (dto.parent_code) {
        parent = groups.find(
          (g) => g.code === dto.parent_code.trim().toLowerCase(),
        );
        if (!parent)
          throw new BadRequestException(
            `The parent group "${dto.parent_code}" was not found`,
          );
        if (this.chain(groups, parent).length >= GLOSSARY_GROUP_MAX_DEPTH)
          throw new BadRequestException(
            `Subgroups go at most ${GLOSSARY_GROUP_MAX_DEPTH} levels deep`,
          );
      }
      const saved = await manager.save(
        GcCollection,
        manager.create(GcCollection, {
          scheme_id: scheme.id,
          code,
          label,
          ordered: false,
          glossary_group: true,
          parent_id: parent ? Number(parent.id) : null,
        }),
      );
      return this.present(manager, scheme, [...groups, saved], saved);
    });
  }

  async renameGroup(
    code: string,
    dto: UpdateGlossaryGroupDto,
  ): Promise<GlossaryGroupDto> {
    const label = norm(dto.label);
    if (!label) throw new BadRequestException('The group name cannot be empty');
    return this._dataSource.transaction(async (manager) => {
      const scheme = await this.scheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      group.label = label;
      await manager.save(GcCollection, group);
      return this.present(manager, scheme, groups, group);
    });
  }

  // ---------------------------------------------------------------- fields

  async schemeFields(): Promise<SchemeFieldDto[]> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const rows = await manager.find(GcField, {
      where: { scheme_id: scheme.id, is_active: true },
    });
    return rows
      .filter((f) => f.type !== GcFieldType.TERM_LINK)
      .sort(
        (a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.code.localeCompare(b.code),
      )
      .map((f) => ({
        id: Number(f.id),
        code: f.code,
        label: f.label,
        type: f.type,
        list_code: f.list_code ?? null,
        help: f.help ?? null,
      }));
  }

  async fieldLists(): Promise<FieldListDto[]> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const rows = await manager.find(GcListValue, {
      where: { scope: In(['', scheme.code]), is_active: true },
    });
    const count = new Map<string, number>();
    for (const r of rows)
      count.set(r.list_code, (count.get(r.list_code) ?? 0) + 1);
    return [...count.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, n]) => ({ code, label: code, count: n }));
  }

  /** Creates the field (and the list of its options) in the scheme, not required there. */
  private async createSchemeField(dto: NewGroupFieldDto): Promise<string> {
    if (dto.type === GcFieldType.TERM_LINK)
      throw new BadRequestException(
        'Term link fields are not offered in the glossary',
      );
    const code = (dto.code?.trim() || slug(dto.label, '_')).toLowerCase();
    if (!FIELD_CODE.test(code))
      throw new BadRequestException(
        'The field code must start with a letter and use only lower-case letters, digits and _ (max 50)',
      );
    if (isReservedExtraKey(code))
      throw new BadRequestException(`"${code}" is a reserved name`);
    // Checked before any list value is written: a clash found later by
    // ConceptsFieldsService.create would leave an orphan list behind.
    {
      const manager = this._dataSource.manager;
      const scheme = await this.scheme(manager);
      const clash = await manager.findOne(GcField, {
        where: { scheme_id: scheme.id, code },
      });
      if (clash)
        throw new ConflictException(
          `The field "${code}" already exists${Number(clash.is_active) ? ': add it as an existing field' : ' (inactive)'}`,
        );
    }
    let listCode: string | undefined;
    if (LIST_TYPES.includes(dto.type)) {
      // First spelling wins. Repeats are judged by the value the catalog
      // stores (`toListValue`: "In review" and "In-review" are one value), so
      // the loop below never stops halfway on a clash; labels that give no
      // value are dropped.
      const seen = new Set<string>();
      const options = (dto.options ?? [])
        .map((o) => norm(o))
        .filter((o) => {
          const value = o ? toListValue(o) : '';
          if (!value || seen.has(value)) return false;
          seen.add(value);
          return true;
        });
      if (options.length && dto.list_code)
        throw new BadRequestException(
          'Send the options of a new list or an existing list_code, not both',
        );
      if (options.length) {
        listCode = code;
        const manager = this._dataSource.manager;
        const scheme = await this.scheme(manager);
        const taken = await manager.count(GcListValue, {
          where: { list_code: listCode, scope: In(['', scheme.code]) },
        });
        if (taken)
          throw new ConflictException(
            `A list "${listCode}" already exists: pick it as an existing list`,
          );
        for (const label of options) {
          await this._catalog.addListValue(DEFAULT_SCHEME_CODE, {
            list_code: listCode,
            label,
            new_list: true,
          });
        }
      } else if (dto.list_code) {
        listCode = dto.list_code.trim().toLowerCase();
      } else {
        throw new BadRequestException(
          'A list field needs its options or an existing list',
        );
      }
    } else if (dto.list_code || dto.options?.length) {
      throw new BadRequestException('Only list fields take options');
    }
    await this._fields.create(DEFAULT_SCHEME_CODE, {
      code,
      label: norm(dto.label),
      type: dto.type,
      list_code: listCode,
      required: false,
      is_public: true,
      help: dto.help,
    });
    return code;
  }

  async addField(
    code: string,
    dto: AddGroupFieldDto,
  ): Promise<EffectiveFieldDto[]> {
    // Resolve the group first, so a typo never leaves a field behind.
    await this.getGroup(code);
    const fieldCode = dto.create
      ? await this.createSchemeField(dto.create)
      : (dto.field_code ?? '').trim().toLowerCase();
    const required = dto.create
      ? dto.create.required === true
      : dto.required === true;
    return this.write(async (manager) => {
      const scheme = await this.lockedScheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      const field = await manager.findOne(GcField, {
        where: { scheme_id: scheme.id, code: fieldCode },
      });
      if (!field || !Number(field.is_active))
        throw new BadRequestException(
          `There is no active field "${fieldCode}"`,
        );
      if (field.type === GcFieldType.TERM_LINK)
        throw new BadRequestException(
          'Term link fields are not offered in the glossary',
        );
      const current = await this.effectiveFields(
        manager,
        scheme,
        groups,
        group,
      );
      const already = current.find((f) => f.code === fieldCode);
      if (already)
        throw new ConflictException(
          already.inherited_from
            ? `"${fieldCode}" already comes from ${already.inherited_from}`
            : `"${fieldCode}" is already a field of this group`,
        );
      const own = await manager.find(GcCollectionField, {
        where: { collection_id: group.id },
      });
      await manager.save(
        GcCollectionField,
        manager.create(GcCollectionField, {
          collection_id: Number(group.id),
          field_id: Number(field.id),
          required,
          sort: own.reduce((m, l) => Math.max(m, Number(l.sort ?? 0)), -1) + 1,
        }),
      );
      return this.effectiveFields(manager, scheme, groups, group);
    });
  }

  private async ownLink(
    manager: EntityManager,
    scheme: GcScheme,
    groups: GcCollection[],
    group: GcCollection,
    fieldCode: string,
  ): Promise<{ link: GcCollectionField; field: EffectiveFieldDto }> {
    const fields = await this.effectiveFields(manager, scheme, groups, group);
    const field = fields.find(
      (f) => f.code === (fieldCode ?? '').toLowerCase(),
    );
    if (!field)
      throw new NotFoundException(
        `"${fieldCode}" is not a field of this group`,
      );
    if (field.inherited_from)
      throw new ConflictException(
        `"${field.code}" comes from ${field.inherited_from}: edit it in that group`,
      );
    const link = await manager.findOne(GcCollectionField, {
      where: { collection_id: group.id, field_id: field.id },
    });
    return { link, field };
  }

  async updateField(
    code: string,
    fieldCode: string,
    dto: UpdateGroupFieldDto,
  ): Promise<EffectiveFieldDto[]> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const { group, groups } = await this.groupByCode(manager, scheme, code);
    const { link, field } = await this.ownLink(
      manager,
      scheme,
      groups,
      group,
      fieldCode,
    );
    if (field.locked && (dto.label !== undefined || dto.help !== undefined))
      throw new ConflictException(
        `The ${field.code} field of the PRMS glossary keeps its name and help`,
      );
    if (dto.label !== undefined || dto.help !== undefined)
      await this._fields.update(DEFAULT_SCHEME_CODE, field.id, {
        ...(dto.label !== undefined ? { label: dto.label } : {}),
        ...(dto.help !== undefined ? { help: dto.help } : {}),
      });
    if (dto.required !== undefined) {
      link.required = dto.required;
      await manager.save(GcCollectionField, link);
    }
    return this.effectiveFields(manager, scheme, groups, group);
  }

  async removeField(
    code: string,
    fieldCode: string,
  ): Promise<EffectiveFieldDto[]> {
    return this._dataSource.transaction(async (manager) => {
      const scheme = await this.scheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      const { link, field } = await this.ownLink(
        manager,
        scheme,
        groups,
        group,
        fieldCode,
      );
      if (field.locked)
        throw new ConflictException(
          `The ${field.code} field cannot be removed from the PRMS glossary`,
        );
      // The values already stored stay in each term; the field stops being shown.
      await manager.delete(GcCollectionField, { id: link.id });
      return this.effectiveFields(manager, scheme, groups, group);
    });
  }

  // ----------------------------------------------------------------- terms

  private toTermDto(
    groupCode: string,
    g: Glossary,
    extra: Record<string, unknown>,
    fields: EffectiveFieldDto[],
    users: Map<number, GlossaryAuditUserDto>,
  ): GroupTermDto {
    const shown = new Set(
      fields.map((f) => f.code).filter((c) => c !== GLOSSARY_PORTFOLIOS_KEY),
    );
    const at = g.auditableFields?.updated_at ?? g.auditableFields?.created_at;
    return {
      id: Number(g.id),
      term: g.title,
      definition: g.definition,
      source: g.source ?? null,
      source_url: g.sourceUrl ?? null,
      reference_date: g.referenceDate
        ? String(g.referenceDate).slice(0, 10)
        : null,
      alternative_labels: g.alternativeLabels,
      is_active: !!g.auditableFields?.is_active,
      last_modified_at: at ? new Date(at).toISOString() : null,
      last_modified_by: users.get(this.lastModifiedById(g)) ?? null,
      group_code: groupCode,
      extra: Object.fromEntries(
        Object.entries(extra ?? {}).filter(([k]) => shown.has(k)),
      ),
      portfolios: fields.some((f) => f.code === GLOSSARY_PORTFOLIOS_KEY)
        ? g.portfolios
        : [],
    };
  }

  /**
   * The user behind the last change: `updated_by`, or the creator when nobody
   * edited the term since. Same rule as the glossary admin list.
   */
  private lastModifiedById(g: Glossary): number {
    return Number(
      g.auditableFields?.updated_by ?? g.auditableFields?.created_by,
    );
  }

  /** The authors of the last change of every term, in one query. */
  private async auditUsers(
    manager: EntityManager,
    terms: Glossary[],
  ): Promise<Map<number, GlossaryAuditUserDto>> {
    const ids = [
      ...new Set(
        terms
          .map((t) => this.lastModifiedById(t))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ];
    if (!ids.length) return new Map();
    const users = await manager.find(User, {
      where: { id: In(ids) },
      select: { id: true, first_name: true, last_name: true, email: true },
    });
    return new Map(
      (users ?? []).map((u) => [
        Number(u.id),
        {
          id: Number(u.id),
          name:
            [u.first_name, u.last_name]
              .filter((part) => !!part?.trim())
              .join(' ')
              .trim() || u.email,
          email: u.email,
        },
      ]),
    );
  }

  /** One term as the API returns it, read back after a write. */
  private async readTerm(
    manager: EntityManager,
    groupCode: string,
    id: number,
    fields: EffectiveFieldDto[],
  ): Promise<GroupTermDto> {
    const g = await this._store.byIdIn(groupCode, id, manager);
    return this.toTermDto(
      groupCode,
      g,
      (await this._store.extraIn(groupCode, id, manager)) ?? {},
      fields,
      await this.auditUsers(manager, [g]),
    );
  }

  async listTerms(
    code: string,
    show: 'all' | 'active' | 'inactive' = 'all',
  ): Promise<GroupTermDto[]> {
    const manager = this._dataSource.manager;
    const scheme = await this.scheme(manager);
    const { group, groups } = await this.groupByCode(manager, scheme, code);
    const fields = await this.effectiveFields(manager, scheme, groups, group);
    const terms = await this._store.allIn(group.code, manager);
    const extras = await this._store.extrasIn(group.code, manager);
    const shown = terms.filter(
      (t) =>
        show === 'all' ||
        !!t.auditableFields?.is_active === (show === 'active'),
    );
    const users = await this.auditUsers(manager, shown);
    return shown.map((t) =>
      this.toTermDto(
        group.code,
        t,
        extras.get(Number(t.id)) ?? {},
        fields,
        users,
      ),
    );
  }

  /** What `mergeExtra` validates against: the group's fields, `required` from the link. */
  private async extraContext(
    manager: EntityManager,
    scheme: GcScheme,
    fields: EffectiveFieldDto[],
  ) {
    const defs = fields
      .filter(
        (f) =>
          f.code !== GLOSSARY_PORTFOLIOS_KEY &&
          f.type !== GcFieldType.TERM_LINK,
      )
      .map((f) =>
        Object.assign(new GcField(), {
          id: f.id,
          code: f.code,
          label: f.label,
          type: f.type,
          list_code: f.list_code,
          required: f.required,
          is_active: true,
        }),
      );
    return {
      fields: defs,
      lists: await this._concepts.loadLists(manager, scheme),
      concepts: new Map(),
    };
  }

  /** Portfolios only where the group carries the field; ids must exist. */
  private async checkPortfolios(
    manager: EntityManager,
    fields: EffectiveFieldDto[],
    ids: number[] | undefined,
    creating: boolean,
  ): Promise<number[] | undefined> {
    const field = fields.find((f) => f.code === GLOSSARY_PORTFOLIOS_KEY);
    if (ids === undefined) {
      if (creating && field?.required)
        throw new BadRequestException(
          `${field.label} is required in this group`,
        );
      return undefined;
    }
    const wanted = [...new Set(ids.map(Number))];
    if (!field) {
      if (wanted.length)
        throw new BadRequestException('This group does not carry portfolios');
      return undefined;
    }
    if (field.required && !wanted.length)
      throw new BadRequestException(`${field.label} is required in this group`);
    if (wanted.length) {
      const found = await manager.find(Portfolio, {
        where: { id: In(wanted) },
      });
      const known = new Set(found.map((p) => Number(p.id)));
      const missing = wanted.filter((id) => !known.has(id));
      if (missing.length)
        throw new BadRequestException(
          `Unknown portfolio id(s): ${missing.join(', ')}`,
        );
    }
    return wanted;
  }

  /** `glossary` terms are created and edited by the existing panel routes. */
  private refuseDefault(group: GcCollection) {
    if (group.code === GLOSSARY_COLLECTION_CODE)
      throw new ConflictException(
        'PRMS glossary terms are created and edited from api/glossary/admin/terms; only their custom fields are set here',
      );
  }

  private async assertTitleFree(
    manager: EntityManager,
    groupCode: string,
    title: string,
    excludeId?: number,
  ) {
    const key = title.toLowerCase();
    const clash = (await this._store.allIn(groupCode, manager)).find(
      (t) =>
        norm(t.title).toLowerCase() === key &&
        (excludeId === undefined || Number(t.id) !== Number(excludeId)),
    );
    if (clash)
      throw new ConflictException(
        `The term "${title}" already exists in this group (record ${clash.id})`,
      );
  }

  private labels(raw: string[] | undefined, title: string): string | null {
    const seen = new Set<string>([title.toLowerCase()]);
    const clean: string[] = [];
    for (const label of (raw ?? []).map((l) => norm(l))) {
      if (!label || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      clean.push(label);
    }
    return clean.length ? JSON.stringify(clean) : null;
  }

  private text(v: string | undefined): string | null {
    const t = (v ?? '').trim();
    return t ? t : null;
  }

  async createTerm(
    code: string,
    dto: CreateGroupTermDto,
    user: UserData,
  ): Promise<GroupTermDto> {
    const title = norm(dto.term);
    const definition = (dto.definition ?? '').trim();
    if (!title) throw new BadRequestException('The term is required');
    if (!definition)
      throw new BadRequestException('The definition is required');
    return this.write(async (manager) => {
      const scheme = await this.lockedScheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      this.refuseDefault(group);
      const fields = await this.effectiveFields(manager, scheme, groups, group);
      const portfolios = await this.checkPortfolios(
        manager,
        fields,
        dto.portfolio_ids ?? undefined,
        true,
      );
      const extra = mergeExtra(
        await this.extraContext(manager, scheme, fields),
        {},
        dto.extra ?? {},
        true,
      );
      await this.assertTitleFree(manager, group.code, title);
      const g = manager.create(Glossary, {
        title,
        definition,
        source: this.text(dto.source),
        sourceUrl: this.text(dto.source_url),
        referenceDate: this.text(dto.reference_date),
        alternative_labels: this.labels(dto.alternative_labels, title),
        show_in_dashboard: false,
      });
      g.auditableFields = {
        ...(g.auditableFields ?? {}),
        is_active: true,
        created_by: user?.userId,
      } as Glossary['auditableFields'];
      await this._store.saveIn(group.code, g, manager, user);
      const id = Number(g.id);
      await this._store.setExtraIn(group.code, id, extra, manager, user);
      if (portfolios?.length)
        await this._store.setPortfoliosIn(
          group.code,
          id,
          portfolios,
          manager,
          user,
        );
      return this.readTerm(manager, group.code, id, fields);
    });
  }

  async updateTerm(
    code: string,
    id: number,
    dto: UpdateGroupTermDto,
    user: UserData,
  ): Promise<GroupTermDto> {
    // `null` means "not sent", like an absent key: class-validator lets it
    // through @IsOptional, and it must never clear a required value nor
    // deactivate the term (Fable review 2026-12-10).
    return this.write(async (manager) => {
      const scheme = await this.lockedScheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      this.refuseDefault(group);
      const g = await this._store.byIdIn(group.code, id, manager);
      if (!g)
        throw new NotFoundException(
          `Glossary term ${id} was not found in ${code}`,
        );
      const fields = await this.effectiveFields(manager, scheme, groups, group);
      const portfolios = await this.checkPortfolios(
        manager,
        fields,
        dto.portfolio_ids ?? undefined,
        false,
      );
      if (dto.term != null) {
        const title = norm(dto.term);
        if (!title) throw new BadRequestException('The term cannot be empty');
        await this.assertTitleFree(manager, group.code, title, id);
        g.title = title;
      }
      if (dto.definition != null) {
        if (!dto.definition.trim())
          throw new BadRequestException('The definition cannot be empty');
        g.definition = dto.definition.trim();
      }
      if (dto.source != null) g.source = this.text(dto.source);
      if (dto.source_url != null) g.sourceUrl = this.text(dto.source_url);
      if (dto.reference_date != null)
        g.referenceDate = this.text(dto.reference_date);
      if (dto.alternative_labels != null)
        g.alternative_labels = this.labels(dto.alternative_labels, g.title);
      if (dto.is_active != null)
        g.auditableFields.is_active = dto.is_active === true;
      g.auditableFields.updated_by = user?.userId;
      await this._store.saveIn(group.code, g, manager, user);
      if (dto.extra != null) {
        const current =
          (await this._store.extraIn(group.code, id, manager)) ?? {};
        const next = mergeExtra(
          await this.extraContext(manager, scheme, fields),
          current,
          dto.extra,
          false,
        );
        await this._store.setExtraIn(group.code, id, next, manager, user);
      }
      if (portfolios !== undefined)
        await this._store.setPortfoliosIn(
          group.code,
          id,
          portfolios,
          manager,
          user,
        );
      return this.readTerm(manager, group.code, id, fields);
    });
  }

  /** Custom-field values of a term of any group, `glossary` included. */
  async setTermExtra(
    code: string,
    id: number,
    extra: Record<string, unknown>,
    user: UserData,
  ): Promise<GroupTermDto> {
    return this.write(async (manager) => {
      const scheme = await this.lockedScheme(manager);
      const { group, groups } = await this.groupByCode(manager, scheme, code);
      const g = await this._store.byIdIn(group.code, id, manager);
      if (!g)
        throw new NotFoundException(
          `Glossary term ${id} was not found in ${code}`,
        );
      const fields = await this.effectiveFields(manager, scheme, groups, group);
      const current =
        (await this._store.extraIn(group.code, id, manager)) ?? {};
      const next = mergeExtra(
        await this.extraContext(manager, scheme, fields),
        current,
        extra,
        false,
      );
      await this._store.setExtraIn(group.code, id, next, manager, user);
      return this.readTerm(manager, group.code, id, fields);
    });
  }
}
