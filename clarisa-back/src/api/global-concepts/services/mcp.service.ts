import { DEFAULT_SCHEME_CODE } from '../global-concepts.config';
import { Injectable, Optional } from '@nestjs/common';
import {
  McpJsonRpcServer,
  MCP_PROTOCOL_VERSIONS,
  ToolError,
} from '../../../shared/mcp/mcp-json-rpc-server';
export {
  MCP_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
} from '../../../shared/mcp/mcp-json-rpc-server';
import { GcUsageKind } from '../entities/gc-usage-daily.entity';
import { UsageService } from './usage.service';
import { PublicConcept } from '../utils/concept-presenter';
import { ConceptsReadService } from './concepts-read.service';
import {
  ConceptsSuggestService,
  MAX_SUGGEST_TEXT,
} from './concepts-suggest.service';

const SERVER_INFO = { name: 'clarisa-concepts', version: '1.0.0' };
const MAX_RESULTS = 50;

const schemeArg = {
  type: 'string',
  description: 'Concept scheme code. Defaults to "concepts".',
};

export const MCP_TOOLS = [
  {
    name: 'search_concepts',
    title: 'Search official concepts',
    description:
      'Search the published CGIAR concepts by words in labels ' +
      'and definitions, with optional filters. Returns official labels, short definitions and URIs.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to search for' },
        scheme: schemeArg,
        functions: { type: 'string' },
        phase: { type: 'string' },
        term_type: { type: 'string' },
        include_deprecated: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: 'get_concept',
    title: 'Get one official concept',
    description:
      'Get the full official record of a concept by its term_id or its exact label: definition, ' +
      'source, version, relations, replacement if deprecated, and its persistent URI. ' +
      'Never invent a definition: if this returns nothing, the concept is not in the register.',
    inputSchema: {
      type: 'object',
      properties: {
        term_id: { type: 'integer' },
        label: {
          type: 'string',
          description: 'Exact preferred or alternative label',
        },
        scheme: schemeArg,
      },
    },
  },
  {
    name: 'suggest_concepts_for_text',
    title: 'Find official concepts in a text',
    description:
      'Find which official concepts a text mentions (labels, synonyms, acronyms). The text is not ' +
      'stored. Use it to align a draft with the official vocabulary.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string', maxLength: MAX_SUGGEST_TEXT },
        scheme: schemeArg,
      },
    },
  },
  {
    name: 'list_releases',
    title: 'List published releases',
    description: 'List the published releases (versions) of a concept scheme.',
    inputSchema: { type: 'object', properties: { scheme: schemeArg } },
  },
].map((t) => ({
  ...t,
  annotations: { readOnlyHint: true, openWorldHint: false },
}));

/**
 * A stateless MCP server (Streamable HTTP, JSON responses only) over the
 * public read of Global Concepts (D7). Hand-written JSON-RPC instead of the
 * SDK: four read-only tools do not justify a new dependency in a shared
 * lockfile (design V44). Everything it returns is what the public API
 * already returns: approved and deprecated concepts only.
 */
@Injectable()
export class McpService extends McpJsonRpcServer {
  protected readonly serverInfo = SERVER_INFO;
  protected readonly tools = MCP_TOOLS;
  protected readonly instructions =
    'Official CGIAR vocabulary served by CLARISA. Answer with the definitions these tools ' +
    'return and cite the term URI. If a concept is not found, say it is not in the official ' +
    'register instead of defining it yourself. Deprecated concepts point to their replacement.';

  constructor(
    private readonly read: ConceptsReadService,
    private readonly suggester: ConceptsSuggestService,
    @Optional() private readonly usage?: UsageService,
  ) {
    super();
  }

  protected async callTool(name: string, args: Record<string, unknown>) {
    const scheme = str(args.scheme) || DEFAULT_SCHEME_CODE;
    const data = await this.run(name, scheme, args);
    // The tool name only: arguments (a query, a text) are never stored.
    this.usage?.record(scheme, GcUsageKind.MCP, name);
    return data;
  }

  private async run(
    name: string,
    scheme: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    switch (name) {
      case 'search_concepts': {
        const limit = clamp(args.limit, MAX_RESULTS, 10);
        const rows = await this.read.list(scheme, {
          q: str(args.query),
          functions: str(args.functions),
          phase: str(args.phase),
          term_type: str(args.term_type),
          status: args.include_deprecated === true ? undefined : 'approved',
        });
        return {
          total: rows.length,
          concepts: rows.slice(0, limit).map(brief),
        };
      }
      case 'get_concept': {
        if (args.term_id !== undefined && args.term_id !== null) {
          const termId = Number(args.term_id);
          if (!Number.isInteger(termId) || termId < 1)
            throw new ToolError('term_id must be a positive integer');
          return { concept: await this.read.get(scheme, termId) };
        }
        const label = str(args.label);
        if (!label) throw new ToolError('Give term_id or label');
        const key = label.toLowerCase();
        const rows = await this.read.list(scheme, { q: label });
        const hits = rows.filter(
          (c) =>
            c.preferred_label.toLowerCase() === key ||
            c.preferred_labels.some((p) => p.label.toLowerCase() === key) ||
            c.alternative_labels.some((a) => a.label.toLowerCase() === key),
        );
        // A shared synonym or acronym names several concepts: say so.
        if (hits.length > 1)
          return {
            ambiguous: true,
            message: `"${label}" is a label of ${hits.length} official concepts; pick one by term_id.`,
            concepts: hits.map(brief),
          };
        const hit = hits[0];
        if (!hit)
          throw new ToolError(
            `"${label}" is not an official label in scheme "${scheme}". Try search_concepts.`,
          );
        return { concept: hit };
      }
      case 'suggest_concepts_for_text': {
        const text = typeof args.text === 'string' ? args.text : '';
        if (!text.trim()) throw new ToolError('text is required');
        return await this.suggester.suggest(scheme, text);
      }
      case 'list_releases':
        return { releases: await this.read.releases(scheme) };
    }
    throw new ToolError(`Unknown tool: ${name}`);
  }
}

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;
const clamp = (v: unknown, max: number, dflt: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : dflt;
};
const brief = (c: PublicConcept) => ({
  term_id: c.term_id,
  term_uri: c.term_uri,
  preferred_label: c.preferred_label,
  short_definition: c.short_definition ?? c.definition?.slice(0, 300) ?? null,
  status: c.status,
  replaced_by: c.replaced_by,
});
