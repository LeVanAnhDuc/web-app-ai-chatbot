import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DemoKeyGuard } from './demo-key.guard.js';
import { TimeQueryDto } from './dto/time-query.dto.js';

@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('time')
  @UseGuards(DemoKeyGuard)
  getTime(@Query() query: TimeQueryDto): { time: string } {
    const tz = query?.tz;

    return {
      time: new Date().toLocaleString(tz === 'vn' ? 'vi-VN' : 'en-US', {
        timeZone: tz === 'vn' ? 'Asia/Ho_Chi_Minh' : 'UTC',
      }),
    };
  }
}
