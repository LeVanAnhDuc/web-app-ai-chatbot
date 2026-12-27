import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminStats,
  AdminUserDetail,
  AdminUserPage,
  ModelLimitRow,
  ProviderQuota,
  PublicUser,
} from '@ai-chatbot/shared';
import { USER_PAGE_SIZES } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ProviderQuotaService } from '../quota/provider-quota.service.js';
import { UsageService } from '../usage/usage.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminGuard } from './admin.guard.js';
import { LimitsDto, ProviderLimitDto } from './dto/limits.dto.js';
import { RoleDto, UsersQueryDto } from './dto/users.dto.js';

@Controller('admin')
@UseGuards(AccessGuard, AdminGuard)
export class AdminController {
  constructor(
    private readonly quotas: ProviderQuotaService,
    private readonly usage: UsageService,
    private readonly users: AdminUsersService,
  ) {}

  @Get('stats')
  stats(): Promise<AdminStats> {
    return this.usage.stats(new Date());
  }

  @Get('providers')
  async providers(): Promise<{ providers: ProviderQuota[] }> {
    return { providers: await this.quotas.readAll(new Date()) };
  }

  @Put('provider-limits/:modelId')
  @HttpCode(204)
  setProviderLimit(
    @Param('modelId') modelId: string,
    @Body() { requestsPerDay, tokensPerDay }: ProviderLimitDto,
  ): Promise<void> {
    return this.quotas.setLimit(modelId, {
      requestsPerDay,
      tokensPerDay,
    });
  }

  @Get('limits')
  limits(): Promise<{ limits: ModelLimitRow[]; customAccounts: number }> {
    return this.usage.defaultLimits();
  }

  @Put('limits')
  @HttpCode(204)
  setLimits(@Body() { limits }: LimitsDto): Promise<void> {
    return this.usage.setDefaultLimits(limits);
  }

  @Get('users')
  listUsers(@Query() query: UsersQueryDto): Promise<AdminUserPage> {
    return this.users.list(
      {
        q: query.q ?? '',
        page: Number(query.page ?? 1),
        size: Number(query.size ?? USER_PAGE_SIZES[0]),
      },
      new Date(),
    );
  }

  @Get('users/:id')
  readUser(@Param('id') id: string): Promise<AdminUserDetail> {
    return this.users.read(id, new Date());
  }

  @Put('users/:id/limits')
  @HttpCode(204)
  setUserLimits(
    @Param('id') id: string,
    @Body() { limits }: LimitsDto,
  ): Promise<void> {
    return this.usage.setOwnLimits(id, limits);
  }

  @Put('users/:id/role')
  async setRole(
    @CurrentUserId() callerId: string,
    @Param('id') id: string,
    @Body() { role }: RoleDto,
  ): Promise<{ user: PublicUser }> {
    return { user: await this.users.setRole(callerId, id, role) };
  }
}
