import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionService } from './permission.service';
import { Query } from '@nestjs/common/decorators';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';
import { ParseIntPipe } from '@nestjs/common/pipes';

@Controller()
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Query('show') show: FindAllOptions) {
    return await this.permissionService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/:id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return await this.permissionService.findOne(id);
  }
}
