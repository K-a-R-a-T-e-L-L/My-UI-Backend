import { Controller, Get, Query } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { RateLimit } from '../common/rate-limit/rate-limit.decorator';

@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get('overview')
  @RateLimit({ name: 'metrics_overview', limit: 120, windowSec: 60, scope: 'ip' })
  getOverview() {
    return this.metricsService.getOverview();
  }

  @Get('copies/daily')
  @RateLimit({ name: 'metrics_copies_daily', limit: 120, windowSec: 60, scope: 'ip' })
  getDailyCopies(@Query('days') days?: string) {
    const parsedDays = Number(days ?? 14);
    return this.metricsService.getDailyCopies(
      Number.isFinite(parsedDays) ? parsedDays : 14,
    );
  }
}
