import { Module } from '@nestjs/common';
import { ApiKeyModule } from '../api-key/api-key.module';
import { PublicRateLimitGuard } from '../global-concepts/utils/public-rate-limit.guard';
import { ApiMcpController } from './api-mcp.controller';
import { ApiMcpService } from './api-mcp.service';

/**
 * MCP endpoint discovery (CLR-29), mounted at `api/mcp` by api.routes.
 * PublicOpenApiHolder comes from the global module. ApiKeyModule: the
 * controller's `OptionalApiKeyUsageInterceptor` is built in this module's
 * context and needs ApiKeyService / ApiKeyUsageLogService. Kill switch =
 * remove the import in ApiModule.
 */
@Module({
  imports: [ApiKeyModule],
  controllers: [ApiMcpController],
  providers: [ApiMcpService, PublicRateLimitGuard],
})
export class McpDiscoveryModule {}
