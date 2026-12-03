import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { EnvironmentService } from './environment.service';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';

@Controller()
export class EnvironmentController {
  constructor(private readonly environmentService: EnvironmentService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  findAll(@Query('show') show: FindAllOptions) {
    return this.environmentService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/:id')
  findOne(@Param('id') id: string) {
    return this.environmentService.findOne(+id);
  }
}
