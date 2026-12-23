import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UsersModule } from '../users/users.module.js';
import { SettingsController } from './settings.controller.js';

@Module({
  imports: [AuthModule, UsersModule],
  controllers: [SettingsController],
})
export class SettingsModule {}
