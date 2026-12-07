import { OpenAPIObject } from '@nestjs/swagger';

/**
 * Endpoint discovery over the public OpenAPI document (CLR-29). Pure
 * functions, no Nest. The index is built ONLY from the document that
 * `/api-docs-json` already serves, and it copies a fixed set of fields:
 * security data (`security`, `x-clarisa-requires-token`, any other vendor
 * key, `components.securitySchemes`, header parameters) is never read, so it
 * can never reach a tool answer.
 */

export interface EndpointParameter {
  name: string;
  in: 'path' | 'query';
  required: boolean;
  type: string;
  description: string | null;
}

export interface ResponseField {
  name: string;
  type: string;
}

export interface EndpointRecord {
  path: string;
  method: 'GET';
  summary: string | null;
  description: string | null;
  tags: string[];
  kind: 'list' | 'record';
  parameters: EndpointParameter[];
  response_fields: ResponseField[];
  list_field: string | null;
  lookup_of: string | null;
}

export const MAX_LIMIT = 25;
export const DEFAULT_LIMIT = 10;
const RECORD_SUFFIX = '/get/{id}';
const MAX_DEPTH = 6;

type Json = Record<string, any>;

const asText = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

function refName(ref: unknown): string | null {
  return typeof ref === 'string' ? (ref.split('/').pop() ?? null) : null;
}

/** Follows `$ref` through the pruned `components.schemas`. */
function resolve(schema: Json | undefined, schemas: Json, depth = 0): Json {
  let cur: Json = schema ?? {};
  let hops = 0;
  while (cur && typeof cur.$ref === 'string' && hops++ < MAX_DEPTH + depth) {
    const target = schemas[refName(cur.$ref) ?? ''];
    if (!target) return {};
    cur = target;
  }
  return cur ?? {};
}

function typeOf(schema: Json | undefined, schemas: Json): string {
  if (!schema) return 'unknown';
  if (typeof schema.$ref === 'string') return refName(schema.$ref) ?? 'object';
  if (schema.type === 'array') return `array<${typeOf(schema.items, schemas)}>`;
  if (typeof schema.type === 'string') return schema.type;
  if (schema.properties) return 'object';
  return 'unknown';
}

/** Top-level properties of the 200 response, array items unwrapped. */
function responseFields(op: Json, schemas: Json): ResponseField[] {
  const responses = (op.responses ?? {}) as Json;
  const key = Object.keys(responses).find((k) => /^2\d\d$/.test(k));
  const content = key ? (responses[key]?.content as Json | undefined) : null;
  const media =
    content?.['application/json'] ?? Object.values(content ?? {})[0];
  let schema = resolve(media?.schema, schemas);
  if (schema.type === 'array') schema = resolve(schema.items, schemas);
  const props = (schema.properties ?? {}) as Json;
  return Object.entries(props).map(([name, p]) => ({
    name,
    type: typeOf(p as Json, schemas),
  }));
}

export function buildEndpointIndex(doc: OpenAPIObject): EndpointRecord[] {
  const schemas = (doc.components?.schemas ?? {}) as Json;
  const records: EndpointRecord[] = [];
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    const op = (item as Json)?.get as Json | undefined;
    if (!op) continue; // only reads are ever indexed
    const isRecord = path.endsWith(RECORD_SUFFIX);
    const parameters: EndpointParameter[] = [];
    let listField: string | null = null;
    for (const raw of (op.parameters ?? []) as Json[]) {
      // Header/cookie parameters carry credentials: never described.
      if (raw.in !== 'path' && raw.in !== 'query') continue;
      if (typeof raw['x-clarisa-list-field'] === 'string')
        listField = raw['x-clarisa-list-field'];
      parameters.push({
        name: String(raw.name),
        in: raw.in,
        required: raw.required === true,
        type: typeOf(raw.schema, schemas),
        description: asText(raw.description),
      });
    }
    records.push({
      path,
      method: 'GET',
      summary: asText(op.summary),
      description: asText(op.description),
      tags: Array.isArray(op.tags)
        ? op.tags.filter((t) => typeof t === 'string')
        : [],
      kind: isRecord ? 'record' : 'list',
      parameters,
      response_fields: responseFields(op, schemas),
      list_field: listField,
      lookup_of: isRecord ? path.slice(0, -RECORD_SUFFIX.length) : null,
    });
  }
  return records.sort((a, b) => a.path.localeCompare(b.path));
}

// ---------------------------------------------------------------- search

/** Light stemming so "countries" meets "country" and "institution" meets "institutions". */
function stem(t: string): string {
  if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss'))
    return t.slice(0, -1);
  return t;
}

export function tokenize(text: string | null | undefined): string[] {
  return (text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(stem);
}

const matches = (queryToken: string, fieldTokens: string[]) =>
  fieldTokens.some(
    (f) =>
      f === queryToken ||
      (queryToken.length >= 4 && f.startsWith(queryToken)) ||
      (f.length >= 4 && queryToken.startsWith(f)),
  );

function score(rec: EndpointRecord, query: string[]): number {
  const fields: [number, string[]][] = [
    [5, tokenize(rec.path.replace(/^\/api\//, ''))],
    [4, tokenize(rec.summary)],
    [3, tokenize(rec.tags.join(' '))],
    [2, tokenize(rec.description)],
    [
      1,
      tokenize(
        rec.parameters.map((p) => `${p.name} ${p.description ?? ''}`).join(' '),
      ),
    ],
    [1, tokenize(rec.response_fields.map((f) => f.name).join(' '))],
  ];
  let total = 0;
  for (const token of query)
    for (const [weight, tokens] of fields)
      if (matches(token, tokens)) total += weight;
  return total;
}

export interface SearchHit {
  path: string;
  method: 'GET';
  summary: string | null;
  kind: 'list' | 'record';
  lookup_of: string | null;
}

export function clampLimit(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
}

export function searchEndpoints(
  index: EndpointRecord[],
  query: string | undefined,
  limit?: unknown,
): { total: number; endpoints: SearchHit[] } {
  const tokens = tokenize(query);
  const ranked = tokens.length
    ? index
        .map((rec) => ({ rec, s: score(rec, tokens) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.rec.path.localeCompare(b.rec.path))
        .map((x) => x.rec)
    : [...index].sort((a, b) => a.path.localeCompare(b.path));
  return {
    total: ranked.length,
    endpoints: ranked.slice(0, clampLimit(limit)).map((r) => ({
      path: r.path,
      method: r.method,
      summary: r.summary,
      kind: r.kind,
      lookup_of: r.lookup_of,
    })),
  };
}

// ------------------------------------------------------------------ find

/** `/api/x`, `api/x`, `x`, `x/get/:id`, `x/get/{id}` all name the same endpoint. */
export function normalizePath(input: string): string {
  let p = input.trim().split(/[?#]/)[0].replace(/\/+$/, '');
  p = p.replace(/^\/+/, '').replace(/^api\//i, '');
  p = p.replace(/\/get\/(:id|\{id\}|id)$/i, RECORD_SUFFIX);
  return `/api/${p}`.toLowerCase();
}

export type FindResult =
  | { found: true; endpoint: EndpointRecord }
  | { found: false; suggestions: string[] };

export function findEndpoint(
  index: EndpointRecord[],
  input: string,
): FindResult {
  const wanted = normalizePath(input);
  const hit = index.find((r) => r.path.toLowerCase() === wanted);
  if (hit) return { found: true, endpoint: hit };
  // Suggestions come only from the public index: a non-public route is
  // never confirmed nor hinted at.
  const suggestions = searchEndpoints(
    index,
    input.replace(/[/{}:]/g, ' '),
    5,
  ).endpoints.map((e) => e.path);
  return { found: false, suggestions };
}
