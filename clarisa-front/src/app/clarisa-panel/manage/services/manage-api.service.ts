import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';
import { Observable } from 'rxjs';

/** The editing lock of the Parameters page (`api/settings/content-editing`). */
export interface ContentEditingState {
  locked: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export interface CreateApiKeyBody {
  name: string;
  environment: string;
  /** Who holds the key and what it is used for (Héctor, 2026-09-24). */
  description?: string;
  mis_id?: number;
  scopes?: string[];
  allowed_ips?: string[];
  allowed_endpoints?: string[];
  expires_at?: string;
}

/**
 * Edit of an existing key. Absent = unchanged; `null` (or `''` for the two
 * scalars) clears the value. The environment is not editable: it is baked into
 * the prefix, so changing it means rotating the key.
 */
export interface UpdateApiKeyBody {
  name?: string;
  description?: string;
  mis_id?: number | null;
  scopes?: string[] | null;
  allowed_ips?: string[] | null;
  allowed_endpoints?: string[] | null;
  expires_at?: string | null;
}

/**
 * Identity of an Overview row (back, 2026-09-30): a MIS, or an API key with no
 * MIS as a system of its own. Optional so an older back still types.
 */
export interface UsageSystemIdentity {
  kind?: 'mis' | 'key';
  api_key_id?: number | null;
  /** `mis:<id>` or `key:<id>` */
  system_key?: string;
}

export interface UsageOverviewSystem extends UsageSystemIdentity {
  /** `null` = a key with no MIS (see `api_key_id`) */
  mis_id: number | null;
  acronym: string;
  name: string;
  environment: string | null;
  calls: number;
  errors: number;
  avg_response_time_ms: number | null;
  api_keys: number;
  last_used_at: string | null;
  /** Name of the key behind a key group; `null` for a MIS */
  api_key_name?: string | null;
}

export interface UsageOverview {
  period: { from: string; to: string };
  granularity: 'day' | 'week';
  systems: UsageOverviewSystem[];
  series: ({ bucket: string; mis_id: number | null; calls: number; errors: number; avg_response_time_ms: number | null } & UsageSystemIdentity)[];
  /** `day_of_week`: 1 = Sunday … 7 = Saturday */
  heatmap: ({ day_of_week: number; hour: number; mis_id: number | null; calls: number } & UsageSystemIdentity)[];
}

export interface EndpointConsumer {
  api_key_id: number;
  api_key_name: string;
  key_prefix: string;
  mis_id: number | null;
  mis_acronym: string | null;
  kind?: 'mis' | 'key';
  system_key?: string;
  total_requests: number;
  last_used_at: string | null;
}

export interface EndpointUsageItem {
  /** `clarisa-api` for direct calls to this API; otherwise the caller's own name. */
  microservice_name: string;
  /** Request path without its query string. */
  endpoint: string;
  http_method: string | null;
  total_requests: number;
  error_count: number;
  avg_response_time_ms: number | null;
  unique_api_keys: number;
  last_used_at: string | null;
  consumers: EndpointConsumer[];
}

export interface EndpointUsagePage {
  period: { from: string; to: string };
  total_requests: number;
  items: EndpointUsageItem[];
}

export interface MisActivityItem {
  mis_id: number | null;
  mis_acronym: string;
  mis_name: string;
  total_keys: number;
  active_keys: number;
  usage_count: number;
  last_used_at: string | null;
}

export interface CreateMisBody {
  name: string;
  acronym: string;
  contact_point_id: number;
  environment: string;
}

export interface UsageQueryParams {
  from?: string;
  to?: string;
  mis_id?: number;
  /** Several systems, comma-separated MIS ids; `0` = keys with no MIS. */
  mis_ids?: string;
  /** Standalone keys (no MIS), comma-separated key ids; OR-ed with `mis_ids`. */
  key_ids?: string;
  api_key_id?: number;
  microservice_name?: string;
  granularity?: 'day' | 'week';
  limit?: number;
  offset?: number;
}

export interface UsageSummary {
  period: { from: string; to: string };
  totals: {
    total_requests: number;
    error_count: number;
    avg_response_time_ms: number | null;
    active_keys: number;
    revoked_keys: number;
    expiring_within_30_days: number;
  };
  by_mis: {
    mis_id: number | null;
    mis_acronym: string;
    mis_name: string;
    environment: string | null;
    total_requests: number;
    api_key_count: number;
    microservices_used: number;
  }[];
  by_mis_microservice: {
    mis_id: number | null;
    mis_acronym: string;
    mis_name: string;
    environment: string | null;
    microservice_name: string;
    total_requests: number;
  }[];
  by_microservice: {
    microservice_name: string;
    total_requests: number;
    unique_api_keys: number;
    percentage: number;
  }[];
  keys: {
    id: number;
    name: string;
    key_prefix: string;
    mis_acronym: string | null;
    mis_name: string | null;
    environment: string | null;
    usage_count: number;
    last_used_at: string | null;
    requests_in_period: number;
    is_active: boolean;
    expires_at: string | null;
  }[];
  time_series: {
    date: string;
    count: number;
    avg_response_time_ms: number | null;
  }[];
}

export interface ApiKeyUsageStats {
  period: { from: string; to: string };
  api_key: {
    id: number;
    name: string;
    key_prefix: string;
    mis_acronym: string | null;
    mis_name: string | null;
    environment: string | null;
    is_active: boolean;
    expires_at: string | null;
  };
  totals: {
    total_requests: number;
    error_count: number;
    avg_response_time_ms: number | null;
    active_days: number;
  };
  time_series: UsageSummary['time_series'];
  by_microservice: {
    label: string;
    total_requests: number;
    percentage: number;
  }[];
  top_endpoints: {
    label: string;
    total_requests: number;
    percentage: number;
  }[];
}

export interface UsageLogsPage {
  period: { from: string; to: string };
  total: number;
  items: {
    id: number;
    api_key_id: number;
    api_key_name: string;
    key_prefix: string;
    mis_acronym: string | null;
    mis_id?: number | null;
    system_key?: string;
    microservice_name: string;
    endpoint_accessed: string;
    http_method: string | null;
    status_code: number | null;
    ip_address: string | null;
    response_time_ms: number | null;
    created_at: string;
  }[];
}

export interface GlossaryPortfolioRef {
  id: number;
  name: string;
  acronym: string;
}

export interface GlossaryAdminTerm {
  id: number;
  /**
   * The concept this row is a version of. Two rows that share it are the same
   * term in two portfolios; a row that stands alone reports its own id.
   */
  group_id: number;
  term: string;
  definition: string;
  /** Document or body the definition comes from. Null until attributed. */
  source: string | null;
  source_url: string | null;
  /** Date of the referenced material, `YYYY-MM-DD` — not the row's own date. */
  reference_date: string | null;
  /** Other names the concept goes by (synonyms, acronyms, older wording). Never null. */
  alternative_labels: string[];
  is_active: boolean;
  show_in_dashboard: boolean;
  application_name: string | null;
  portfolios: GlossaryPortfolioRef[];
  /** When the record last changed (ISO timestamp); its creation if never edited. */
  last_modified_at?: string | null;
  /** Who made that change. Null when the user is unknown. */
  last_modified_by?: { id: number; name: string; email: string } | null;
  /** Glossary group the term belongs to (`glossary` for the default one). */
  group_code?: string;
  /** Values of the group's dynamic fields, keyed by field code. */
  extra?: Record<string, string | number | string[] | null>;
}

export interface CreateGlossaryTermBody {
  term: string;
  definition: string;
  /** Id of a term this one is a version of, so both are related on creation. */
  group_of?: number;
  source?: string;
  source_url?: string;
  /** `YYYY-MM-DD`. An empty string clears the stored date on update. */
  reference_date?: string;
  /** Absent leaves the stored labels untouched on update; `[]` clears them. */
  alternative_labels?: string[];
  portfolio_ids?: number[];
  show_in_dashboard?: boolean;
}

export type UpdateGlossaryTermBody = Partial<CreateGlossaryTermBody>;

/** Moves `portfolio_ids` out of a term into a version with its own definition. */
export interface SplitGlossaryTermBody {
  portfolio_ids: number[];
  definition: string;
  source?: string;
  source_url?: string;
  reference_date?: string;
  alternative_labels?: string[];
}

export interface GlossarySplitResult {
  source: GlossaryAdminTerm;
  version: GlossaryAdminTerm;
}

export interface GlossaryMergeResult {
  target: GlossaryAdminTerm;
  merged: GlossaryAdminTerm;
}

export type GlossaryBulkConflictPolicy = 'skip' | 'update';

export type GlossaryBulkRowAction = 'create' | 'update' | 'reactivate' | 'skip' | 'invalid';

export interface GlossaryBulkRow {
  term: string;
  definition: string;
  source?: string;
  source_url?: string;
  reference_date?: string;
  /** Raw cell, labels separated by `;` or `|`. Absent = column not mapped. */
  alternative_labels?: string;
  portfolio_ids?: number[];
}

export interface GlossaryBulkBody {
  rows: GlossaryBulkRow[];
  portfolio_ids?: number[];
  on_conflict?: GlossaryBulkConflictPolicy;
  show_in_dashboard?: boolean;
}

export interface GlossaryBulkRowResult {
  index: number;
  term: string;
  definition: string;
  source: string | null;
  source_url: string | null;
  reference_date: string | null;
  /** Null when the column was not mapped. */
  alternative_labels: string[] | null;
  action: GlossaryBulkRowAction;
  glossary_id: number | null;
  current_definition?: string;
  portfolios: GlossaryPortfolioRef[];
  message?: string;
}

export interface GlossaryBulkResult {
  summary: {
    total: number;
    to_create: number;
    to_update: number;
    to_reactivate: number;
    skipped: number;
    invalid: number;
  };
  applied: boolean;
  rows: GlossaryBulkRowResult[];
}

@Injectable({
  providedIn: 'root'
})
export class ManageApiService {
  urlApi = environment.apiUrl;
  constructor(private http: HttpClient) {}

  getAllUser() {
    return this.http.get(`${this.urlApi}api/users`);
  }

  getAllPartnerRequest() {
    return this.http.get(`${this.urlApi}api/partner-requests`);
  }

  getAllTypeInstitutions() {
    return this.http.get(`${this.urlApi}api/institution-types/from-parent`);
  }

  getAllCountries() {
    return this.http.get(`${this.urlApi}api/countries`);
  }

  postNewRequestIntitution(bodyRequest): Observable<any> {
    return this.http.post(`${this.urlApi}api/partner-requests/create`, bodyRequest);
  }

  postAceptedOrRejectRequest(bodyRequest): Observable<any> {
    return this.http.post(`${this.urlApi}api/partner-requests/respond`, bodyRequest);
  }

  getByIdTypeInstitution(id) {
    return this.http.get(`${this.urlApi}api/institution-types/get/${id}`);
  }

  patchPartnerRequest(bodyRequest): Observable<any> {
    return this.http.patch(`${this.urlApi}api/partner-requests/update`, bodyRequest);
  }
  postCreateBulkInstitution(bodyRequest) {
    return this.http.post(`${this.urlApi}api/partner-requests/create-bulk`, bodyRequest);
  }
  getAllMis(show?: 'active' | 'all' | 'inactive') {
    const params = show && show !== 'active' ? { show } : {};
    return this.http.get(`${this.urlApi}api/mises`, { params });
  }

  getAllPortfolios() {
    return this.http.get(`${this.urlApi}api/portfolios?show=all`);
  }

  getAllCgiarEntityTypology() {
    return this.http.get(`${this.urlApi}api/cgiar-entity-typology`);
  }

  getAllEnvironments() {
    return this.http.get(`${this.urlApi}api/environments`);
  }

  getAllApiKeys(show: 'active' | 'all' | 'inactive' = 'active') {
    return this.http.get(`${this.urlApi}api/api-keys`, { params: { show } });
  }

  getApiKeyScopes() {
    return this.http.get(`${this.urlApi}api/api-keys/scopes`);
  }

  getApiKeyById(id: number) {
    return this.http.get(`${this.urlApi}api/api-keys/get/${id}`);
  }

  createApiKey(body: CreateApiKeyBody) {
    return this.http.post(`${this.urlApi}api/api-keys/create`, body);
  }

  revokeApiKey(id: number) {
    return this.http.patch(`${this.urlApi}api/api-keys/${id}/revoke`, {});
  }

  rotateApiKey(id: number) {
    return this.http.patch(`${this.urlApi}api/api-keys/${id}/rotate`, {});
  }

  updateApiKey(id: number, body: UpdateApiKeyBody) {
    return this.http.patch(`${this.urlApi}api/api-keys/${id}`, body);
  }

  deleteApiKey(id: number) {
    return this.http.delete(`${this.urlApi}api/api-keys/${id}`);
  }

  createMis(body: CreateMisBody) {
    return this.http.post(`${this.urlApi}api/mises/create`, body);
  }

  /** Logical delete: the row stays, `is_active` flips. */
  deactivateMis(id: number) {
    return this.http.patch(`${this.urlApi}api/mises/deactivate/${id}`, {});
  }

  activateMis(id: number) {
    return this.http.patch(`${this.urlApi}api/mises/activate/${id}`, {});
  }

  getApiKeyUsageByEndpoint(params: UsageQueryParams = {}) {
    return this.http.get<EndpointUsagePage>(`${this.urlApi}api/api-keys/usage/endpoints`, {
      params: this.cleanParams(params)
    });
  }

  /** Everything the Overview draws, broken down by system. */
  getApiKeyUsageOverview(params: UsageQueryParams = {}) {
    return this.http.get<UsageOverview>(`${this.urlApi}api/api-keys/usage/overview`, {
      params: this.cleanParams(params)
    });
  }

  /** The public documentation map; the Overview hangs usage from its tree. */
  getApiReferenceCatalog() {
    return this.http.get<{ groups: any[] }>('assets/api-reference/catalog.json');
  }

  /** Keys held and last use per MIS, for the registry table. */
  getMisActivity() {
    return this.http.get<MisActivityItem[]>(`${this.urlApi}api/api-keys/usage/mis-activity`);
  }

  getApiKeyUsageSummary(params: UsageQueryParams = {}) {
    return this.http.get<UsageSummary>(`${this.urlApi}api/api-keys/usage/summary`, {
      params: this.cleanParams(params)
    });
  }

  getApiKeyUsage(id: number, params: UsageQueryParams = {}) {
    const { api_key_id, mis_id, ...keyUsageParams } = params;
    return this.http.get<ApiKeyUsageStats>(`${this.urlApi}api/api-keys/${id}/usage`, { params: this.cleanParams(keyUsageParams) });
  }

  getApiKeyUsageLogs(params: UsageQueryParams = {}) {
    return this.http.get<UsageLogsPage>(`${this.urlApi}api/api-keys/usage/logs`, {
      params: this.cleanParams(params)
    });
  }

  // ------------------------------------------------------------- Glossary

  /** Whether creating and editing glossary terms and concepts is paused. */
  getContentEditing() {
    return this.http.get<ContentEditingState>(`${this.urlApi}api/settings/content-editing`);
  }

  /** Pauses (`true`) or resumes (`false`) editing; Super admin only. */
  setContentEditing(locked: boolean) {
    return this.http.patch<ContentEditingState>(`${this.urlApi}api/settings/content-editing`, { locked });
  }

  getGlossaryTerms(show: 'active' | 'all' | 'inactive' = 'all') {
    return this.http.get<GlossaryAdminTerm[]>(`${this.urlApi}api/glossary/admin/terms`, { params: { show } });
  }

  createGlossaryTerm(body: CreateGlossaryTermBody) {
    return this.http.post<GlossaryAdminTerm>(`${this.urlApi}api/glossary/admin/terms`, body);
  }

  updateGlossaryTerm(id: number, body: UpdateGlossaryTermBody) {
    return this.http.patch<GlossaryAdminTerm>(`${this.urlApi}api/glossary/admin/terms/${id}`, body);
  }

  /** Splits the given portfolios off a term into a version of their own. */
  splitGlossaryTerm(id: number, body: SplitGlossaryTermBody) {
    return this.http.post<GlossarySplitResult>(`${this.urlApi}api/glossary/admin/terms/${id}/versions`, body);
  }

  /** Moves a term's portfolios onto another one and deactivates the emptied row. */
  mergeGlossaryTerm(id: number, intoId: number) {
    return this.http.post<GlossaryMergeResult>(`${this.urlApi}api/glossary/admin/terms/${id}/merge`, { into_id: intoId });
  }

  /** Declares a term a version of another one. */
  groupGlossaryTerm(id: number, intoId: number) {
    return this.http.post<GlossaryAdminTerm>(`${this.urlApi}api/glossary/admin/terms/${id}/group`, { into_id: intoId });
  }

  ungroupGlossaryTerm(id: number) {
    return this.http.delete<GlossaryAdminTerm>(`${this.urlApi}api/glossary/admin/terms/${id}/group`);
  }

  setGlossaryTermStatus(id: number, isActive: boolean) {
    return this.http.patch<GlossaryAdminTerm>(`${this.urlApi}api/glossary/admin/terms/${id}/status`, { is_active: isActive });
  }

  previewGlossaryBulk(body: GlossaryBulkBody) {
    return this.http.post<GlossaryBulkResult>(`${this.urlApi}api/glossary/admin/bulk/preview`, body);
  }

  importGlossaryBulk(body: GlossaryBulkBody) {
    return this.http.post<GlossaryBulkResult>(`${this.urlApi}api/glossary/admin/bulk/import`, body);
  }

  private cleanParams(params: UsageQueryParams): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        out[key] = value as string | number;
      }
    });
    return out;
  }
}
