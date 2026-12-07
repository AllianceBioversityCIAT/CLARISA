// ApiModule reaches LDAPAuth, which reads the gitignored config.ts (same mock as CI).
jest.mock('../../auth/utils/LDAPAuth', () => ({
  LDAPAuth: jest.fn(),
}));

import { INestApplication, Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { apiRoutes } from '../api.routes';
import { PublicOpenApiHolder } from '../../shared/swagger/public-openapi.holder';
import { ApiKeyService } from '../api-key/api-key.service';
import { ApiKeyUsageLogService } from '../api-key/api-key-usage-log.service';
import { PublicRateLimitGuard } from '../global-concepts/utils/public-rate-limit.guard';
import { ApiMcpController } from './api-mcp.controller';
import { ApiMcpService } from './api-mcp.service';
import { McpDiscoveryModule } from './mcp-discovery.module';

const doc = {
  openapi: '3.0.0',
  paths: {
    '/api/countries': {
      get: {
        summary: 'Countries',
        responses: { '200': { description: '' } },
      },
    },
  },
} as unknown as OpenAPIObject;

/** The transport over real HTTP, mounted where apiRoutes mounts it. */
describe('ApiMcpController (HTTP)', () => {
  let app: INestApplication;
  const entry = apiRoutes.find((r) => r.module === McpDiscoveryModule);
  const apiKeys = { validate: jest.fn() };
  const usageLog = { recordUsageAsync: jest.fn() };

  beforeAll(async () => {
    @Module({
      controllers: [ApiMcpController],
      providers: [
        ApiMcpService,
        PublicRateLimitGuard,
        PublicOpenApiHolder,
        { provide: ApiKeyService, useValue: apiKeys },
        { provide: ApiKeyUsageLogService, useValue: usageLog },
      ],
    })
    class ProbeModule {}

    const mod = await Test.createTestingModule({
      imports: [
        ProbeModule,
        RouterModule.register([
          {
            path: 'api',
            children: [{ path: entry!.path, module: ProbeModule }],
          },
        ]),
      ],
    }).compile();
    mod.get(PublicOpenApiHolder).set(doc);
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  const post = () => request(app.getHttpServer()).post('/api/mcp');

  it('is mounted at /api/mcp', () => {
    expect(entry?.path).toBe('mcp');
  });

  it('answers initialize with plain JSON-RPC from clarisa-api', async () => {
    const res = await post()
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.result.serverInfo.name).toBe('clarisa-api');
  });

  it('runs a tool end to end', async () => {
    const res = await post().send({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'search_endpoints', arguments: { query: 'countries' } },
    });
    expect(res.status).toBe(200);
    expect(res.body.result.structuredContent.endpoints[0].path).toBe(
      '/api/countries',
    );
  });

  it('answers a batch with an array', async () => {
    const res = await post().send([
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', id: 2, method: 'ping' },
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it('accepts a notification with 202 and no body', async () => {
    const res = await post().send({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(res.status).toBe(202);
    expect(res.text).toBe('');
  });

  it('answers a parse error with 400 / -32700', async () => {
    const res = await post().set('Content-Type', 'text/plain').send('not json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(-32700);
  });

  it('refuses an empty batch and batches larger than ten', async () => {
    const empty = await post().send([]);
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe(-32600);
    const batch = Array.from({ length: 11 }, (_, i) => ({
      jsonrpc: '2.0',
      id: i,
      method: 'ping',
    }));
    const big = await post().send(batch);
    expect(big.status).toBe(400);
    expect(big.body.error.code).toBe(-32600);
  });

  it('answers GET and DELETE with 405 and Allow: POST', async () => {
    for (const method of ['get', 'delete'] as const) {
      const res = await request(app.getHttpServer())[method]('/api/mcp');
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('POST');
    }
  });

  it('counts a call made with a valid platform key, same answer as without', async () => {
    apiKeys.validate.mockResolvedValueOnce({ valid: true, api_key_id: 8 });
    const body = { jsonrpc: '2.0', id: 1, method: 'ping' };
    const keyed = await post()
      .set('X-API-Key', 'cl_test_abcdefghijklmnop')
      .send(body);
    await new Promise((r) => setImmediate(r));
    const anonymous = await post().send(body);
    expect(keyed.status).toBe(200);
    expect(keyed.body).toEqual(anonymous.body);
    expect(usageLog.recordUsageAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        api_key_id: 8,
        endpoint_accessed: '/api/mcp',
        http_method: 'POST',
      }),
    );
  });

  it('serves an unknown key anyway and flags it', async () => {
    apiKeys.validate.mockResolvedValueOnce({ valid: false, error: 'expired' });
    const res = await post()
      .set('X-API-Key', 'cl_test_expiredexpiredexp')
      .send({ jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(res.status).toBe(200);
    expect(res.headers['x-api-key-status']).toBe('invalid');
  });

  it('rate-limits one client: the 121st call in a minute answers 429', async () => {
    // Fixed one-minute windows of the wall clock: freeze it mid-window so the
    // test measures the limit, not timing (same approach as the MELIAF spec).
    const now = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.UTC(2026, 0, 1, 12, 7, 30));
    try {
      const body = { jsonrpc: '2.0', id: 1, method: 'ping' };
      const statuses: number[] = [];
      for (let i = 0; i < 121; i++)
        statuses.push(
          (await post().set('X-Forwarded-For', '203.0.113.9').send(body))
            .status,
        );
      expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
      expect(statuses[120]).toBe(429);
    } finally {
      now.mockRestore();
    }
  });
});
