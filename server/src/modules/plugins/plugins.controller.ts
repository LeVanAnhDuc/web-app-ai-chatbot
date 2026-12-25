import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type {
  AuthCallbackResult,
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  InstallResult,
  PluginToolInfo,
  ToolRule,
} from '@ai-chatbot/shared';
import { notFound } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { AuthCallbackDto } from './dto/auth-callback.dto.js';
import { InstallPluginDto, UpdatePluginDto } from './dto/plugin.dto.js';
import { SetToolRuleDto } from './dto/set-tool-rule.dto.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { PluginsService } from './plugins.service.js';

/** Counts per account, not per address. Runs after AccessGuard. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Request): Promise<string> {
    return Promise.resolve(req.userId!);
  }
}

@Controller('plugins')
@UseGuards(AccessGuard)
export class PluginsController {
  constructor(
    private readonly plugins: PluginsService,
    private readonly auth: PluginAuthService,
  ) {}

  @Get('catalog')
  async catalog(
    @CurrentUserId() userId: string,
  ): Promise<{ plugins: CatalogPlugin[] }> {
    return { plugins: await this.plugins.catalog(userId) };
  }

  @Get()
  async list(
    @CurrentUserId() userId: string,
  ): Promise<{ plugins: InstalledPlugin[] }> {
    return { plugins: await this.plugins.list(userId) };
  }

  @Get(':id')
  async read(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{ plugin: InstalledPluginDetail }> {
    const plugin = isUuid(id) ? await this.plugins.read(userId, id) : null;
    if (!plugin) throw notFound();
    return { plugin };
  }

  // Counters are kept per route, so these do not mix with those of `auth/*`.
  @Post()
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  async install(
    @CurrentUserId() userId: string,
    @Body() body: InstallPluginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<InstallResult> {
    const { catalogId, name, url } = body;
    const { created, ...result } =
      catalogId !== undefined
        ? await this.plugins.install(userId, catalogId)
        : await this.plugins.addCustom(userId, { name: name!, url: url! });
    if (!created) res.status(200);
    return result;
  }

  @Post('oauth/callback')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  finishLogin(
    @CurrentUserId() userId: string,
    @Body() body: AuthCallbackDto,
  ): Promise<AuthCallbackResult> {
    return this.auth.finish(userId, body);
  }

  @Post(':id/connect')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  async connect(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<InstallResult> {
    if (!isUuid(id)) throw notFound();
    return this.plugins.connect(userId, id);
  }

  @Delete(':id/connection')
  @HttpCode(204)
  async disconnect(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (!isUuid(id)) throw notFound();
    await this.plugins.disconnect(userId, id);
  }

  @Patch(':id')
  async update(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: UpdatePluginDto,
  ): Promise<{ plugin: InstalledPlugin }> {
    const plugin = isUuid(id)
      ? await this.plugins.setEnabled(userId, id, body.enabled)
      : null;
    if (!plugin) throw notFound();
    return { plugin };
  }

  @Put(':id/tools/:name')
  async setToolRule(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('name') name: string,
    @Body() body: SetToolRuleDto,
  ): Promise<{ tool: PluginToolInfo & { rule: ToolRule } }> {
    const tool = isUuid(id)
      ? await this.plugins.setToolRule(userId, id, name, body.rule)
      : null;
    if (!tool) throw notFound();
    return { tool };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    const removed = isUuid(id) ? await this.plugins.remove(userId, id) : false;
    if (!removed) throw notFound();
  }
}
