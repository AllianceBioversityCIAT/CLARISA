import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { HandlebarsTemplateService } from './handlebars-template.service';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';

@Controller()
export class HandlebarsTemplateController {
  constructor(
    private readonly _handlebarsTemplateService: HandlebarsTemplateService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Query('show') show: FindAllOptions) {
    return await this._handlebarsTemplateService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/id/:id')
  async findOneById(@Param('id', ParseIntPipe) id: number) {
    return await this._handlebarsTemplateService.findOneById(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/name/:name')
  async findOneByName(@Param('name') name: string) {
    return await this._handlebarsTemplateService.findOneByName(name);
  }
}
