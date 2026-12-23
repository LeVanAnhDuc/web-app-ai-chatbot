import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { LIST_DEFAULT, cleanSearchQuery } from '@ai-chatbot/shared';
import type { SearchPage } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { SearchQueryDto } from './dto/search-query.dto.js';
import { SearchService } from './search.service.js';

@Controller('search')
@UseGuards(AccessGuard)
export class SearchController {
  constructor(private readonly service: SearchService) {}

  @Get()
  search(
    @CurrentUserId() userId: string,
    @Query() query: SearchQueryDto,
  ): Promise<SearchPage> {
    return this.service.search(userId, {
      // The DTO only lets a clean query through.
      q: cleanSearchQuery(query.q) ?? '',
      cursor: query.cursor,
      limit: query.limit === undefined ? LIST_DEFAULT : Number(query.limit),
    });
  }
}
