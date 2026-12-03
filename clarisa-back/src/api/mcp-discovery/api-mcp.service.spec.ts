import { OpenAPIObject } from '@nestjs/swagger';
import { MCP_PROTOCOL_VERSIONS } from '../../shared/mcp/mcp-json-rpc-server';
import { PublicOpenApiHolder } from '../../shared/swagger/public-openapi.holder';
import { ApiMcpService } from './api-mcp.service';

const ok = (name: string) => ({
  '200': {
    description: '',
    content: {
      'application/json': {
        schema: {
          type: 'array',
          items: { $ref: `#/components/schemas/${name}` },
        },
      },
    },
  },
});

/** A public document where the operations carry every kind of security data. */
const doc = {
  openapi: '3.0.0',
  paths: {
    '/api/countries': {
      get: {
        summary: 'Countries',
        description: 'List of countries',
        tags: ['General Control List'],
        security: [{ bearer: [] }],
        'x-clarisa-requires-token': true,
        parameters: [
          {
            name: 'Authorization',
            in: 'header',
            required: true,
            schema: { type: 'string' },
            description: 'Bearer token',
          },
          {
            name: 'X-API-Key',
            in: 'header',
            required: false,
            schema: { type: 'string' },
          },
          {
            name: 'show',
            in: 'query',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: ok('CountryDto'),
      },
    },
    '/api/institutions': {
      get: {
        summary: 'Institutions',
        security: [{ bearer: [] }],
        'x-clarisa-requires-token': true,
        responses: ok('CountryDto'),
      },
    },
    '/api/institutions/get/{id}': {
      get: {
        security: [{ bearer: [] }],
        'x-clarisa-requires-token': true,
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'number' },
            'x-clarisa-list-field': 'code',
          },
        ],
        responses: ok('CountryDto'),
      },
    },
    '/api/plain': { get: { summary: 'Plain', responses: {} } },
  },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: {
      CountryDto: {
        type: 'object',
        properties: { code: { type: 'number' }, name: { type: 'string' } },
      },
    },
  },
} as unknown as OpenAPIObject;

const call = (name: string, args: unknown) => ({
  jsonrpc: '2.0' as const,
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args as Record<string, unknown> },
});

function make(document: OpenAPIObject | null = doc) {
  const holder = new PublicOpenApiHolder();
  if (document) holder.set(document);
  return { service: new ApiMcpService(holder), holder };
}

describe('ApiMcpService', () => {
  it('initialize negotiates the protocol version and names the server', async () => {
    const { service } = make();
    const r: any = await service.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: MCP_PROTOCOL_VERSIONS[1] },
    });
    expect(r.result.protocolVersion).toBe(MCP_PROTOCOL_VERSIONS[1]);
    expect(r.result.serverInfo.name).toBe('clarisa-api');
    const r2: any = await service.handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '1999-01-01' },
    });
    expect(r2.result.protocolVersion).toBe(MCP_PROTOCOL_VERSIONS[0]);
  });

  it('tools/list returns exactly the two read-only tools', async () => {
    const { service } = make();
    const r: any = await service.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(r.result.tools.map((t: any) => t.name)).toEqual([
      'search_endpoints',
      'get_endpoint',
    ]);
    for (const t of r.result.tools)
      expect(t.annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
      });
  });

  it('unknown tool is a protocol error -32602', async () => {
    const { service } = make();
    const r: any = await service.handle(call('drop_tables', {}));
    expect(r.error.code).toBe(-32602);
  });

  it('non-object arguments are -32602', async () => {
    const { service } = make();
    const r: any = await service.handle(call('search_endpoints', [1]));
    expect(r.error.code).toBe(-32602);
  });

  it('bad arguments are an isError result, not a protocol error', async () => {
    const { service } = make();
    const a: any = await service.handle(call('get_endpoint', {}));
    expect(a.result.isError).toBe(true);
    const b: any = await service.handle(call('search_endpoints', { query: 7 }));
    expect(b.result.isError).toBe(true);
  });

  it('search_endpoints finds countries first', async () => {
    const { service } = make();
    const r: any = await service.handle(
      call('search_endpoints', { query: 'countries' }),
    );
    expect(r.result.isError).toBe(false);
    expect(r.result.structuredContent.endpoints[0].path).toBe('/api/countries');
  });

  it('get_endpoint gives parameters, fields and a plain GET request', async () => {
    const { service } = make();
    const r: any = await service.handle(
      call('get_endpoint', { path: 'countries' }),
    );
    const e = r.result.structuredContent.endpoint;
    expect(e.path).toBe('/api/countries');
    expect(e.parameters.map((p: any) => p.name)).toEqual(['show']);
    expect(e.response_fields.map((f: any) => f.name)).toEqual(['code', 'name']);
    expect(e.request.method).toBe('GET');
    expect(e.request.headers).toEqual({ Accept: 'application/json' });
    expect(e.request.url).toMatch(/\/api\/countries\?show=$/);
    expect(e.request.example).toContain('curl');
  });

  it('get_endpoint on a record lookup keeps list_field and lookup_of', async () => {
    const { service } = make();
    const r: any = await service.handle(
      call('get_endpoint', { path: 'institutions/get/{id}' }),
    );
    const e = r.result.structuredContent.endpoint;
    expect(e.list_field).toBe('code');
    expect(e.lookup_of).toBe('/api/institutions');
  });

  it('notes when the documentation has no response fields', async () => {
    const { service } = make();
    const r: any = await service.handle(
      call('get_endpoint', { path: '/api/plain' }),
    );
    const e = r.result.structuredContent.endpoint;
    expect(e.response_fields).toEqual([]);
    expect(e.response_fields_note).toMatch(/does not describe/);
  });

  it('a non-public path is "not a public CLARISA endpoint"', async () => {
    const { service } = make();
    for (const path of ['/api/users', '/api/meliaf-taxonomy/concepts']) {
      const r: any = await service.handle(call('get_endpoint', { path }));
      expect(r.result.isError).toBe(true);
      expect(r.result.content[0].text).toContain(
        'is not a public CLARISA endpoint',
      );
    }
  });

  it('empty holder: tools answer isError, initialize and tools/list still work', async () => {
    const { service, holder } = make(null);
    const a: any = await service.handle(call('search_endpoints', {}));
    expect(a.result.isError).toBe(true);
    expect(a.result.content[0].text).toBe(
      'API documentation is not available right now',
    );
    const i: any = await service.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect(i.result.serverInfo.name).toBe('clarisa-api');
    const l: any = await service.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(l.result.tools).toHaveLength(2);
    // The empty state is not cached: once the document is set, it works.
    holder.set(doc);
    const b: any = await service.handle(call('search_endpoints', {}));
    expect(b.result.isError).toBe(false);
  });

  describe('no security information anywhere (consultative only)', () => {
    const FORBIDDEN = [
      'security',
      'requires-token',
      'bearer',
      'x-api-key',
      'authorization',
    ];

    it('never returns security data, whatever the operation carries', async () => {
      const { service } = make();
      const outputs: unknown[] = [];
      for (const q of ['', 'countries', 'institutions', 'bearer', 'token'])
        outputs.push(
          await service.handle(call('search_endpoints', { query: q })),
        );
      for (const path of [
        '/api/countries',
        '/api/institutions',
        '/api/institutions/get/{id}',
        '/api/plain',
        '/api/users',
      ])
        outputs.push(await service.handle(call('get_endpoint', { path })));
      outputs.push(
        await service.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
        await service.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      );
      const text = JSON.stringify(outputs).toLowerCase();
      for (const word of FORBIDDEN)
        expect([word, text.includes(word)]).toEqual([word, false]);
    });
  });
});
