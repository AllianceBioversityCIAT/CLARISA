import { OpenAPIObject } from '@nestjs/swagger';
import {
  PUBLIC_OPENAPI_PATHS,
  PUBLIC_RECORD_LOOKUPS,
  recordLookupPath,
} from '../../shared/swagger/public-endpoints';
import { filterPublicPaths } from '../../shared/swagger/public-openapi';
import {
  buildEndpointIndex,
  findEndpoint,
  normalizePath,
  searchEndpoints,
} from './endpoint-index';

const ok = (schema?: object) => ({
  '200': schema
    ? { description: '', content: { 'application/json': { schema } } }
    : { description: '' },
});
const listOf = (name: string) => ({
  type: 'array',
  items: { $ref: `#/components/schemas/${name}` },
});

/** A realistic document: public lists + lookups, plus things that must never show. */
function fullSpec(): OpenAPIObject {
  const paths: Record<string, any> = {};
  for (const p of PUBLIC_OPENAPI_PATHS)
    paths[p] = { get: { summary: `List ${p}`, responses: ok() } };
  for (const list of Object.keys(PUBLIC_RECORD_LOOKUPS))
    paths[recordLookupPath(list)] = {
      get: {
        responses: ok(),
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'number' },
          },
        ],
      },
    };
  paths['/api/users'] = { get: { responses: ok() }, post: { responses: ok() } };
  paths['/api/users/get/{id}'] = { get: { responses: ok() } };
  paths['/api/auth/login'] = { post: { responses: ok() } };
  paths['/api/countries/get/{id}'] = { get: { responses: ok() } }; // not published
  paths['/api/meliaf-taxonomy/concepts'] = { get: { responses: ok() } };
  paths['/api/mcp'] = { post: { responses: ok() } };
  return {
    openapi: '3.0.0',
    paths,
    components: {},
  } as unknown as OpenAPIObject;
}

describe('buildEndpointIndex (zero leak)', () => {
  const spec = fullSpec();
  const publicDoc = {
    ...spec,
    paths: filterPublicPaths(spec.paths),
  } as OpenAPIObject;
  const index = buildEndpointIndex(publicDoc);

  it('indexes exactly the paths of the public document, GET only', () => {
    expect(index.map((r) => r.path).sort()).toEqual(
      Object.keys(publicDoc.paths).sort(),
    );
    expect(index.every((r) => r.method === 'GET')).toBe(true);
  });

  it('never contains unlisted routes', () => {
    const all = index.map((r) => r.path);
    for (const hidden of [
      '/api/users',
      '/api/users/get/{id}',
      '/api/auth/login',
      '/api/countries/get/{id}',
      '/api/meliaf-taxonomy/concepts',
      '/api/mcp',
    ])
      expect(all).not.toContain(hidden);
  });

  it('drift guard: every PUBLIC_OPENAPI_PATHS entry of the spec is in the index', () => {
    const all = new Set(index.map((r) => r.path));
    for (const p of PUBLIC_OPENAPI_PATHS) expect(all.has(p)).toBe(true);
    for (const list of Object.keys(PUBLIC_RECORD_LOOKUPS))
      expect(all.has(recordLookupPath(list))).toBe(true);
  });
});

describe('buildEndpointIndex (record shape)', () => {
  const doc = {
    openapi: '3.0.0',
    paths: {
      '/api/institutions': {
        get: {
          summary: 'Institutions',
          description: 'CGIAR partner institutions',
          tags: ['Institutions'],
          parameters: [
            {
              name: 'show',
              in: 'query',
              required: false,
              schema: { type: 'string' },
              description: 'all or active',
            },
          ],
          responses: ok(listOf('InstitutionDto')),
        },
      },
      '/api/institutions/get/{id}': {
        get: {
          responses: ok({ $ref: '#/components/schemas/InstitutionDto' }),
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'number' },
              'x-clarisa-list-field': 'code',
            },
          ],
        },
      },
      '/api/plain': { get: { responses: ok() } },
    },
    components: {
      schemas: {
        InstitutionDto: {
          type: 'object',
          properties: {
            code: { type: 'number' },
            name: { type: 'string' },
            type: { $ref: '#/components/schemas/TypeDto' },
            countries: listOf('TypeDto'),
          },
        },
        TypeDto: { type: 'object', properties: { id: { type: 'number' } } },
      },
    },
  } as unknown as OpenAPIObject;
  const index = buildEndpointIndex(doc);
  const by = (p: string) => index.find((r) => r.path === p)!;

  it('list path: summary, params and response fields from the array items, nested $ref by name', () => {
    const r = by('/api/institutions');
    expect(r.kind).toBe('list');
    expect(r.summary).toBe('Institutions');
    expect(r.tags).toEqual(['Institutions']);
    expect(r.parameters).toEqual([
      {
        name: 'show',
        in: 'query',
        required: false,
        type: 'string',
        description: 'all or active',
      },
    ]);
    expect(r.response_fields).toEqual([
      { name: 'code', type: 'number' },
      { name: 'name', type: 'string' },
      { name: 'type', type: 'TypeDto' },
      { name: 'countries', type: 'array<TypeDto>' },
    ]);
  });

  it('record lookup: list_field and lookup_of, object schema resolved', () => {
    const r = by('/api/institutions/get/{id}');
    expect(r.kind).toBe('record');
    expect(r.list_field).toBe('code');
    expect(r.lookup_of).toBe('/api/institutions');
    expect(r.response_fields.map((f) => f.name)).toContain('code');
  });

  it('schema without model gives no fields and does not throw', () => {
    expect(by('/api/plain').response_fields).toEqual([]);
  });

  it('survives a circular $ref', () => {
    const circ = {
      openapi: '3.0.0',
      paths: {
        '/api/a': {
          get: { responses: ok({ $ref: '#/components/schemas/A' }) },
        },
      },
      components: { schemas: { A: { $ref: '#/components/schemas/A' } } },
    } as unknown as OpenAPIObject;
    expect(buildEndpointIndex(circ)[0].response_fields).toEqual([]);
  });
});

describe('searchEndpoints', () => {
  const doc = {
    openapi: '3.0.0',
    paths: {
      '/api/countries': {
        get: { summary: 'Countries', responses: ok(listOf('C')) },
      },
      '/api/institutions': {
        get: { summary: 'CGIAR institutions', responses: ok() },
      },
      '/api/institution-dictionary': {
        get: { summary: 'Institution dictionary', responses: ok() },
      },
      '/api/institution-types': {
        get: { summary: 'Institution types', responses: ok() },
      },
      '/api/regions/un-regions': {
        get: { summary: 'UN regions', responses: ok() },
      },
    },
    components: {
      schemas: {
        C: { type: 'object', properties: { isoAlpha2: { type: 'string' } } },
      },
    },
  } as unknown as OpenAPIObject;
  const index = buildEndpointIndex(doc);

  it('"countries" puts /api/countries first', () => {
    expect(searchEndpoints(index, 'countries').endpoints[0].path).toBe(
      '/api/countries',
    );
    expect(searchEndpoints(index, 'country').endpoints[0].path).toBe(
      '/api/countries',
    );
  });

  it('"institution" finds institutions, dictionary and types', () => {
    const paths = searchEndpoints(index, 'institution').endpoints.map(
      (e) => e.path,
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/institutions',
        '/api/institution-dictionary',
        '/api/institution-types',
      ]),
    );
    expect(paths).not.toContain('/api/countries');
  });

  it('multi-word ranks the endpoint that matches both words first', () => {
    expect(searchEndpoints(index, 'CGIAR institutions').endpoints[0].path).toBe(
      '/api/institutions',
    );
  });

  it('matches response field names', () => {
    expect(searchEndpoints(index, 'isoAlpha2').endpoints[0].path).toBe(
      '/api/countries',
    );
  });

  it('empty query lists by path, honouring limit', () => {
    const r = searchEndpoints(index, '', 2);
    expect(r.total).toBe(5);
    expect(r.endpoints.map((e) => e.path)).toEqual([
      '/api/countries',
      '/api/institution-dictionary',
    ]);
  });

  it('no match gives total 0', () => {
    expect(searchEndpoints(index, 'zzzqqq')).toEqual({
      total: 0,
      endpoints: [],
    });
  });

  it('clamps limit to 25 and falls back to 10 on junk', () => {
    const many = buildEndpointIndex({
      openapi: '3.0.0',
      paths: Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => [
          `/api/x${String(i).padStart(2, '0')}`,
          { get: { responses: ok() } },
        ]),
      ),
    } as unknown as OpenAPIObject);
    expect(searchEndpoints(many, '', 999).endpoints).toHaveLength(25);
    expect(searchEndpoints(many, '', 'abc').endpoints).toHaveLength(10);
    expect(searchEndpoints(many, '', -3).endpoints).toHaveLength(10);
  });
});

describe('findEndpoint', () => {
  const doc = {
    openapi: '3.0.0',
    paths: {
      '/api/institutions': { get: { responses: ok() } },
      '/api/institutions/get/{id}': { get: { responses: ok() } },
      '/api/countries': { get: { responses: ok() } },
    },
  } as unknown as OpenAPIObject;
  const index = buildEndpointIndex(doc);

  it.each([
    ['/api/institutions', '/api/institutions'],
    ['api/institutions', '/api/institutions'],
    ['institutions', '/api/institutions'],
    ['/Institutions/', '/api/institutions'],
    ['institutions?show=all', '/api/institutions'],
    ['institutions/get/{id}', '/api/institutions/get/{id}'],
    ['/api/institutions/get/:id', '/api/institutions/get/{id}'],
  ])('%s -> %s', (input, expected) => {
    const r = findEndpoint(index, input);
    expect(r.found && r.endpoint.path).toBe(expected);
  });

  it('normalizePath keeps the get/{id} form', () => {
    expect(normalizePath('x/get/:id')).toBe('/api/x/get/{id}');
  });

  it('unknown and non-public paths answer the same (not found), with public suggestions only', () => {
    const a = findEndpoint(index, '/api/users');
    const b = findEndpoint(index, '/api/meliaf-taxonomy/concepts');
    const c = findEndpoint(index, 'institution');
    const allowed = [
      '/api/institutions',
      '/api/institutions/get/{id}',
      '/api/countries',
    ];
    for (const r of [a, b, c]) {
      expect(r.found).toBe(false);
      const suggestions = 'suggestions' in r ? r.suggestions : [];
      for (const s of suggestions) expect(allowed).toContain(s);
    }
    expect('suggestions' in c && c.suggestions).toContain('/api/institutions');
  });
});
