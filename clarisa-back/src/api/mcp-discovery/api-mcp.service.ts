import { Injectable } from '@nestjs/common';
import {
  McpJsonRpcServer,
  ToolError,
} from '../../shared/mcp/mcp-json-rpc-server';
import { PublicOpenApiHolder } from '../../shared/swagger/public-openapi.holder';
import { GlobalConceptsConfig } from '../global-concepts/global-concepts.config';
import {
  EndpointRecord,
  MAX_LIMIT,
  buildEndpointIndex,
  findEndpoint,
  searchEndpoints,
} from './endpoint-index';

const SERVER_INFO = { name: 'clarisa-api', version: '1.0.0' };

const NOT_AVAILABLE = 'API documentation is not available right now';

export const API_MCP_TOOLS = [
  {
    name: 'search_endpoints',
    title: 'Search CLARISA public endpoints',
    description:
      'Find the public CLARISA API endpoints by words: a name ("countries"), a topic ' +
      '("CGIAR institutions") or a field name. Returns a short list; call get_endpoint ' +
      'for the full documentation of one. An empty query lists every public endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to search for' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_LIMIT,
          description: 'Maximum results (default 10)',
        },
      },
    },
  },
  {
    name: 'get_endpoint',
    title: 'Get the documentation of one public endpoint',
    description:
      'Full documentation of one public CLARISA endpoint: parameters, response fields and a ' +
      'ready-to-copy GET request. response_fields is empty when the documentation does not ' +
      'describe the response of that endpoint.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {
        path: {
          type: 'string',
          description:
            'Endpoint path, e.g. "/api/institutions" or "institutions"; a record lookup as "institutions/get/{id}"',
        },
      },
    },
  },
].map((t) => ({
  ...t,
  annotations: { readOnlyHint: true, openWorldHint: false },
}));

/**
 * `POST /api/mcp`: lets an AI assistant find and read the documentation of
 * CLARISA's PUBLIC endpoints (CLR-29). Everything comes from the zero-leak
 * OpenAPI document `/api-docs-json` serves (PublicOpenApiHolder), indexed
 * lazily: there is no second list of endpoints. Both tools are read-only and
 * consultative; nothing about authentication or security is ever returned.
 */
@Injectable()
export class ApiMcpService extends McpJsonRpcServer {
  protected readonly serverInfo = SERVER_INFO;
  protected readonly tools = API_MCP_TOOLS;
  protected readonly instructions =
    'CLARISA serves the CGIAR catalogs (institutions, countries, regions, control lists). ' +
    'Use search_endpoints, then get_endpoint, and answer with the path and parameters these ' +
    'tools return. If nothing matches, say it is not in the public documentation instead of ' +
    'guessing. To read actual data, call the GET URL that get_endpoint returns.';

  private index: EndpointRecord[] | null = null;

  constructor(private readonly holder: PublicOpenApiHolder) {
    super();
  }

  /** Built on first use from the held document; an empty holder is not cached. */
  private getIndex(): EndpointRecord[] {
    if (this.index) return this.index;
    const doc = this.holder.get();
    if (!doc) throw new ToolError(NOT_AVAILABLE);
    this.index = buildEndpointIndex(doc);
    return this.index;
  }

  protected async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const index = this.getIndex();
    switch (name) {
      case 'search_endpoints': {
        if (args.query !== undefined && typeof args.query !== 'string')
          throw new ToolError('query must be text');
        return { ...searchEndpoints(index, args.query as string, args.limit) };
      }
      case 'get_endpoint': {
        if (typeof args.path !== 'string' || !args.path.trim())
          throw new ToolError('path is required');
        const found = findEndpoint(index, args.path);
        if (!('endpoint' in found)) {
          const shown = args.path.trim().slice(0, 100);
          const hint = found.suggestions.length
            ? ` Nearest public endpoints: ${found.suggestions.join(', ')}.`
            : '';
          throw new ToolError(
            `"${shown}" is not a public CLARISA endpoint. Try search_endpoints.${hint}`,
          );
        }
        return { endpoint: this.describe(found.endpoint) };
      }
    }
    throw new ToolError(`Unknown tool: ${name}`);
  }

  private describe(e: EndpointRecord) {
    const base = GlobalConceptsConfig.uriBase;
    const query = e.parameters
      .filter((p) => p.in === 'query' && p.required)
      .map((p) => `${p.name}=`)
      .join('&');
    const url = `${base}${e.path}${query ? `?${query}` : ''}`;
    return {
      ...e,
      ...(e.response_fields.length
        ? {}
        : {
            response_fields_note:
              'The documentation does not describe the response fields of this endpoint.',
          }),
      request: {
        method: 'GET',
        url,
        headers: { Accept: 'application/json' },
        example: `curl -s -H "Accept: application/json" "${url}"`,
      },
    };
  }
}
