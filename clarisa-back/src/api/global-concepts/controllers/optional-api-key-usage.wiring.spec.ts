import { RequestMethod } from '@nestjs/common';
import {
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { GlobalConceptsPublicController } from './global-concepts-public.controller';
import { ConceptUriController } from './concept-uri.controller';
import { GlobalConceptsMcpController } from './global-concepts-mcp.controller';
import { GlobalConceptsAdminController } from './global-concepts-admin.controller';
import { GlobalConceptsPlatformController } from './global-concepts-requests.controller';
import { ApiMcpController } from '../../mcp-discovery/api-mcp.controller';
import { OptionalApiKeyUsageInterceptor } from '../../../shared/interceptors/optional-api-key-usage.interceptor';

/** Every route handler of a controller: `[name, method, path]`. */
const routesOf = (controller: any): [string, RequestMethod, string][] =>
  Object.getOwnPropertyNames(controller.prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => {
      const handler = controller.prototype[name];
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      const path = Reflect.getMetadata(PATH_METADATA, handler);
      return [name, method, path] as [string, RequestMethod, string];
    })
    .filter(([, method]) => method !== undefined);

const intercepts = (controller: any, name: string) => {
  const onClass = Reflect.getMetadata(INTERCEPTORS_METADATA, controller) ?? [];
  const onHandler =
    Reflect.getMetadata(INTERCEPTORS_METADATA, controller.prototype[name]) ??
    [];
  return [...onClass, ...onHandler].includes(OptionalApiKeyUsageInterceptor);
};

/**
 * Héctor, 2026-09-30: count the platforms that read Concepts, not only
 * the search portal. A new public route that forgets the recorder would read
 * uncounted, silently: this spec fails instead.
 */
describe('OptionalApiKeyUsageInterceptor wiring', () => {
  it.each([
    ['public reads', GlobalConceptsPublicController],
    ['persistent URIs', ConceptUriController],
  ])('covers every route of the %s', (_label, controller) => {
    const routes = routesOf(controller);
    expect(routes.length).toBeGreaterThan(1);
    for (const [name] of routes) {
      expect([name, intercepts(controller, name)]).toEqual([name, true]);
    }
  });

  it('lists the public read routes it covers (a new one must be looked at)', () => {
    expect(
      routesOf(GlobalConceptsPublicController)
        .map(([, m, p]) => `${RequestMethod[m]} ${p}`)
        .sort(),
    ).toEqual(
      [
        'GET /',
        'GET changes',
        'GET concepts',
        'GET concepts/:termId',
        'GET concepts/:termId/history',
        'GET export',
        'GET fields',
        'GET lists',
        'GET releases',
        'POST suggest',
      ].sort(),
    );
  });

  it('covers the MCP POST, and not the 405 answers', () => {
    expect(intercepts(GlobalConceptsMcpController, 'post')).toBe(true);
    expect(intercepts(GlobalConceptsMcpController, 'get')).toBe(false);
    expect(intercepts(GlobalConceptsMcpController, 'remove')).toBe(false);
  });

  it('covers the discovery MCP POST (api/mcp), and not its 405 answers', () => {
    expect(intercepts(ApiMcpController, 'post')).toBe(true);
    expect(intercepts(ApiMcpController, 'get')).toBe(false);
    expect(intercepts(ApiMcpController, 'remove')).toBe(false);
  });

  it('lists the discovery MCP routes (a new one must be looked at)', () => {
    expect(
      routesOf(ApiMcpController)
        .map(([, m, p]) => `${RequestMethod[m]} ${p}`)
        .sort(),
    ).toEqual(['DELETE /', 'GET /', 'POST /']);
  });

  it('keeps the discovery MCP controller out of the OpenAPI document', () => {
    expect(
      Reflect.getMetadata('swagger/apiExcludeController', ApiMcpController),
    ).toBeTruthy();
  });

  it.each([
    ['admin', GlobalConceptsAdminController],
    [
      'platform (ApiKeyGuard already records)',
      GlobalConceptsPlatformController,
    ],
  ])('stays off the %s routes', (_label, controller) => {
    for (const [name] of routesOf(controller)) {
      expect([name, intercepts(controller, name)]).toEqual([name, false]);
    }
  });
});
