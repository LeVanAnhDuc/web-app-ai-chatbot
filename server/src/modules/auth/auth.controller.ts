import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { REFRESH_COOKIE } from '@ai-chatbot/shared';
import type { PublicUser } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { AccessGuard } from './access.guard.js';
import { AuthService } from './auth.service.js';
import type { Session } from './auth.service.js';
import { clearAuthCookies, setAuthCookies } from './auth-cookies.js';
import { CurrentUserId } from './current-user.decorator.js';
import { LoginDto, RegisterDto } from './dto/credentials.dto.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('register')
  @UseGuards(ThrottlerGuard)
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    return this.start(res, await this.auth.register(dto.email, dto.password));
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    return this.start(res, await this.auth.login(dto.email, dto.password));
  }

  @Post('refresh')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    try {
      return this.start(
        res,
        await this.auth.refresh(typeof token === 'string' ? token : undefined),
      );
    } catch (error) {
      // A dead refresh token must not linger in the browser.
      if (error instanceof ApiException) clearAuthCookies(res, this.env);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    clearAuthCookies(res, this.env);
  }

  @Get('me')
  @UseGuards(AccessGuard)
  async me(@CurrentUserId() userId: string): Promise<{ user: PublicUser }> {
    return { user: await this.auth.me(userId) };
  }

  private start(res: Response, session: Session): { user: PublicUser } {
    setAuthCookies(res, this.env, session.access, session.refresh);
    return { user: session.user };
  }
}
