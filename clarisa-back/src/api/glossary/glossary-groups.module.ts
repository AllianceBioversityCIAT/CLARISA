import { Module } from '@nestjs/common';
import { GlobalConceptsModule } from '../global-concepts/global-concepts.module';
import { GlossaryStore } from './glossary-store';
import { GlossaryGroupsController } from './glossary-groups.controller';
import { GlossaryGroupsService } from './glossary-groups.service';

/**
 * Glossary groups and their custom fields (2026-12-10). Mounted at
 * `api/glossary/admin` as a child of the glossary route; uses the taxonomy's
 * field and list services (exported by `GlobalConceptsModule`).
 */
@Module({
  imports: [GlobalConceptsModule],
  controllers: [GlossaryGroupsController],
  providers: [GlossaryGroupsService, GlossaryStore],
})
export class GlossaryGroupsModule {}
