import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { GlossaryAdminService } from './glossary-admin.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionGuard } from '../../shared/guards/permission.guard';
import { GetUserData } from '../../shared/decorators/user-data.decorator';
import { UserData } from '../../shared/interfaces/user-data';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';
import {
  CreateGlossaryTermDto,
  GlossaryAdminDto,
  GlossaryBulkDto,
  GlossaryBulkResultDto,
  GlossaryTermRelationDto,
  SplitGlossaryTermDto,
  UpdateGlossaryEditorialStatusDto,
  UpdateGlossaryStatusDto,
  UpdateGlossaryTermDto,
} from './dto/glossary-admin.dto';

/**
 * Admin-only surface of the glossary, consumed by the CLARISA panel.
 *
 * Mounted under `api/glossary/admin` (see `api.routes.ts`), so the public
 * `GET api/glossary` contract that PRMS/MEL/MARLO consume stays untouched.
 * Excluded from the OpenAPI document: CLARISA only publishes read-only
 * control lists.
 *
 * Every GET answers `Cache-Control: no-store`: the panel reads its lists again
 * right after each write, and Safari served that read from its cache, so a
 * saved term did not show until the page was reloaded (2026-12-16).
 */
@ApiExcludeController()
@Controller('admin')
// `JwtAuthGuard` solo prueba QUIEN llama; `PermissionGuard` prueba que ese
// alguien tenga permiso. Con el primero a solas, cualquier usuario
// autenticado de CLARISA podia crear, editar y desactivar terminos y correr
// cargas masivas que aterrizan en la pagina publica del glosario. El endpoint
// de ciclo de vida de instituciones ya pone los dos; esta superficie no.
// El permiso `/api/glossary/admin` lo siembra la migracion
// SeedGlossaryAdminPermission: sin esa fila el modulo responde 403 a todos.
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class GlossaryAdminController {
  constructor(private readonly _glossaryAdminService: GlossaryAdminService) {}

  @Header('Cache-Control', 'no-store')
  @Get('terms')
  findAll(@Query('show') show: FindAllOptions): Promise<GlossaryAdminDto[]> {
    return this._glossaryAdminService.findAllForAdmin(
      show ?? FindAllOptions.SHOW_ALL,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Get('terms/:id')
  findOne(@Param('id', ParseIntPipe) id: number): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.findOneForAdmin(id);
  }

  @Post('terms')
  create(
    @Body() createGlossaryTermDto: CreateGlossaryTermDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.create(createGlossaryTermDto, userData);
  }

  @Patch('terms/:id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateGlossaryTermDto: UpdateGlossaryTermDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.update(
      id,
      updateGlossaryTermDto,
      userData,
    );
  }

  @Patch('terms/:id/status')
  setStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateGlossaryStatusDto: UpdateGlossaryStatusDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.setStatus(
      id,
      updateGlossaryStatusDto.is_active,
      userData,
    );
  }

  /**
   * Draft, in review, approved or deprecated. Only approved and deprecated
   * terms are served by the public endpoints.
   */
  @Patch('terms/:id/editorial-status')
  setEditorialStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateGlossaryEditorialStatusDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.setEditorialStatus(id, dto, userData);
  }

  /**
   * Moves the listed portfolios of a term into a version of their own, with its
   * own definition. `PATCH terms/:id` keeps meaning "edit this row for every
   * portfolio it covers", so no existing call changes behaviour.
   */
  @Post('terms/:id/versions')
  splitVersion(
    @Param('id', ParseIntPipe) id: number,
    @Body() splitGlossaryTermDto: SplitGlossaryTermDto,
    @GetUserData() userData: UserData,
  ) {
    return this._glossaryAdminService.splitVersion(
      id,
      splitGlossaryTermDto,
      userData,
    );
  }

  /** Undoes a split: portfolios move to the target and this row is deactivated. */
  @Post('terms/:id/merge')
  merge(
    @Param('id', ParseIntPipe) id: number,
    @Body() relation: GlossaryTermRelationDto,
    @GetUserData() userData: UserData,
  ) {
    return this._glossaryAdminService.mergeInto(id, relation.into_id, userData);
  }

  /** Declares this term a version of another one; both groups become one. */
  @Post('terms/:id/group')
  group(
    @Param('id', ParseIntPipe) id: number,
    @Body() relation: GlossaryTermRelationDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.setGroup(id, relation.into_id, userData);
  }

  @Delete('terms/:id/group')
  ungroup(
    @Param('id', ParseIntPipe) id: number,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryAdminDto> {
    return this._glossaryAdminService.clearGroup(id, userData);
  }

  /** Dry run: reports what a bulk load would do without writing anything. */
  @Post('bulk/preview')
  bulkPreview(
    @Body() glossaryBulkDto: GlossaryBulkDto,
  ): Promise<GlossaryBulkResultDto> {
    return this._glossaryAdminService.bulkPreview(glossaryBulkDto);
  }

  @Post('bulk/import')
  bulkImport(
    @Body() glossaryBulkDto: GlossaryBulkDto,
    @GetUserData() userData: UserData,
  ): Promise<GlossaryBulkResultDto> {
    return this._glossaryAdminService.bulkImport(glossaryBulkDto, userData);
  }
}
