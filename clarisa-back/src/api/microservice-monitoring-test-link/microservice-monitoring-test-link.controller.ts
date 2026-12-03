import {
  Controller,
  Get,
  Param,
  Query,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { MicroserviceMonitoringTestLinkService } from './microservice-monitoring-test-link.service';
import { FindAllOptions } from '../../shared/entities/enums/find-all-options';

@Controller()
export class MicroserviceMonitoringTestLinkController {
  constructor(
    private readonly microserviceMonitoringTestLinkService: MicroserviceMonitoringTestLinkService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  async findAll(@Query('show') show: FindAllOptions) {
    return await this.microserviceMonitoringTestLinkService.findAll(show);
  }

  @UseGuards(JwtAuthGuard)
  @Get('get/:id')
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return await this.microserviceMonitoringTestLinkService.findOne(id);
  }
}
