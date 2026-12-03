import { HttpException } from '@nestjs/common';

/** Protocol revisions the servers speak; the first is the preferred one. */
export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpTool {
  name: string;
  [key: string]: unknown;
}

/** A tool failure the model can read (an `isError` result, not a protocol error). */
export class ToolError extends Error {}

/** Bad `tools/call` params: answered as JSON-RPC error -32602. */
export class InvalidParams extends Error {}

/**
 * The JSON-RPC protocol loop shared by the stateless MCP servers (Streamable
 * HTTP, JSON responses only): initialize, ping, tools/list, tools/call and
 * the error codes. Hand-written instead of the SDK (design V44). A subclass
 * supplies its identity, its tools and what a tool does.
 */
export abstract class McpJsonRpcServer {
  protected abstract readonly serverInfo: { name: string; version: string };
  protected abstract readonly instructions: string;
  protected abstract readonly tools: McpTool[];

  /** Runs one tool; throw `ToolError` for a failure the model should read. */
  protected abstract callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;

  /** Handles one JSON-RPC message; `null` for notifications (no answer). */
  async handle(msg: unknown): Promise<JsonRpcResponse | null> {
    const req = msg as JsonRpcRequest;
    const isNotification =
      req && typeof req === 'object' && !('id' in req) && !!req.method;
    const id =
      req && typeof req === 'object' && 'id' in req ? (req.id ?? null) : null;
    if (
      !req ||
      typeof req !== 'object' ||
      req.jsonrpc !== '2.0' ||
      typeof req.method !== 'string'
    ) {
      return this.error(id, -32600, 'Invalid request');
    }
    if (isNotification) return null;
    try {
      switch (req.method) {
        case 'initialize':
          return this.ok(id, this.initialize(req.params));
        case 'ping':
          return this.ok(id, {});
        case 'tools/list':
          return this.ok(id, { tools: this.tools });
        case 'tools/call':
          return this.ok(id, await this.call(req.params));
        default:
          return this.error(id, -32601, `Method not found: ${req.method}`);
      }
    } catch (err) {
      if (err instanceof InvalidParams)
        return this.error(id, -32602, err.message);
      return this.error(id, -32603, 'Internal error');
    }
  }

  private initialize(params: Record<string, unknown> = {}) {
    const asked = String(params?.protocolVersion ?? '');
    return {
      protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked)
        ? asked
        : MCP_PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: this.serverInfo,
      instructions: this.instructions,
    };
  }

  private async call(params: Record<string, unknown> = {}) {
    const name = params?.name;
    const args = (params?.arguments ?? {}) as Record<string, unknown>;
    if (typeof args !== 'object' || Array.isArray(args))
      throw new InvalidParams('arguments must be an object');
    const tool = this.tools.find((t) => t.name === name);
    if (!tool) throw new InvalidParams(`Unknown tool: ${String(name)}`);
    try {
      const data = await this.callTool(tool.name, args);
      return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data,
        isError: false,
      };
    } catch (err) {
      // Tool failures are results the model can read, not protocol errors.
      const message =
        err instanceof ToolError
          ? err.message
          : err instanceof HttpException
            ? err.message
            : 'The tool failed';
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }

  private ok(id: JsonRpcResponse['id'], result: unknown): JsonRpcResponse {
    return { jsonrpc: '2.0', id, result };
  }

  error(
    id: JsonRpcResponse['id'],
    code: number,
    message: string,
  ): JsonRpcResponse {
    return { jsonrpc: '2.0', id, error: { code, message } };
  }
}
