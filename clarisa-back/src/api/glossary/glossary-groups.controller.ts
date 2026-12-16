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
  Put,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionGuard } from '../../shared/guards/permission.guard';
import { GetUserData } from '../../shared/decorators/user-data.decorator';
import { UserData } from '../../shared/interfaces/user-data';
import { GlossaryGroupsService } from './glossary-groups.service';
import {
  AddGroupFieldDto,
  CreateGlossaryGroupDto,
  CreateGroupTermDto,
  GroupTermsQueryDto,
  SetGroupTermExtraDto,
  UpdateGlossaryGroupDto,
  UpdateGroupFieldDto,
  UpdateGroupTermDto,
} from './dto/glossary-groups.dto';

/**
 * Groups of the glossary and their custom fields (2026-12-10), for the panel.
 *
 * Mounted at `api/glossary/admin` by `api.routes.ts` (child of `glossary`),
 * in its own module so the glossary module, its admin controller and their
 * contract tests stay as they are. Same guards as `GlossaryAdminController`:
 * the `/api/glossary/admin` permission covers these paths too (substring
 * match in `PermissionGuard`). Excluded from the OpenAPI document.
 *
 * Every GET answers `Cache-Control: no-store`: the panel reads its lists again
 * right after each write, and Safari served that read from its cache, so a
 * saved term did not show until the page was reloaded (2026-12-16).
 */
@ApiExcludeController()
@Controller()
@UseGuards(JwtAuthGuard, PermissionGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class GlossaryGroupsController {
  constructor(private readonly _groups: GlossaryGroupsService) {}

  @Header('Cache-Control', 'no-store')
  @Get('groups')
  groups() {
    return this._groups.listGroups();
  }

  @Post('groups')
  createGroup(@Body() dto: CreateGlossaryGroupDto) {
    return this._groups.createGroup(dto);
  }

  @Patch('groups/:code')
  renameGroup(
    @Param('code') code: string,
    @Body() dto: UpdateGlossaryGroupDto,
  ) {
    return this._groups.renameGroup(code, dto);
  }

  @Header('Cache-Control', 'no-store')
  @Get('groups/:code/fields')
  async groupFields(@Param('code') code: string) {
    return (await this._groups.getGroup(code)).fields;
  }

  @Post('groups/:code/fields')
  addField(@Param('code') code: string, @Body() dto: AddGroupFieldDto) {
    return this._groups.addField(code, dto);
  }

  @Patch('groups/:code/fields/:fieldCode')
  updateField(
    @Param('code') code: string,
    @Param('fieldCode') fieldCode: string,
    @Body() dto: UpdateGroupFieldDto,
  ) {
    return this._groups.updateField(code, fieldCode, dto);
  }

  @Delete('groups/:code/fields/:fieldCode')
  removeField(
    @Param('code') code: string,
    @Param('fieldCode') fieldCode: string,
  ) {
    return this._groups.removeField(code, fieldCode);
  }

  @Header('Cache-Control', 'no-store')
  @Get('fields')
  fields() {
    return this._groups.schemeFields();
  }

  @Header('Cache-Control', 'no-store')
  @Get('field-lists')
  fieldLists() {
    return this._groups.fieldLists();
  }

  @Header('Cache-Control', 'no-store')
  @Get('groups/:code/terms')
  terms(@Param('code') code: string, @Query() query: GroupTermsQueryDto) {
    return this._groups.listTerms(code, query.show ?? 'all');
  }

  @Post('groups/:code/terms')
  createTerm(
    @Param('code') code: string,
    @Body() dto: CreateGroupTermDto,
    @GetUserData() user: UserData,
  ) {
    return this._groups.createTerm(code, dto, user);
  }

  @Patch('groups/:code/terms/:id')
  updateTerm(
    @Param('code') code: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateGroupTermDto,
    @GetUserData() user: UserData,
  ) {
    return this._groups.updateTerm(code, id, dto, user);
  }

  @Put('groups/:code/terms/:id/extra')
  setExtra(
    @Param('code') code: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetGroupTermExtraDto,
    @GetUserData() user: UserData,
  ) {
    return this._groups.setTermExtra(code, id, dto.extra, user);
  }
}
