import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { TimingMiddleware } from './timing.middleware.js';
import { DemoKeyGuard } from './demo-key.guard.js';

@Module({
  controllers: [HealthController],
  providers: [DemoKeyGuard],
  exports: [],
})
export class HealthModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TimingMiddleware).forRoutes(HealthController);
  }
}
