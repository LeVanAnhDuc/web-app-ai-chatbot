import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { UsersService } from '../users/users.service.js';
import { InstructionsDto } from './dto/instructions.dto.js';

@Controller('settings')
@UseGuards(AccessGuard)
export class SettingsController {
  constructor(private readonly users: UsersService) {}

  @Get('instructions')
  async read(
    @CurrentUserId() userId: string,
  ): Promise<{ instructions: string }> {
    return { instructions: await this.users.getInstructions(userId) };
  }

  @Put('instructions')
  async write(
    @CurrentUserId() userId: string,
    @Body() body: InstructionsDto,
  ): Promise<{ instructions: string }> {
    await this.users.setInstructions(userId, body.instructions);
    return { instructions: body.instructions };
  }
}
