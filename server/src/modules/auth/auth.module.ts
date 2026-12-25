import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module.js';
import { AccessGuard } from './access.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { TokenService } from './token.service.js';

@Module({
  // Secrets and algorithm are passed per call by TokenService (two secrets).
  imports: [JwtModule.register({}), UsersModule],
  controllers: [AuthController],
  providers: [AuthService, TokenService, AccessGuard],
  // Parts 2-3 guard their own routes with AccessGuard.
  exports: [TokenService, AccessGuard],
})
export class AuthModule {}
