import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Response } from 'express';
import { ApiMcpService } from './api-mcp.service';
import { PublicRateLimitGuard } from '../global-concepts/utils/public-rate-limit.guard';
import { OptionalApiKeyUsageInterceptor } from '../../shared/interceptors/optional-api-key-usage.interceptor';

/** MCP 2025-06-18 dropped batching; older clients batch a handful at most. */
const MAX_BATCH = 10;

/**
 * `api/mcp` (mounted by api.routes): stateless Streamable HTTP MCP endpoint
 * for public endpoint discovery (CLR-29). Same transport as
 * `api/meliaf-taxonomy/mcp`: POST carries JSON-RPC and is answered with plain
 * JSON; there is no session and no server-to-client stream, so GET and DELETE
 * answer 405. Never listed in the OpenAPI document. No feature flag: it only
 * describes what `/api-docs-json` already publishes.
 */
@ApiExcludeController()
@Controller()
export class ApiMcpController {
  constructor(private readonly mcp: ApiMcpService) {}

  @Post()
  @HttpCode(200)
  @UseGuards(PublicRateLimitGuard)
  // Every tool is a read: a platform's assistant with its key is counted per system.
  @UseInterceptors(OptionalApiKeyUsageInterceptor)
  async post(@Body() body: unknown, @Res() res: Response) {
    if (body === undefined || body === null || typeof body !== 'object') {
      res.status(400).json(this.mcp.error(null, -32700, 'Parse error'));
      return;
    }
    const messages = Array.isArray(body) ? body : [body];
    if (!messages.length || messages.length > MAX_BATCH) {
      res.status(400).json(this.mcp.error(null, -32600, 'Invalid request'));
      return;
    }
    const answers = [];
    for (const m of messages) {
      const a = await this.mcp.handle(m);
      if (a !== null) answers.push(a);
    }
    if (!answers.length) {
      res.status(202).end();
      return;
    }
    res
      .status(200)
      .type('application/json')
      .send(JSON.stringify(Array.isArray(body) ? answers : answers[0]));
  }

  @Get()
  get(@Res() res: Response) {
    res.status(405).set('Allow', 'POST').end();
  }

  @Delete()
  remove(@Res() res: Response) {
    res.status(405).set('Allow', 'POST').end();
  }
}
