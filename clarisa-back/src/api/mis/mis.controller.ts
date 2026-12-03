import {
  Controller,
  Get,
  Param,
  Query,
  ParseIntPipe,
  UseInterceptors,
  ClassSerializerInterceptor,
  Post,
  Patch,
  UseGuards,
  Body,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { MisService } from './mis.service';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionGuard } from '../../shared/guards/permission.guard';
import { GetUserData } from '../../shared/decorators/user-data.decorator';
import { UserData } from '../../shared/interfaces/user-data';
import { CreateMisDto } from './dto/create-mis.dto';

@Controller()
@UseInterceptors(ClassSerializerInterceptor)
export class MisController {
  constructor(private readonly _misService: MisService) {}

  @Post('create')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  create(
    @GetUserData() userData: UserData,
    @Body() createMisDto: CreateMisDto,
  ) {
    return this._misService.create(createMisDto, userData);
  }

  /** Logical delete: the row stays, `is_active` flips (Yeck, 2026-09-24) */
  @Patch('deactivate/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  deactivate(
    @GetUserData() userData: UserData,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this._misService.setActive(id, false, userData);
  }

  @Patch('activate/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  activate(
    @GetUserData() userData: UserData,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this._misService.setActive(id, true, userData);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Query('show') show: FindAllOptions) {
    return await this._misService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/:id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return await this._misService.findOne(id);
  }

  @Get('get-metadata/:id')
  @UseGuards(JwtAuthGuard)
  async findMetadataById(@Param('id', ParseIntPipe) id: number) {
    return await this._misService.findMetadataById(id);
  }
}
