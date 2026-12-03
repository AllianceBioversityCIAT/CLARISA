import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { GlobalParameterService } from './global-parameter.service';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';

@Controller()
export class GlobalParameterController {
  constructor(
    private readonly _globalParameterService: GlobalParameterService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Query('show') show: FindAllOptions) {
    return await this._globalParameterService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/:id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return await this._globalParameterService.findOne(id);
  }
}
