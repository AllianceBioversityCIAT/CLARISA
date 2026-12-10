import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'src/environments/environment';

/**
 * Calls of the glossary groups API (`api/glossary/admin/groups…`).
 *
 * Kept apart from `ManageApiService` on purpose: that service's glossary
 * methods are pinned by a contract spec (the ten calls the panel makes on
 * `admin/terms`), and the groups surface is a different one.
 */

export type GlossaryFieldType = 'text' | 'long_text' | 'multi_text' | 'url' | 'date' | 'number' | 'list' | 'multi_list';

export interface GlossaryFieldOption {
  value: string;
  label: string;
}

/** A field as one group sees it: its own or inherited from an ancestor group. */
export interface GlossaryEffectiveField {
  id: number;
  code: string;
  label: string;
  type: GlossaryFieldType;
  list_code: string | null;
  help: string | null;
  required: boolean;
  /** Code of the ancestor group that owns the field; null when the group owns it. */
  inherited_from: string | null;
  /** Locked fields (e.g. `portfolios` on the default group) cannot be edited or removed. */
  locked: boolean;
  /** Only for `list` and `multi_list`. */
  options?: GlossaryFieldOption[];
}

export interface GlossaryGroup {
  id: number;
  code: string;
  label: string;
  parent_code: string | null;
  depth: number;
  term_count: number;
  /** True for the group the public glossary is built from (`glossary`, shown as «prms-glossary»). */
  is_default: boolean;
  fields: GlossaryEffectiveField[];
}

/** A field of the schema that can be linked to a group. */
export interface GlossarySchemaField {
  id: number;
  code: string;
  label: string;
  type: GlossaryFieldType;
  list_code: string | null;
  help: string | null;
}

export interface GlossaryFieldList {
  code: string;
  label: string;
  count: number;
}

export interface CreateGlossaryGroupBody {
  label: string;
  parent_code?: string;
}

export interface CreateGlossaryFieldBody {
  label: string;
  code?: string;
  type: GlossaryFieldType;
  list_code?: string;
  /** Options of a brand-new list, one entry per option. */
  options?: string[];
  help?: string;
  required?: boolean;
}

export type AddGroupFieldBody = { field_code: string; required?: boolean } | { create: CreateGlossaryFieldBody };

export interface UpdateGroupFieldBody {
  label?: string;
  help?: string;
  required?: boolean;
}

export type GlossaryExtraValue = string | number | string[] | null;

export interface GlossaryGroupTerm {
  id: number;
  term: string;
  definition: string;
  source: string | null;
  source_url: string | null;
  reference_date: string | null;
  alternative_labels: string[];
  is_active: boolean;
  last_modified_at?: string | null;
  last_modified_by?: { id: number; name: string; email: string } | null;
  group_code: string;
  extra: Record<string, GlossaryExtraValue>;
  portfolios: { id: number; name: string; acronym: string }[];
}

export interface GlossaryGroupTermBody {
  term?: string;
  definition?: string;
  source?: string;
  source_url?: string;
  reference_date?: string;
  alternative_labels?: string[];
  portfolio_ids?: number[];
  extra?: Record<string, GlossaryExtraValue>;
  is_active?: boolean;
}

@Injectable({ providedIn: 'root' })
export class GlossaryGroupsApiService {
  private readonly base = `${environment.apiUrl}api/glossary/admin`;

  constructor(private readonly http: HttpClient) {}

  getGroups(): Observable<GlossaryGroup[]> {
    return this.http.get<GlossaryGroup[]>(`${this.base}/groups`);
  }

  createGroup(body: CreateGlossaryGroupBody): Observable<GlossaryGroup> {
    return this.http.post<GlossaryGroup>(`${this.base}/groups`, body);
  }

  renameGroup(code: string, label: string): Observable<GlossaryGroup> {
    return this.http.patch<GlossaryGroup>(`${this.base}/groups/${encodeURIComponent(code)}`, { label });
  }

  /** Active fields of the schema, to link an existing one to a group. */
  getSchemaFields(): Observable<GlossarySchemaField[]> {
    return this.http.get<GlossarySchemaField[]>(`${this.base}/fields`);
  }

  /** Lists a `list` / `multi_list` field can take its options from. */
  getFieldLists(): Observable<GlossaryFieldList[]> {
    return this.http.get<GlossaryFieldList[]>(`${this.base}/field-lists`);
  }

  addField(groupCode: string, body: AddGroupFieldBody): Observable<GlossaryEffectiveField[]> {
    return this.http.post<GlossaryEffectiveField[]>(`${this.base}/groups/${encodeURIComponent(groupCode)}/fields`, body);
  }

  updateField(groupCode: string, fieldCode: string, body: UpdateGroupFieldBody): Observable<GlossaryEffectiveField[]> {
    return this.http.patch<GlossaryEffectiveField[]>(
      `${this.base}/groups/${encodeURIComponent(groupCode)}/fields/${encodeURIComponent(fieldCode)}`,
      body
    );
  }

  removeField(groupCode: string, fieldCode: string): Observable<GlossaryEffectiveField[]> {
    return this.http.delete<GlossaryEffectiveField[]>(`${this.base}/groups/${encodeURIComponent(groupCode)}/fields/${encodeURIComponent(fieldCode)}`);
  }

  getTerms(groupCode: string, show: 'all' | 'active' | 'inactive' = 'all'): Observable<GlossaryGroupTerm[]> {
    return this.http.get<GlossaryGroupTerm[]>(`${this.base}/groups/${encodeURIComponent(groupCode)}/terms`, {
      params: new HttpParams().set('show', show)
    });
  }

  createTerm(groupCode: string, body: GlossaryGroupTermBody): Observable<GlossaryGroupTerm> {
    return this.http.post<GlossaryGroupTerm>(`${this.base}/groups/${encodeURIComponent(groupCode)}/terms`, body);
  }

  updateTerm(groupCode: string, id: number, body: GlossaryGroupTermBody): Observable<GlossaryGroupTerm> {
    return this.http.patch<GlossaryGroupTerm>(`${this.base}/groups/${encodeURIComponent(groupCode)}/terms/${id}`, body);
  }

  /** Saves the values of the dynamic fields; also used by the default group, whose term goes through the old routes. */
  setExtra(groupCode: string, id: number, extra: Record<string, GlossaryExtraValue>): Observable<GlossaryGroupTerm> {
    return this.http.put<GlossaryGroupTerm>(`${this.base}/groups/${encodeURIComponent(groupCode)}/terms/${id}/extra`, { extra });
  }
}
