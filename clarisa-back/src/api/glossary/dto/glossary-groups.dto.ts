import { GlossaryAuditUserDto } from './glossary-admin.dto';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GcFieldType } from '../../global-concepts/entities/gc-field.entity';
import {
  GLOSSARY_MAX_ALTERNATIVE_LABELS,
  REFERENCE_DATE_PATTERN,
} from './glossary-admin.dto';

/** Groups of the glossary panel and the custom fields each one carries (2026-12-10). */

export class CreateGlossaryGroupDto {
  @IsString()
  @IsNotEmpty({ message: 'The group name is required' })
  @MaxLength(255)
  label: string;

  /** Code of the parent group; the new one is its subgroup and inherits its fields. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  parent_code?: string;
}

export class UpdateGlossaryGroupDto {
  @IsString()
  @IsNotEmpty({ message: 'The group name cannot be empty' })
  @MaxLength(255)
  label: string;
}

/** A new custom field created from the glossary panel. */
export class NewGroupFieldDto {
  @IsString()
  @IsNotEmpty({ message: 'The field name is required' })
  @MaxLength(255)
  label: string;

  /** Slug; defaults to the slug of the label. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsEnum(GcFieldType)
  type: GcFieldType;

  /** An existing list for a `list` / `multi_list` field. */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  list_code?: string;

  /** Or the options of a new list, one label each (list types only). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  options?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  help?: string;

  @IsOptional()
  @IsBoolean()
  required?: boolean;
}

/** Links an existing field to a group, or creates one and links it. */
export class AddGroupFieldDto {
  @ValidateIf((o: AddGroupFieldDto) => o.create === undefined)
  @IsString()
  @IsNotEmpty({ message: 'Send field_code or create' })
  @MaxLength(50)
  field_code?: string;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => NewGroupFieldDto)
  create?: NewGroupFieldDto;
}

export class UpdateGroupFieldDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'The field name cannot be empty' })
  @MaxLength(255)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  help?: string;

  @IsOptional()
  @IsBoolean()
  required?: boolean;
}

export class GroupTermsQueryDto {
  @IsOptional()
  @IsIn(['all', 'active', 'inactive'])
  show?: 'all' | 'active' | 'inactive';
}

class GroupTermFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  source_url?: string;

  @IsOptional()
  @Matches(REFERENCE_DATE_PATTERN, {
    message: 'The reference date must be a calendar day in YYYY-MM-DD format',
  })
  @ValidateIf((_, value) => value !== '' && value !== null)
  reference_date?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GLOSSARY_MAX_ALTERNATIVE_LABELS)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  alternative_labels?: string[];

  /** Only for a group that carries the `portfolios` field. */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  portfolio_ids?: number[];

  /** Values of the group's custom fields, keyed by field code. */
  @IsOptional()
  @IsObject()
  extra?: Record<string, unknown>;
}

export class CreateGroupTermDto extends GroupTermFieldsDto {
  @IsString()
  @IsNotEmpty({ message: 'The term is required' })
  @MaxLength(500)
  term: string;

  @IsString()
  @IsNotEmpty({ message: 'The definition is required' })
  definition: string;
}

export class UpdateGroupTermDto extends GroupTermFieldsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'The term cannot be empty' })
  @MaxLength(500)
  term?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'The definition cannot be empty' })
  definition?: string;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class SetGroupTermExtraDto {
  @IsObject()
  extra: Record<string, unknown>;
}

export interface GroupFieldOptionDto {
  value: string;
  label: string;
}

export interface EffectiveFieldDto {
  id: number;
  code: string;
  label: string;
  type: GcFieldType;
  list_code: string | null;
  help: string | null;
  required: boolean;
  /** Code of the ancestor group the field comes from; null when it is the group's own. */
  inherited_from: string | null;
  /** The seeded `glossary` ↔ `portfolios` link: it cannot be removed. */
  locked: boolean;
  options: GroupFieldOptionDto[];
}

export interface GlossaryGroupDto {
  id: number;
  code: string;
  label: string;
  parent_code: string | null;
  depth: number;
  term_count: number;
  is_default: boolean;
  fields: EffectiveFieldDto[];
}

export interface SchemeFieldDto {
  id: number;
  code: string;
  label: string;
  type: GcFieldType;
  list_code: string | null;
  help: string | null;
}

export interface FieldListDto {
  code: string;
  label: string;
  count: number;
}

export interface GroupTermDto {
  id: number;
  term: string;
  definition: string;
  source: string | null;
  source_url: string | null;
  reference_date: string | null;
  alternative_labels: string[];
  is_active: boolean;
  last_modified_at: string | null;
  /** Who made that change. Null when the user id does not resolve to a user. */
  last_modified_by: GlossaryAuditUserDto | null;
  group_code: string;
  extra: Record<string, unknown>;
  portfolios: { id: number; name: string; acronym: string }[];
}
