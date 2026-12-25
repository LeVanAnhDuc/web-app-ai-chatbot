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
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type {
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
} from '@ai-chatbot/shared';
import { notFound } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { InstallPluginDto, UpdatePluginDto } from './dto/plugin.dto.js';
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
  constructor(private readonly plugins: PluginsService) {}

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
  ): Promise<{ plugin: InstalledPlugin }> {
    const { plugin, created } = await this.plugins.install(
      userId,
      body.catalogId,
    );
    if (!created) res.status(200);
    return { plugin };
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
